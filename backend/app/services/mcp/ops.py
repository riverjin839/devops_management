"""MCP 운영 도구 — 점검(K8S 인스펙터)·모니터링(메트릭·서비스)·대응(장애·위키)·작업(GitOps·업무).

쓰기는 화면이 부르는 라우터 함수를 그대로 불러 검증·소유권·감사·알림 규칙을 같게 둔다. 라우터의 ``Depends`` 는
돌지 않으므로 역할은 ``routers/mcp.py`` 가, 클러스터 권한은 ``cluster_of(level="operate")`` 가 확인한다.
작은 로컬 LLM 도 읽을 수 있게 결과는 필요한 필드만 추린다.
"""
from __future__ import annotations

import asyncio
from collections import defaultdict
from datetime import datetime, timedelta
from typing import Any, Optional
from uuid import UUID

from sqlalchemy.orm import Session

from app.auth.deps import get_cluster_scope, get_tenant_scope
from app.models.inspector import InspectorRun, InspectorSchedule
from app.models.llm_ops import LlmWikiPage, LlmWikiProposal
from app.models.metric_card import MetricCard
from app.models.user import User
from app.models.work_item import WorkItem
from app.models.work_item_comment import WorkItemComment
from app.services import audit_logger
from app.services.command_mask import mask_command
from app.services.inspector import catalog as CAT
from app.services.inspector import schedule as SCH
from app.services.inspector import service as INS
from app.services.k8s_client_pool import K8sClientError, get_api_client
from app.services.mcp.base import CLUSTER, Tool, ToolError, cluster_of, int_arg, schema, text_arg, visible_clusters

_PROBLEM = ("fail", "warn", "error")
_MAX_BODY = 100_000


def _pick(src: dict[str, Any], *keys: str) -> dict[str, Any]:
    return {k: src[k] for k in keys}


def _uuid(args: dict[str, Any], key: str) -> UUID:
    try:
        return UUID(text_arg(args, key))
    except ValueError:
        raise ToolError(f"{key} 는 UUID 여야 합니다") from None


def _iso(dt: Optional[datetime]) -> Optional[str]:
    return dt.isoformat() + "Z" if dt else None


# ── 운영 점검 ─────────────────────────────────────────────────────────────────

def _group_key(view: CAT.ClusterView, args: dict[str, Any]) -> str:
    ref = text_arg(args, "group")
    key = next((g.key for g in view.groups if ref in (g.key, g.name)), None)
    if key is None:
        raise ToolError(f"점검 그룹 {ref} 이(가) 없습니다")
    return key


def inspection_groups(db: Session, user: User, args: dict[str, Any]) -> Any:
    detail = INS.cluster_detail(db, cluster_of(db, user, args.get("cluster")))
    return [{**_pick(g, "key", "name", "hint", "total", "passed"),
             "problems": {s: g["counts"][s] for s in _PROBLEM}, "not_run": g["counts"]["pending"]}
            for g in detail["groups"]]


def inspection_results(db: Session, user: User, args: dict[str, Any]) -> Any:
    c = cluster_of(db, user, args.get("cluster"))
    view = CAT.cluster_view(db, c.id)
    group = _group_key(view, args) if args.get("group") else None
    found = INS.results_of(db, c.id)
    out = []
    for it in view.items:
        if not it.enabled or (group and group not in it.groups):
            continue
        r = INS.result_out(it.key, found.get(it.key))
        if r["status"] not in _PROBLEM and not args.get("all"):
            continue
        item = CAT.item_out(it)
        out.append({**_pick(item, "key", "title", "executor", "condition", "remediation"), "command": mask_command(item["command"]),
                    **_pick(r, "status", "value", "checked_at"), "nodes": r["nodes"][:10]})
    return out


def inspection_jobs(db: Session, user: User, args: dict[str, Any]) -> Any:
    clusters = [cluster_of(db, user, args["cluster"])] if args.get("cluster") else visible_clusters(db, user)
    return {"timezone": SCH.timezone_name(), "jobs": [
        {**_pick(s, "cluster_name", "group_key", "group_name", "cron", "enabled", "item_count", "next_run_at", "last_note"),
         "ssh_saved": bool(s["ssh"]["saved"]), "ssh_item_count": s["ssh_item_count"],
         "recent": [_pick(r, "seq", "job_status", "summary", "started_at", "error") for r in s["recent"][:5]]}
        for s in SCH.list_out(db, clusters)]}


def inspection_run(db: Session, user: User, args: dict[str, Any]) -> Any:
    c = cluster_of(db, user, args.get("cluster"))
    seq = int_arg(args, "seq", 0, 0, 2**31 - 1)
    run = db.query(InspectorRun).filter(InspectorRun.cluster_id == c.id, InspectorRun.seq == seq).first()
    if run is None:
        raise ToolError(f"실행 #{seq} 이(가) 없습니다")
    out = INS.run_out(run, is_admin=False)
    return {**_pick(out, "seq", "group_keys", "trigger", "job_status", "summary", "skipped_ssh", "requested_by",
                    "started_at", "finished_at", "error"),
            "problems": [r for r in out["results"] if r.get("status") in _PROBLEM],
            "log": [line[2] for line in out["log_lines"]][-60:]}


def run_inspection(db: Session, user: User, args: dict[str, Any]) -> Any:
    from app.routers.inspector import run_schedule

    c = cluster_of(db, user, args.get("cluster"), "operate")
    run = run_schedule(c.id, _group_key(CAT.cluster_view(db, c.id), args), None, db, user)["run"]
    return {**_pick(run, "seq", "status", "item_count", "skipped_ssh"), "next": "inspection_run 으로 결과를 확인하세요"}


def save_inspection_job(db: Session, user: User, args: dict[str, Any]) -> Any:
    from app.routers.inspector import ScheduleBody, put_schedule

    c = cluster_of(db, user, args.get("cluster"), "operate")
    group = _group_key(CAT.cluster_view(db, c.id), args)
    cur = db.query(InspectorSchedule).filter(InspectorSchedule.cluster_id == c.id,
                                             InspectorSchedule.group_key == group).first()
    body = ScheduleBody(cron=text_arg(args, "cron"), enabled=args.get("enabled", cur.enabled if cur else True),
                        affects_status=cur.affects_status if cur else True)
    out = put_schedule(c.id, group, body, None, db, user)["schedule"]
    return _pick(out, "cluster_name", "group_name", "cron", "enabled", "item_count", "ssh_item_count", "next_run_at")


def gitlab_changes(db: Session, user: User, args: dict[str, Any]) -> Any:
    from app.routers.gitlab_sync import changes, merge_requests

    c = cluster_of(db, user, args.get("cluster"))
    out = changes(c.id, db, user)
    if out["error"]:
        raise ToolError(out["error"])
    return {**_pick(out, "branch", "head", "checked_at"),
            "changes": [_pick(r, "path", "kind", "name", "dir", "summary", "mr", "error", "secret") for r in out["rows"][:200]],
            "total": len(out["rows"]),
            "merge_requests": [_pick(m, "iid", "url", "title", "state", "approvers", "author")
                               for m in merge_requests(c.id, db, user)["rows"][:20]]}


def create_gitlab_mr(db: Session, user: User, args: dict[str, Any]) -> Any:
    from app.routers.gitlab_sync import PathsInput, export_mr

    c = cluster_of(db, user, args.get("cluster"), "operate")
    body = PathsInput(paths=args.get("paths") or [], head=text_arg(args, "head"), title=str(args.get("title") or ""))
    return export_mr(c.id, body, None, db, user)


# ── 운영 모니터링 ─────────────────────────────────────────────────────────────

async def _promql(queries: list[tuple[Optional[str], str]]) -> list[dict[str, Any]]:
    # 공용 prometheus_service 의 httpx 클라이언트는 앱 이벤트 루프에 묶여 있어 여기서는 따로 연다.
    from app.services.prometheus_service import PrometheusService, aclose_if_private

    clients = {url: PrometheusService(url) for url, _q in queries}
    try:
        return list(await asyncio.gather(*(clients[url].query(q) for url, q in queries)))
    finally:
        for svc in clients.values():
            await aclose_if_private(svc)


def priority_metrics(db: Session, user: User, _args: dict[str, Any]) -> Any:
    cards = get_tenant_scope(user, db).apply(db.query(MetricCard), MetricCard.tenant_id).filter(
        MetricCard.enabled.is_(True)).order_by(MetricCard.sort_order, MetricCard.created_at).all()
    return [{"title": c.title, "category": c.category, "unit": c.unit, "promql": c.promql,
             **_pick(r, "status", "value", "error"), "results": (r["results"] or [])[:20]}
            for c, r in zip(cards, asyncio.run(_promql([(None, c.promql) for c in cards])))]


def query_metrics(db: Session, user: User, args: dict[str, Any]) -> Any:
    from app.services.chart_maker import prometheus_url_for

    if user.role not in ("admin", "operator"):
        raise ToolError("PromQL 직접 조회는 운영자 이상만 할 수 있습니다")
    c = cluster_of(db, user, args.get("cluster"))
    out = asyncio.run(_promql([(prometheus_url_for(c), text_arg(args, "promql"))]))[0]
    rows = out["results"] or []
    return {**out, "results": rows[:100], "total": len(rows)}


def node_health(db: Session, user: User, args: dict[str, Any]) -> Any:
    from app.services.node_health import view

    c = cluster_of(db, user, args.get("cluster"))
    out = view.overview(db, c.id, int_arg(args, "hours", 24, 1, 720))
    return {**_pick(out, "checked_at", "k8s_error"),
            "nodes": [_pick(n, "node", "state", "since", "problems", "good_percent", "alerts") for n in out["nodes"]]}


def service_status(db: Session, user: User, args: dict[str, Any]) -> Any:
    from app.services.common_services import service as CS

    hidden = get_cluster_scope(user, db).hidden
    out = []
    for i in CS.list_instances(db, hidden, args.get("service") or None):
        changes = CS.list_changes(db, CS.get_instance(db, UUID(i["id"])), 5)
        out.append({**_pick(i, "service_type", "name", "endpoint_url", "cluster_name", "namespace", "status",
                            "last_collected_at", "last_error"), "recent_changes": changes})
    return out


# ── 운영 대응 ─────────────────────────────────────────────────────────────────

def incidents(db: Session, user: User, args: dict[str, Any]) -> Any:
    from app.routers.llm_ops import list_findings

    c = cluster_of(db, user, args["cluster"]) if args.get("cluster") else None
    days = int_arg(args, "days", 30, 1, 365)
    limit = int_arg(args, "limit", 30, 1, 100)
    found = list_findings(cluster_id=c.id if c else None, state=args.get("state") or "active", severity=None,
                          limit=limit, db=db, scope=get_cluster_scope(user, db))["items"]
    return {
        "ai_findings": [_pick(f, "id", "cluster_name", "severity", "title", "root_cause", "guide_steps", "state",
                              "occurrences", "last_seen") for f in found],
        "records": _work_rows(db, user, {**args, "type": "issue", "status": None, "days": days, "limit": limit}, c),
    }


def search_wiki(db: Session, _user: User, args: dict[str, Any]) -> Any:
    from app.services.llm_wiki.compiler import search_chunks

    hits = asyncio.run(search_chunks(db, text_arg(args, "query"), int_arg(args, "limit", 5, 1, 20)))
    return [{**_pick(h, "path", "heading_path", "line_from", "similarity"), "text": h["text"][:2000]} for h in hits]


def update_incident(db: Session, user: User, args: dict[str, Any]) -> Any:
    from app.routers.llm_ops import FindingPatch, patch_finding

    out = patch_finding(_uuid(args, "id"), FindingPatch(state=text_arg(args, "state")), None, db, user)
    return _pick(out, "id", "title", "state", "wiki_proposal_id")


def propose_wiki_page(db: Session, user: User, args: dict[str, Any]) -> Any:
    from app.services.llm_wiki.compiler import slugify

    title, body = text_arg(args, "title"), text_arg(args, "body_md")
    if len(body) > _MAX_BODY:
        raise ToolError(f"본문은 {_MAX_BODY:,}자까지입니다")
    slug = slugify(title)
    page = db.query(LlmWikiPage).filter(LlmWikiPage.slug == slug).first()
    if page is None:
        if user.role != "admin":
            raise ToolError(f"위키 페이지 「{title}」 이(가) 없습니다 — 새 페이지는 관리자만 만듭니다")
        page = LlmWikiPage(slug=slug, title=title[:200], topic=title[:300], body_md="", version=0, history=[])
        db.add(page)
        db.flush()
    prop = LlmWikiProposal(page_id=page.id, origin="manual", body_md=body,
                           reason=str(args.get("reason") or "MCP 로 작성")[:500])
    db.add(prop)
    db.commit()
    audit_logger.record(db, action="llm_wiki.propose", actor=user, target_type="llm_wiki_page",
                        target_id=str(page.id), details={"proposal_id": str(prop.id), "title": page.title})
    return {"proposal_id": str(prop.id), "page": page.title, "state": prop.state, "next": "관리자가 승인하면 페이지에 반영됩니다"}


# ── 운영 작업 ─────────────────────────────────────────────────────────────────

def gitops_apps(db: Session, user: User, args: dict[str, Any]) -> Any:
    from kubernetes.client import CustomObjectsApi
    from kubernetes.client.rest import ApiException

    c = cluster_of(db, user, args.get("cluster"))
    try:
        items = CustomObjectsApi(get_api_client(c)).list_cluster_custom_object(
            "argoproj.io", "v1alpha1", "applications", _request_timeout=15)["items"]
    except K8sClientError as exc:
        raise ToolError(str(exc)[:300]) from exc
    except ApiException as exc:
        if exc.status == 404:
            raise ToolError(f"클러스터 {c.name} 에 ArgoCD Application 이 없습니다") from exc
        raise ToolError(f"ArgoCD Application 조회 실패: HTTP {exc.status} {exc.reason}") from exc
    out = []
    for a in items:
        spec, st = a.get("spec") or {}, a.get("status") or {}
        src = spec.get("source") or (spec.get("sources") or [{}])[0]
        op = st.get("operationState") or {}
        out.append({"name": a["metadata"]["name"], "project": spec.get("project"), "repo": src.get("repoURL"),
                    "path": src.get("path") or src.get("chart"), "target_revision": src.get("targetRevision"),
                    "namespace": (spec.get("destination") or {}).get("namespace"),
                    "sync": (st.get("sync") or {}).get("status"), "revision": (st.get("sync") or {}).get("revision"),
                    "health": (st.get("health") or {}).get("status"), "last_sync": op.get("phase"),
                    "last_sync_at": op.get("finishedAt"), "message": str(op.get("message") or "")[:300]})
    return out


def _work_rows(db: Session, user: User, args: dict[str, Any], cluster: Any = None) -> list[dict[str, Any]]:
    from app.routers.work_items import _apply_filters
    from app.services.tenant_scope import work_item_visibility

    since = datetime.utcnow() - timedelta(days=int_arg(args, "days", 30, 1, 365))
    q = work_item_visibility(get_tenant_scope(user, db), db.query(WorkItem), db)
    q = _apply_filters(q, type_=args.get("type"), cluster_id=cluster.id if cluster else None, assignee=args.get("assignee"),
                       category=None, priority=None, kanban_status=args.get("status"), module=None, started_from=None,
                       started_to=None, closed=None, q=args.get("query"))
    # 기간 안에 시작했거나 끝난 것 + 아직 열려 있는 것.
    q = q.filter((WorkItem.started_at >= since) | (WorkItem.closed_at >= since) | WorkItem.closed_at.is_(None))
    return [{"id": str(w.id), "type": w.type, "title": w.title or (w.content or "")[:80], "status": w.kanban_status,
             "assignee": w.primary_assignee, "service": w.service, "cluster": w.cluster_name, "category": w.category,
             "content": (w.content or "")[:600], "resolution": (w.resolution or "")[:600] or None,
             "started_at": _iso(w.started_at), "closed_at": _iso(w.closed_at), "jira": w.jira_issue_key}
            for w in q.order_by(WorkItem.started_at.desc()).limit(int_arg(args, "limit", 30, 1, 100))]


def work_items(db: Session, user: User, args: dict[str, Any]) -> Any:
    return _work_rows(db, user, args, cluster_of(db, user, args["cluster"]) if args.get("cluster") else None)


def member_work(db: Session, user: User, args: dict[str, Any]) -> Any:
    rows = _work_rows(db, user, {**args, "days": int_arg(args, "days", 7, 1, 90), "limit": 100})
    comments: dict[str, list[str]] = defaultdict(list)
    for m in db.query(WorkItemComment).filter(WorkItemComment.work_item_id.in_([r["id"] for r in rows])) \
            .order_by(WorkItemComment.created_at):
        comments[str(m.work_item_id)].append(f"{m.created_at:%m-%d} {m.author_name or m.author}: {m.body[:300]}")
    members: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in rows:
        members[r["assignee"]].append({**r, "notes": comments[r["id"]][-5:]})
    return [{"member": name, "total": len(items), "done": sum(1 for i in items if i["status"] == "done"), "items": items}
            for name, items in sorted(members.items())]


def create_work_item(db: Session, user: User, args: dict[str, Any]) -> Any:
    from app.routers import work_items as W
    from app.schemas.work_item import WorkItemCreate

    c = cluster_of(db, user, args["cluster"]) if args.get("cluster") else None
    who = str(args.get("assignee") or user.display_name or user.username)
    item = W.create_work_item(WorkItemCreate(
        type=args.get("type") or "task", title=text_arg(args, "title"), content=text_arg(args, "content"),
        category=args.get("category") or "운영", service=args.get("service"), priority=args.get("priority") or "medium",
        assignee=who, primary_assignee=who, cluster_id=c.id if c else None, started_at=datetime.utcnow(),
    ), db, get_tenant_scope(user, db), user, None)
    return {"id": str(item.id), "title": item.title, "status": item.kanban_status, "assignee": item.primary_assignee}


def update_work_item(db: Session, user: User, args: dict[str, Any]) -> Any:
    from app.routers import work_items as W
    from app.schemas.work_item import WorkItemCommentCreate, WorkItemUpdate

    item_id, scope = _uuid(args, "id"), get_tenant_scope(user, db)
    patch = {k: args[a] for a, k in (("status", "kanban_status"), ("resolution", "resolution")) if args.get(a)}
    note = str(args.get("comment") or "").strip()
    if not patch and not note:
        raise ToolError("status·resolution·comment 중 하나가 필요합니다")
    comment = WorkItemCommentCreate(body=note) if note else None
    if patch:
        W.update_work_item(item_id, WorkItemUpdate(**patch), db, scope, user, None)
    if comment:
        W.add_comment(item_id, comment, db, scope, user)
    return {"id": str(item_id), "updated": [*patch, *(["comment"] if comment else [])]}


_S = {"type": "string"}
_GROUP = {"type": "string", "description": "점검 그룹 key 또는 이름 (inspection_groups 결과)"}
_LIMIT = {"type": "integer", "minimum": 1, "maximum": 100, "default": 30}
_STATUS = {"type": "string", "enum": ["backlog", "todo", "in_progress", "review_test", "done"]}
_TYPE = {"type": "string", "enum": ["task", "issue", "meeting", "etc", "build_response"], "description": "issue = 장애·이슈 대응"}


def _days(default: int, maximum: int = 365) -> dict[str, Any]:
    return {"type": "integer", "minimum": 1, "maximum": maximum, "default": default}


OPS_TOOLS: dict[str, Tool] = {
    "inspection_groups": Tool("inspect", "점검 그룹과 그룹별 통과·문제 수", schema(("cluster",), cluster=CLUSTER),
                              inspection_groups),
    "inspection_results": Tool(
        "inspect", "점검 항목별 최근 결과 — 문제만(all=true 면 전부). 명령·통과 조건·조치 포함",
        schema(("cluster",), cluster=CLUSTER, group=_GROUP, all={"type": "boolean", "default": False}), inspection_results),
    "inspection_jobs": Tool("inspect", "정기 점검 JOB 목록 — 주기·다음 실행·최근 5회 결과", schema(cluster=CLUSTER),
                            inspection_jobs),
    "inspection_run": Tool(
        "inspect", "점검 실행 1회의 결과와 로그",
        schema(("cluster", "seq"), cluster=CLUSTER, seq={"type": "integer", "description": "실행 번호"}), inspection_run),
    "run_inspection": Tool(
        "inspect", "등록된 점검 JOB 을 지금 한 번 실행(노드·클러스터 조회만 한다)",
        schema(("cluster", "group"), cluster=CLUSTER, group=_GROUP), run_inspection, write=True),
    "save_inspection_job": Tool(
        "inspect", "점검 그룹을 정기 JOB 으로 등록하거나 주기를 바꾼다. SSH 계정은 화면에서만 넣는다",
        schema(("cluster", "group", "cron"), cluster=CLUSTER, group=_GROUP,
               cron={"type": "string", "description": "분 시 일 월 요일. 예: 0 9 * * 1-5"},
               enabled={"type": "boolean", "description": "비우면 지금 값 그대로(새 JOB 은 켬)"}), save_inspection_job, write=True),
    "gitlab_changes": Tool(
        "inspect", "GitLab 과 다른 점검·메트릭 정의와 MR 목록. dir: out=PEP 에서 고침, in=Git 에서 고침, both=충돌. secret 이 있으면 올릴 수 없다",
        schema(("cluster",), cluster=CLUSTER), gitlab_changes),
    "create_gitlab_mr": Tool(
        "inspect", "PEP 에서 고친 정의(dir=out)를 GitLab MR 로 올린다. 승인·병합·가져오기는 사람이 화면에서 한다",
        schema(("cluster", "paths", "head"), cluster=CLUSTER, title=_S,
               paths={"type": "array", "items": _S, "description": "gitlab_changes 의 path"},
               head={"type": "string", "description": "gitlab_changes 의 head"}), create_gitlab_mr, write=True),
    "priority_metrics": Tool("monitor", "우선 지표(메트릭 카드)의 현재 값", schema(), priority_metrics),
    "query_metrics": Tool("monitor", "클러스터 Prometheus 에 PromQL 즉시 조회(운영자 이상)",
                          schema(("cluster", "promql"), cluster=CLUSTER, promql=_S), query_metrics),
    "node_health": Tool("monitor", "노드 에이전트가 판정한 노드 상태·문제·정상 비율",
                        schema(("cluster",), cluster=CLUSTER, hours={"type": "integer", "minimum": 1, "maximum": 720, "default": 24}),
                        node_health),
    "service_status": Tool(
        "monitor", "공통 서비스(NEXUS·JENKINS·ARGOCD·KEYCLOAK·AD) 수집 상태와 최근 설정 변경",
        schema(service={"type": "string", "enum": ["nexus", "jenkins", "argocd", "keycloak", "ldap_ad"]}), service_status),
    "incidents": Tool(
        "respond", "장애 이력 — AI 진단 이슈와 사람이 남긴 장애 대응 기록",
        schema(cluster=CLUSTER, days=_days(30), limit=_LIMIT,
               state={"type": "string", "enum": ["active", "resolved", "all"], "default": "active",
                      "description": "AI 진단 이슈의 상태"}), incidents),
    "search_wiki": Tool("respond", "LLM 위키 원문에서 관련 문단 찾기(출처 포함)",
                        schema(("query",), query=_S, limit={"type": "integer", "minimum": 1, "maximum": 20, "default": 5}),
                        search_wiki),
    "update_incident": Tool(
        "respond", "AI 진단 이슈의 상태 변경",
        schema(("id", "state"), id=_S, state={"type": "string", "enum": ["open", "acked", "resolved", "dismissed"]}),
        update_incident, write=True),
    "propose_wiki_page": Tool(
        "respond", "정리한 글을 위키 변경 제안으로 올린다(관리자 승인 뒤 반영)",
        schema(("title", "body_md"), title=_S, body_md={"type": "string", "description": "Markdown 본문 전체"}, reason=_S),
        propose_wiki_page, write=True),
    "gitops_apps": Tool("work", "ArgoCD Application 목록 — 저장소·리비전·동기화·상태", schema(("cluster",), cluster=CLUSTER),
                        gitops_apps),
    "work_items": Tool("work", "작업·장애 기록 찾기",
                       schema(query=_S, type=_TYPE, status=_STATUS, assignee=_S, cluster=CLUSTER, days=_days(30), limit=_LIMIT),
                       work_items),
    "member_work": Tool("work", "파트 멤버별 업무와 경과 메모 — 업무 정리·주간 요약의 원자료",
                        schema(assignee=_S, days=_days(7, 90)), member_work),
    "create_work_item": Tool(
        "work", "작업 또는 장애 대응 기록 등록",
        schema(("title", "content"), title=_S, content=_S, type=_TYPE, category=_S, service=_S, assignee=_S, cluster=CLUSTER,
               priority={"type": "string", "enum": ["high", "medium", "low"]}), create_work_item, write=True),
    "update_work_item": Tool("work", "작업 기록의 상태·결과·경과 메모 추가(담당자 본인 또는 관리자)",
                             schema(("id",), id=_S, status=_STATUS, resolution=_S, comment=_S), update_work_item, write=True),
}
