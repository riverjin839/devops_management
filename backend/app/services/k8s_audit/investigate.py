"""상세 서랍 「조사」 — 리소스 하나를 읽기 전용으로 살펴 근거가 붙은 발견을 만들고, 분석기로 결론·제안을 얻는다.

근거는 파드 상태·Warning 이벤트·로그 오류 줄·최근 변경 기록·Service 경로 판정이다. 발견(``findings``)은 근거에서
규칙으로 만들어 분석기가 없어도 남고, 결론·제안은 기존 분석기(``services/analyzers`` — rule_based·local_llm·claude)가
쓴다. 분석기는 조치를 실행하지 않으므로 제안은 운영자가 복사해 쓰는 문장·명령이다.

순수 계산(``build_findings``·``build_context``)과 조회(``load``)를 나눴다.
"""
from __future__ import annotations

import json
import re
from datetime import datetime, timedelta
from typing import Any, Optional

from kubernetes import client as k8s
from sqlalchemy.orm import Session

from app.models.k8s_change import K8sResourceChange
from app.services.analyzers.base import IncidentContext, KubeEvent
from app.services.k8s_audit import service_path as P
from app.services.k8s_changes.relations import matches, pod_status, selector_of
from app.services.number_format import fmt_num

KINDS = ("deployments", "statefulsets", "daemonsets", "pods", "services")
_READERS = {
    "deployments": ("apps", "read_namespaced_deployment"),
    "statefulsets": ("apps", "read_namespaced_stateful_set"),
    "daemonsets": ("apps", "read_namespaced_daemon_set"),
    "pods": ("core", "read_namespaced_pod"),
    "services": ("core", "read_namespaced_service"),
}
_LOG_PODS = 2
_LOG_TAIL = 80
_ERR_RE = re.compile(r"error|exception|fatal|panic|refused|denied|timed? ?out|unauthorized|no such|not found|oom", re.I)
_CHANGE_DAYS = 7


def _name(obj: dict[str, Any]) -> str:
    return (obj.get("metadata") or {}).get("name") or ""


def target_pods(kind: str, obj: dict[str, Any], pods: list[dict[str, Any]]) -> list[dict[str, Any]]:
    if kind == "pods":
        return [obj]
    sel = selector_of(kind, obj)
    return [p for p in pods if matches(sel, (p.get("metadata") or {}).get("labels") or {})]


def _bad_container(pod: dict[str, Any]) -> Optional[dict[str, Any]]:
    st = pod.get("status") or {}
    for cs in (st.get("initContainerStatuses") or []) + (st.get("containerStatuses") or []):
        if not cs.get("ready") and ((cs.get("state") or {}).get("waiting") or (cs.get("state") or {}).get("terminated")
                                    or cs.get("restartCount")):
            return cs
    return None


def _pod_note(pod: dict[str, Any]) -> str:
    cs = _bad_container(pod)
    if not cs:
        return ""
    last = (cs.get("lastState") or {}).get("terminated") or (cs.get("state") or {}).get("terminated") or {}
    parts = [f"{cs.get('name')}", f"restarts {cs.get('restartCount', 0)}"]
    if last.get("exitCode") is not None:
        parts.append(f"exit {last['exitCode']}" + (f" ({last['reason']})" if last.get("reason") else ""))
    waiting = ((cs.get("state") or {}).get("waiting") or {}).get("message")
    if waiting:
        parts.append(str(waiting)[:160])
    return " · ".join(parts)


def service_chains(kind: str, obj: dict[str, Any], pods: list[dict[str, Any]], ctx: dict[str, Any]) -> list[dict[str, Any]]:
    """이 리소스로 들어오는 Service 의 경로 판정. Service 면 자기 자신, 워크로드·파드는 그 파드를 고르는 Service."""
    if kind == "services":
        return [P.chain(_name(obj), "", ctx)]
    return [P.chain(_name(svc), "", ctx) for svc in ctx["services"].values()
            if any(matches(selector_of("services", svc), (p.get("metadata") or {}).get("labels") or {}) for p in pods)]


def owner_of(pod: dict[str, Any]) -> tuple[str, str]:
    """파드의 변경 기록 주인. ReplicaSet 은 기록 대상이 아니므로 이름 끝 해시를 떼어 Deployment 로 본다."""
    for o in (pod.get("metadata") or {}).get("ownerReferences") or []:
        if o.get("kind") == "ReplicaSet":
            return "deployments", (o.get("name") or "").rsplit("-", 1)[0]
        if o.get("kind") in ("StatefulSet", "DaemonSet", "Job"):
            return o["kind"].lower() + "s", o.get("name") or ""
    return "pods", _name(pod)


# ── 순수 계산 ────────────────────────────────────────────────────────────────

def _f(title: str, evidence: str, source: str, level: str = "info") -> dict[str, Any]:
    return {"title": title, "evidence": evidence[:300], "source": source, "level": level}


def build_findings(kind: str, obj: dict[str, Any], material: dict[str, Any]) -> list[dict[str, Any]]:
    """근거 → 발견. 위험·주의를 앞에 두고, 같은 종류는 몇 개만 남긴다."""
    out: list[dict[str, Any]] = []
    pods = material["pods"]
    if kind in ("deployments", "statefulsets", "daemonsets"):
        st = obj.get("status") or {}
        want = (st.get("desiredNumberScheduled") if kind == "daemonsets" else (obj.get("spec") or {}).get("replicas"))
        ready = st.get("numberReady") if kind == "daemonsets" else st.get("readyReplicas")
        want, ready = int(want or 0), int(ready or 0)
        if ready < want:
            out.append(_f(f"준비 {ready:,} / {want:,}", f"파드 {len(pods):,}개 중 준비 {ready:,}", "relations", "warn"))
    bad = [(p, *pod_status(p)) for p in pods]
    bad = [(p, s, lv) for p, s, lv in bad if lv != "ok"]
    for p, status, lv in bad[:3]:
        out.append(_f(f"{_name(p)} {status}", _pod_note(p) or status, "relations", lv))
    if len(bad) > 3:
        out.append(_f(f"문제 파드 외 {len(bad) - 3:,}개", ", ".join(_name(p) for p, _, _ in bad[3:8]), "relations", "warn"))

    for c in material["paths"]:
        for hop in c.get("hops") or []:
            if hop["result"] in ("fail", "warn"):
                out.append(_f(f"경로 {c['service']}: {hop['step']}", f"{hop['check']} — {hop['reason']}".strip(" —"),
                              "path", "crit" if hop["result"] == "fail" else "warn"))

    by_reason: dict[str, dict[str, Any]] = {}
    for e in material["events"]:
        if e.get("type") != "Warning":
            continue
        r = by_reason.setdefault(e.get("reason") or "?", {"count": 0, "message": ""})
        r["count"] += int(e.get("count") or 1)
        r["message"] = r["message"] or (e.get("message") or "")
    for reason, r in sorted(by_reason.items(), key=lambda kv: -kv[1]["count"])[:3]:
        out.append(_f(f"이벤트 {reason} ×{fmt_num(r['count'])}", r["message"], "events", "warn"))

    for log in material["logs"]:
        lines = [ln for ln in (log.get("text") or "").splitlines() if _ERR_RE.search(ln)]
        if lines:
            out.append(_f(f"로그 {log['pod']}/{log['container']}" + (" (이전)" if log.get("previous") else ""),
                          lines[-1].strip(), "logs", "warn"))

    for ch in material["changes"][:3]:
        out.append(_f(f"{ch['detected_at'][:16].replace('T', ' ')} {ch['kind']}/{ch['name']} {ch['action']}",
                      ch.get("summary") or "", "changes"))

    rank = {"crit": 0, "warn": 1, "info": 2}
    return sorted(out, key=lambda f: rank[f["level"]])


def build_context(kind: str, ns: str, name: str, material: dict[str, Any], findings: list[dict[str, Any]]) -> IncidentContext:
    events = [KubeEvent(reason=e.get("reason") or "", message=(e.get("message") or "")[:500], count=int(e.get("count") or 1),
                        first_time=str(e.get("firstTimestamp") or ""), last_time=str(e.get("lastTimestamp") or ""),
                        type=e.get("type") or "Normal")
              for e in material["events"] if e.get("type") == "Warning"][:10]
    logs = "\n\n".join(f"--- {lg['pod']}/{lg['container']}{' (previous)' if lg.get('previous') else ''}\n{lg['text']}"
                       for lg in material["logs"])
    describe = [f"Target: {kind}/{ns}/{name}", "Findings:"]
    describe += [f"- [{f['level']}] {f['title']}: {f['evidence']}" for f in findings]
    return IncidentContext(pod_name=f"{kind}/{name}", namespace=ns, timestamp=datetime.utcnow().isoformat() + "Z",
                           events=events, current_logs=logs[-6000:], describe_output="\n".join(describe)[:4000])


# ── 조회 ─────────────────────────────────────────────────────────────────────

def _recent_changes(db: Session, cluster_id: Any, ns: str, owners: set[tuple[str, str]]) -> list[dict[str, Any]]:
    since = datetime.utcnow() - timedelta(days=_CHANGE_DAYS)
    rows = (db.query(K8sResourceChange)
            .filter(K8sResourceChange.cluster_id == cluster_id, K8sResourceChange.namespace == ns,
                    K8sResourceChange.detected_at >= since)
            .order_by(K8sResourceChange.detected_at.desc()).limit(500).all())
    return [{"kind": r.kind, "name": r.name, "action": r.action, "summary": r.summary,
             "detected_at": r.detected_at.isoformat() + "Z"}
            for r in rows if (r.kind, r.name) in owners][:10]


def _logs(core: Any, ns: str, pods: list[dict[str, Any]], errors: list[str]) -> list[dict[str, Any]]:
    out = []
    for p in [p for p in pods if pod_status(p)[1] != "ok"][:_LOG_PODS]:
        cs = _bad_container(p)
        if not cs:
            continue
        previous = bool(cs.get("restartCount"))
        try:
            text = core.read_namespaced_pod_log(_name(p), ns, container=cs.get("name"), tail_lines=_LOG_TAIL,
                                                previous=previous, _request_timeout=P._TIMEOUT)
        except Exception as exc:  # noqa: BLE001 — 로그 하나가 실패해도 나머지 근거로 계속
            errors.append(f"로그 {_name(p)}: {str(exc)[:120]}")
            continue
        out.append({"pod": _name(p), "container": cs.get("name"), "previous": previous, "text": (text or "")[-4000:]})
    return out


def load(db: Session, cluster_id: Any, api_client: Any, kind: str, ns: str, name: str) -> tuple[dict[str, Any], dict[str, Any]]:
    """(리소스, 근거). 리소스 조회 실패만 올리고, 근거 종류별 실패는 ``errors`` 에 남긴다."""
    core, apps = k8s.CoreV1Api(api_client), k8s.AppsV1Api(api_client)
    api, method = _READERS[kind]
    obj = json.loads(getattr(core if api == "core" else apps, method)(name, ns, _preload_content=False,
                                                                      _request_timeout=P._TIMEOUT).data)
    errors: list[str] = []

    def safe(label: str, fn: Any, default: Any) -> Any:
        try:
            return fn()
        except Exception as exc:  # noqa: BLE001
            errors.append(f"{label}: {str(exc)[:120]}")
            return default

    all_pods = safe("파드", lambda: P._items(core.list_namespaced_pod, ns), [])
    pods = target_pods(kind, obj, all_pods)
    pod_names = {_name(p) for p in pods}
    events = safe("이벤트", lambda: P._items(core.list_namespaced_event, ns), [])
    events = sorted([e for e in events if (e.get("involvedObject") or {}).get("name") in pod_names | {name}],
                    key=lambda e: str(e.get("lastTimestamp") or e.get("eventTime") or ""), reverse=True)[:30]

    def paths() -> list[dict[str, Any]]:
        net, disc = k8s.NetworkingV1Api(api_client), k8s.DiscoveryV1Api(api_client)
        ctx = {"services": {_name(s): s for s in P._items(core.list_namespaced_service, ns)},
               "endpointslices": P._items(disc.list_namespaced_endpoint_slice, ns),
               "pods": all_pods, "netpols": P._items(net.list_namespaced_network_policy, ns)}
        return service_chains(kind, obj, pods, ctx)

    owners = {(kind, name)} | ({owner_of(obj)} if kind == "pods" else set())
    material = {
        "pods": pods,
        "events": events,
        "logs": _logs(core, ns, pods, errors),
        "paths": safe("경로", paths, []),
        "changes": safe("변경 기록", lambda: _recent_changes(db, cluster_id, ns, owners), []),
        "errors": errors,
    }
    return obj, material
