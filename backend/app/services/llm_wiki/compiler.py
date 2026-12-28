"""위키 페이지 — 관련 원문 청크 검색 · LLM 초안 → 변경 제안 · 승인 반영 · 해결 이슈 환류.

LLM 은 위키를 직접 덮어쓰지 않는다. 모든 변경은 ``LlmWikiProposal`` 로 남고 관리자가 승인해야 페이지에 반영된다.
"""
from __future__ import annotations

import re
from datetime import datetime
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models.llm_ops import LlmWikiChunk, LlmWikiDocument, LlmWikiPage, LlmWikiProposal
from app.services.llm_ops.runlog import RunLog, fmt_llm_line, llm_meta
from app.services.llm_wiki.chunker import embedding_text

MAX_HISTORY = 50
SLUG_RE = re.compile(r"[^a-z0-9가-힣-]+")


def slugify(text: str) -> str:
    s = SLUG_RE.sub("-", (text or "").strip().lower()).strip("-")
    return (s or "page")[:100]


async def search_chunks(db: Session, query: str, k: int = 8, *, vector: Optional[list[float]] = None,
                        source_ids: Optional[list] = None) -> list[dict[str, Any]]:
    """원문 청크 검색 — 임베딩이 되면 벡터, 아니면 키워드(ILIKE) 폴백. 절대 raise 하지 않는다."""
    from app.services.llm import llm_service

    try:
        if vector is None:
            vector = await llm_service.embed(query, db=db)
    except Exception:  # noqa: BLE001
        vector = None
    try:
        q = db.query(LlmWikiChunk, LlmWikiDocument).join(LlmWikiDocument, LlmWikiDocument.id == LlmWikiChunk.document_id)
        if source_ids:
            q = q.filter(LlmWikiChunk.source_id.in_(source_ids))
        if vector is not None:
            dist = LlmWikiChunk.embedding.cosine_distance(vector)
            rows = (q.add_columns(dist.label("dist")).filter(LlmWikiChunk.embedding.isnot(None))
                    .order_by(dist).limit(k).all())
            return [_chunk_hit(c, d, 1.0 - float(dist_)) for c, d, dist_ in rows]
        words = [w for w in re.split(r"\s+", query or "") if len(w) >= 2][:5]
        if not words:
            return []
        for w in words:
            q = q.filter((LlmWikiChunk.text.ilike(f"%{w}%")) | (LlmWikiChunk.heading_path.ilike(f"%{w}%")))
        return [_chunk_hit(c, d, None) for c, d in q.limit(k).all()]
    except Exception:  # noqa: BLE001
        db.rollback()
        return []


def _chunk_hit(c: LlmWikiChunk, d: LlmWikiDocument, similarity: Optional[float]) -> dict[str, Any]:
    return {"id": str(c.id), "document_id": str(d.id), "source_id": str(c.source_id), "path": d.path,
            "doc_title": d.title, "heading_path": c.heading_path, "text": c.text, "line_from": c.line_from,
            "line_to": c.line_to, "similarity": round(similarity, 4) if similarity is not None else None}


async def draft_page(db: Session, page: LlmWikiPage, rl: RunLog, *, reason: str = "compile",
                     k: int = 8) -> Optional[LlmWikiProposal]:
    """주제 질의로 청크를 모아 LLM 초안을 만들고 제안으로 남긴다. LLM offline 이면 None."""
    from app.services.llm import llm_service
    from app.services.llm.prompts import wrap_untrusted

    query = page.topic or page.title
    with rl.stage("retrieve", "관련 문서 찾기"):
        hits = await search_chunks(db, query, k)
        rl.info(f"'{query}' 관련 조각 {len(hits):,}개")
        for i, h in enumerate(hits, 1):
            rl.info(f"[{i}] {h['path']}:{h['line_from']}-{h['line_to']} · {h['heading_path'][:120]}")
    if not hits:
        rl.warn("관련 문서 조각이 없어 초안을 만들지 않았습니다. 소스를 먼저 동기화하세요.")
        return None
    excerpts = "\n\n".join(f"[{i}] {h['heading_path']} ({h['path']}:{h['line_from']})\n{h['text'][:2400]}"
                           for i, h in enumerate(hits, 1))
    prompt = (f"주제: {page.title}\n질의: {query}\n\n현재 페이지 본문(비어 있으면 새로 쓴다):\n"
              f"{(page.body_md or '')[:4000]}\n\n" + wrap_untrusted("원문 문서 조각", excerpts))
    with rl.stage("llm", "LLM 초안 작성"):
        result = await llm_service.chat_for_purpose("wiki_compile", prompt, options={"temperature": 0.2}, db=db)
        rl.log("llm", fmt_llm_line("wiki_compile", result))
        rl.run.llm = llm_meta(result)
        if result.status != "ok" or not (result.text or "").strip():
            rl.warn("LLM 응답이 없어 초안을 만들지 못했습니다.")
            return None
    body = _strip_fence(result.text)
    prop = LlmWikiProposal(page_id=page.id, origin="compile", reason=reason[:500], body_md=body,
                           source_chunk_ids=[h["id"] for h in hits])
    db.add(prop)
    db.commit()
    rl.info(f"변경 제안을 만들었습니다 — 관리자 승인 뒤 페이지에 반영됩니다. ({len(body)}자)")
    return prop


def _strip_fence(text: str) -> str:
    t = (text or "").strip()
    m = re.match(r"^```(?:markdown|md)?\s*\n(.*)\n```\s*$", t, re.S)
    return (m.group(1) if m else t).strip()


async def approve(db: Session, prop: LlmWikiProposal, actor: str, body_override: Optional[str] = None) -> LlmWikiPage:
    from app.services.llm import llm_service

    page = db.get(LlmWikiPage, prop.page_id)
    if page is None:
        raise ValueError("페이지가 없습니다.")
    page.body_md = body_override if body_override is not None else prop.body_md
    page.source_chunk_ids = list(dict.fromkeys([*(prop.source_chunk_ids or [])]))[:100]
    page.version = int(page.version or 0) + 1
    page.approved_by = actor
    hist = list(page.history or [])
    hist.insert(0, {"version": page.version, "at": datetime.utcnow().isoformat() + "Z", "by": actor,
                    "reason": prop.reason, "origin": prop.origin, "proposal_id": str(prop.id)})
    page.history = hist[:MAX_HISTORY]
    prop.state = "approved"
    prop.decided_by = actor
    prop.decided_at = datetime.utcnow()
    db.commit()
    try:
        vec = await llm_service.embed(embedding_text(page.title, page.body_md), db=db)
        if vec is not None:
            page.embedding = vec
            db.commit()
    except Exception:  # noqa: BLE001
        db.rollback()
    return page


def reject(db: Session, prop: LlmWikiProposal, actor: str) -> None:
    prop.state = "rejected"
    prop.decided_by = actor
    prop.decided_at = datetime.utcnow()
    db.commit()


async def pages_touched_by(db: Session, changed_doc_ids: set[str], limit: int = 20) -> list[LlmWikiPage]:
    """방금 바뀐 문서의 청크가 상위 검색에 들어오는 페이지 — 동기화 뒤 재작성 후보."""
    if not changed_doc_ids:
        return []
    out = []
    for page in db.query(LlmWikiPage).order_by(LlmWikiPage.updated_at.desc()).limit(limit).all():
        hits = await search_chunks(db, page.topic or page.title, 8)
        if any(h["document_id"] in changed_doc_ids for h in hits):
            out.append(page)
    return out


def feedback_proposal(db: Session, finding, cluster_name: str) -> Optional[LlmWikiProposal]:
    """해결된 이슈의 원인·조치를 관련 페이지(제목·주제 키워드 일치) 끝에 「운영 사례」로 덧붙이는 제안.

    LLM 없이 결정적으로 만든다. 맞는 페이지가 없으면 만들지 않는다.
    """
    words = [w for w in re.split(r"[\s/·,:()]+", finding.title or "") if len(w) >= 3]
    if not words:
        return None
    best, score = None, 0
    for page in db.query(LlmWikiPage).all():
        hay = f"{page.title} {page.topic}".lower()
        s = sum(1 for w in words if w.lower() in hay)
        if s > score:
            best, score = page, s
    if best is None or score == 0:
        return None
    if db.query(LlmWikiProposal).filter(LlmWikiProposal.finding_id == finding.id,
                                        LlmWikiProposal.state == "open").first():
        return None
    steps = "\n".join(f"{i}. {s.get('text', '')}" + (f"\n   ```\n   {s['command']}\n   ```" if s.get("command") else "")
                      for i, s in enumerate(finding.guide_steps or [], 1))
    case = (f"\n\n### 운영 사례 — {finding.title} ({cluster_name}, {datetime.utcnow():%Y-%m-%d})\n\n"
            f"- 현상: {finding.summary or '-'}\n- 원인: {finding.root_cause or '-'}\n- 발생 {finding.occurrences}회\n\n"
            f"{steps}\n")
    prop = LlmWikiProposal(page_id=best.id, origin="finding", finding_id=finding.id,
                           reason=f"해결된 이슈 환류: {finding.title}"[:500],
                           body_md=(best.body_md or f"# {best.title}\n").rstrip() + case,
                           source_chunk_ids=list(best.source_chunk_ids or []))
    db.add(prop)
    db.commit()
    return prop
