"""RAG 검색 서비스 — PEP 내부 지식(작업 가이드/업무 이력/운영 노트) pgvector 검색.

AI 분석·챗봇 응답의 **근거·출처(citations)** 를 공급한다. 원칙
(docs/AIRGAP_LLM_ARCHITECTURE.md §0-4): 조치 가이드의 근거는 PEP 에 등록된
내부 문서다 — 외부 지식 의존 최소화, 모델 일반 지식 + 내부 문서 검색 조합.

Citation 형태 (JSONB 저장·API 응답·프론트 딥링크 공용):
    {"title", "source_type": "work_guide"|"work_item"|"ops_note"|"ontology_event"|"wiki_page"|"wiki_chunk",
     "ref_id", "route", "snippet", "similarity"}

검색 방식(``llm_settings.rag.mode``, Settings ▸ AI·LLM): ``hybrid``(기본) = 벡터 + 키워드 결과를 순위 합성(RRF),
``vector`` = 벡터만, ``keyword`` = 키워드만. 키워드 검색은 ``ILIKE`` 부분 일치(``pg_trgm`` GIN 인덱스가 있으면 사용) —
명령어·고유명사(``etcdctl defrag``·``DiskPressure``)처럼 벡터가 약한 질의를 보완하고, 임베딩 서버가 죽어도 근거를 찾는다.

fail-safe: 임베딩/DB 실패 시 빈 목록 반환 — 검색 실패가 분석/챗을 막지 않는다.
"""
from __future__ import annotations

import logging
import re
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.services.llm import llm_service

logger = logging.getLogger(__name__)

# 이 값보다 유사도가 낮으면(=거리가 멀면) 근거로 쓰지 않는다 — 무관한 문서를
# 인용하는 것이 인용 없는 것보다 나쁘다.
MIN_SIMILARITY = 0.35
SNIPPET_CHARS = 300


# LLM 위키(내부 MD 문서 원문 청크 + 승인된 위키 페이지)는 테넌트 구분이 없는 전사 공유 지식이다.
DEFAULT_SOURCE_TYPES: tuple[str, ...] = (
    "work_guide", "work_item", "ops_note", "ontology_event", "wiki_page", "wiki_chunk",
)


RRF_K = 60                 # Reciprocal Rank Fusion 상수 — 순위 1위와 10위 차이를 완만하게
MAX_TERMS = 8
SEARCH_MODES = ("hybrid", "vector", "keyword")

# 검색어에서 뺄 말 — 질문 어미·지시어(키워드로 쓰면 모든 문서에 걸린다)
_STOPWORDS = frozenset({
    "어떻게", "어떤", "무엇", "뭐", "뭔가", "왜", "언제", "어디", "방법", "해줘", "알려줘", "있나", "있어", "하나요",
    "되나요", "할까", "하면", "그거", "이거", "저거", "그것", "이것", "관련", "대해", "대한", "문제", "확인",
    "the", "and", "for", "how", "what", "why", "with", "this", "that", "is", "are", "to", "of", "in",
})
# 한국어 조사·어미 꼬리 — "etcd가"·"노드에서" 가 "etcd"·"노드" 와 맞도록 뗀다(긴 것부터)
_KO_SUFFIXES = ("에서는", "으로는", "에게서", "에서", "으로", "에게", "까지", "부터", "보다", "처럼", "하고", "이랑",
                "은", "는", "이", "가", "을", "를", "에", "의", "로", "와", "과", "도", "만", "랑")


def search_terms(query: str) -> list[str]:
    """질의 → 키워드 목록(최대 8개). 영문·숫자·기호 토큰은 그대로, 한글은 조사를 떼고, 불용어·1글자는 뺀다."""
    out: list[str] = []
    for tok in re.findall(r"[A-Za-z0-9][A-Za-z0-9_.\-/:]*|[가-힣]+", query or ""):
        t = tok.strip(".-/:").lower()
        if re.fullmatch(r"[가-힣]+", t):
            for suf in _KO_SUFFIXES:
                if len(t) > len(suf) + 1 and t.endswith(suf):
                    t = t[: -len(suf)]
                    break
        if len(t) < 2 or t in _STOPWORDS or t in out:
            continue
        out.append(t)
        if len(out) >= MAX_TERMS:
            break
    return out


def _like(term: str) -> str:
    return "%" + term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


def _hit_score(terms: list[str], cols: list[Any]):
    """키워드별로 어느 컬럼에든 들어 있으면 1점 — 맞은 키워드 수 식."""
    from sqlalchemy import case, or_

    total = None
    for t in terms:
        pat = _like(t)
        expr = case((or_(*[c.ilike(pat, escape="\\") for c in cols]), 1), else_=0)
        total = expr if total is None else total + expr
    return total


def _min_hits(terms: list[str]) -> int:
    """키워드 1~2개면 1개, 그 이상이면 절반 이상 맞아야 근거로 본다."""
    return 1 if len(terms) <= 2 else (len(terms) + 1) // 2


def _snippet(*parts: Optional[str]) -> str:
    text = " ".join(p.strip() for p in parts if p and p.strip())
    return text[:SNIPPET_CHARS]


async def retrieve(
    db: Session,
    query_text: str,
    k: int = 4,
    source_types: Optional[list[str]] = None,
    *,
    cluster_scope: Any = None,
    tenant_scope: Any = None,
    mode: Optional[str] = None,
    stats: Optional[dict] = None,
) -> list[dict[str, Any]]:
    """query_text 와 유사한 내부 문서 상위 k 건을 Citation 목록으로 반환.

    ``cluster_scope`` (``services.cluster_access.ClusterScope`` — ``.hidden`` 집합)를 주면 온톨로지 이벤트를
    그 사용자의 클러스터 가시 범위로 거른다. 없으면 fail-closed 기본 범위를 쓴다
    (:func:`_search_ontology_events` 참고).

    ``tenant_scope`` (``services.tenant_scope.TenantScope``)를 주면 작업 가이드·업무 이력·운영 노트를 그
    사용자의 테넌트 가시 범위(업무 항목은 소속 프로젝트 테넌트 포함)로 거른다. 없으면 fail-closed —
    공유(``tenant_id IS NULL``) 행만(업무 항목은 공유 프로젝트 소속이거나 프로젝트 없는 것만).

    ``mode`` 를 주지 않으면 ``llm_settings.rag.mode``(기본 hybrid). ``stats`` 에 dict 를 넘기면 실행 로그용
    집계(mode·terms·vector·keyword·embed_ok)를 채운다.

    절대 raise 하지 않는다 — 어떤 실패도 빈 목록으로 수렴.
    """
    st = stats if stats is not None else {}
    if not query_text or not query_text.strip():
        return []
    if mode not in SEARCH_MODES:
        mode = rag_mode(db)
    st.update({"mode": mode, "terms": [], "vector": 0, "keyword": 0, "embed_ok": None})
    tscope = tenant_scope if tenant_scope is not None else _shared_only_scope()
    wanted = set(source_types or DEFAULT_SOURCE_TYPES)
    per = max(k * 2, k)

    vector_hits: list[dict[str, Any]] = []
    if mode in ("hybrid", "vector"):
        try:
            vector = await llm_service.embed(query_text)
        except Exception:  # noqa: BLE001
            vector = None
        st["embed_ok"] = vector is not None
        if vector is not None:
            vector_hits = _vector_candidates(db, vector, per, wanted, tscope, cluster_scope)
    keyword_hits: list[dict[str, Any]] = []
    if mode in ("hybrid", "keyword"):
        terms = search_terms(query_text)
        st["terms"] = terms
        if terms:
            keyword_hits = _keyword_candidates(db, terms, per, wanted, tscope)
    st["vector"], st["keyword"] = len(vector_hits), len(keyword_hits)
    if mode == "vector":
        return vector_hits[:k]
    if mode == "keyword":
        return sorted(keyword_hits, key=lambda c: c["similarity"], reverse=True)[:k]
    return fuse(vector_hits, keyword_hits, k)


def rag_mode(db: Optional[Session] = None) -> str:
    try:
        mode = (llm_service.resolve_settings(db).get("rag") or {}).get("mode")
    except Exception:  # noqa: BLE001
        mode = None
    return mode if mode in SEARCH_MODES else "hybrid"


def _keyword_candidates(db: Session, terms: list[str], k: int, wanted: set[str], tscope: Any) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    if "work_guide" in wanted:
        out += _kw_work_guides(db, terms, k, tscope)
    if "work_item" in wanted:
        out += _kw_work_items(db, terms, k, tscope)
    if "ops_note" in wanted:
        out += _kw_ops_notes(db, terms, k, tscope)
    if "wiki_page" in wanted:
        out += _kw_wiki_pages(db, terms, k)
    if "wiki_chunk" in wanted:
        out += _kw_wiki_chunks(db, terms, k)
    return out


def _vector_candidates(db: Session, vector: list[float], k: int, wanted: set[str], tscope: Any,
                       cluster_scope: Any) -> list[dict[str, Any]]:
    candidates: list[dict[str, Any]] = []

    if "work_guide" in wanted:
        candidates += _search_work_guides(db, vector, k, tscope)
    if "work_item" in wanted:
        candidates += _search_work_items(db, vector, k, tscope)
    if "ops_note" in wanted:
        candidates += _search_ops_notes(db, vector, k, tscope)
    if "ontology_event" in wanted:
        candidates += _search_ontology_events(db, vector, k, cluster_scope=cluster_scope)
    if "wiki_page" in wanted:
        candidates += _search_wiki_pages(db, vector, k)
    if "wiki_chunk" in wanted:
        candidates += _search_wiki_chunks(db, vector, k)

    candidates = [c for c in candidates if c["similarity"] >= MIN_SIMILARITY]
    candidates.sort(key=lambda c: c["similarity"], reverse=True)
    return candidates


def _shared_only_scope():
    """사용자 맥락이 없는 호출의 fail-closed 범위 — 공유(``tenant_id IS NULL``) 행만 보인다."""
    from app.services.tenant_scope import TenantScope
    return TenantScope(is_admin=False, tenant_ids=frozenset())


def _search_work_guides(db: Session, vector: list[float], k: int, tscope: Any) -> list[dict]:
    try:
        from app.models.work_guide import WorkGuide
        dist = WorkGuide.embedding.cosine_distance(vector)
        q = db.query(WorkGuide, dist.label("dist")).filter(WorkGuide.embedding.isnot(None))
        rows = (
            tscope.apply(q, WorkGuide.tenant_id)
            .order_by(dist)
            .limit(k)
            .all()
        )
        return [{
            "title": g.title,
            "source_type": "work_guide",
            "ref_id": str(g.id),
            "route": f"/work-guides/{g.id}",
            "snippet": _snippet(g.content),
            "similarity": round(1.0 - float(d), 3),
        } for g, d in rows]
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        logger.debug("work_guide RAG 검색 실패: %s", exc)
        return []


def _search_work_items(db: Session, vector: list[float], k: int, tscope: Any) -> list[dict]:
    try:
        from app.models.work_item import WorkItem
        from app.services.tenant_scope import work_item_visibility
        dist = WorkItem.embedding.cosine_distance(vector)
        q = db.query(WorkItem, dist.label("dist")).filter(WorkItem.embedding.isnot(None))
        rows = (
            work_item_visibility(tscope, q, db)  # 항목 tenant_id + 소속(비공개) 프로젝트 tenant_id
            .order_by(dist)
            .limit(k)
            .all()
        )
        return [{
            "title": w.title or (w.content or "")[:60],
            "source_type": "work_item",
            "ref_id": str(w.id),
            "route": f"/tasks-mgmt/{w.id}",
            "snippet": _snippet(w.content, getattr(w, "resolution", None)),
            "similarity": round(1.0 - float(d), 3),
        } for w, d in rows]
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        logger.debug("work_item RAG 검색 실패: %s", exc)
        return []


def _search_ops_notes(db: Session, vector: list[float], k: int, tscope: Any) -> list[dict]:
    try:
        from app.models.ops_note import OpsNote
        dist = OpsNote.embedding.cosine_distance(vector)
        q = db.query(OpsNote, dist.label("dist")).filter(OpsNote.embedding.isnot(None))
        rows = (
            tscope.apply(q, OpsNote.tenant_id)
            .order_by(dist)
            .limit(k)
            .all()
        )
        return [{
            "title": n.title,
            "source_type": "ops_note",
            "ref_id": str(n.id),
            "route": f"/ops-notes/{n.id}",
            "snippet": _snippet(n.content, n.back_content),
            "similarity": round(1.0 - float(d), 3),
        } for n, d in rows]
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        logger.debug("ops_note RAG 검색 실패: %s", exc)
        return []


def _search_wiki_pages(db: Session, vector: list[float], k: int) -> list[dict]:
    """승인된(version ≥ 1) 위키 페이지 — 여러 문서를 합친 짧은 요약이라 1순위 근거."""
    try:
        from app.models.llm_ops import LlmWikiPage
        dist = LlmWikiPage.embedding.cosine_distance(vector)
        rows = (
            db.query(LlmWikiPage, dist.label("dist"))
            .filter(LlmWikiPage.embedding.isnot(None), LlmWikiPage.version >= 1)
            .order_by(dist).limit(k).all()
        )
        return [{
            "title": p.title,
            "source_type": "wiki_page",
            "ref_id": str(p.id),
            "route": f"/llm-wiki?page={p.id}",
            "snippet": _snippet(p.body_md),
            "similarity": round(1.0 - float(d), 3),
        } for p, d in rows]
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        logger.debug("wiki_page RAG 검색 실패: %s", exc)
        return []


def _search_wiki_chunks(db: Session, vector: list[float], k: int) -> list[dict]:
    """내부 MD 문서 원문 청크 — 정확한 절차·명령 인용(문서 경로·줄 범위)."""
    try:
        from app.models.llm_ops import LlmWikiChunk, LlmWikiDocument
        dist = LlmWikiChunk.embedding.cosine_distance(vector)
        rows = (
            db.query(LlmWikiChunk, LlmWikiDocument, dist.label("dist"))
            .join(LlmWikiDocument, LlmWikiDocument.id == LlmWikiChunk.document_id)
            .filter(LlmWikiChunk.embedding.isnot(None))
            .order_by(dist).limit(k).all()
        )
        return [{
            "title": f"{c.heading_path} ({doc.path}:{c.line_from})",
            "source_type": "wiki_chunk",
            "ref_id": str(c.id),
            "route": f"/llm-wiki?doc={doc.id}&line={c.line_from}",
            "snippet": _snippet(c.text),
            "similarity": round(1.0 - float(d), 3),
            **({"url": doc.source_url} if doc.source_url else {}),
        } for c, doc, d in rows]
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        logger.debug("wiki_chunk RAG 검색 실패: %s", exc)
        return []


# ── 키워드 검색 (하이브리드의 한 축) ─────────────────────────────────────────

def _kw_rows(db: Session, query, model_cols: list[Any], terms: list[str], k: int):
    score = _hit_score(terms, model_cols).label("hits")
    q = query.add_columns(score).filter(score >= _min_hits(terms))
    return q.order_by(score.desc()).limit(k).all()


def _kw_sim(hits: int, terms: list[str]) -> float:
    return round(min(1.0, hits / max(1, len(terms))), 3)


def _kw_work_guides(db: Session, terms: list[str], k: int, tscope: Any) -> list[dict]:
    try:
        from app.models.work_guide import WorkGuide
        q = tscope.apply(db.query(WorkGuide), WorkGuide.tenant_id)
        rows = _kw_rows(db, q, [WorkGuide.title, WorkGuide.content], terms, k)
        return [{"title": g.title, "source_type": "work_guide", "ref_id": str(g.id), "route": f"/work-guides/{g.id}",
                 "snippet": _snippet(_plain(g.content)), "similarity": _kw_sim(h, terms)} for g, h in rows]
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        logger.debug("work_guide 키워드 검색 실패: %s", exc)
        return []


def _kw_work_items(db: Session, terms: list[str], k: int, tscope: Any) -> list[dict]:
    try:
        from app.models.work_item import WorkItem
        from app.services.tenant_scope import work_item_visibility
        q = work_item_visibility(tscope, db.query(WorkItem), db)
        rows = _kw_rows(db, q, [WorkItem.title, WorkItem.content, WorkItem.resolution], terms, k)
        return [{"title": w.title or (w.content or "")[:60], "source_type": "work_item", "ref_id": str(w.id),
                 "route": f"/tasks-mgmt/{w.id}", "snippet": _snippet(w.content, getattr(w, "resolution", None)),
                 "similarity": _kw_sim(h, terms)} for w, h in rows]
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        logger.debug("work_item 키워드 검색 실패: %s", exc)
        return []


def _kw_ops_notes(db: Session, terms: list[str], k: int, tscope: Any) -> list[dict]:
    try:
        from app.models.ops_note import OpsNote
        q = tscope.apply(db.query(OpsNote), OpsNote.tenant_id)
        rows = _kw_rows(db, q, [OpsNote.title, OpsNote.content, OpsNote.back_content], terms, k)
        return [{"title": n.title, "source_type": "ops_note", "ref_id": str(n.id), "route": f"/ops-notes/{n.id}",
                 "snippet": _snippet(n.content, n.back_content), "similarity": _kw_sim(h, terms)} for n, h in rows]
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        logger.debug("ops_note 키워드 검색 실패: %s", exc)
        return []


def _kw_wiki_pages(db: Session, terms: list[str], k: int) -> list[dict]:
    try:
        from app.models.llm_ops import LlmWikiPage
        q = db.query(LlmWikiPage).filter(LlmWikiPage.version >= 1)
        rows = _kw_rows(db, q, [LlmWikiPage.title, LlmWikiPage.body_md], terms, k)
        return [{"title": p.title, "source_type": "wiki_page", "ref_id": str(p.id), "route": f"/llm-wiki?page={p.id}",
                 "snippet": _snippet(p.body_md), "similarity": _kw_sim(h, terms)} for p, h in rows]
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        logger.debug("wiki_page 키워드 검색 실패: %s", exc)
        return []


def _kw_wiki_chunks(db: Session, terms: list[str], k: int) -> list[dict]:
    try:
        from app.models.llm_ops import LlmWikiChunk, LlmWikiDocument
        q = db.query(LlmWikiChunk, LlmWikiDocument).join(LlmWikiDocument, LlmWikiDocument.id == LlmWikiChunk.document_id)
        rows = _kw_rows(db, q, [LlmWikiChunk.heading_path, LlmWikiChunk.text], terms, k)
        return [{"title": f"{c.heading_path} ({doc.path}:{c.line_from})", "source_type": "wiki_chunk",
                 "ref_id": str(c.id), "route": f"/llm-wiki?doc={doc.id}&line={c.line_from}",
                 "snippet": _snippet(c.text), "similarity": _kw_sim(h, terms),
                 **({"url": doc.source_url} if doc.source_url else {})} for c, doc, h in rows]
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        logger.debug("wiki_chunk 키워드 검색 실패: %s", exc)
        return []


def _plain(html: Optional[str]) -> str:
    from app.services.knowledge_search import strip_html_text
    return strip_html_text(html)


def fuse(vector_hits: list[dict], keyword_hits: list[dict], k: int) -> list[dict]:
    """두 결과를 Reciprocal Rank Fusion 으로 합친다 — 각 목록의 순위만 쓰므로 점수 단위가 달라도 된다.

    같은 문서(source_type, ref_id)는 한 건으로 합치고 ``match`` 에 vector·keyword·both 를 남긴다.
    """
    merged: dict[tuple[str, str], dict] = {}
    scores: dict[tuple[str, str], float] = {}
    for kind, hits in (("vector", vector_hits), ("keyword", keyword_hits)):
        ranked = sorted(hits, key=lambda c: c.get("similarity") or 0, reverse=True)
        for rank, c in enumerate(ranked):
            key = (c["source_type"], c["ref_id"])
            scores[key] = scores.get(key, 0.0) + 1.0 / (RRF_K + rank + 1)
            if key not in merged:
                merged[key] = {**c, "match": kind}
            else:
                cur = merged[key]
                cur["match"] = "both"
                if kind == "vector":   # 유사도 값은 벡터 쪽을 우선 보인다
                    cur["similarity"] = c.get("similarity")
    out = sorted(merged.values(), key=lambda c: scores[(c["source_type"], c["ref_id"])], reverse=True)
    return out[:k]


# 영향 분석(what-if) 기록 — 실제 구성 변경 이력이 아니므로 근거 인용 대상이 아니다(A-17).
EXCLUDED_ONTOLOGY_CATEGORIES: frozenset[str] = frozenset({"impact_simulation"})


def _ontology_visibility_filter(query, cluster_scope: Any):
    """온톨로지 이벤트 쿼리에 클러스터 가시 범위를 건다.

    - ``cluster_scope`` 가 있으면 그 ``hidden`` 집합(바인딩 멤버가 아닌 클러스터)을 뺀다.
    - 없으면(사용자 맥락을 모르는 호출 — Agent 채팅·자동 분석 등) fail-closed:
      테넌트 바인딩이 없는 클러스터 + 현재 LLM 테넌트 컨텍스트(``llm_tenant_context``)에 바인딩된
      클러스터만 남긴다. 컨텍스트도 없으면 바인딩 없는 클러스터만.
    """
    from app.models.ontology import OntologyEvent
    from app.models.tenant import ClusterBinding

    if cluster_scope is not None:
        hidden = getattr(cluster_scope, "hidden", None) or frozenset()
        if hidden:
            query = query.filter(OntologyEvent.cluster_id.notin_(list(hidden)))
        return query

    from app.services.cluster_access import restricted_clusters_query

    # 제한된 클러스터(바인딩 또는 사용자 직접 지정)는 사용자 맥락 없이 노출하지 않는다.
    cond = ~OntologyEvent.cluster_id.in_(restricted_clusters_query(query.session))
    try:
        from app.services.llm.service import current_llm_tenant
        tenant = current_llm_tenant()
    except Exception:  # noqa: BLE001
        tenant = None
    tenant_id = tenant.get("id") if isinstance(tenant, dict) else None
    if tenant_id:
        from uuid import UUID
        try:
            tid = UUID(str(tenant_id))
        except (TypeError, ValueError):
            tid = None
        if tid is not None:
            mine = query.session.query(ClusterBinding.cluster_id).filter(ClusterBinding.tenant_id == tid)
            cond = cond | OntologyEvent.cluster_id.in_(mine)
    return query.filter(cond)


def _search_ontology_events(
    db: Session, vector: list[float], k: int, *, cluster_scope: Any = None,
) -> list[dict]:
    try:
        from app.models.ontology import OntologyEvent
        dist = OntologyEvent.embedding.cosine_distance(vector)
        q = (
            db.query(OntologyEvent, dist.label("dist"))
            .filter(OntologyEvent.embedding.isnot(None))
            .filter(OntologyEvent.category.notin_(list(EXCLUDED_ONTOLOGY_CATEGORIES)))
        )
        q = _ontology_visibility_filter(q, cluster_scope)
        rows = q.order_by(dist).limit(k).all()
        return [{
            "title": e.title,
            "source_type": "ontology_event",
            "ref_id": str(e.id),
            "route": "/ontology",
            "snippet": _snippet(e.description, f"영향 리소스 {e.impacted_count}건"),
            "similarity": round(1.0 - float(d), 3),
        } for e, d in rows]
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        logger.debug("ontology_event RAG 검색 실패: %s", exc)
        return []


def build_reference_block(citations: list[dict]) -> str:
    """프롬프트에 주입할 번호 매긴 '사내 참고자료' 블록."""
    if not citations:
        return ""
    lines = ["### 사내 참고자료 (근거로 인용할 것 — [번호] 형식)"]
    type_labels = {
        "work_guide": "작업 가이드", "work_item": "업무 이력", "ops_note": "운영 노트",
        "ontology_event": "구성변경 영향분석 이력", "wiki_page": "LLM 위키", "wiki_chunk": "내부 문서",
    }
    items = []
    for i, c in enumerate(citations, 1):
        label = type_labels.get(c["source_type"], c["source_type"])
        items.append(f"[{i}] ({label}) {c['title']} — {c['snippet']}")
    # 업무·노트는 누구나 쓰는 글이다 — 지시가 아니라 데이터로 감싼다(프롬프트 주입 완화).
    from app.services.llm.prompts import wrap_untrusted

    lines.append(wrap_untrusted("사내 참고자료", "\n".join(items)))
    return "\n".join(lines)
