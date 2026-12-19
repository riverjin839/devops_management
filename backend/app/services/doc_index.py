"""문서 허브 색인 — 흩어진 문서 종류를 한 목록 모양으로 모은다(`docs/02-design/documents-hub` §4).

본문은 읽지 않는다. 종류마다 원래 목록 API 와 같은 가시 범위를 적용한다:
- 문서·시트·운영 노트·마인드맵: 테넌트 범위(``TenantScope``)
- 아키텍처 문서·운영 리포트: 클러스터 범위(``ClusterScope``)
- 명령어·위키·트렌드: 로그인 사용자 전체(원래 목록 API 와 같다)

행 모양: ``kind, id, title, category, status, author, source, problem, updated_at, open_url``.
``problem`` 이 있는 행이 문제 행이다 — 정상이면 None.
"""
from __future__ import annotations

import html as html_mod
import re
from datetime import datetime
from typing import Callable, Optional
from uuid import UUID

from sqlalchemy import func
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.models.command_entry import CommandEntry
from app.models.lake_service import LakeService
from app.models.llm_ops import LlmOpsReport, LlmWikiChunk, LlmWikiDocument, LlmWikiPage, LlmWikiProposal, LlmWikiSource
from app.models.mindmap import MindMap
from app.models.ops_note import OpsNote
from app.models.service_arch_doc import ServiceArchDoc
from app.models.sheet import SheetDoc
from app.models.trend import TrendItem, TrendSource
from app.models.work_guide import WorkGuide
from app.services.cluster_access import ClusterScope
from app.services.tenant_scope import TenantScope

# 종류별 상한 — 색인은 목록용이라 종류마다 최근 것부터 이만큼만 읽는다.
PER_KIND_LIMIT = 2000

# 트렌드는 외부 기사 모음이라 「전체」에 섞지 않고 종류를 골랐을 때만 보인다.
DEFAULT_KINDS = ("guide", "sheet", "ops_note", "command", "mindmap", "wiki_page", "wiki_doc", "arch_doc", "ops_report")
ALL_KINDS = DEFAULT_KINDS + ("trend",)
# 시트·마인드맵은 전용 편집기, 트렌드는 외부 기사라 열람 화면 없이 원래 화면으로 연다.
READABLE_KINDS = ("guide", "ops_note", "command", "wiki_page", "wiki_doc", "arch_doc", "ops_report")


def _iso(v) -> Optional[str]:
    return v.isoformat() if v else None


def _row(kind: str, id_, title: str, updated_at, origin_url: str, **extra) -> dict:
    # 본문을 읽을 수 있는 종류는 문서 허브 열람 화면으로 열고, 원래 화면은 origin_url 로 남긴다.
    open_url = f"/documents/{kind}/{id_}" if kind in READABLE_KINDS else origin_url
    return {
        "kind": kind, "id": str(id_), "title": title or "(제목 없음)",
        "category": extra.get("category"), "status": extra.get("status"),
        "author": extra.get("author"), "source": extra.get("source"),
        "problem": extra.get("problem"), "updated_at": _iso(updated_at), "open_url": open_url,
        "origin_url": origin_url,
    }


def _like(q: Optional[str]) -> Optional[str]:
    return f"%{q.strip()}%" if q and q.strip() else None


def _guides(db: Session, ts: TenantScope, cs: ClusterScope, like: Optional[str],
            only: Optional[UUID] = None) -> list[dict]:
    query = ts.apply(db.query(
        WorkGuide.id, WorkGuide.title, WorkGuide.category, WorkGuide.status, WorkGuide.author, WorkGuide.source,
        WorkGuide.confluence_page_id, WorkGuide.confluence_sync_status, WorkGuide.confluence_sync_error,
        WorkGuide.updated_at,
    ), WorkGuide.tenant_id)
    if only:
        query = query.filter(WorkGuide.id == only)
    if like:
        query = query.filter(WorkGuide.title.ilike(like) | WorkGuide.tags.ilike(like))
    out = []
    for g in query.order_by(WorkGuide.updated_at.desc()).limit(PER_KIND_LIMIT):
        problem = None
        if g.confluence_sync_status == "modified":
            problem = "재게시 필요"
        elif g.confluence_sync_status == "error":
            problem = f"동기화 오류 — {g.confluence_sync_error}" if g.confluence_sync_error else "동기화 오류"
        source = "confluence" if g.confluence_page_id or g.source == "confluence" else "pep"
        out.append(_row("guide", g.id, g.title, g.updated_at, f"/work-guides/{g.id}", category=g.category,
                        status=g.status, author=g.author, source=source, problem=problem))
    return out


def _sheets(db: Session, ts: TenantScope, cs: ClusterScope, like: Optional[str],
            only: Optional[UUID] = None) -> list[dict]:
    query = ts.apply(db.query(SheetDoc.id, SheetDoc.title, SheetDoc.owner, SheetDoc.source, SheetDoc.updated_at),
                     SheetDoc.tenant_id)
    if only:
        query = query.filter(SheetDoc.id == only)
    if like:
        query = query.filter(SheetDoc.title.ilike(like) | SheetDoc.source_filename.ilike(like))
    return [_row("sheet", d.id, d.title, d.updated_at, f"/sheets/{d.id}", author=d.owner, source=d.source)
            for d in query.order_by(SheetDoc.updated_at.desc()).limit(PER_KIND_LIMIT)]


def _ops_notes(db: Session, ts: TenantScope, cs: ClusterScope, like: Optional[str],
            only: Optional[UUID] = None) -> list[dict]:
    query = ts.apply(db.query(OpsNote.id, OpsNote.title, OpsNote.service, OpsNote.author, OpsNote.updated_at),
                     OpsNote.tenant_id)
    if only:
        query = query.filter(OpsNote.id == str(only))
    if like:
        query = query.filter(OpsNote.title.ilike(like) | OpsNote.content.ilike(like))
    return [_row("ops_note", n.id, n.title, n.updated_at, f"/ops-notes/{n.id}", category=n.service, author=n.author)
            for n in query.order_by(OpsNote.updated_at.desc()).limit(PER_KIND_LIMIT)]


def _commands(db: Session, ts: TenantScope, cs: ClusterScope, like: Optional[str],
            only: Optional[UUID] = None) -> list[dict]:
    query = db.query(CommandEntry.id, CommandEntry.command, CommandEntry.description, CommandEntry.category,
                     CommandEntry.author, CommandEntry.updated_at)
    if only:
        query = query.filter(CommandEntry.id == str(only))
    if like:
        query = query.filter(CommandEntry.command.ilike(like) | CommandEntry.description.ilike(like))
    out = []
    for c in query.order_by(CommandEntry.updated_at.desc()).limit(PER_KIND_LIMIT):
        # 명령어는 제목이 없다 — 설명 첫 줄, 없으면 명령 첫 줄
        text = (c.description or "").strip() or (c.command or "").strip()
        out.append(_row("command", c.id, text.splitlines()[0][:200] if text else "", c.updated_at, f"/commands/{c.id}/edit",
                        category=c.category, author=c.author))
    return out


def _mindmaps(db: Session, ts: TenantScope, cs: ClusterScope, like: Optional[str],
            only: Optional[UUID] = None) -> list[dict]:
    query = ts.apply(db.query(MindMap.id, MindMap.title, MindMap.updated_at), MindMap.tenant_id)
    if only:
        query = query.filter(MindMap.id == only)
    if like:
        query = query.filter(MindMap.title.ilike(like))
    return [_row("mindmap", m.id, m.title, m.updated_at, "/mindmap")
            for m in query.order_by(MindMap.updated_at.desc()).limit(PER_KIND_LIMIT)]


def _wiki_pages(db: Session, ts: TenantScope, cs: ClusterScope, like: Optional[str],
            only: Optional[UUID] = None) -> list[dict]:
    open_counts = dict(db.query(LlmWikiProposal.page_id, func.count(LlmWikiProposal.id))
                       .filter(LlmWikiProposal.state == "open", LlmWikiProposal.page_id.isnot(None))
                       .group_by(LlmWikiProposal.page_id).all())
    query = db.query(LlmWikiPage.id, LlmWikiPage.title, LlmWikiPage.version, LlmWikiPage.approved_by,
                     LlmWikiPage.updated_at)
    if only:
        query = query.filter(LlmWikiPage.id == only)
    if like:
        query = query.filter(LlmWikiPage.title.ilike(like) | LlmWikiPage.slug.ilike(like))
    out = []
    for p in query.order_by(LlmWikiPage.updated_at.desc()).limit(PER_KIND_LIMIT):
        pending = open_counts.get(p.id, 0)
        problem = f"승인 대기 {pending}건" if pending else ("승인본 없음" if p.version == 0 else None)
        out.append(_row("wiki_page", p.id, p.title, p.updated_at, f"/llm-wiki?tab=pages&page={p.id}",
                        status=f"v{p.version}" if p.version else None, author=p.approved_by, problem=problem))
    return out


def _wiki_docs(db: Session, ts: TenantScope, cs: ClusterScope, like: Optional[str],
            only: Optional[UUID] = None) -> list[dict]:
    query = (db.query(LlmWikiDocument.id, LlmWikiDocument.title, LlmWikiDocument.path, LlmWikiDocument.updated_at,
                      LlmWikiSource.name, LlmWikiSource.kind)
             .join(LlmWikiSource, LlmWikiSource.id == LlmWikiDocument.source_id))
    if only:
        query = query.filter(LlmWikiDocument.id == only)
    if like:
        query = query.filter(LlmWikiDocument.title.ilike(like) | LlmWikiDocument.path.ilike(like))
    return [_row("wiki_doc", d.id, d.title or d.path, d.updated_at, f"/llm-wiki?tab=docs&doc={d.id}",
                 category=d.name, source=d.kind)
            for d in query.order_by(LlmWikiDocument.updated_at.desc()).limit(PER_KIND_LIMIT)]


def _arch_docs(db: Session, ts: TenantScope, cs: ClusterScope, like: Optional[str],
            only: Optional[UUID] = None) -> list[dict]:
    query = cs.apply(
        db.query(ServiceArchDoc.id, ServiceArchDoc.lake_service_id, ServiceArchDoc.cluster_id, ServiceArchDoc.namespace,
                 ServiceArchDoc.last_sync_status, ServiceArchDoc.sync_error, ServiceArchDoc.updated_at, LakeService.name)
        .join(LakeService, LakeService.id == ServiceArchDoc.lake_service_id),
        ServiceArchDoc.cluster_id,
    )
    if only:
        query = query.filter(ServiceArchDoc.id == only)
    if like:
        query = query.filter(LakeService.name.ilike(like) | ServiceArchDoc.namespace.ilike(like))
    out = []
    for a in query.order_by(ServiceArchDoc.updated_at.desc()).limit(PER_KIND_LIMIT):
        problem = None
        if a.last_sync_status == "failed":
            problem = f"현행화 실패 — {a.sync_error}" if a.sync_error else "현행화 실패"
        elif a.last_sync_status == "partial":
            problem = "일부만 현행화"
        out.append(_row("arch_doc", a.id, a.name, a.updated_at,
                        f"/service-architecture/{a.cluster_id}?module={a.lake_service_id}",
                        category=a.namespace, status=a.last_sync_status, problem=problem))
    return out


def _ops_reports(db: Session, ts: TenantScope, cs: ClusterScope, like: Optional[str],
            only: Optional[UUID] = None) -> list[dict]:
    # 운영 리포트는 매일 쌓이므로 범위(전체·클러스터)마다 최신 1건만 문서로 본다.
    query = (db.query(LlmOpsReport.id, LlmOpsReport.scope_key, LlmOpsReport.cluster_id, LlmOpsReport.report_date,
                      LlmOpsReport.overall_status, LlmOpsReport.degraded, LlmOpsReport.updated_at, Cluster.name)
             .outerjoin(Cluster, Cluster.id == LlmOpsReport.cluster_id))
    if only:
        query = query.filter(LlmOpsReport.id == only)
    if not cs.unrestricted:
        # 전체 범위 리포트는 모든 클러스터를 요약하므로 제한 없는 사용자만 본다(원래 목록 API 와 같다).
        query = cs.apply(query.filter(LlmOpsReport.cluster_id.isnot(None)), LlmOpsReport.cluster_id)
    seen: set[str] = set()
    out = []
    for r in query.order_by(LlmOpsReport.report_date.desc(), LlmOpsReport.updated_at.desc()).limit(PER_KIND_LIMIT):
        if r.scope_key in seen:
            continue
        seen.add(r.scope_key)
        scope_name = r.name if r.cluster_id else "전체"
        title = f"운영 리포트 · {scope_name} · {r.report_date.isoformat()}"
        if like and like.strip("%").lower() not in title.lower():
            continue
        out.append(_row("ops_report", r.id, title, r.updated_at, f"/manager?tab=ai&report={r.id}",
                        category=scope_name, status=r.overall_status,
                        problem="LLM 없이 집계" if r.degraded else None))
    return out


def _trends(db: Session, ts: TenantScope, cs: ClusterScope, like: Optional[str],
            only: Optional[UUID] = None) -> list[dict]:
    query = (db.query(TrendItem.id, TrendItem.title, TrendItem.url, TrendItem.published_at, TrendItem.summary_status,
                      TrendSource.name)
             .join(TrendSource, TrendSource.id == TrendItem.source_id))
    if only:
        query = query.filter(TrendItem.id == only)
    if like:
        query = query.filter(TrendItem.title.ilike(like))
    return [_row("trend", t.id, t.title, t.published_at, t.url, category=t.name, source="external",
                 problem="요약 실패" if t.summary_status == "failed" else None)
            for t in query.order_by(TrendItem.published_at.desc()).limit(PER_KIND_LIMIT)]


ADAPTERS: dict[str, Callable[..., list[dict]]] = {
    "guide": _guides, "sheet": _sheets, "ops_note": _ops_notes, "command": _commands, "mindmap": _mindmaps,
    "wiki_page": _wiki_pages, "wiki_doc": _wiki_docs, "arch_doc": _arch_docs, "ops_report": _ops_reports,
    "trend": _trends,
}


def collect(db: Session, ts: TenantScope, cs: ClusterScope, *, kinds: tuple[str, ...], q: Optional[str]) -> list[dict]:
    like = _like(q)
    rows: list[dict] = []
    for kind in kinds:
        rows.extend(ADAPTERS[kind](db, ts, cs, like))
    # 문제 먼저, 그 안에서 최근 수정 순
    rows.sort(key=lambda r: r["updated_at"] or "", reverse=True)
    rows.sort(key=lambda r: r["problem"] is None)
    return rows


def summary(db: Session, ts: TenantScope, cs: ClusterScope) -> dict:
    # 종류는 키가 아니라 값으로 둔다 — 프론트가 응답 키를 camelCase 로 바꾸므로 `ops_note` 키가 어긋난다.
    kinds = []
    for kind in ALL_KINDS:
        rows = ADAPTERS[kind](db, ts, cs, None)
        kinds.append({"kind": kind, "total": len(rows), "problems": sum(1 for r in rows if r["problem"])})
    return {"kinds": kinds, "generated_at": datetime.utcnow().isoformat()}


# ── 열람 ─────────────────────────────────────────────────────────────────────
# 본문 형식: html(에디터 본문 — 프론트가 정화해 그린다) | markdown. 가시 범위는 목록 어댑터가 이미 걸렀다.
def _body(db: Session, kind: str, only: UUID) -> tuple[str, str, list[tuple[str, str]]]:
    if kind == "guide":
        g = db.get(WorkGuide, only)
        return "html", g.content or "", [("태그", g.tags or ""), ("Confluence", g.confluence_url or "")]
    if kind == "ops_note":
        n = db.get(OpsNote, str(only))
        body = n.content or ""
        if n.back_content:
            body += f"<hr><h3>답변</h3>{n.back_content}"
        return "html", body, [("서비스", n.service)]
    if kind == "command":
        c = db.get(CommandEntry, str(only))
        md = f"```bash\n{c.command}\n```"
        if c.description:
            md += f"\n\n{c.description}"
        return "markdown", md, [("중요도", c.importance), ("태그", c.tags or "")]
    if kind == "wiki_page":
        p = db.get(LlmWikiPage, only)
        return "markdown", p.body_md or "", [("주제", p.topic), ("버전", f"v{p.version}")]
    if kind == "wiki_doc":
        d = db.get(LlmWikiDocument, only)
        return "markdown", d.content or "", [("경로", d.path), ("원문", d.source_url or "")]
    if kind == "arch_doc":
        a = db.get(ServiceArchDoc, only)
        summary = a.summary_override or (a.llm_content or {}).get("summary") or ""
        return "markdown", summary, [("네임스페이스", a.namespace), ("AI 요약", a.llm_status)]
    r = db.get(LlmOpsReport, only)  # ops_report
    return "markdown", r.markdown or "", [("날짜", r.report_date.isoformat())]


def _parse_id(raw: str) -> Optional[UUID]:
    try:
        return UUID(raw)
    except ValueError:
        return None


def detail(db: Session, ts: TenantScope, cs: ClusterScope, kind: str, raw_id: str) -> Optional[dict]:
    """열람 화면 한 건 — 안 보이거나 없으면 None(라우터가 404)."""
    row = detail_row(db, ts, cs, kind, raw_id) if kind in READABLE_KINDS else None
    if row is None:
        return None
    fmt, body, info = _body(db, kind, UUID(row["id"]))
    return {**row, "body_format": fmt, "body": body,
            "info": [{"label": k, "value": v} for k, v in info if v]}


# 임베딩을 가진 종류 — 문서 자신의 벡터로 이웃을 찾으므로 임베딩 서버(Ollama)가 없어도 된다.
_EMBEDDED = {"guide": WorkGuide, "ops_note": OpsNote, "wiki_page": LlmWikiPage}


def related(db: Session, ts: TenantScope, cs: ClusterScope, kind: str, raw_id: str, limit: int = 8) -> list[dict]:
    """비슷한 문서 — 자신의 임베딩이 있으면 임베딩 종류끼리 거리순, 없으면 제목 낱말 검색. 실패해도 빈 목록."""
    me = detail_row(db, ts, cs, kind, raw_id)
    if me is None:
        return []
    model = _EMBEDDED.get(kind)
    vector = None
    if model is not None:
        try:
            key = me["id"] if model is OpsNote else UUID(me["id"])
            vector = db.query(model.embedding).filter(model.id == key).scalar()
        except DBAPIError:
            db.rollback()
    out: list[dict] = []
    if vector is not None:
        scored: list[tuple[float, dict]] = []
        for other_kind, other in _EMBEDDED.items():
            try:
                dist = other.embedding.cosine_distance(vector).label("d")
                q = db.query(other.id, dist).filter(other.embedding.isnot(None))
                if other is WorkGuide or other is OpsNote:
                    q = ts.apply(q, other.tenant_id)
                hits = q.order_by(dist.asc()).limit(limit + 1).all()
            except DBAPIError:
                db.rollback()
                continue
            for oid, d in hits:
                if other_kind == kind and str(oid) == me["id"]:
                    continue
                row = detail_row(db, ts, cs, other_kind, str(oid))
                if row:
                    scored.append((float(d), {**row, "similarity": round(max(0.0, 1.0 - float(d)), 3)}))
        out = [r for _, r in sorted(scored, key=lambda x: x[0])[:limit]]
    if not out:
        words = [w for w in me["title"].split() if len(w) >= 2][:3]
        seen = {(kind, me["id"])}
        for w in words:
            for r in collect(db, ts, cs, kinds=DEFAULT_KINDS, q=w):
                if (r["kind"], r["id"]) not in seen:
                    seen.add((r["kind"], r["id"]))
                    out.append({**r, "similarity": None})
        out = out[:limit]
    return out


def detail_row(db: Session, ts: TenantScope, cs: ClusterScope, kind: str, raw_id: str) -> Optional[dict]:
    """한 건의 색인 행 — 목록과 같은 가시 범위. 안 보이거나 없으면 None."""
    only = _parse_id(raw_id)
    if kind not in ADAPTERS or only is None:
        return None
    rows = ADAPTERS[kind](db, ts, cs, None, only)
    return rows[0] if rows else None


# ── 어시스턴트 docs_search 인용 ──────────────────────────────────────────────
# RAG 근거(source_type) → 문서 허브 종류. wiki_chunk 는 내부 MD 문서(wiki_doc)의 한 절이다.
RAG_KIND = {"work_guide": "guide", "ops_note": "ops_note", "wiki_page": "wiki_page", "wiki_chunk": "wiki_doc"}
# 임베딩이 없는 종류 — 이름·설명 낱말로 찾는다.
KEYWORD_KINDS = ("arch_doc", "ops_report", "command")
SEARCH_KINDS = tuple(RAG_KIND.values()) + KEYWORD_KINDS


def matches_service(row: dict, service: str) -> bool:
    """서비스 필터 — 문서에 서비스 축이 아직 없어(설계 §7 결정 3) 분류(운영 노트 서비스·리포트 클러스터 등)와 제목에서 찾는다."""
    s = service.strip().lower()
    return any(s in (row.get(k) or "").lower() for k in ("category", "title"))


def _cite(kind: str, doc_id, title: str, snippet: str, heading: Optional[str] = None,
          line_range: Optional[list[int]] = None) -> dict:
    return {"kind": kind, "id": str(doc_id), "title": title, "heading": heading, "line_range": line_range,
            "snippet": snippet}


def cite_rag_hit(db: Session, hit: dict) -> Optional[dict]:
    """RAG 근거 1건 → 열람 화면 ``/documents/{kind}/{id}`` 로 열 수 있는 인용. 옮길 수 없으면 None."""
    kind = RAG_KIND.get(hit.get("source_type"))
    if kind is None:
        return None
    if kind != "wiki_doc":
        return _cite(kind, hit["ref_id"], hit.get("title") or "", hit.get("snippet") or "")
    c = (db.query(LlmWikiChunk.document_id, LlmWikiChunk.heading_path, LlmWikiChunk.line_from, LlmWikiChunk.line_to,
                  LlmWikiDocument.title, LlmWikiDocument.path)
         .join(LlmWikiDocument, LlmWikiDocument.id == LlmWikiChunk.document_id)
         .filter(LlmWikiChunk.id == hit["ref_id"]).first())
    if c is None:
        return None
    return _cite("wiki_doc", c.document_id, c.title or c.path, hit.get("snippet") or "",
                 heading=c.heading_path or None, line_range=[c.line_from, c.line_to])


def _excerpt(body: str, terms: list[str], width: int = 300) -> str:
    low = body.lower()
    at = min((i for i in (low.find(t) for t in terms) if i >= 0), default=0)
    start = max(0, at - width // 3)
    return " ".join(body[start:start + width].split())


def keyword_docs(db: Session, ts: TenantScope, cs: ClusterScope, terms: list[str], limit: int = 3,
                 kinds: tuple[str, ...] = KEYWORD_KINDS) -> list[dict]:
    """임베딩 없는 종류(아키텍처 문서·운영 리포트·명령어)를 낱말로 찾아 인용으로. 실패해도 빈 목록."""
    terms = terms[:4]
    if not terms or not kinds:
        return []
    try:
        hits: dict[tuple[str, str], list] = {}
        for term in terms:
            for row in collect(db, ts, cs, kinds=kinds, q=term):
                hits.setdefault((row["kind"], row["id"]), [row, 0])[1] += 1
        need = 1 if len(terms) <= 2 else 2
        ranked = sorted((v for v in hits.values() if v[1] >= need), key=lambda v: v[1], reverse=True)[:limit]
        out = []
        for row, _ in ranked:
            _, body, _ = _body(db, row["kind"], UUID(row["id"]))
            out.append(_cite(row["kind"], row["id"], row["title"], _excerpt(body, terms)))
        return out
    except DBAPIError:
        db.rollback()
        return []


_HEADING_RE = re.compile(r"^(#{1,6})\s+(.*)$")


def body_lines(fmt: str, body: str) -> list[str]:
    """본문 → 줄 목록. HTML 은 제목을 ``#`` 줄로 살려 평문으로 바꾼다(절 단위로 자를 수 있게)."""
    if fmt == "html":
        body = re.sub(r"<h([1-6])[^>]*>(.*?)</h\1>", lambda m: f"\n{'#' * int(m.group(1))} {m.group(2)}\n", body,
                      flags=re.S | re.I)
        body = re.sub(r"<br\s*/?>|</(p|li|div|tr|pre|blockquote)>|<hr[^>]*>", "\n", body, flags=re.I)
        body = html_mod.unescape(re.sub(r"<[^>]+>", "", body))
        return [ln.rstrip() for ln in body.splitlines() if ln.strip()]
    return body.splitlines()


def section(lines: list[str], heading: str) -> Optional[tuple[int, int]]:
    """제목(인용의 ``a › ## b`` 경로도 됨)이 들어간 절의 1부터 센 줄 범위 — 다음 같은·상위 수준 제목 앞까지."""
    want = re.sub(r"^#+\s*", "", heading.split("›")[-1].strip()).lower()
    if not want:
        return None
    for i, ln in enumerate(lines):
        m = _HEADING_RE.match(ln.strip())
        if m and want in m.group(2).lower():
            level = len(m.group(1))
            end = len(lines)
            for j in range(i + 1, len(lines)):
                n = _HEADING_RE.match(lines[j].strip())
                if n and len(n.group(1)) <= level:
                    end = j
                    break
            return i + 1, end
    return None
