"""문서 허브 색인 — 흩어진 문서 종류를 한 목록 모양으로 모은다(`docs/02-design/documents-hub` §4).

본문은 읽지 않는다. 종류마다 원래 목록 API 와 같은 가시 범위를 적용한다:
- 문서·시트·운영 노트·마인드맵: 테넌트 범위(``TenantScope``)
- 아키텍처 문서·운영 리포트: 클러스터 범위(``ClusterScope``)
- 명령어·위키·트렌드: 로그인 사용자 전체(원래 목록 API 와 같다)

행 모양: ``kind, id, title, category, status, author, source, problem, updated_at, open_url``.
``problem`` 이 있는 행이 문제 행이다 — 정상이면 None.
"""
from __future__ import annotations

from datetime import datetime
from typing import Callable, Optional

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.models.command_entry import CommandEntry
from app.models.lake_service import LakeService
from app.models.llm_ops import LlmOpsReport, LlmWikiDocument, LlmWikiPage, LlmWikiProposal, LlmWikiSource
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


def _iso(v) -> Optional[str]:
    return v.isoformat() if v else None


def _row(kind: str, id_, title: str, updated_at, open_url: str, **extra) -> dict:
    return {
        "kind": kind, "id": str(id_), "title": title or "(제목 없음)",
        "category": extra.get("category"), "status": extra.get("status"),
        "author": extra.get("author"), "source": extra.get("source"),
        "problem": extra.get("problem"), "updated_at": _iso(updated_at), "open_url": open_url,
    }


def _like(q: Optional[str]) -> Optional[str]:
    return f"%{q.strip()}%" if q and q.strip() else None


def _guides(db: Session, ts: TenantScope, cs: ClusterScope, like: Optional[str]) -> list[dict]:
    query = ts.apply(db.query(
        WorkGuide.id, WorkGuide.title, WorkGuide.category, WorkGuide.status, WorkGuide.author, WorkGuide.source,
        WorkGuide.confluence_page_id, WorkGuide.confluence_sync_status, WorkGuide.confluence_sync_error,
        WorkGuide.updated_at,
    ), WorkGuide.tenant_id)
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


def _sheets(db: Session, ts: TenantScope, cs: ClusterScope, like: Optional[str]) -> list[dict]:
    query = ts.apply(db.query(SheetDoc.id, SheetDoc.title, SheetDoc.owner, SheetDoc.source, SheetDoc.updated_at),
                     SheetDoc.tenant_id)
    if like:
        query = query.filter(SheetDoc.title.ilike(like) | SheetDoc.source_filename.ilike(like))
    return [_row("sheet", d.id, d.title, d.updated_at, f"/sheets/{d.id}", author=d.owner, source=d.source)
            for d in query.order_by(SheetDoc.updated_at.desc()).limit(PER_KIND_LIMIT)]


def _ops_notes(db: Session, ts: TenantScope, cs: ClusterScope, like: Optional[str]) -> list[dict]:
    query = ts.apply(db.query(OpsNote.id, OpsNote.title, OpsNote.service, OpsNote.author, OpsNote.updated_at),
                     OpsNote.tenant_id)
    if like:
        query = query.filter(OpsNote.title.ilike(like) | OpsNote.content.ilike(like))
    return [_row("ops_note", n.id, n.title, n.updated_at, f"/ops-notes/{n.id}", category=n.service, author=n.author)
            for n in query.order_by(OpsNote.updated_at.desc()).limit(PER_KIND_LIMIT)]


def _commands(db: Session, ts: TenantScope, cs: ClusterScope, like: Optional[str]) -> list[dict]:
    query = db.query(CommandEntry.id, CommandEntry.command, CommandEntry.description, CommandEntry.category,
                     CommandEntry.author, CommandEntry.updated_at)
    if like:
        query = query.filter(CommandEntry.command.ilike(like) | CommandEntry.description.ilike(like))
    out = []
    for c in query.order_by(CommandEntry.updated_at.desc()).limit(PER_KIND_LIMIT):
        # 명령어는 제목이 없다 — 설명 첫 줄, 없으면 명령 첫 줄
        text = (c.description or "").strip() or (c.command or "").strip()
        out.append(_row("command", c.id, text.splitlines()[0][:200] if text else "", c.updated_at, f"/commands/{c.id}/edit",
                        category=c.category, author=c.author))
    return out


def _mindmaps(db: Session, ts: TenantScope, cs: ClusterScope, like: Optional[str]) -> list[dict]:
    query = ts.apply(db.query(MindMap.id, MindMap.title, MindMap.updated_at), MindMap.tenant_id)
    if like:
        query = query.filter(MindMap.title.ilike(like))
    return [_row("mindmap", m.id, m.title, m.updated_at, "/mindmap")
            for m in query.order_by(MindMap.updated_at.desc()).limit(PER_KIND_LIMIT)]


def _wiki_pages(db: Session, ts: TenantScope, cs: ClusterScope, like: Optional[str]) -> list[dict]:
    open_counts = dict(db.query(LlmWikiProposal.page_id, func.count(LlmWikiProposal.id))
                       .filter(LlmWikiProposal.state == "open", LlmWikiProposal.page_id.isnot(None))
                       .group_by(LlmWikiProposal.page_id).all())
    query = db.query(LlmWikiPage.id, LlmWikiPage.title, LlmWikiPage.version, LlmWikiPage.approved_by,
                     LlmWikiPage.updated_at)
    if like:
        query = query.filter(LlmWikiPage.title.ilike(like) | LlmWikiPage.slug.ilike(like))
    out = []
    for p in query.order_by(LlmWikiPage.updated_at.desc()).limit(PER_KIND_LIMIT):
        pending = open_counts.get(p.id, 0)
        problem = f"승인 대기 {pending}건" if pending else ("승인본 없음" if p.version == 0 else None)
        out.append(_row("wiki_page", p.id, p.title, p.updated_at, f"/llm-wiki?tab=pages&page={p.id}",
                        status=f"v{p.version}" if p.version else None, author=p.approved_by, problem=problem))
    return out


def _wiki_docs(db: Session, ts: TenantScope, cs: ClusterScope, like: Optional[str]) -> list[dict]:
    query = (db.query(LlmWikiDocument.id, LlmWikiDocument.title, LlmWikiDocument.path, LlmWikiDocument.updated_at,
                      LlmWikiSource.name, LlmWikiSource.kind)
             .join(LlmWikiSource, LlmWikiSource.id == LlmWikiDocument.source_id))
    if like:
        query = query.filter(LlmWikiDocument.title.ilike(like) | LlmWikiDocument.path.ilike(like))
    return [_row("wiki_doc", d.id, d.title or d.path, d.updated_at, f"/llm-wiki?tab=docs&doc={d.id}",
                 category=d.name, source=d.kind)
            for d in query.order_by(LlmWikiDocument.updated_at.desc()).limit(PER_KIND_LIMIT)]


def _arch_docs(db: Session, ts: TenantScope, cs: ClusterScope, like: Optional[str]) -> list[dict]:
    query = cs.apply(
        db.query(ServiceArchDoc.id, ServiceArchDoc.lake_service_id, ServiceArchDoc.cluster_id, ServiceArchDoc.namespace,
                 ServiceArchDoc.last_sync_status, ServiceArchDoc.sync_error, ServiceArchDoc.updated_at, LakeService.name)
        .join(LakeService, LakeService.id == ServiceArchDoc.lake_service_id),
        ServiceArchDoc.cluster_id,
    )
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


def _ops_reports(db: Session, ts: TenantScope, cs: ClusterScope, like: Optional[str]) -> list[dict]:
    # 운영 리포트는 매일 쌓이므로 범위(전체·클러스터)마다 최신 1건만 문서로 본다.
    query = (db.query(LlmOpsReport.id, LlmOpsReport.scope_key, LlmOpsReport.cluster_id, LlmOpsReport.report_date,
                      LlmOpsReport.overall_status, LlmOpsReport.degraded, LlmOpsReport.updated_at, Cluster.name)
             .outerjoin(Cluster, Cluster.id == LlmOpsReport.cluster_id))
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


def _trends(db: Session, ts: TenantScope, cs: ClusterScope, like: Optional[str]) -> list[dict]:
    query = (db.query(TrendItem.id, TrendItem.title, TrendItem.url, TrendItem.published_at, TrendItem.summary_status,
                      TrendSource.name)
             .join(TrendSource, TrendSource.id == TrendItem.source_id))
    if like:
        query = query.filter(TrendItem.title.ilike(like))
    return [_row("trend", t.id, t.title, t.published_at, t.url, category=t.name, source="external",
                 problem="요약 실패" if t.summary_status == "failed" else None)
            for t in query.order_by(TrendItem.published_at.desc()).limit(PER_KIND_LIMIT)]


ADAPTERS: dict[str, Callable[[Session, TenantScope, ClusterScope, Optional[str]], list[dict]]] = {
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
