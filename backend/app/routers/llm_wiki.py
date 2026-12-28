"""LLM 위키 — 내부 MD 문서 소스 등록·동기화(SSE)·문서/청크 조회·위키 페이지·변경 제안 승인·검색.

- 소스 등록·삭제·동기화, 페이지 생성·초안, 제안 승인·거절은 관리자(문서가 전사 공유 지식이라).
- 조회·검색은 로그인 사용자 전체.
- 동기화 실행 로그의 ``cmd`` 줄(git clone 등)은 관리자에게만 보인다.
"""
from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any, Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth.deps import get_current_user, require_admin
from app.database import get_db
from app.models.llm_ops import (
    LlmOpsRun, LlmWikiChunk, LlmWikiDocument, LlmWikiPage, LlmWikiProposal, LlmWikiSource,
)
from app.models.user import User
from app.services import audit_logger, command_trace
from app.services.llm_ops.runlog import RunLog, create_run, run_out
from app.services.llm_wiki import compiler, sources
from app.services.llm_wiki.sync import execute_sync
from app.services.sse import Emit, stream_async_job

router = APIRouter(prefix="/llm-wiki", tags=["LLM Wiki"])

STALE_RUN = timedelta(minutes=30)
MAX_UPLOAD = 50 * 1024 * 1024


def _iso(v: Optional[datetime]) -> Optional[str]:
    return v.isoformat() + "Z" if v else None


def source_out(s: LlmWikiSource) -> dict[str, Any]:
    return {"id": str(s.id), "name": s.name, "kind": s.kind, "config": s.config or {},
            "include_globs": s.include_globs or [], "exclude_globs": s.exclude_globs or [],
            "credential_ref": s.credential_ref, "schedule_cron": s.schedule_cron, "enabled": s.enabled,
            "last_revision": s.last_revision, "last_sync_at": _iso(s.last_sync_at),
            "last_sync_status": s.last_sync_status, "last_sync_summary": s.last_sync_summary or {},
            "doc_count": s.doc_count, "chunk_count": s.chunk_count, "created_by": s.created_by,
            "created_at": _iso(s.created_at)}


def page_out(p: LlmWikiPage, *, body: bool = True, open_proposals: int = 0) -> dict[str, Any]:
    out = {"id": str(p.id), "slug": p.slug, "title": p.title, "topic": p.topic, "version": p.version,
           "approved_by": p.approved_by, "updated_at": _iso(p.updated_at), "open_proposals": open_proposals,
           "source_count": len(p.source_chunk_ids or [])}
    if body:
        out.update({"body_md": p.body_md, "history": p.history or [], "source_chunk_ids": p.source_chunk_ids or []})
    return out


def proposal_out(p: LlmWikiProposal, page: Optional[LlmWikiPage] = None) -> dict[str, Any]:
    return {"id": str(p.id), "page_id": str(p.page_id), "page_title": page.title if page else None,
            "origin": p.origin, "reason": p.reason, "body_md": p.body_md,
            "current_body_md": page.body_md if page else None, "source_chunk_ids": p.source_chunk_ids or [],
            "finding_id": str(p.finding_id) if p.finding_id else None, "state": p.state,
            "decided_by": p.decided_by, "decided_at": _iso(p.decided_at), "created_at": _iso(p.created_at)}


# ── 소스 ─────────────────────────────────────────────────────────────────────

class SourceIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    kind: Literal["git", "upload", "path", "confluence"] = "git"
    # git: url·branch·subdir·username / path: root / confluence: space_key·parent_page_id·labels·cql·max_pages·run_as
    config: dict[str, Any] = Field(default_factory=dict)
    include_globs: list[str] = Field(default_factory=lambda: ["**/*.md"])
    exclude_globs: list[str] = Field(default_factory=list)
    credential_ref: Optional[str] = Field(default=None, max_length=120)
    schedule_cron: Optional[str] = Field(default=None, max_length=64)
    enabled: bool = True


def _validate_source(body: SourceIn) -> None:
    from app.services.llm_ops.settings import _valid_cron

    if body.kind == "git":
        try:
            sources.validate_git_url(str(body.config.get("url") or ""))
        except sources.SourceError as e:
            raise HTTPException(status_code=422, detail=str(e)) from e
    if body.kind == "confluence":
        from app.services.llm_wiki import confluence_source

        try:
            confluence_source.build_cql(body.config)
        except sources.SourceError as e:
            raise HTTPException(status_code=422, detail=str(e)) from e
        if (body.credential_ref or "").strip():
            raise HTTPException(status_code=422, detail="Confluence 소스는 연동 설정의 SSO 세션을 씁니다 — 자격 증명 참조를 비우세요.")
    if body.kind == "path" and not str(body.config.get("root") or "").strip():
        raise HTTPException(status_code=422, detail="path 소스에는 root(서버 디렉터리)가 필요합니다.")
    ref = (body.credential_ref or "").strip()
    if ref and not (ref.startswith("credential:") or ref.startswith("env:")):
        raise HTTPException(status_code=422, detail="credential_ref 는 credential:<이름> 또는 env:<변수> 형식입니다.")
    if body.schedule_cron and not _valid_cron(body.schedule_cron.strip()):
        raise HTTPException(status_code=422, detail="schedule_cron 이 올바른 cron 식이 아닙니다.")
    if body.kind == "upload" and body.schedule_cron:
        raise HTTPException(status_code=422, detail="업로드 소스는 주기 동기화를 쓸 수 없습니다.")
    for key in ("token", "password", "api_key", "secret"):
        if key in body.config:
            raise HTTPException(status_code=422, detail="자격 증명은 config 에 넣지 말고 credential_ref 로 참조하세요.")


def _src(db: Session, source_id: UUID) -> LlmWikiSource:
    s = db.get(LlmWikiSource, source_id)
    if s is None:
        raise HTTPException(status_code=404, detail="소스를 찾을 수 없습니다.")
    return s


@router.get("/sources")
def list_sources(db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    rows = db.query(LlmWikiSource).order_by(LlmWikiSource.name).all()
    return {"items": [source_out(s) for s in rows]}


@router.post("/sources", status_code=201)
def create_source(body: SourceIn, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(require_admin)) -> dict[str, Any]:
    _validate_source(body)
    if db.query(LlmWikiSource).filter(LlmWikiSource.name == body.name.strip()).first():
        raise HTTPException(status_code=409, detail="같은 이름의 소스가 있습니다.")
    s = LlmWikiSource(name=body.name.strip(), kind=body.kind, config=body.config,
                      include_globs=[g for g in body.include_globs if g.strip()] or ["**/*.md"],
                      exclude_globs=[g for g in body.exclude_globs if g.strip()],
                      credential_ref=(body.credential_ref or "").strip() or None,
                      schedule_cron=(body.schedule_cron or "").strip() or None, enabled=body.enabled,
                      created_by=user.username)
    db.add(s)
    db.commit()
    audit_logger.record(db, action="llm_wiki.source_create", actor=user, target_type="llm_wiki_source",
                        target_id=str(s.id), details={"name": s.name, "kind": s.kind}, request=request)
    return source_out(s)


class ConfluencePreviewIn(BaseModel):
    config: dict[str, Any] = Field(default_factory=dict)


@router.post("/sources/confluence/preview")
async def confluence_preview(body: ConfluencePreviewIn, db: Session = Depends(get_db),
                             user: User = Depends(require_admin)) -> dict[str, Any]:
    """범위 확인 — 저장 전에 만들어질 CQL 과 첫 쪽 페이지(최대 20건)를 누른 사람의 세션으로 보여 준다."""
    from app.services.llm_wiki import confluence_source

    try:
        cql = confluence_source.build_cql(body.config)
    except sources.SourceError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    logs: list[dict[str, str]] = []
    try:
        svc = await confluence_source._service_for(  # noqa: SLF001
            db, user.username, lambda lv, msg: logs.append({"level": lv, "message": msg}))
    except sources.SourceError as e:
        return {"status": "error", "cql": cql, "detail": str(e), "items": [], "logs": logs}
    res = await svc.list_pages(cql, start=0, limit=20)
    return {"status": res.get("status"), "cql": cql, "detail": res.get("detail"),
            "items": res.get("items") or [], "more": bool(res.get("next")),
            "max_pages": confluence_source.max_pages(body.config), "logs": logs}


@router.put("/sources/{source_id}")
def update_source(source_id: UUID, body: SourceIn, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(require_admin)) -> dict[str, Any]:
    s = _src(db, source_id)
    _validate_source(body)
    if body.kind != s.kind:
        raise HTTPException(status_code=422, detail="소스 종류는 바꿀 수 없습니다. 새 소스를 만드세요.")
    s.name = body.name.strip()
    s.config = body.config
    s.include_globs = [g for g in body.include_globs if g.strip()] or ["**/*.md"]
    s.exclude_globs = [g for g in body.exclude_globs if g.strip()]
    s.credential_ref = (body.credential_ref or "").strip() or None
    s.schedule_cron = (body.schedule_cron or "").strip() or None
    s.enabled = body.enabled
    db.commit()
    audit_logger.record(db, action="llm_wiki.source_update", actor=user, target_type="llm_wiki_source",
                        target_id=str(s.id), details={"name": s.name}, request=request)
    return source_out(s)


@router.delete("/sources/{source_id}", status_code=204)
def delete_source(source_id: UUID, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(require_admin)):
    s = _src(db, source_id)
    name = s.name
    db.delete(s)
    db.commit()
    audit_logger.record(db, action="llm_wiki.source_delete", actor=user, target_type="llm_wiki_source",
                        target_id=str(source_id), details={"name": name}, request=request)


def _ensure_not_busy(db: Session, source_id: UUID) -> None:
    running = (db.query(LlmOpsRun).filter(LlmOpsRun.kind == "wiki_sync", LlmOpsRun.source_id == source_id,
                                          LlmOpsRun.status == "running").first())
    if running is None:
        return
    if running.started_at and datetime.utcnow() - running.started_at > STALE_RUN:
        running.status = "failed"
        running.error = "응답 없이 30분이 지나 실패로 정리했습니다."
        db.commit()
        return
    raise HTTPException(status_code=409, detail="이 소스는 이미 동기화 중입니다.")


@router.post("/sources/{source_id}/sync/stream")
async def sync_stream(source_id: UUID, request: Request, db: Session = Depends(get_db),
                      user: User = Depends(require_admin)):
    """동기화 — 단계·로그를 SSE 로 흘리고 마지막 ``result`` 에 실행 기록. 업로드 소스는 ``/upload/stream``."""
    s = _src(db, source_id)
    if s.kind == "upload":
        raise HTTPException(status_code=422, detail="업로드 소스는 파일을 올려 동기화합니다.")
    _ensure_not_busy(db, source_id)
    run = create_run(db, "wiki_sync", source_id=s.id, trigger="manual", requested_by=user.username,
                     options={"source": s.name})
    audit_logger.record(db, action="llm_wiki.sync", actor=user, target_type="llm_wiki_source",
                        target_id=str(s.id), details={"run_id": str(run.id)}, request=request)
    run_id, sid, is_admin = run.id, s.id, command_trace.is_admin_user(user)

    async def job(sdb: Session, emit: Emit) -> dict[str, Any]:
        r = await execute_sync(sdb, sid, run_id, emit)
        return {"run": run_out(r, is_admin=is_admin)}

    return stream_async_job(job, name="llm-wiki-sync")


@router.post("/sources/{source_id}/upload/stream")
async def upload_stream(source_id: UUID, request: Request, file: UploadFile = File(...),
                        db: Session = Depends(get_db), user: User = Depends(require_admin)):
    """업로드 동기화 — .zip(전체 교체) 또는 .md 하나(추가·갱신)."""
    s = _src(db, source_id)
    if s.kind != "upload":
        raise HTTPException(status_code=422, detail="업로드 소스가 아닙니다.")
    raw = await file.read(MAX_UPLOAD + 1)
    if len(raw) > MAX_UPLOAD:
        raise HTTPException(status_code=413, detail="업로드는 50MiB 까지입니다.")
    _ensure_not_busy(db, source_id)
    name = file.filename or "upload.md"
    run = create_run(db, "wiki_sync", source_id=s.id, trigger="manual", requested_by=user.username,
                     options={"source": s.name, "file": name, "bytes": len(raw)})
    audit_logger.record(db, action="llm_wiki.upload", actor=user, target_type="llm_wiki_source",
                        target_id=str(s.id), details={"run_id": str(run.id), "file": name}, request=request)
    run_id, sid, is_admin = run.id, s.id, command_trace.is_admin_user(user)

    async def job(sdb: Session, emit: Emit) -> dict[str, Any]:
        r = await execute_sync(sdb, sid, run_id, emit, upload=(name, raw))
        return {"run": run_out(r, is_admin=is_admin)}

    return stream_async_job(job, name="llm-wiki-upload")


# ── 문서·청크 ────────────────────────────────────────────────────────────────

@router.get("/documents")
def list_documents(source_id: Optional[UUID] = None, q: Optional[str] = None,
                   limit: int = Query(default=500, ge=1, le=5000), db: Session = Depends(get_db),
                   _: User = Depends(get_current_user)) -> dict[str, Any]:
    query = db.query(LlmWikiDocument)
    if source_id:
        query = query.filter(LlmWikiDocument.source_id == source_id)
    if q:
        query = query.filter(LlmWikiDocument.path.ilike(f"%{q}%") | LlmWikiDocument.title.ilike(f"%{q}%"))
    rows = query.order_by(LlmWikiDocument.path).limit(limit).all()
    return {"items": [{"id": str(d.id), "source_id": str(d.source_id), "path": d.path, "title": d.title,
                       "source_url": d.source_url, "line_count": d.line_count, "chunk_count": d.chunk_count, "updated_at": _iso(d.updated_at)}
                      for d in rows]}


@router.get("/documents/{doc_id}")
def get_document(doc_id: UUID, db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    d = db.get(LlmWikiDocument, doc_id)
    if d is None:
        raise HTTPException(status_code=404, detail="문서를 찾을 수 없습니다.")
    chunks = (db.query(LlmWikiChunk).filter(LlmWikiChunk.document_id == d.id).order_by(LlmWikiChunk.ordinal).all())
    src = db.get(LlmWikiSource, d.source_id)
    return {"id": str(d.id), "source_id": str(d.source_id), "source_name": src.name if src else None,
            "path": d.path, "title": d.title, "source_url": d.source_url, "source_rev": d.source_rev,
            "content": d.content, "headings": d.headings or [],
            "line_count": d.line_count, "updated_at": _iso(d.updated_at),
            "chunks": [{"id": str(c.id), "ordinal": c.ordinal, "heading_path": c.heading_path,
                        "line_from": c.line_from, "line_to": c.line_to, "chars": len(c.text)} for c in chunks]}


@router.get("/chunks")
def get_chunks(ids: str = Query(..., description="쉼표로 구분한 청크 id"), db: Session = Depends(get_db),
               _: User = Depends(get_current_user)) -> dict[str, Any]:
    wanted = []
    for raw in ids.split(",")[:100]:
        try:
            wanted.append(UUID(raw.strip()))
        except ValueError:
            continue
    if not wanted:
        return {"items": []}
    rows = (db.query(LlmWikiChunk, LlmWikiDocument).join(LlmWikiDocument, LlmWikiDocument.id == LlmWikiChunk.document_id)
            .filter(LlmWikiChunk.id.in_(wanted)).all())
    return {"items": [compiler._chunk_hit(c, d, None) for c, d in rows]}


@router.get("/search")
async def search(q: str = Query(..., min_length=1, max_length=500), k: int = Query(default=8, ge=1, le=30),
                 db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    hits = await compiler.search_chunks(db, q, k)
    return {"items": hits, "mode": "vector" if hits and hits[0].get("similarity") is not None else "keyword"}


# ── 위키 페이지 ──────────────────────────────────────────────────────────────

class PageIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    topic: str = Field(default="", max_length=300)
    slug: Optional[str] = Field(default=None, max_length=120)
    body_md: Optional[str] = None


@router.get("/pages")
def list_pages(db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    rows = db.query(LlmWikiPage).order_by(LlmWikiPage.title).all()
    counts: dict[str, int] = {}
    for (pid,) in db.query(LlmWikiProposal.page_id).filter(LlmWikiProposal.state == "open").all():
        counts[str(pid)] = counts.get(str(pid), 0) + 1
    return {"items": [page_out(p, body=False, open_proposals=counts.get(str(p.id), 0)) for p in rows]}


@router.get("/pages/{page_id}")
def get_page(page_id: UUID, db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    p = db.get(LlmWikiPage, page_id)
    if p is None:
        raise HTTPException(status_code=404, detail="페이지를 찾을 수 없습니다.")
    n = db.query(LlmWikiProposal).filter(LlmWikiProposal.page_id == p.id, LlmWikiProposal.state == "open").count()
    return page_out(p, open_proposals=n)


@router.post("/pages", status_code=201)
async def create_page(body: PageIn, request: Request, db: Session = Depends(get_db),
                      user: User = Depends(require_admin)) -> dict[str, Any]:
    slug = compiler.slugify(body.slug or body.title)
    if db.query(LlmWikiPage).filter(LlmWikiPage.slug == slug).first():
        raise HTTPException(status_code=409, detail="같은 slug 의 페이지가 있습니다.")
    p = LlmWikiPage(slug=slug, title=body.title.strip(), topic=(body.topic or body.title).strip(), body_md="",
                    version=0, history=[])
    db.add(p)
    db.commit()
    if body.body_md and body.body_md.strip():
        prop = LlmWikiProposal(page_id=p.id, origin="manual", reason="직접 작성", body_md=body.body_md)
        db.add(prop)
        db.commit()
        await compiler.approve(db, prop, user.username)
    audit_logger.record(db, action="llm_wiki.page_create", actor=user, target_type="llm_wiki_page",
                        target_id=str(p.id), details={"title": p.title}, request=request)
    return page_out(p)


@router.delete("/pages/{page_id}", status_code=204)
def delete_page(page_id: UUID, request: Request, db: Session = Depends(get_db),
                user: User = Depends(require_admin)):
    p = db.get(LlmWikiPage, page_id)
    if p is None:
        raise HTTPException(status_code=404, detail="페이지를 찾을 수 없습니다.")
    title = p.title
    db.delete(p)
    db.commit()
    audit_logger.record(db, action="llm_wiki.page_delete", actor=user, target_type="llm_wiki_page",
                        target_id=str(page_id), details={"title": title}, request=request)


@router.post("/pages/{page_id}/draft/stream")
async def draft_stream(page_id: UUID, request: Request, db: Session = Depends(get_db),
                       user: User = Depends(require_admin)):
    """관련 원문 조각으로 LLM 초안을 만들어 변경 제안으로 남긴다(페이지는 바뀌지 않는다)."""
    p = db.get(LlmWikiPage, page_id)
    if p is None:
        raise HTTPException(status_code=404, detail="페이지를 찾을 수 없습니다.")
    run = create_run(db, "wiki_compile", trigger="manual", requested_by=user.username,
                     options={"page_id": str(p.id), "title": p.title})
    audit_logger.record(db, action="llm_wiki.draft", actor=user, target_type="llm_wiki_page",
                        target_id=str(p.id), details={"run_id": str(run.id)}, request=request)
    run_id, pid, is_admin = run.id, p.id, command_trace.is_admin_user(user)

    async def job(sdb: Session, emit: Emit) -> dict[str, Any]:
        r = sdb.get(LlmOpsRun, run_id)
        rl = RunLog(sdb, r, emit)
        page = sdb.get(LlmWikiPage, pid)
        try:
            prop = await compiler.draft_page(sdb, page, rl, reason="수동 초안 요청")
        except Exception as e:  # noqa: BLE001
            sdb.rollback()
            rl.error(f"초안 실패: {e}")
            rl.finish("failed", error=str(e)[:500])
            return {"run": run_out(r, is_admin=is_admin), "proposal": None}
        rl.finish("succeeded" if prop else "partial", summary={"proposal_id": str(prop.id) if prop else None})
        return {"run": run_out(r, is_admin=is_admin), "proposal": proposal_out(prop, page) if prop else None}

    return stream_async_job(job, name="llm-wiki-draft")


# ── 변경 제안 ────────────────────────────────────────────────────────────────

@router.get("/proposals")
def list_proposals(state: Optional[str] = Query(default="open"), page_id: Optional[UUID] = None,
                   db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    q = db.query(LlmWikiProposal)
    if state and state != "all":
        q = q.filter(LlmWikiProposal.state == state)
    if page_id:
        q = q.filter(LlmWikiProposal.page_id == page_id)
    rows = q.order_by(LlmWikiProposal.created_at.desc()).limit(200).all()
    pages = {p.id: p for p in db.query(LlmWikiPage).filter(LlmWikiPage.id.in_({r.page_id for r in rows})).all()} \
        if rows else {}
    return {"items": [proposal_out(r, pages.get(r.page_id)) for r in rows]}


class DecideIn(BaseModel):
    decision: Literal["approve", "reject"]
    body_md: Optional[str] = None   # 승인하면서 고친 본문


@router.post("/proposals/{proposal_id}/decide")
async def decide_proposal(proposal_id: UUID, body: DecideIn, request: Request, db: Session = Depends(get_db),
                          user: User = Depends(require_admin)) -> dict[str, Any]:
    prop = db.get(LlmWikiProposal, proposal_id)
    if prop is None:
        raise HTTPException(status_code=404, detail="제안을 찾을 수 없습니다.")
    if prop.state != "open":
        raise HTTPException(status_code=409, detail="이미 처리된 제안입니다.")
    if body.decision == "approve":
        page = await compiler.approve(db, prop, user.username, body.body_md)
    else:
        compiler.reject(db, prop, user.username)
        page = db.get(LlmWikiPage, prop.page_id)
    audit_logger.record(db, action=f"llm_wiki.proposal_{body.decision}", actor=user, target_type="llm_wiki_page",
                        target_id=str(prop.page_id), details={"proposal_id": str(prop.id), "edited": body.body_md is not None},
                        request=request)
    return {"proposal": proposal_out(prop, page), "page": page_out(page) if page else None}


# ── 실행 기록 ────────────────────────────────────────────────────────────────

@router.get("/runs")
def list_runs(source_id: Optional[UUID] = None, limit: int = Query(default=20, ge=1, le=200),
              db: Session = Depends(get_db), user: User = Depends(get_current_user)) -> dict[str, Any]:
    q = db.query(LlmOpsRun).filter(LlmOpsRun.kind.in_(("wiki_sync", "wiki_compile")))
    if source_id:
        q = q.filter(LlmOpsRun.source_id == source_id)
    rows = q.order_by(LlmOpsRun.started_at.desc()).limit(limit).all()
    is_admin = command_trace.is_admin_user(user)
    return {"items": [run_out(r, is_admin=is_admin, detail=False) for r in rows]}


@router.get("/runs/{run_id}")
def get_run(run_id: UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)) -> dict[str, Any]:
    r = db.get(LlmOpsRun, run_id)
    if r is None or r.kind not in ("wiki_sync", "wiki_compile"):
        raise HTTPException(status_code=404, detail="실행 기록을 찾을 수 없습니다.")
    return run_out(r, is_admin=command_trace.is_admin_user(user))
