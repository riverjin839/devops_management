"""DEVOPS AI ASSISTANT 도구 실행기 — 전부 읽기 전용.

각 도구는 ``ToolOutcome(status, summary, text, target, command)`` 을 돌려준다:
- ``summary`` 는 조사 과정 시트의 결과 칸(한 줄),
- ``text`` 는 모델에게 주는 관찰 내용(마스킹·길이 제한 후),
- ``command`` 는 실제로 나간 조회(kubectl 상당) — ``command_trace.record`` 로 관리자 로그에 남긴다.

규칙
- K8S 는 get/list/read/logs 만 부른다(create·patch·delete·exec 없음). Secret 은 describe 도 거부하고,
  ConfigMap 은 키 이름만 보인다.
- 클러스터는 사용자에게 read 이상 권한이 있을 때만 — ``cluster_access.has_cluster_access(level="read")``.
- 절대 raise 하지 않는다 — 실패는 ``status="error"`` 와 사유로 돌려준다(대화가 이어지게).
"""
from __future__ import annotations

import json
import logging
import re
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any, Callable, Optional

import anyio
from sqlalchemy import String as SAString
from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.models.user import User
from app.services import command_trace
from app.services.llm.masking import mask_secrets

logger = logging.getLogger(__name__)

MAX_TEXT = 6000          # 관찰 1건이 모델에게 가는 최대 글자
MAX_ROWS = 60            # 목록 행 상한
MAX_LOG_TAIL = 500       # 로그 줄 상한(설계 2000 → 대화 컨텍스트에 맞춰 줄임)
K8S_TIMEOUT = 20


@dataclass
class ToolOutcome:
    status: str                 # ok | error | empty
    summary: str
    text: str = ""
    target: str = ""
    command: str = ""
    docs: list[dict] = field(default_factory=list)   # 문서 인용 {kind,id,title,heading,line_range,snippet} — docs_search


class ToolError(Exception):
    """사용자·모델에게 그대로 보여 줄 실패 사유."""


def _clip(text: str, limit: int = MAX_TEXT) -> str:
    text = mask_secrets(text or "")
    return text if len(text) <= limit else text[:limit] + f"\n…(잘림 — {len(text) - limit}자 생략)"


def _age(ts: Any) -> str:
    if not ts:
        return ""
    try:
        now = datetime.now(ts.tzinfo) if getattr(ts, "tzinfo", None) else datetime.utcnow()
        sec = int((now - ts).total_seconds())
    except Exception:  # noqa: BLE001
        return ""
    if sec < 120:
        return f"{sec}s"
    if sec < 7200:
        return f"{sec // 60}m"
    if sec < 172800:
        return f"{sec // 3600}h"
    return f"{sec // 86400}d"


# ── 대상 클러스터 ─────────────────────────────────────────────────────

class Ctx:
    """한 대화 턴의 실행 문맥 — DB 세션·사용자·기본 범위."""

    def __init__(self, db: Session, user: User, *, cluster_id: Optional[str] = None, namespace: Optional[str] = None):
        self.db = db
        self.user = user
        self.default_cluster_id = cluster_id
        self.default_namespace = namespace or None

    def cluster(self, name_or_id: Optional[str]) -> Cluster:
        from app.services.cluster_access import has_cluster_access

        key = (name_or_id or "").strip() or (self.default_cluster_id or "")
        if not key:
            names = [c.name for c in self.visible_clusters()][:20]
            raise ToolError(f"cluster 인자가 필요합니다. 볼 수 있는 클러스터: {', '.join(names) or '없음'}")
        row: Optional[Cluster] = None
        try:
            row = self.db.query(Cluster).filter(Cluster.id == uuid.UUID(key)).first()
        except ValueError:
            row = self.db.query(Cluster).filter(Cluster.name == key).first()
        if row is None or not has_cluster_access(self.db, self.user, row.id, "read"):
            raise ToolError(f"클러스터 '{key}' 를 찾을 수 없거나 볼 권한이 없습니다")
        return row

    def visible_clusters(self) -> list[Cluster]:
        from app.services.cluster_access import hidden_cluster_ids

        hidden = hidden_cluster_ids(self.db, self.user)
        return [c for c in self.db.query(Cluster).order_by(Cluster.name).all() if c.id not in hidden]

    def visible_cluster_ids(self) -> set:
        return {c.id for c in self.visible_clusters()}

    def ns(self, value: Optional[str]) -> Optional[str]:
        v = (value or "").strip()
        return v or self.default_namespace


# ── K8S (kubernetes SDK, 읽기만) ──────────────────────────────────────

_LIST_KINDS: dict[str, tuple[str, str, str]] = {
    # kind: (API 클래스, 네임스페이스 메서드, 전체 메서드)
    "pods": ("CoreV1Api", "list_namespaced_pod", "list_pod_for_all_namespaces"),
    "services": ("CoreV1Api", "list_namespaced_service", "list_service_for_all_namespaces"),
    "events": ("CoreV1Api", "list_namespaced_event", "list_event_for_all_namespaces"),
    "pvc": ("CoreV1Api", "list_namespaced_persistent_volume_claim", "list_persistent_volume_claim_for_all_namespaces"),
    "nodes": ("CoreV1Api", "", "list_node"),
    "namespaces": ("CoreV1Api", "", "list_namespace"),
    "deployments": ("AppsV1Api", "list_namespaced_deployment", "list_deployment_for_all_namespaces"),
    "statefulsets": ("AppsV1Api", "list_namespaced_stateful_set", "list_stateful_set_for_all_namespaces"),
    "daemonsets": ("AppsV1Api", "list_namespaced_daemon_set", "list_daemon_set_for_all_namespaces"),
    "replicasets": ("AppsV1Api", "list_namespaced_replica_set", "list_replica_set_for_all_namespaces"),
    "jobs": ("BatchV1Api", "list_namespaced_job", "list_job_for_all_namespaces"),
    "cronjobs": ("BatchV1Api", "list_namespaced_cron_job", "list_cron_job_for_all_namespaces"),
    "hpa": ("AutoscalingV2Api", "list_namespaced_horizontal_pod_autoscaler", "list_horizontal_pod_autoscaler_for_all_namespaces"),
    "ingresses": ("NetworkingV1Api", "list_namespaced_ingress", "list_ingress_for_all_namespaces"),
}
_KIND_ALIAS = {
    "pod": "pods", "po": "pods", "svc": "services", "service": "services", "event": "events", "ev": "events",
    "node": "nodes", "no": "nodes", "ns": "namespaces", "namespace": "namespaces",
    "deploy": "deployments", "deployment": "deployments", "sts": "statefulsets", "statefulset": "statefulsets",
    "ds": "daemonsets", "daemonset": "daemonsets", "rs": "replicasets", "replicaset": "replicasets",
    "job": "jobs", "cronjob": "cronjobs", "cj": "cronjobs", "persistentvolumeclaim": "pvc", "pvcs": "pvc",
    "horizontalpodautoscaler": "hpa", "ingress": "ingresses", "ing": "ingresses",
}
_READ_METHODS: dict[str, tuple[str, str]] = {
    "pods": ("CoreV1Api", "read_namespaced_pod"),
    "services": ("CoreV1Api", "read_namespaced_service"),
    "pvc": ("CoreV1Api", "read_namespaced_persistent_volume_claim"),
    "configmaps": ("CoreV1Api", "read_namespaced_config_map"),
    "nodes": ("CoreV1Api", "read_node"),
    "namespaces": ("CoreV1Api", "read_namespace"),
    "deployments": ("AppsV1Api", "read_namespaced_deployment"),
    "statefulsets": ("AppsV1Api", "read_namespaced_stateful_set"),
    "daemonsets": ("AppsV1Api", "read_namespaced_daemon_set"),
    "replicasets": ("AppsV1Api", "read_namespaced_replica_set"),
    "jobs": ("BatchV1Api", "read_namespaced_job"),
    "cronjobs": ("BatchV1Api", "read_namespaced_cron_job"),
    "hpa": ("AutoscalingV2Api", "read_namespaced_horizontal_pod_autoscaler"),
    "ingresses": ("NetworkingV1Api", "read_namespaced_ingress"),
}
_CLUSTER_SCOPED = {"nodes", "namespaces"}


def _kind(raw: Optional[str]) -> str:
    k = (raw or "").strip().lower()
    return _KIND_ALIAS.get(k, k)


def _api(cluster: Cluster, cls_name: str):
    from kubernetes import client as k8s

    from app.services.k8s_client_pool import get_api_client

    return getattr(k8s, cls_name)(get_api_client(cluster))


def _ser(cluster: Cluster, obj: Any) -> Any:
    from app.services.k8s_client_pool import get_api_client

    return get_api_client(cluster).sanitize_for_serialization(obj)


def _pod_row(p: Any) -> str:
    st = p.status
    cs = st.container_statuses or []
    ready = sum(1 for c in cs if c.ready)
    restarts = sum(c.restart_count or 0 for c in cs)
    reason = st.phase or ""
    for c in cs:
        w = c.state.waiting if c.state else None
        t = c.state.terminated if c.state else None
        if w and w.reason:
            reason = w.reason
        elif t and t.reason and not c.ready:
            reason = t.reason
    last = ""
    for c in cs:
        lt = c.last_state.terminated if c.last_state else None
        if lt and lt.reason:
            last = f" last={lt.reason}(exit {lt.exit_code})"
    return (f"{p.metadata.namespace}/{p.metadata.name}  {ready}/{len(cs)}  {reason}  restarts={restarts}{last}"
            f"  node={p.spec.node_name or '-'}  age={_age(p.metadata.creation_timestamp)}")


def _row(kind: str, o: Any) -> str:
    m = o.metadata
    ns = f"{m.namespace}/" if getattr(m, "namespace", None) else ""
    if kind == "pods":
        return _pod_row(o)
    if kind == "nodes":
        conds = {c.type: c.status for c in (o.status.conditions or [])}
        ready = "Ready" if conds.get("Ready") == "True" else "NotReady"
        bad = [t for t, s in conds.items() if t != "Ready" and s == "True"]
        roles = [k.split("/", 1)[1] for k in (m.labels or {}) if k.startswith("node-role.kubernetes.io/")]
        return (f"{m.name}  {ready}{' ' + ','.join(bad) if bad else ''}  roles={','.join(roles) or '-'}"
                f"  unschedulable={bool(o.spec.unschedulable)}  kubelet={o.status.node_info.kubelet_version if o.status.node_info else ''}"
                f"  age={_age(m.creation_timestamp)}")
    if kind == "events":
        obj = o.involved_object
        return (f"{_age(o.last_timestamp or o.event_time or m.creation_timestamp)} ago  {o.type}  {o.reason}"
                f"  {obj.kind}/{obj.name}  x{o.count or 1}  {(o.message or '')[:200]}")
    if kind in ("deployments", "statefulsets", "replicasets"):
        st = o.status
        return (f"{ns}{m.name}  ready={st.ready_replicas or 0}/{o.spec.replicas}  updated={getattr(st, 'updated_replicas', None) or 0}"
                f"  age={_age(m.creation_timestamp)}")
    if kind == "daemonsets":
        st = o.status
        return f"{ns}{m.name}  ready={st.number_ready}/{st.desired_number_scheduled}  age={_age(m.creation_timestamp)}"
    if kind == "services":
        ports = ",".join(f"{p.port}/{p.protocol}" for p in (o.spec.ports or []))
        return f"{ns}{m.name}  {o.spec.type}  {o.spec.cluster_ip}  {ports}"
    if kind == "jobs":
        st = o.status
        return f"{ns}{m.name}  succeeded={st.succeeded or 0} failed={st.failed or 0} active={st.active or 0}  age={_age(m.creation_timestamp)}"
    if kind == "pvc":
        return f"{ns}{m.name}  {o.status.phase}  {o.spec.storage_class_name}  {((o.status.capacity or {}).get('storage') or '')}"
    if kind == "hpa":
        return f"{ns}{m.name}  {o.status.current_replicas}/{o.spec.min_replicas}-{o.spec.max_replicas}"
    return f"{ns}{m.name}  age={_age(m.creation_timestamp)}"


def k8s_list(ctx: Ctx, args: dict) -> ToolOutcome:
    cluster = ctx.cluster(args.get("cluster"))
    kind = _kind(args.get("kind") or "pods")
    if kind not in _LIST_KINDS:
        raise ToolError(f"kind '{kind}' 는 목록 조회 대상이 아닙니다 ({', '.join(_LIST_KINDS)})")
    cls_name, ns_method, all_method = _LIST_KINDS[kind]
    ns = None if kind in _CLUSTER_SCOPED else ctx.ns(args.get("namespace"))
    selector = (args.get("label_selector") or "").strip() or None
    field_sel = (args.get("field_selector") or "").strip() or None
    cmd = f"kubectl get {kind}" + (f" -n {ns}" if ns else (" -A" if kind not in _CLUSTER_SCOPED else "")) \
        + (f" -l {selector}" if selector else "") + (f" --field-selector {field_sel}" if field_sel else "")
    command_trace.record("k8s", cluster.name, cmd)
    api = _api(cluster, cls_name)
    kw: dict[str, Any] = {"_request_timeout": K8S_TIMEOUT}
    if selector:
        kw["label_selector"] = selector
    if field_sel:
        kw["field_selector"] = field_sel
    items = (getattr(api, ns_method)(ns, **kw) if ns else getattr(api, all_method)(**kw)).items
    if kind == "events":
        def _ev_ts(e: Any) -> str:
            ts = e.last_timestamp or e.event_time or e.metadata.creation_timestamp
            return ts.isoformat() if ts else ""

        items = sorted(items, key=_ev_ts, reverse=True)
        if args.get("warnings_only", True):
            items = [e for e in items if e.type != "Normal"] or items
    if kind == "pods":
        def _bad(p: Any) -> int:
            cs = p.status.container_statuses or []
            return 0 if (p.status.phase in ("Running", "Succeeded") and all(c.ready for c in cs)) else 1
        items = sorted(items, key=lambda p: (-_bad(p), -sum(c.restart_count or 0 for c in (p.status.container_statuses or []))))
    rows = [_row(kind, o) for o in items[:MAX_ROWS]]
    extra = f"\n…외 {len(items) - MAX_ROWS}개" if len(items) > MAX_ROWS else ""
    summary = f"{len(items)}개"
    if kind == "pods" and items:
        restarts = [sum(c.restart_count or 0 for c in (p.status.container_statuses or [])) for p in items[:3]]
        summary += f" · 재시작 상위 {'/'.join(map(str, restarts))}"
    return ToolOutcome("ok" if items else "empty", summary, _clip("\n".join(rows) + extra) or "(없음)",
                       f"{cluster.name}{' / ' + ns if ns else ''} {kind}", cmd)


_SECRET_ENV_RE = re.compile(r"PASS|PWD|SECRET|TOKEN|CRED|AUTH|PRIVATE|(^|_)KEY($|_)|API_?KEY|DSN|CONN", re.I)


def _redact_env(node: Any) -> None:
    """파드 스펙(템플릿 포함)의 env 리터럴 중 이름이 비밀처럼 보이는 값은 지운다 — mask_secrets 는
    ``{"name": "DB_PASSWORD", "value": "..."}`` 처럼 이름·값이 나뉜 형태를 못 잡는다."""
    if isinstance(node, dict):
        env = node.get("env")
        if isinstance(env, list):
            for e in env:
                if isinstance(e, dict) and "value" in e and _SECRET_ENV_RE.search(str(e.get("name") or "")):
                    e["value"] = "<가림>"
        for v in node.values():
            _redact_env(v)
    elif isinstance(node, list):
        for v in node:
            _redact_env(v)


def k8s_describe(ctx: Ctx, args: dict) -> ToolOutcome:
    cluster = ctx.cluster(args.get("cluster"))
    kind = _kind(args.get("kind") or "pods")
    name = (args.get("name") or "").strip()
    if kind in ("secret", "secrets"):
        raise ToolError("Secret 은 조회하지 않습니다(값 노출 방지)")
    if kind in ("configmap", "cm"):
        kind = "configmaps"
    if kind not in _READ_METHODS or not name:
        raise ToolError(f"kind·name 이 필요합니다 (kind: {', '.join(_READ_METHODS)})")
    cls_name, method = _READ_METHODS[kind]
    ns = None if kind in _CLUSTER_SCOPED else (ctx.ns(args.get("namespace")) or "default")
    cmd = f"kubectl describe {kind} {name}" + (f" -n {ns}" if ns else "")
    command_trace.record("k8s", cluster.name, cmd)
    api = _api(cluster, cls_name)
    obj = getattr(api, method)(name, ns, _request_timeout=K8S_TIMEOUT) if ns else getattr(api, method)(name, _request_timeout=K8S_TIMEOUT)
    data = _ser(cluster, obj)
    meta = data.get("metadata", {})
    meta.pop("managedFields", None)
    (meta.get("annotations") or {}).pop("kubectl.kubernetes.io/last-applied-configuration", None)
    _redact_env(data.get("spec"))
    if kind == "configmaps":
        data["data"] = {k: f"<{len(v or '')}자>" for k, v in (data.get("data") or {}).items()}
        data.pop("binaryData", None)
    # 관련 이벤트
    events_txt = ""
    try:
        core = _api(cluster, "CoreV1Api")
        fs = f"involvedObject.name={name}"
        evs = (core.list_namespaced_event(ns, field_selector=fs, _request_timeout=K8S_TIMEOUT) if ns
               else core.list_event_for_all_namespaces(field_selector=fs, _request_timeout=K8S_TIMEOUT)).items
        evs = evs[-20:]
        if evs:
            events_txt = "\n\nEvents:\n" + "\n".join(_row("events", e) for e in evs)
    except Exception:  # noqa: BLE001 — 이벤트는 보조
        pass
    summary = kind[:-1] if kind.endswith("s") else kind
    if kind == "pods":
        reasons = []
        for c in (data.get("status", {}).get("containerStatuses") or []):
            lt = ((c.get("lastState") or {}).get("terminated") or {})
            if lt.get("reason"):
                reasons.append(f"{lt['reason']} exit {lt.get('exitCode')}")
        summary = ", ".join(reasons) or (data.get("status", {}).get("phase") or "")
    text = json.dumps(data, ensure_ascii=False, indent=1, default=str)
    return ToolOutcome("ok", summary or "조회", _clip(text + events_txt), f"{cluster.name} {kind}/{name}", cmd)


def k8s_logs(ctx: Ctx, args: dict) -> ToolOutcome:
    cluster = ctx.cluster(args.get("cluster"))
    pod = (args.get("pod") or args.get("name") or "").strip()
    if not pod:
        raise ToolError("pod 인자가 필요합니다")
    ns = ctx.ns(args.get("namespace")) or "default"
    container = (args.get("container") or "").strip() or None
    previous = bool(args.get("previous"))
    tail = max(10, min(int(args.get("tail") or 200), MAX_LOG_TAIL))
    grep = (args.get("grep") or "").strip().lower()
    cmd = (f"kubectl logs {pod} -n {ns}" + (f" -c {container}" if container else "")
           + (" --previous" if previous else "") + f" --tail={tail}")
    command_trace.record("k8s", cluster.name, cmd)
    core = _api(cluster, "CoreV1Api")
    kw: dict[str, Any] = {"tail_lines": tail, "previous": previous, "_request_timeout": K8S_TIMEOUT}
    if container:
        kw["container"] = container
    text = core.read_namespaced_pod_log(pod, ns, **kw) or ""
    lines = text.splitlines()
    if grep:
        lines = [ln for ln in lines if grep in ln.lower()]
    err = sum(1 for ln in lines if any(w in ln.lower() for w in ("error", "fatal", "panic", "oom", "exception")))
    return ToolOutcome("ok" if lines else "empty", f"{len(lines)}줄 · 오류 표현 {err}줄",
                       _clip("\n".join(lines)) or "(로그 없음)",
                       f"{cluster.name} {ns}/{pod}{' previous' if previous else ''}", cmd)


def k8s_top(ctx: Ctx, args: dict) -> ToolOutcome:
    cluster = ctx.cluster(args.get("cluster"))
    kind = "nodes" if _kind(args.get("kind") or "pods") == "nodes" else "pods"
    ns = ctx.ns(args.get("namespace")) if kind == "pods" else None
    cmd = f"kubectl top {kind}" + (f" -n {ns}" if ns else (" -A" if kind == "pods" else ""))
    command_trace.record("k8s", cluster.name, cmd)
    co = _api(cluster, "CustomObjectsApi")
    if kind == "nodes":
        res = co.list_cluster_custom_object("metrics.k8s.io", "v1beta1", "nodes", _request_timeout=K8S_TIMEOUT)
        rows = [f"{i['metadata']['name']}  cpu={i['usage'].get('cpu')}  mem={i['usage'].get('memory')}" for i in res.get("items", [])]
    else:
        res = (co.list_namespaced_custom_object("metrics.k8s.io", "v1beta1", ns, "pods", _request_timeout=K8S_TIMEOUT) if ns
               else co.list_cluster_custom_object("metrics.k8s.io", "v1beta1", "pods", _request_timeout=K8S_TIMEOUT))
        rows = []
        for i in res.get("items", []):
            for c in i.get("containers", []):
                rows.append(f"{i['metadata']['namespace']}/{i['metadata']['name']}/{c['name']}  cpu={c['usage'].get('cpu')}  mem={c['usage'].get('memory')}")
    return ToolOutcome("ok" if rows else "empty", f"{len(rows)}행", _clip("\n".join(rows[:MAX_ROWS * 2])) or "(없음)",
                       f"{cluster.name}{' / ' + ns if ns else ''} top {kind}", cmd)


def k8s_rollout_history(ctx: Ctx, args: dict) -> ToolOutcome:
    cluster = ctx.cluster(args.get("cluster"))
    name = (args.get("deployment") or args.get("name") or "").strip()
    ns = ctx.ns(args.get("namespace")) or "default"
    if not name:
        raise ToolError("deployment 인자가 필요합니다")
    cmd = f"kubectl rollout history deployment/{name} -n {ns}"
    command_trace.record("k8s", cluster.name, cmd)
    apps = _api(cluster, "AppsV1Api")
    rss = apps.list_namespaced_replica_set(ns, _request_timeout=K8S_TIMEOUT).items
    mine = [r for r in rss if any(o.kind == "Deployment" and o.name == name for o in (r.metadata.owner_references or []))]
    mine.sort(key=lambda r: int((r.metadata.annotations or {}).get("deployment.kubernetes.io/revision", "0")))
    rows = []
    for r in mine[-15:]:
        ann = r.metadata.annotations or {}
        images = ",".join(c.image for c in r.spec.template.spec.containers)
        rows.append(f"rev {ann.get('deployment.kubernetes.io/revision', '?')}  {r.metadata.creation_timestamp}  replicas={r.status.replicas or 0}"
                    f"  images={images}  cause={ann.get('kubernetes.io/change-cause', '')}")
    return ToolOutcome("ok" if rows else "empty", f"리비전 {len(rows)}개", _clip("\n".join(rows)) or "(이력 없음)",
                       f"{cluster.name} {ns}/deploy/{name}", cmd)


# ── PEP DB ────────────────────────────────────────────────────────────

def _since(args: dict, default_hours: int = 24) -> datetime:
    try:
        hours = max(1, min(int(args.get("since_hours") or default_hours), 24 * 30))
    except (TypeError, ValueError):
        hours = default_hours
    return datetime.utcnow() - timedelta(hours=hours)


def check_results(ctx: Ctx, args: dict) -> ToolOutcome:
    from app.models.inspector import InspectorResult
    from app.services.inspector.catalog import cluster_view

    c = ctx.cluster(args.get("cluster"))
    titles = {it.key: it.title for it in cluster_view(ctx.db, c.id).items}
    rows = [(r, titles[r.item_key]) for r in ctx.db.query(InspectorResult).filter(InspectorResult.cluster_id == c.id) if r.item_key in titles]
    item = (args.get("item") or "").strip().lower()
    if item:
        rows = [r for r in rows if item in r[1].lower()]
    bad = [(r, t) for r, t in rows if r.status not in ("pass", "na")]
    lines = [f"{r.status}  {t}  {r.checked_at:%m-%d %H:%M}  {(r.value or '')[:200]}" for r, t in bad[:MAX_ROWS]]
    lines.append(f"정상 {len(rows) - len(bad)}개 (생략)")
    return ToolOutcome("ok", f"이상 {len(bad)} / 전체 {len(rows)}", _clip("\n".join(lines)), f"{c.name} 점검 결과", "")


def node_inspector(ctx: Ctx, args: dict) -> ToolOutcome:
    from app.models.node_inspector import NodeInspectRun

    c = ctx.cluster(args.get("cluster"))
    run = (ctx.db.query(NodeInspectRun).filter(NodeInspectRun.cluster_id == c.id)
           .order_by(NodeInspectRun.started_at.desc()).first())
    if run is None:
        return ToolOutcome("empty", "실행 이력 없음", "(노드 인스펙터 실행 이력 없음)", f"{c.name} 노드 인스펙터", "")
    node = (args.get("node") or "").strip()
    findings = [f for f in (run.findings or []) if f.get("status") not in ("pass", "skip")]
    if node:
        findings = [f for f in findings if node in (f.get("nodes") or [])]
    lines = [f"실행 #{run.seq} {run.started_at:%m-%d %H:%M} 상태={run.status} 요약={json.dumps(run.summary, ensure_ascii=False)}"]
    lines += [f"{f.get('status')}  {f.get('check_id')}  nodes={','.join((f.get('nodes') or [])[:10])}  {(f.get('message') or '')[:200]}"
              for f in findings[:MAX_ROWS]]
    return ToolOutcome("ok", f"경고·실패 {len(findings)}건", _clip("\n".join(lines)), f"{c.name} 노드 인스펙터 #{run.seq}", "")


def changes(ctx: Ctx, args: dict) -> ToolOutcome:
    from app.models.service_config import ServiceConfigChange

    c = ctx.cluster(args.get("cluster"))
    since = _since(args, 72)
    rows = (ctx.db.query(ServiceConfigChange).filter(ServiceConfigChange.cluster_id == c.id, ServiceConfigChange.detected_at >= since)
            .order_by(ServiceConfigChange.detected_at.desc()).limit(MAX_ROWS).all())
    lines = [f"{r.detected_at:%m-%d %H:%M}  {r.service}  {r.node}  {r.key}: {(r.old_value or '')[:80]} → {(r.new_value or '')[:80]}  ({r.source})"
             for r in rows]
    try:  # 배포 이력은 감사 로그에서 — 같은 클러스터 대상 행
        from app.models.audit_log import AuditLog

        audits = (ctx.db.query(AuditLog).filter(AuditLog.created_at >= since)
                  .filter(AuditLog.details.cast(SAString).ilike(f"%{c.name}%"))
                  .order_by(AuditLog.created_at.desc()).limit(20).all())
        lines += [f"{a.created_at:%m-%d %H:%M}  감사  {a.action}  {a.actor_username or ''}  {a.target_type or ''}:{a.target_id or ''}" for a in audits]
    except Exception:  # noqa: BLE001 — 감사 로그는 보조
        ctx.db.rollback()
    return ToolOutcome("ok" if lines else "empty", f"{len(lines)}건", _clip("\n".join(lines)) or "(변경 없음)",
                       f"{c.name} 최근 변경", "")


async def promql(ctx: Ctx, args: dict) -> ToolOutcome:
    from app.services.k8s_efficiency.prometheus import service_for_cluster
    from app.services.prometheus_service import PrometheusService, prometheus_service

    query = (args.get("query") or "").strip()
    if not query:
        raise ToolError("query 인자가 필요합니다")
    c = ctx.cluster(args.get("cluster")) if (args.get("cluster") or ctx.default_cluster_id) else None
    svc: Optional[PrometheusService] = prometheus_service
    if c is not None:
        # 클러스터 설정에서 꺼 둔 Prometheus 는 URL 이 남아 있어도 묻지 않는다(다른 화면과 같은 판정).
        svc = service_for_cluster(c)
        if svc is None:
            raise ToolError(f"{c.name} 은 Prometheus 연결이 꺼져 있습니다(클러스터 설정)")
    elif ctx.user.role != "admin":
        from app.services.cluster_access import hidden_cluster_ids

        # 전역 Prometheus 는 클러스터 구분 없이 지표를 돌려준다 — 숨김 클러스터가 있는 사용자는 클러스터를 지정해야 한다.
        if hidden_cluster_ids(ctx.db, ctx.user):
            names = [x.name for x in ctx.visible_clusters()][:20]
            raise ToolError(f"cluster 인자가 필요합니다. 볼 수 있는 클러스터: {', '.join(names) or '없음'}")
    command_trace.record("http", c.name if c else "prometheus", f"GET /api/v1/query?query={query}")
    res = await svc.query(query)
    if res.get("status") != "ok":
        raise ToolError(f"Prometheus {res.get('status')}: {res.get('error')}")
    results = res.get("results") or ([{"labels": res.get("labels") or {}, "value": res.get("value")}] if res.get("value") is not None else [])
    lines = [f"{json.dumps(r.get('labels') or {}, ensure_ascii=False)}  {r.get('value')}" for r in results[:MAX_ROWS]]
    return ToolOutcome("ok" if lines else "empty", f"{len(results)}개 시계열", _clip("\n".join(lines)) or "(결과 없음)",
                       f"{c.name if c else '전역'} {query[:60]}", f"promql {query}")


def _scopes(ctx: Ctx):
    from app.services.cluster_access import ClusterScope, hidden_cluster_ids
    from app.services.tenant_scope import TenantScope, user_tenant_ids

    return (TenantScope(is_admin=ctx.user.role == "admin", tenant_ids=user_tenant_ids(ctx.db, ctx.user),
                        username=ctx.user.username),
            ClusterScope(frozenset(hidden_cluster_ids(ctx.db, ctx.user))))


def _query(args: dict) -> str:
    q = (args.get("query") or "").strip()
    if not q:
        raise ToolError("query 인자가 필요합니다")
    return q


async def _rag(ctx: Ctx, args: dict, types: list[str], label: str) -> ToolOutcome:
    from app.services import rag_service

    q = _query(args)
    ts, _ = _scopes(ctx)
    hits = await rag_service.retrieve(ctx.db, q, k=5, source_types=types, tenant_scope=ts)
    lines = [f"[{h.get('source_type')}] {h.get('title')}  ({h.get('route')})\n{(h.get('snippet') or '')[:600]}" for h in hits]
    return ToolOutcome("ok" if hits else "empty", f"{label} {len(hits)}건", _clip("\n\n".join(lines)) or "(검색 결과 없음)", q[:60], "")


def _doc_kinds(args: dict) -> tuple[str, ...]:
    from app.services import doc_index

    raw = args.get("kind")
    if not raw:
        return doc_index.SEARCH_KINDS
    kinds = [str(k).strip() for k in (raw if isinstance(raw, list) else str(raw).split(",")) if str(k).strip()]
    bad = [k for k in kinds if k not in doc_index.SEARCH_KINDS]
    if bad:
        raise ToolError(f"알 수 없는 문서 종류: {', '.join(bad)} — 가능: {', '.join(doc_index.SEARCH_KINDS)}")
    return tuple(kinds)


def _cite_line(d: dict) -> str:
    where = f" › {d['heading']}" if d["heading"] else ""
    if d["line_range"]:
        where += f" (L{d['line_range'][0]}–{d['line_range'][1]})"
    return f"[{d['kind']}] {d['title']}{where}  (/documents/{d['kind']}/{d['id']})"


async def docs_search(ctx: Ctx, args: dict) -> ToolOutcome:
    """문서 허브 전체 — 임베딩 종류(가이드·운영 노트·위키·내부 문서)는 RAG, 나머지(아키텍처·리포트·명령어)는 낱말 검색.

    ``kind`` 는 종류 목록, ``service`` 는 서비스·클러스터 이름 일부(분류·제목에서 찾는다).
    """
    from app.services import doc_index, rag_service

    q = _query(args)
    kinds = _doc_kinds(args)
    service = str(args.get("service") or "").strip()
    ts, cs = _scopes(ctx)
    types = [t for t, k in doc_index.RAG_KIND.items() if k in kinds]
    # 빈 source_types 는 retrieve 가 기본 종류 전체로 읽는다 — 고른 종류에 RAG 대상이 없으면 부르지 않는다.
    hits = await rag_service.retrieve(ctx.db, q, k=12 if service else 6, source_types=types,
                                      tenant_scope=ts) if types else []
    cited = [doc_index.cite_rag_hit(ctx.db, h) for h in hits]
    cited += doc_index.keyword_docs(ctx.db, ts, cs, rag_service.search_terms(q),
                                    limit=6 if service else 3, kinds=tuple(k for k in doc_index.KEYWORD_KINDS if k in kinds))
    docs, seen = [], set()
    for d in filter(None, cited):
        key = (d["kind"], d["id"], d["heading"])
        if key in seen:
            continue
        seen.add(key)
        if service:
            row = doc_index.detail_row(ctx.db, ts, cs, d["kind"], d["id"])
            if row is None or not doc_index.matches_service(row, service):
                continue
        d["snippet"] = mask_secrets(d["snippet"])[:600]
        docs.append(d)
    docs = docs[:9]
    target = " · ".join(filter(None, [q[:60], args.get("kind") and f"종류 {','.join(kinds)}",
                                      service and f"서비스 {service}"]))
    text = "\n\n".join(f"{_cite_line(d)}\n{d['snippet']}" for d in docs)
    return ToolOutcome("ok" if docs else "empty", f"문서 {len(docs)}건", _clip(text) or "(검색 결과 없음)", target, "", docs)


def doc_get(ctx: Ctx, args: dict) -> ToolOutcome:
    """문서 본문 일부 — ``heading`` 이면 그 절, ``lines`` 면 그 줄 범위, 둘 다 없으면 앞에서부터(길이 제한)."""
    from app.services import doc_index

    kind = str(args.get("kind") or "").strip()
    doc_id = str(args.get("id") or "").strip()
    if kind not in doc_index.READABLE_KINDS or not doc_id:
        raise ToolError(f"kind·id 인자가 필요합니다 — kind: {', '.join(doc_index.READABLE_KINDS)}, id 는 docs_search 결과의 /documents/kind/id")
    ts, cs = _scopes(ctx)
    doc = doc_index.detail(ctx.db, ts, cs, kind, doc_id)
    if doc is None:
        raise ToolError(f"문서를 찾을 수 없습니다(없거나 볼 수 없음): {kind}/{doc_id}")
    lines = doc_index.body_lines(doc["body_format"], doc["body"])
    heading = str(args.get("heading") or "").strip()
    raw_lines = args.get("lines")
    start, end = 1, len(lines)
    if heading:
        found = doc_index.section(lines, heading)
        if found is None:
            heads = [ln.strip() for ln in lines if ln.lstrip().startswith("#")][:30]
            raise ToolError(f"'{heading}' 절이 없습니다. 있는 제목: {' / '.join(heads) or '없음'}")
        start, end = found
    elif raw_lines:
        m = re.fullmatch(r"\s*(\d+)\s*[-–~,]\s*(\d+)\s*", "-".join(map(str, raw_lines)) if isinstance(raw_lines, list) else str(raw_lines))
        if not m or int(m.group(1)) < 1 or int(m.group(1)) > int(m.group(2)):
            raise ToolError("lines 는 '12-30' 처럼 시작-끝 줄 번호입니다")
        start, end = int(m.group(1)), min(int(m.group(2)), len(lines))
        if start > end:
            raise ToolError(f"본문은 {len(lines)}줄입니다")
    part = "\n".join(lines[start - 1:end])
    cite = {"kind": kind, "id": doc["id"], "title": doc["title"],
            "heading": lines[start - 1].strip() if heading else None,
            "line_range": [start, end] if (heading or raw_lines) else None, "snippet": mask_secrets(part)[:300]}
    return ToolOutcome("ok" if part.strip() else "empty", f"{end - start + 1}줄 / 전체 {len(lines)}줄",
                       _clip(f"{_cite_line(cite)}\n{part}") if part.strip() else "(본문 없음)", doc["title"][:60], "", [cite])


async def wiki_search(ctx: Ctx, args: dict) -> ToolOutcome:
    return await _rag(ctx, args, ["wiki_page", "wiki_chunk", "work_guide"], "위키")


async def work_items_search(ctx: Ctx, args: dict) -> ToolOutcome:
    return await _rag(ctx, args, ["work_item"], "업무")


def cilium_flows(ctx: Ctx, args: dict) -> ToolOutcome:  # noqa: ARG001
    raise ToolError("cilium_flows 는 어시스턴트에서 쓸 수 없습니다 — K8S 허브 SSH·TCPDUMP 화면을 안내하세요")


# ── AIStor (mc 조회 명령만) ───────────────────────────────────────────

def _aistor_instance(ctx: Ctx, cluster: Cluster, name: Optional[str]):
    """클러스터에서 호스팅하거나 그 클러스터를 '사용 클러스터'로 묶은 AIStor 공통 서비스 인스턴스."""
    from sqlalchemy import or_

    from app.models.common_service import CommonServiceInstance, CommonServiceLink

    linked = ctx.db.query(CommonServiceLink.instance_id).filter(CommonServiceLink.cluster_id == cluster.id)
    rows = (ctx.db.query(CommonServiceInstance)
            .filter(CommonServiceInstance.service_type == "aistor")
            .filter(or_(CommonServiceInstance.cluster_id == cluster.id, CommonServiceInstance.id.in_(linked)))
            .order_by(CommonServiceInstance.name).all())
    if not rows:
        raise ToolError(f"{cluster.name} 에 등록된 AIStor 가 없습니다 — 공통 서비스 화면에서 AIStor 인스턴스를 등록하고 "
                        "호스팅 클러스터 또는 사용 클러스터로 지정하세요")
    want = (name or "").strip()
    if want:
        for r in rows:
            if r.name == want:
                return r, rows
        raise ToolError(f"AIStor '{want}' 를 찾을 수 없습니다. {cluster.name} 의 AIStor: {', '.join(r.name for r in rows)}")
    return rows[0], rows


async def aistor_mc(ctx: Ctx, args: dict) -> ToolOutcome:
    from app.models.common_service import CommonServiceCredential
    from app.services import aistor_mc as M
    from app.services.common_services import catalog as K

    cluster = ctx.cluster(args.get("cluster"))
    inst, all_rows = _aistor_instance(ctx, cluster, args.get("instance"))
    action = (args.get("action") or "buckets").strip().lower()
    try:
        M.build_args(action, args.get("bucket"), args.get("prefix"))  # 형식 오류는 mc 를 부르기 전에
    except M.McError as exc:
        raise ToolError(str(exc)) from exc
    cred = (ctx.db.query(CommonServiceCredential)
            .filter(CommonServiceCredential.instance_id == inst.id, CommonServiceCredential.purpose == "app_api").first())
    params = K.normalize_params("aistor", inst.params)
    kw = dict(endpoint=inst.endpoint_url or "", access_key=(cred.username if cred else "") or "",
              secret_key=(cred.secret if cred else "") or "", action=action, bucket=args.get("bucket"),
              prefix=args.get("prefix"), mc_path=params.get("mc_path") or "mc", tls_verify=bool(inst.tls_verify),
              timeout=int(params.get("timeout_sec") or 30))
    sink_ctx = command_trace._sink.get()  # noqa: SLF001 — 스레드에서도 실제 명령(argv, 키 없음)을 관리자 로그에 남긴다

    def _call():
        token = command_trace._sink.set(sink_ctx)  # noqa: SLF001
        try:
            return M.run(**kw)
        finally:
            command_trace._sink.reset(token)  # noqa: SLF001

    try:
        res = await anyio.to_thread.run_sync(_call)
    except M.McError as exc:
        raise ToolError(str(exc)) from exc
    label = M.ACTIONS[action][3]
    where = f"{cluster.name} · {inst.name}"
    target = f"{where} {label}" + (f" {args.get('bucket')}" if args.get("bucket") else "")
    if res.status != "ok":
        raise ToolError(f"AIStor {inst.name} {label} 실패: {res.error}")
    lines = M.format_rows(action, res.rows)
    head = [f"[{where}] {label} — mc {action}"]
    if len(all_rows) > 1:
        head.append(f"(이 클러스터의 다른 AIStor: {', '.join(r.name for r in all_rows if r.id != inst.id)} — instance 인자로 고름)")
    if action in ("buckets", "ls"):
        head.append("이름\t종류\t크기\t수정 시각")
    text = "\n".join(head + lines[:MAX_ROWS]) + (f"\n…({len(lines) - MAX_ROWS}줄 생략)" if len(lines) > MAX_ROWS else "")
    summary = f"{label} {len(lines)}건" if action in ("buckets", "ls", "du") else f"{label} 조회"
    return ToolOutcome("ok" if lines else "empty", summary, _clip(text) if lines else "(결과 없음)", target, res.command)


SYNC: dict[str, Callable[[Ctx, dict], ToolOutcome]] = {
    "k8s_list": k8s_list, "k8s_describe": k8s_describe, "k8s_logs": k8s_logs, "k8s_top": k8s_top,
    "k8s_rollout_history": k8s_rollout_history, "check_results": check_results,
    "node_inspector": node_inspector, "changes": changes, "cilium_flows": cilium_flows, "doc_get": doc_get,
}
ASYNC = {"promql": promql, "wiki_search": wiki_search, "work_items_search": work_items_search, "docs_search": docs_search,
         "aistor_mc": aistor_mc}
# K8S 는 네트워크 I/O 라 스레드로, DB 도구는 세션 스레드 안전을 위해 이벤트 루프 스레드에서 바로 돈다.
_THREADED = {"k8s_list", "k8s_describe", "k8s_logs", "k8s_top", "k8s_rollout_history"}


def _k8s_reason(exc: Exception) -> str:
    status = getattr(exc, "status", None)
    if status == 404:
        return "대상을 찾을 수 없습니다(404)"
    if status in (401, 403):
        return f"클러스터가 조회를 거부했습니다({status}) — 서비스 어카운트 읽기 권한 확인"
    if status:
        return f"K8S API 오류({status}): {str(getattr(exc, 'reason', '') or '')[:120]}"
    return f"{type(exc).__name__}: {str(exc)[:160]}"


async def run_tool(ctx: Ctx, name: str, args: dict) -> ToolOutcome:
    """도구 1건 실행 — 절대 raise 하지 않는다."""
    try:
        if name in ASYNC:
            return await ASYNC[name](ctx, args)
        fn = SYNC.get(name)
        if fn is None:
            return ToolOutcome("error", f"없는 도구: {name}", f"없는 도구: {name}")
        if name in _THREADED:
            # 클러스터 행은 이벤트 루프 스레드에서 미리 확정(세션은 스레드 간 공유하지 않는다).
            cluster = ctx.cluster(args.get("cluster"))
            args = {**args, "cluster": str(cluster.id)}
            sink_ctx = command_trace._sink.get()  # noqa: SLF001 — 스레드에도 관리자 명령 기록을 잇는다

            def _call() -> ToolOutcome:
                token = command_trace._sink.set(sink_ctx)  # noqa: SLF001
                try:
                    return fn(_ThreadCtx(ctx, cluster), args)
                finally:
                    command_trace._sink.reset(token)  # noqa: SLF001

            return await anyio.to_thread.run_sync(_call)
        return fn(ctx, args)
    except ToolError as exc:
        return ToolOutcome("error", str(exc), f"실패: {exc}")
    except Exception as exc:  # noqa: BLE001
        logger.info("assistant tool %s 실패: %s", name, exc)
        try:
            ctx.db.rollback()
        except Exception:  # noqa: BLE001
            pass
        reason = _k8s_reason(exc)
        return ToolOutcome("error", reason, f"실패: {reason}")


class _ThreadCtx(Ctx):
    """K8S 스레드용 — DB 를 건드리지 않게 클러스터를 미리 넣어 둔다."""

    def __init__(self, base: Ctx, cluster: Cluster):  # noqa: D107
        self.db = None  # type: ignore[assignment]
        self.user = base.user
        self.default_cluster_id = str(cluster.id)
        self.default_namespace = base.default_namespace
        self._cluster = cluster

    def cluster(self, name_or_id: Optional[str]) -> Cluster:  # noqa: ARG002
        return self._cluster
