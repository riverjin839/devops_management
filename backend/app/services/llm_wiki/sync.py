"""위키 소스 동기화 — 읽기 → sha 비교 → 바뀐 문서만 다시 자르고 임베딩.

단계(실행 로그 step): fetch(소스 읽기) · diff(변경 판정) · chunk(청크·저장) · embed(임베딩) · compile(위키 갱신 제안).
임베딩이 실패해도(LLM 게이트웨이 offline) 청크는 저장한다 — 키워드 검색과 다음 동기화 재시도가 가능하게.
"""
from __future__ import annotations

import asyncio
from datetime import datetime
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models.llm_ops import LlmWikiChunk, LlmWikiDocument, LlmWikiSource
from app.services.llm_ops.runlog import RunLog
from app.services.llm_wiki import chunker, sources
from app.services.number_format import fmt_num

EMBED_CONCURRENCY = 4


def _title_for(path: str, parsed_title: str) -> str:
    if parsed_title and parsed_title != "문서":
        return parsed_title[:300]
    name = path.rsplit("/", 1)[-1]
    return (name.rsplit(".", 1)[0] or name)[:300]


class Fetched:
    """소스 읽기 결과 — docs 는 본문을 받은 문서, kept 는 원본 버전이 같아 본문을 받지 않은(그대로 둘) 문서."""

    def __init__(self, docs: list[tuple[str, str]], revision: str, replace_all: bool, *,
                 kept: Optional[set[str]] = None, meta: Optional[dict[str, dict[str, Any]]] = None) -> None:
        self.docs = docs
        self.revision = revision
        self.replace_all = replace_all
        self.kept = kept or set()
        self.meta = meta or {}


def session_user(src: LlmWikiSource, requested_by: Optional[str], trigger: Optional[str]) -> str:
    """Confluence 소스가 쓸 세션 사용자 — 화면 실행은 누른 사람, 주기 실행은 run_as(비우면 등록자)."""
    if trigger == "manual" and requested_by and requested_by != "system":
        return requested_by
    return str((src.config or {}).get("run_as") or "").strip() or (src.created_by or "")


async def _fetch(db: Session, src: LlmWikiSource, rl: RunLog,
                 upload: Optional[tuple[str, bytes]], username: str = "") -> Fetched:
    """소스 읽기. 업로드 단일 파일은 병합(교체 아님)."""
    includes = list(src.include_globs or ["**/*.md"])
    excludes = list(src.exclude_globs or [])

    def log(level: str, msg: str) -> None:
        rl.log(level, msg)

    if src.kind == "git":
        docs, rev = await asyncio.to_thread(
            sources.read_git, db, dict(src.config or {}), src.credential_ref, includes, excludes, log)
        return Fetched(docs, rev, True)
    if src.kind == "path":
        docs = await asyncio.to_thread(sources.read_path, dict(src.config or {}), includes, excludes, log)
        return Fetched(docs, datetime.utcnow().strftime("path@%Y%m%dT%H%M%S"), True)
    if src.kind == "upload":
        if upload is None:
            raise sources.SourceError("업로드 소스는 파일을 올려야 동기화됩니다.")
        name, raw = upload
        docs = sources.read_upload(name, raw, includes, excludes, log)
        return Fetched(docs, datetime.utcnow().strftime("upload@%Y%m%dT%H%M%S"), name.lower().endswith(".zip"))
    if src.kind == "confluence":
        from app.services.llm_wiki import confluence_source

        known = {p: r for p, r in db.query(LlmWikiDocument.path, LlmWikiDocument.source_rev).filter(
            LlmWikiDocument.source_id == src.id).all() if r}
        docs, kept, meta, rev = await confluence_source.read_confluence(
            db, dict(src.config or {}), username, known, log)
        return Fetched(docs, rev, True, kept=kept, meta=meta)
    raise sources.SourceError(f"알 수 없는 소스 종류: {src.kind}")


async def _embed_chunks(db: Session, chunks: list[LlmWikiChunk], rl: RunLog) -> tuple[int, int]:
    from app.services.llm import llm_service

    sem = asyncio.Semaphore(EMBED_CONCURRENCY)
    ok = failed = 0

    async def one(c: LlmWikiChunk) -> Optional[list[float]]:
        async with sem:
            try:
                return await llm_service.embed(chunker.embedding_text(c.heading_path, c.text), db=db)
            except Exception:  # noqa: BLE001
                return None

    batch = 32
    for i in range(0, len(chunks), batch):
        part = chunks[i:i + batch]
        vectors = await asyncio.gather(*(one(c) for c in part))
        for c, v in zip(part, vectors):
            if v is None:
                failed += 1
            else:
                c.embedding = v
                ok += 1
        try:
            db.commit()
        except Exception:  # noqa: BLE001
            db.rollback()
        rl.info(f"임베딩 {min(i + batch, len(chunks)):,}/{len(chunks):,} (실패 {failed:,})")
        if ok == 0 and failed >= min(len(chunks), 8):
            rl.warn("임베딩 모델에 연결되지 않아 나머지 임베딩을 건너뜁니다. 청크는 저장됐고 다음 동기화에서 다시 시도합니다.")
            failed = len(chunks) - ok
            break
    return ok, failed


async def sync_source(db: Session, src: LlmWikiSource, rl: RunLog, *,
                      upload: Optional[tuple[str, bytes]] = None, username: str = "") -> dict[str, Any]:
    """동기화 1회. 결과 요약 dict. 실패는 예외로 올린다(호출부가 run 을 failed 로 닫는다)."""
    with rl.trace_commands():
        with rl.stage("fetch", "문서 읽기"):
            fetched = await _fetch(db, src, rl, upload, username)
            docs, revision, replace_all = fetched.docs, fetched.revision, fetched.replace_all
            rl.info(f"문서 {len(docs):,}개 읽음" + (f" · 버전 같아 건너뜀 {len(fetched.kept):,}" if fetched.kept else "")
                    + f" · 기준 {revision or '-'}")

    with rl.stage("diff", "변경 판정"):
        existing = {d.path: d for d in db.query(LlmWikiDocument).filter(LlmWikiDocument.source_id == src.id).all()}
        incoming = {path: text for path, text in docs}
        added = [p for p in incoming if p not in existing]
        changed = [p for p in incoming if p in existing and existing[p].sha != chunker.sha256(incoming[p])]
        removed = [p for p in existing if p not in incoming and p not in fetched.kept] if replace_all else []
        rl.info(f"추가 {len(added):,} · 변경 {len(changed):,} · 삭제 {len(removed):,} · 그대로 "
                f"{len(incoming) - len(added) - len(changed) + len(fetched.kept):,}")
        for p in added[:50]:
            rl.info(f"+ {p}")
        for p in changed[:50]:
            rl.info(f"~ {p}")
        for p in removed[:50]:
            rl.info(f"- {p}")

    new_chunks: list[LlmWikiChunk] = []
    with rl.stage("chunk", "청크 나누기"):
        for p in removed:
            db.delete(existing[p])
        for p in added + changed:
            text = incoming[p]
            parsed = chunker.chunk_markdown(text)
            doc = existing.get(p)
            if doc is None:
                doc = LlmWikiDocument(source_id=src.id, path=p[:500], sha="")
                db.add(doc)
                db.flush()
            else:
                db.query(LlmWikiChunk).filter(LlmWikiChunk.document_id == doc.id).delete(synchronize_session=False)
            doc.title = _title_for(p, parsed.title)
            meta = fetched.meta.get(p) or {}
            doc.source_rev = str(meta["rev"])[:64] if meta.get("rev") else None
            doc.source_url = str(meta["url"])[:1000] if meta.get("url") else None
            doc.sha = chunker.sha256(text)
            doc.content = text
            doc.headings = [{"level": h.level, "text": h.text[:200], "line": h.line} for h in parsed.headings][:300]
            doc.line_count = parsed.line_count
            doc.chunk_count = len(parsed.chunks)
            for c in parsed.chunks:
                row = LlmWikiChunk(document_id=doc.id, source_id=src.id, ordinal=c.ordinal,
                                   heading_path=c.heading_path, text=c.text, line_from=c.line_from, line_to=c.line_to)
                db.add(row)
                new_chunks.append(row)
        db.commit()
        rl.info(f"새 청크 {len(new_chunks):,}개 저장")

    # 이전 동기화에서 임베딩이 빠진 청크도 다시 시도한다.
    with rl.stage("embed", "임베딩"):
        pending = (db.query(LlmWikiChunk).filter(LlmWikiChunk.source_id == src.id,
                                                  LlmWikiChunk.embedding.is_(None)).all())
        if pending:
            ok, failed = await _embed_chunks(db, pending, rl)
        else:
            ok, failed = 0, 0
            rl.info("임베딩할 청크 없음")

    doc_count = db.query(LlmWikiDocument).filter(LlmWikiDocument.source_id == src.id).count()
    chunk_count = db.query(LlmWikiChunk).filter(LlmWikiChunk.source_id == src.id).count()
    summary = {"documents": len(incoming) + len(fetched.kept), "added": len(added), "changed": len(changed), "removed": len(removed),
               "chunks": len(new_chunks), "embedded": ok, "embed_failed": failed, "revision": revision}
    src.last_revision = (revision or "")[:64]
    src.last_sync_at = datetime.utcnow()
    src.last_sync_status = "partial" if failed else "succeeded"
    src.last_sync_summary = summary
    src.doc_count = doc_count
    src.chunk_count = chunk_count
    db.commit()
    summary["changed_paths"] = (added + changed)[:200]
    return summary


async def execute_sync(db: Session, source_id, run_id, emit=None, *,
                       upload: Optional[tuple[str, bytes]] = None, compile_after: Optional[bool] = None):
    """run 1건을 끝까지 — 화면(SSE)과 Celery 가 같이 쓴다. 실패도 run 에 남기고 run 을 돌려준다."""
    from app.models.llm_ops import LlmOpsRun, LlmWikiPage
    from app.services.llm_ops.settings import get_settings
    from app.services.sse import noop_emit

    run = db.get(LlmOpsRun, run_id)
    rl = RunLog(db, run, emit or noop_emit)
    src = db.get(LlmWikiSource, source_id)
    if src is None:
        rl.error("소스가 삭제됐습니다.")
        return rl.finish("failed", error="source_not_found")
    rl.info(f"소스 '{src.name}' ({src.kind}) 동기화 시작")
    try:
        summary = await sync_source(db, src, rl, upload=upload,
                                    username=session_user(src, run.requested_by, run.trigger))
    except sources.SourceError as e:
        db.rollback()
        rl.error(str(e))
        src.last_sync_at = datetime.utcnow()
        src.last_sync_status = "failed"
        db.commit()
        return rl.finish("failed", error=str(e))
    except Exception as e:  # noqa: BLE001
        db.rollback()
        rl.error(f"동기화 실패: {e}")
        src.last_sync_status = "failed"
        src.last_sync_at = datetime.utcnow()
        db.commit()
        return rl.finish("failed", error=str(e)[:500])

    do_compile = get_settings(db)["wiki_compile_on_sync"] if compile_after is None else compile_after
    proposals = 0
    changed = summary.pop("changed_paths", [])
    if do_compile and changed and db.query(LlmWikiPage).count():
        from app.services.llm_wiki import compiler

        with rl.stage("compile", "위키 갱신 제안"):
            doc_ids = {str(d.id) for d in db.query(LlmWikiDocument.id).filter(
                LlmWikiDocument.source_id == src.id, LlmWikiDocument.path.in_(changed)).all()}
            pages = await compiler.pages_touched_by(db, doc_ids)
            rl.info(f"바뀐 문서와 관련된 위키 페이지 {len(pages):,}개")
            for page in pages[:5]:
                rl.info(f"페이지 '{page.title}' 초안 작성")
                if await compiler.draft_page(db, page, rl, reason=f"문서 동기화({src.name})로 원문이 바뀜"):
                    proposals += 1
    summary["proposals"] = proposals
    status = "partial" if summary.get("embed_failed") else "succeeded"
    rl.info(f"완료 — 문서 {summary['documents']} · 새 청크 {summary['chunks']} · 임베딩 {summary['embedded']}"
            f" (실패 {fmt_num(summary['embed_failed'])}) · 제안 {proposals:,}")
    return rl.finish(status, summary=summary)
