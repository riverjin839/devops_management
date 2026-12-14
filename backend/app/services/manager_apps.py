"""DevOps Manager — 앱 서비스(네임스페이스 단위)와 노드 OS 서비스의 판정·상세·실행.

상태는 저장하지 않고 조회할 때 K8S API 로 판정한다. 라벨 셀렉터는 클라이언트 쪽에서 맞춘다 — 네임스페이스의
워크로드를 한 번 읽어 여러 앱이 나눠 쓰고, 셀렉터 오류가 K8S 호출 실패로 번지지 않게.

- 앱 서비스 = 대상 워크로드(Deployment·StatefulSet·DaemonSet·CronJob)의 Ready 비율(정상 기준 ``all``|``half``)
  + 최근 CronJob 실패 + 이 리소스로 연결되는 열린 알람(네임스페이스 + 리소스 이름 앞부분 일치).
- 노드 OS = 노드 Ready · OS·커널·런타임이 기준(설정 없으면 노드 다수결)과 같은지 · 파라미터 에이전트 위반/무응답
  · 최근 노드 인스펙터 판정.

외부(K8S) 실패는 예외로 올리지 않고 ``unknown`` + 사유로 돌려준다(Fail-safe). 재시작·스케일은 K8S API 쓰기라
``command_trace.record`` 로 kubectl 동등 명령을 실행 로그에 남긴다.
"""
from __future__ import annotations

import logging
import math
import re
import time
from concurrent.futures import ThreadPoolExecutor, wait
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Optional

from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.models.manager_service import ManagerAppService, ManagerOsService
from app.services import command_trace

_log = logging.getLogger(__name__)

WORKLOAD_KINDS = ("deployments", "statefulsets", "daemonsets", "cronjobs")
EXTRA_KINDS = ("services", "ingresses", "configmaps")
PICK_KINDS = WORKLOAD_KINDS + EXTRA_KINDS
RESTARTABLE = ("deployments", "statefulsets", "daemonsets")
SCALABLE = ("deployments", "statefulsets")
KIND_LABEL = {"deployments": "Deployment", "statefulsets": "StatefulSet", "daemonsets": "DaemonSet",
              "cronjobs": "CronJob", "services": "Service", "ingresses": "Ingress", "configmaps": "ConfigMap"}
_KUBECTL_KIND = {"deployments": "deployment", "statefulsets": "statefulset", "daemonsets": "daemonset"}

_FETCH_BUDGET = 12.0   # 개요 한 번에 K8S 를 기다리는 최대 시간(초)
_REQ_TIMEOUT = (3.05, 10)


# ── 라벨 셀렉터(클라이언트 판정) ─────────────────────────────────────────────

_SEL_PART = re.compile(r"\s*([^,(]+(?:\([^)]*\))?)\s*(?:,|$)")
_SET_RE = re.compile(r"^([\w./-]+)\s+(in|notin)\s+\(([^)]*)\)$")
_EQ_RE = re.compile(r"^([\w./-]+)\s*(==|=|!=)\s*([\w./-]*)$")
_KEY_RE = re.compile(r"^(!)?([\w./-]+)$")


def parse_selector(text: str) -> list[tuple[str, str, Any]]:
    """``k=v,k!=v,k,!k,k in (a,b),k notin (a)`` → [(op, key, value)]. 틀리면 ValueError."""
    out: list[tuple[str, str, Any]] = []
    text = (text or "").strip()
    if not text:
        raise ValueError("라벨 셀렉터가 비어 있습니다.")
    pos = 0
    while pos < len(text):
        m = _SEL_PART.match(text, pos)
        if not m or m.end() == pos:
            raise ValueError(f"라벨 셀렉터를 읽을 수 없습니다: {text[pos:pos + 40]}")
        part = m.group(1).strip()
        pos = m.end()
        if (s := _SET_RE.match(part)):
            vals = {v.strip() for v in s.group(3).split(",") if v.strip()}
            out.append((s.group(2), s.group(1), vals))
        elif (e := _EQ_RE.match(part)):
            out.append(("ne" if e.group(2) == "!=" else "eq", e.group(1), e.group(3)))
        elif (k := _KEY_RE.match(part)):
            out.append(("absent" if k.group(1) else "exists", k.group(2), None))
        else:
            raise ValueError(f"라벨 셀렉터 조건을 읽을 수 없습니다: {part}")
    return out


def selector_matches(sel: list[tuple[str, str, Any]], labels: Optional[dict[str, str]]) -> bool:
    labels = labels or {}
    for op, key, val in sel:
        cur = labels.get(key)
        if op == "eq" and cur != val:
            return False
        if op == "ne" and cur == val:
            return False
        if op == "exists" and key not in labels:
            return False
        if op == "absent" and key in labels:
            return False
        if op == "in" and cur not in val:
            return False
        if op == "notin" and cur in val:
            return False
    return True


# ── K8S 읽기 ─────────────────────────────────────────────────────────────────

def has_kubeconfig(cluster: Cluster) -> bool:
    return bool(cluster.kubeconfig_content or cluster.kubeconfig_path)


def _api_client(cluster: Cluster):
    import os

    from app.services.k8s_client_pool import get_api_client_for_path
    from app.services.kubeconfig import ensure_kubeconfig_file

    path = ensure_kubeconfig_file(cluster)
    if not path or not os.path.exists(path):
        raise RuntimeError("kubeconfig 가 등록되지 않은 클러스터입니다.")
    return get_api_client_for_path(path)


def _iso(ts) -> Optional[str]:
    return ts.isoformat() if ts else None


def _workload_row(kind: str, o) -> dict[str, Any]:
    meta, spec, st = o.metadata, o.spec, o.status
    row: dict[str, Any] = {"kind": kind, "name": meta.name, "labels": dict(meta.labels or {}), "images": [],
                           "selector": {}, "desired": None, "ready": None}
    if kind == "cronjobs":
        tpl = spec.job_template.spec.template.spec if spec and spec.job_template else None
        row.update({
            "schedule": spec.schedule, "suspend": bool(spec.suspend),
            "active": len((st.active if st else None) or []),
            "last_schedule": _iso(st.last_schedule_time if st else None),
            "last_success": _iso(getattr(st, "last_successful_time", None) if st else None),
        })
    else:
        tpl = spec.template.spec if spec and spec.template else None
        row["selector"] = dict((spec.selector.match_labels if spec and spec.selector else None) or {})
        if kind == "daemonsets":
            row["desired"] = int((st.desired_number_scheduled if st else 0) or 0)
            row["ready"] = int((st.number_ready if st else 0) or 0)
        else:
            row["desired"] = int(spec.replicas if spec and spec.replicas is not None else 1)
            row["ready"] = int((st.ready_replicas if st else 0) or 0)
    if tpl is not None:
        row["images"] = [c.image for c in (tpl.containers or []) if c.image]
    return row


def _extra_row(kind: str, o) -> dict[str, Any]:
    meta = o.metadata
    row = {"kind": kind, "name": meta.name, "labels": dict(meta.labels or {}), "summary": ""}
    try:
        if kind == "services":
            ports = ", ".join(f"{p.port}/{p.protocol}" for p in (o.spec.ports or [])[:4])
            row["summary"] = f"{o.spec.type} {o.spec.cluster_ip or ''} {ports}".strip()
        elif kind == "ingresses":
            hosts = [r.host for r in (o.spec.rules or []) if r.host]
            row["summary"] = ", ".join(hosts[:3]) + (" · TLS" if o.spec.tls else "")
        elif kind == "configmaps":
            row["summary"] = f"키 {len(o.data or {})}개"
    except Exception:  # noqa: BLE001
        pass
    return row


def fetch_namespace(cluster: Cluster, namespace: str, kinds: tuple[str, ...] = WORKLOAD_KINDS) -> dict[str, list[dict]]:
    """네임스페이스의 리소스를 종류별로 읽는다(셀렉터 없이 전부 — 판정은 클라이언트에서)."""
    from kubernetes import client as k

    api = _api_client(cluster)
    apps, batch, core, net = k.AppsV1Api(api), k.BatchV1Api(api), k.CoreV1Api(api), k.NetworkingV1Api(api)
    calls: dict[str, Callable[[], Any]] = {
        "deployments": lambda: apps.list_namespaced_deployment(namespace, _request_timeout=_REQ_TIMEOUT),
        "statefulsets": lambda: apps.list_namespaced_stateful_set(namespace, _request_timeout=_REQ_TIMEOUT),
        "daemonsets": lambda: apps.list_namespaced_daemon_set(namespace, _request_timeout=_REQ_TIMEOUT),
        "cronjobs": lambda: batch.list_namespaced_cron_job(namespace, _request_timeout=_REQ_TIMEOUT),
        "services": lambda: core.list_namespaced_service(namespace, _request_timeout=_REQ_TIMEOUT),
        "ingresses": lambda: net.list_namespaced_ingress(namespace, _request_timeout=_REQ_TIMEOUT),
        "configmaps": lambda: core.list_namespaced_config_map(namespace, _request_timeout=_REQ_TIMEOUT),
    }
    out: dict[str, list[dict]] = {}
    for kind in kinds:
        items = calls[kind]().items or []
        out[kind] = [(_workload_row if kind in WORKLOAD_KINDS else _extra_row)(kind, o) for o in items]
    return out


def list_namespaces(cluster: Cluster) -> list[str]:
    from kubernetes import client as k

    items = k.CoreV1Api(_api_client(cluster)).list_namespace(_request_timeout=_REQ_TIMEOUT).items or []
    return sorted(o.metadata.name for o in items)


def fetch_pods_events(cluster: Cluster, namespace: str) -> tuple[list[dict], list[dict]]:
    from kubernetes import client as k

    core = k.CoreV1Api(_api_client(cluster))
    pods = []
    for p in core.list_namespaced_pod(namespace, _request_timeout=_REQ_TIMEOUT).items or []:
        cs = (p.status.container_statuses if p.status else None) or []
        reason = None
        for c in cs:
            term = c.last_state.terminated if c.last_state else None
            if term and term.reason:
                reason = term.reason
        pods.append({"name": p.metadata.name, "labels": dict(p.metadata.labels or {}),
                     "phase": p.status.phase if p.status else None,
                     "restarts": sum(int(c.restart_count or 0) for c in cs), "last_reason": reason})
    events = []
    for e in core.list_namespaced_event(namespace, _request_timeout=_REQ_TIMEOUT).items or []:
        ts = e.last_timestamp or e.event_time or e.first_timestamp or (e.metadata.creation_timestamp if e.metadata else None)
        events.append({"type": e.type or "Normal", "reason": e.reason, "message": (e.message or "")[:300],
                       "object": (e.involved_object.name if e.involved_object else "") or "",
                       "kind": (e.involved_object.kind if e.involved_object else "") or "",
                       "count": e.count or 1, "ts": _iso(ts)})
    return pods, events


# ── 앱 서비스 판정 ───────────────────────────────────────────────────────────

def app_dict(a: ManagerAppService) -> dict[str, Any]:
    return {"id": str(a.id), "cluster_id": str(a.cluster_id), "namespace": a.namespace, "name": a.name,
            "selector_mode": a.selector_mode, "label_selector": a.label_selector,
            "resources": list(a.resources or []), "health_policy": a.health_policy, "owner": a.owner,
            "description": a.description, "created_by": a.created_by,
            "created_at": _iso(a.created_at), "updated_at": _iso(a.updated_at)}


def select_resources(app: ManagerAppService | dict, fetched: dict[str, list[dict]]) -> dict[str, list[dict]]:
    """앱에 속한 리소스만 — label 은 셀렉터 일치, pick 은 고른 (kind, name)."""
    mode = app["selector_mode"] if isinstance(app, dict) else app.selector_mode
    if mode == "pick":
        res = app["resources"] if isinstance(app, dict) else app.resources
        picked = {(r.get("kind"), r.get("name")) for r in (res or []) if isinstance(r, dict)}
        return {k: [r for r in rows if (k, r["name"]) in picked] for k, rows in fetched.items()}
    sel = parse_selector((app["label_selector"] if isinstance(app, dict) else app.label_selector) or "")
    return {k: [r for r in rows if selector_matches(sel, r["labels"])] for k, rows in fetched.items()}


def workload_level(w: dict[str, Any], policy: str) -> tuple[str, Optional[str]]:
    name = f"{KIND_LABEL.get(w['kind'], w['kind'])} {w['name']}"
    if w["kind"] == "cronjobs":
        if w.get("suspend"):
            return "ok", None
        last, ok = w.get("last_schedule"), w.get("last_success")
        if last and (not ok or ok < last) and not w.get("active"):
            return "warning", f"{name} 최근 실행 실패"
        return "ok", None
    desired, ready = int(w.get("desired") or 0), int(w.get("ready") or 0)
    if desired == 0:
        return "ok", None
    need = desired if policy != "half" else max(1, math.ceil(desired / 2))
    if ready >= need:
        return "ok", None
    if ready == 0:
        return "critical", f"{name} Ready 0/{desired}"
    return "warning", f"{name} Ready {ready}/{desired}"


def _alert_matches(alert, namespace: str, names: list[str]) -> bool:
    if (alert.namespace or (alert.labels or {}).get("namespace")) != namespace:
        return False
    if not names:
        return False
    labels = alert.labels or {}
    cands = [alert.resource or ""] + [str(labels.get(k) or "") for k in
                                      ("deployment", "statefulset", "daemonset", "cronjob", "job_name", "pod", "container", "service")]
    return any(c and any(c == n or c.startswith(n + "-") for n in names) for c in cands)


def open_alerts(db: Session, cluster_id) -> list:
    from app.models.alert_event import AlertEvent

    try:
        return (db.query(AlertEvent)
                .filter(AlertEvent.cluster_id == cluster_id, AlertEvent.status == "firing",
                        AlertEvent.acked.is_(False), AlertEvent.namespace.isnot(None))
                .order_by(AlertEvent.updated_at.desc()).limit(2000).all())
    except Exception:  # noqa: BLE001
        db.rollback()
        return []


def evaluate_app(app: ManagerAppService, fetched: Optional[dict[str, list[dict]]], alerts: list,
                 error: Optional[str] = None) -> dict[str, Any]:
    base = {"id": str(app.id), "name": app.name, "namespace": app.namespace, "owner": app.owner,
            "health_policy": app.health_policy}
    if error is not None or fetched is None:
        return {**base, "level": "unknown", "reasons": [error or "조회 실패"], "ready": 0, "total": 0,
                "alerts": {"critical": 0, "warning": 0}, "workloads": 0}
    try:
        mine = select_resources(app, fetched)
    except ValueError as exc:
        return {**base, "level": "unknown", "reasons": [str(exc)], "ready": 0, "total": 0,
                "alerts": {"critical": 0, "warning": 0}, "workloads": 0}
    workloads = [w for k in WORKLOAD_KINDS for w in mine.get(k, [])]
    levels, reasons = [], []
    for w in workloads:
        lv, why = workload_level(w, app.health_policy)
        levels.append(lv)
        if why:
            reasons.append(why)
    names = [w["name"] for w in workloads]
    al = {"critical": 0, "warning": 0}
    alert_ids: list[str] = []
    for a in alerts:
        if _alert_matches(a, app.namespace, names):
            al["critical" if a.severity == "critical" else "warning"] += 1
            if getattr(a, "id", None) is not None:
                alert_ids.append(str(a.id))
    if al["critical"]:
        levels.append("critical")
    elif al["warning"]:
        levels.append("warning")
    if al["critical"] + al["warning"]:
        reasons.append(f"열린 알람 {al['critical'] + al['warning']}건")
    if not workloads:
        levels.append("unknown")
        reasons.insert(0, "일치하는 워크로드 없음")
    from app.services.manager_overview import worst

    sized = [w for w in workloads if w["kind"] != "cronjobs"]
    # alert_ids — 개요의 열린 알람 목록이 알람을 이 앱에 귀속시킬 때 쓴다(manager_overview._alarms).
    return {**base, "level": worst(levels), "reasons": reasons, "alerts": al, "alert_ids": alert_ids, "workloads": len(workloads),
            "ready": sum(1 for w in workloads if workload_level(w, app.health_policy)[0] == "ok"),
            "total": len(workloads), "replicas": [sum(int(w.get("ready") or 0) for w in sized),
                                                  sum(int(w.get("desired") or 0) for w in sized)]}


def apps_status_bulk(db: Session, clusters: list[Cluster]) -> dict[str, list[dict[str, Any]]]:
    """클러스터들의 앱 서비스 판정 — K8S 읽기는 (클러스터, 네임스페이스)마다 한 번, 병렬, 시간 예산 안에서."""
    ids = [c.id for c in clusters]
    if not ids:
        return {}
    try:
        apps = (db.query(ManagerAppService).filter(ManagerAppService.cluster_id.in_(ids))
                .order_by(ManagerAppService.namespace.asc(), ManagerAppService.name.asc()).all())
    except Exception:  # noqa: BLE001
        db.rollback()
        return {}
    by_cluster: dict[str, list[ManagerAppService]] = {}
    for a in apps:
        by_cluster.setdefault(str(a.cluster_id), []).append(a)
    cmap = {str(c.id): c for c in clusters}
    keys = sorted({(str(a.cluster_id), a.namespace) for a in apps if has_kubeconfig(cmap[str(a.cluster_id)])})
    results: dict[tuple[str, str], tuple[Optional[dict], Optional[str]]] = {}
    if keys:
        pool = ThreadPoolExecutor(max_workers=min(8, len(keys)), thread_name_prefix="mgr-apps")
        futs = {pool.submit(fetch_namespace, cmap[cid], ns): (cid, ns) for cid, ns in keys}
        done, _ = wait(futs, timeout=_FETCH_BUDGET)
        for f, key in futs.items():
            if f not in done:
                results[key] = (None, "K8S 응답 시간 초과")
                continue
            try:
                results[key] = (f.result(), None)
            except Exception as exc:  # noqa: BLE001
                results[key] = (None, f"K8S 조회 실패: {str(exc)[:140]}")
        pool.shutdown(wait=False, cancel_futures=True)
    out: dict[str, list[dict[str, Any]]] = {}
    for cid, lst in by_cluster.items():
        alerts = open_alerts(db, lst[0].cluster_id)
        rows = []
        for a in lst:
            if not has_kubeconfig(cmap[cid]):
                rows.append(evaluate_app(a, None, [], "kubeconfig 미등록 — K8S 조회 불가"))
                continue
            fetched, err = results.get((cid, a.namespace), (None, "조회 안 됨"))
            rows.append(evaluate_app(a, fetched, alerts, err))
        out[cid] = rows
    return out


def app_detail(db: Session, cluster: Cluster, app: ManagerAppService) -> dict[str, Any]:
    alerts = open_alerts(db, cluster.id)
    try:
        fetched = fetch_namespace(cluster, app.namespace, PICK_KINDS)
        pods, events = fetch_pods_events(cluster, app.namespace)
    except Exception as exc:  # noqa: BLE001
        return {"app": app_dict(app), "cluster": {"id": str(cluster.id), "name": cluster.name},
                "status": evaluate_app(app, None, alerts, f"K8S 조회 실패: {str(exc)[:200]}"),
                "resources": [], "events": [], "alerts": []}
    status = evaluate_app(app, {k: fetched.get(k, []) for k in WORKLOAD_KINDS}, alerts)
    try:
        mine = select_resources(app, fetched)
    except ValueError:
        mine = {}
    resources: list[dict[str, Any]] = []
    names: list[str] = []
    for kind in PICK_KINDS:
        for r in mine.get(kind, []):
            row = {"kind": kind, "kind_label": KIND_LABEL[kind], "name": r["name"], "images": r.get("images", []),
                   "level": "ok", "reason": None, "restarts": None, "status": r.get("summary") or ""}
            if kind in WORKLOAD_KINDS:
                names.append(r["name"])
                row["level"], row["reason"] = workload_level(r, app.health_policy)
                if kind == "cronjobs":
                    row["status"] = f"{r.get('schedule')}" + (" · 중지됨" if r.get("suspend") else "")
                else:
                    row["status"] = f"{r.get('ready')}/{r.get('desired')}"
                    row["desired"], row["ready"] = r.get("desired"), r.get("ready")
                    sel = r.get("selector") or {}
                    mine_pods = [p for p in pods if sel and all(p["labels"].get(k) == v for k, v in sel.items())]
                    row["restarts"] = sum(p["restarts"] for p in mine_pods)
                    reasons = [p["last_reason"] for p in mine_pods if p["last_reason"]]
                    if reasons:
                        row["last_reason"] = reasons[0]
                row["restartable"] = kind in RESTARTABLE
                row["scalable"] = kind in SCALABLE
            resources.append(row)
    ev = [e for e in events if any(e["object"] == n or e["object"].startswith(n + "-") for n in names)]
    ev.sort(key=lambda e: e["ts"] or "", reverse=True)
    my_alerts = [{"id": str(a.id), "alertname": a.alertname, "severity": a.severity, "resource": a.resource,
                  "summary": a.summary, "starts_at": _iso(a.starts_at)}
                 for a in alerts if _alert_matches(a, app.namespace, names)]
    return {"app": app_dict(app), "cluster": {"id": str(cluster.id), "name": cluster.name},
            "status": status, "resources": resources, "events": ev[:30], "alerts": my_alerts[:30]}


def candidates(cluster: Cluster, namespace: str, selector: Optional[str]) -> dict[str, Any]:
    """등록 대화상자 — 네임스페이스의 리소스 + 셀렉터 일치 여부."""
    fetched = fetch_namespace(cluster, namespace, PICK_KINDS)
    sel, sel_error = None, None
    if selector and selector.strip():
        try:
            sel = parse_selector(selector)
        except ValueError as exc:
            sel_error = str(exc)
    rows = []
    for kind in PICK_KINDS:
        for r in fetched.get(kind, []):
            status = r.get("summary") or ""
            if kind in WORKLOAD_KINDS:
                status = r.get("schedule") if kind == "cronjobs" else f"{r.get('ready')}/{r.get('desired')}"
            rows.append({"kind": kind, "kind_label": KIND_LABEL[kind], "name": r["name"], "status": status,
                         # 라벨 키(app.kubernetes.io/part-of …)가 응답 키 변환(camelCase)에 걸리지 않게 "k=v" 문자열로
                         "labels": [f"{k}={v}" for k, v in sorted(r["labels"].items())],
                         "matched": bool(sel and selector_matches(sel, r["labels"]))})
    # 라벨 셀렉터 추천 — 워크로드에 흔한 app.kubernetes.io/part-of · app.kubernetes.io/name · app
    suggest = []
    for key in ("app.kubernetes.io/part-of", "app.kubernetes.io/name", "app"):
        vals = sorted({w["labels"][key] for k in WORKLOAD_KINDS for w in fetched.get(k, []) if w["labels"].get(key)})
        suggest += [f"{key}={v}" for v in vals[:8]]
    return {"namespace": namespace, "resources": rows, "selector_error": sel_error, "suggestions": suggest[:12]}


# ── 실행(재시작·스케일) ─────────────────────────────────────────────────────

def _patch(cluster: Cluster, kind: str, namespace: str, name: str, body: dict, scale: bool = False) -> None:
    from kubernetes import client as k

    apps = k.AppsV1Api(_api_client(cluster))
    fn = {
        ("deployments", False): apps.patch_namespaced_deployment,
        ("statefulsets", False): apps.patch_namespaced_stateful_set,
        ("daemonsets", False): apps.patch_namespaced_daemon_set,
        ("deployments", True): apps.patch_namespaced_deployment_scale,
        ("statefulsets", True): apps.patch_namespaced_stateful_set_scale,
    }[(kind, scale)]
    fn(name, namespace, body, _request_timeout=_REQ_TIMEOUT)


def restart_workload(cluster: Cluster, kind: str, namespace: str, name: str) -> str:
    now = datetime.now(timezone.utc).isoformat()
    command_trace.record("k8s-api", cluster.name, f"kubectl rollout restart {_KUBECTL_KIND[kind]}/{name} -n {namespace}")
    _patch(cluster, kind, namespace, name,
           {"spec": {"template": {"metadata": {"annotations": {"kubectl.kubernetes.io/restartedAt": now}}}}})
    return now


def scale_workload(cluster: Cluster, kind: str, namespace: str, name: str, replicas: int) -> None:
    command_trace.record("k8s-api", cluster.name,
                         f"kubectl scale {_KUBECTL_KIND[kind]}/{name} --replicas={replicas} -n {namespace}")
    _patch(cluster, kind, namespace, name, {"spec": {"replicas": replicas}}, scale=True)


def wait_rollout(cluster: Cluster, namespace: str, targets: list[tuple[str, str]], log: Callable[[str, str], None],
                 timeout: float = 90.0, interval: float = 3.0, sleep: Callable[[float], None] = time.sleep) -> bool:
    """대상 워크로드가 원하는 레플리카만큼 Ready 가 될 때까지 상태를 로그로 흘린다. 다 되면 True."""
    deadline = time.monotonic() + timeout
    last: dict[str, str] = {}
    while True:
        try:
            fetched = fetch_namespace(cluster, namespace, tuple(sorted({k for k, _ in targets})))
        except Exception as exc:  # noqa: BLE001
            log("warn", f"상태 조회 실패: {str(exc)[:160]}")
            fetched = {}
        pending = 0
        for kind, name in targets:
            w = next((r for r in fetched.get(kind, []) if r["name"] == name), None)
            if w is None:
                continue
            txt = f"{KIND_LABEL[kind]} {name} Ready {w.get('ready')}/{w.get('desired')}"
            if last.get(name) != txt:
                log("info", txt)
                last[name] = txt
            if int(w.get("ready") or 0) < int(w.get("desired") or 0):
                pending += 1
        if pending == 0:
            return True
        if time.monotonic() >= deadline:
            log("warn", f"{int(timeout)}초 안에 Ready 가 되지 않은 워크로드 {pending}개 — 계속 진행 중일 수 있음")
            return False
        sleep(interval)


# ── 노드 OS ─────────────────────────────────────────────────────────────────

def os_settings(db: Session, cluster_id) -> Optional[ManagerOsService]:
    try:
        return db.query(ManagerOsService).filter(ManagerOsService.cluster_id == cluster_id).first()
    except Exception:  # noqa: BLE001
        db.rollback()
        return None


def os_settings_dict(row: Optional[ManagerOsService]) -> dict[str, Any]:
    if row is None:
        return {"baseline_os": None, "baseline_kernel": None, "baseline_runtime": None, "owner": None,
                "description": None, "updated_by": None, "updated_at": None, "registered": False}
    return {"baseline_os": row.baseline_os, "baseline_kernel": row.baseline_kernel,
            "baseline_runtime": row.baseline_runtime, "owner": row.owner, "description": row.description,
            "updated_by": row.updated_by, "updated_at": _iso(row.updated_at), "registered": True}


def fetch_nodes(cluster: Cluster) -> list[dict[str, Any]]:
    from kubernetes import client as k

    out = []
    for n in k.CoreV1Api(_api_client(cluster)).list_node(_request_timeout=_REQ_TIMEOUT).items or []:
        info = n.status.node_info if n.status else None
        ready = next((c.status == "True" for c in (n.status.conditions or []) if c.type == "Ready"), False) \
            if n.status else False
        roles = sorted(k_.split("/", 1)[1] for k_ in (n.metadata.labels or {}) if k_.startswith("node-role.kubernetes.io/"))
        out.append({"name": n.metadata.name, "ready": ready, "roles": [r for r in roles if r],
                    "unschedulable": bool(n.spec.unschedulable) if n.spec else False,
                    "os_image": info.os_image if info else None, "kernel": info.kernel_version if info else None,
                    "runtime": info.container_runtime_version if info else None,
                    "kubelet": info.kubelet_version if info else None})
    return out


def _majority(values: list[Optional[str]]) -> Optional[str]:
    vals = [v for v in values if v]
    if not vals:
        return None
    return max(sorted(set(vals)), key=vals.count)


def judge_nodes(nodes: list[dict[str, Any]], settings: Optional[ManagerOsService],
                agents: dict[str, dict[str, Any]], inspector: dict[str, dict[str, int]]) -> tuple[list[dict], dict, list[str]]:
    """노드별 판정 — (행, 사용한 기준, 요약 사유)."""
    base = {
        "os_image": (settings.baseline_os if settings and settings.baseline_os else None),
        "kernel": (settings.baseline_kernel if settings and settings.baseline_kernel else None),
        "runtime": (settings.baseline_runtime if settings and settings.baseline_runtime else None),
    }
    source = {k: "설정" if v else "다수결" for k, v in base.items()}
    for key in base:
        if not base[key]:
            base[key] = _majority([n.get(key) for n in nodes])
    rows, counts = [], {"notready": 0, "os_image": 0, "kernel": 0, "runtime": 0, "param": 0, "offline": 0, "insp_fail": 0, "insp_warn": 0}
    label = {"os_image": "OS", "kernel": "커널", "runtime": "런타임"}
    for n in nodes:
        lv, why = [], []
        if not n["ready"]:
            lv.append("critical")
            why.append("NotReady")
            counts["notready"] += 1
        for key in ("os_image", "kernel", "runtime"):
            if base[key] and n.get(key) and not str(n[key]).startswith(base[key]):
                lv.append("warning")
                why.append(f"{label[key]} 기준과 다름")
                counts[key] += 1
        ag = agents.get(n["name"])
        if ag:
            if ag["violations"]:
                lv.append("warning")
                why.append(f"파라미터 위반 {ag['violations']}")
                counts["param"] += 1
            if ag["state"] == "offline":
                lv.append("warning")
                why.append("에이전트 무응답")
                counts["offline"] += 1
        ins = inspector.get(n["name"])
        if ins:
            if ins["fail"]:
                lv.append("critical")
                why.append(f"인스펙터 실패 {ins['fail']}")
                counts["insp_fail"] += 1
            elif ins["warn"]:
                lv.append("warning")
                why.append(f"인스펙터 경고 {ins['warn']}")
                counts["insp_warn"] += 1
        from app.services.manager_overview import worst

        rows.append({**n, "level": worst(lv) if lv else "ok", "reasons": why, "agent": ag, "inspector": ins})
    summary = []
    if counts["notready"]:
        summary.append(f"NotReady {counts['notready']}대")
    for key in ("os_image", "kernel", "runtime"):
        if counts[key]:
            summary.append(f"{label[key]} 버전 불일치 {counts[key]}대")
    if counts["param"]:
        summary.append(f"OS 파라미터 위반 노드 {counts['param']}대")
    if counts["offline"]:
        summary.append(f"에이전트 무응답 {counts['offline']}대")
    return rows, {**base, "source": source}, summary


def agent_states(db: Session, cluster_id) -> dict[str, dict[str, Any]]:
    from app.models.node_param_watch import NodeParamAgent
    from app.services.node_param_watch.settings import get_settings

    try:
        cfg = get_settings(db)
        agents = db.query(NodeParamAgent).filter(NodeParamAgent.cluster_id == cluster_id).all()
    except Exception:  # noqa: BLE001
        db.rollback()
        return {}
    now = datetime.utcnow()
    off = timedelta(minutes=cfg["offline_minutes"]) if cfg.get("offline_minutes") else None
    out = {}
    for a in agents:
        state = "unknown" if a.last_seen_at is None else \
            "offline" if off is not None and now - a.last_seen_at > off else "online"
        out[a.node] = {"state": state, "last_seen_at": _iso(a.last_seen_at),
                       "violations": int(a.violation_count or 0) + int(a.mismatch_count or 0),
                       "version": a.agent_version, "error": a.last_error}
    return out


def inspector_by_node(db: Session, cluster_id) -> tuple[dict[str, dict[str, int]], Optional[dict[str, Any]]]:
    from app.models.node_inspector import NodeInspectRun

    try:
        run = (db.query(NodeInspectRun)
               .filter(NodeInspectRun.cluster_id == cluster_id, NodeInspectRun.status == "done")
               .order_by(NodeInspectRun.started_at.desc()).first())
    except Exception:  # noqa: BLE001
        db.rollback()
        return {}, None
    if run is None:
        return {}, None
    per: dict[str, dict[str, int]] = {}
    for f in run.findings or []:
        st = f.get("status") if isinstance(f, dict) else None
        if st not in ("fail", "warn", "error"):
            continue
        for node in f.get("nodes") or []:
            d = per.setdefault(str(node), {"fail": 0, "warn": 0})
            d["fail" if st == "fail" else "warn"] += 1
    return per, {"run_id": str(run.id), "seq": run.seq, "summary": run.summary or {},
                 "finished_at": _iso(run.finished_at)}


def os_changes(db: Session, cluster_id, limit: int = 20) -> list[dict[str, Any]]:
    from app.models.os_param_change import OsParamChange

    try:
        rows = (db.query(OsParamChange).filter(OsParamChange.cluster_id == cluster_id)
                .order_by(OsParamChange.detected_at.desc()).limit(limit).all())
    except Exception:  # noqa: BLE001
        db.rollback()
        return []
    return [{"node": r.node, "param": r.param, "old": r.old_value, "new": r.new_value, "type": r.change_type,
             "at": _iso(r.detected_at)} for r in rows]


def os_nodes_bulk(clusters: list[Cluster]) -> dict[str, tuple[Optional[list[dict]], Optional[str]]]:
    """개요용 — 클러스터별 노드 목록(병렬, 시간 예산)."""
    targets = [c for c in clusters if has_kubeconfig(c)]
    if not targets:
        return {}
    out: dict[str, tuple[Optional[list[dict]], Optional[str]]] = {}
    pool = ThreadPoolExecutor(max_workers=min(8, len(targets)), thread_name_prefix="mgr-nodes")
    futs = {pool.submit(fetch_nodes, c): str(c.id) for c in targets}
    done, _ = wait(futs, timeout=_FETCH_BUDGET)
    for f, cid in futs.items():
        if f not in done:
            out[cid] = (None, "K8S 응답 시간 초과")
            continue
        try:
            out[cid] = (f.result(), None)
        except Exception as exc:  # noqa: BLE001
            out[cid] = (None, f"노드 조회 실패: {str(exc)[:140]}")
    pool.shutdown(wait=False, cancel_futures=True)
    return out


def _short_os(v: Optional[str]) -> Optional[str]:
    """``Rocky Linux 9.4 (Blue Onyx)`` → ``Rocky Linux 9.4`` — 목록 한 줄에 들어가게."""
    return re.sub(r"\s*\(.*\)\s*$", "", v).strip() if v else v


def _short_kernel(v: Optional[str]) -> Optional[str]:
    """``5.14.0-427.el9_4.x86_64`` → ``5.14.0-427``."""
    if not v:
        return v
    m = re.match(r"^(\d+\.\d+\.\d+(?:-\d+)?)", v)
    return m.group(1) if m else v


def os_summary(db: Session, cluster: Cluster, nodes: Optional[list[dict]]) -> dict[str, Any]:
    """개요의 노드 OS 묶음 보강 — 기준 불일치·에이전트 무응답·OS 요약 문자열."""
    if not nodes:
        return {"level": "ok", "reasons": [], "os_label": None, "registered": os_settings(db, cluster.id) is not None}
    settings = os_settings(db, cluster.id)
    rows, base, summary = judge_nodes(nodes, settings, agent_states(db, cluster.id), {})
    lv = "ok"
    if any(r["level"] == "critical" for r in rows):
        lv = "critical"
    elif summary:
        lv = "warning"
    os_label = " · ".join(x for x in [_short_os(base.get("os_image")),
                                      f"커널 {_short_kernel(base['kernel'])}" if base.get("kernel") else None] if x) or None
    return {"level": lv, "reasons": summary, "os_label": os_label, "registered": settings is not None}


def os_detail(db: Session, cluster: Cluster) -> dict[str, Any]:
    from app.services.manager_overview import OS_SERVICES, _service_rows, worst

    settings = os_settings(db, cluster.id)
    agents = agent_states(db, cluster.id)
    insp, run = inspector_by_node(db, cluster.id)
    error = None
    nodes: list[dict] = []
    if not has_kubeconfig(cluster):
        error = "kubeconfig 미등록 — K8S 노드 조회 불가"
    else:
        try:
            nodes = fetch_nodes(cluster)
        except Exception as exc:  # noqa: BLE001
            error = f"노드 조회 실패: {str(exc)[:200]}"
    rows, base, summary = judge_nodes(nodes, settings, agents, insp)
    services = _service_rows(db, cluster, OS_SERVICES)
    reasons = summary + [r for s in services if s["level"] != "ok" for r in s["reasons"]]
    levels = [r["level"] for r in rows] + [s["level"] for s in services]
    if error:
        levels.append("unknown")
        reasons.insert(0, error)
    rank = {"critical": 0, "unknown": 1, "warning": 2, "ok": 3}
    rows.sort(key=lambda r: (rank.get(r["level"], 1), r["name"]))
    return {"cluster": {"id": str(cluster.id), "name": cluster.name, "node_count": cluster.node_count},
            "settings": os_settings_dict(settings), "baseline": base, "level": worst(levels) if levels else "ok",
            "reasons": reasons, "error": error, "nodes": rows, "services": services, "inspector": run,
            "changes": os_changes(db, cluster.id)}
