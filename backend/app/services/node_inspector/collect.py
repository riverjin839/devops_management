"""노드 사실 수집 — K8S API nodeInfo · 노드 파라미터 에이전트 보고(DB).

둘 다 실패해도 예외를 올리지 않고 사유를 돌려준다(fail-safe). 판정은 ``evaluate.py`` 가 한다.
SSH 수집(이름 해석·시간·THP·디스크 …)은 ``ssh_collect.py`` 가 ``ssh`` 블록으로 더한다.
"""
from __future__ import annotations

import logging
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.services import command_trace
from app.services.node_inspector.cross import group_of

_log = logging.getLogger(__name__)

_MASTER_ROLE_KEYS = ("node-role.kubernetes.io/control-plane", "node-role.kubernetes.io/master")
_ROLE_PREFIX = "node-role.kubernetes.io/"


def _roles(labels: dict[str, str]) -> list[str]:
    roles: list[str] = []
    if any(k in labels for k in _MASTER_ROLE_KEYS):
        roles.append("control-plane")
    for k in labels:
        if k.startswith(_ROLE_PREFIX) and k not in _MASTER_ROLE_KEYS:
            r = k.split("/", 1)[1]
            if r and r not in roles:
                roles.append(r)
    return sorted(set(roles or ["worker"]))


def parse_nodes(items: list[dict[str, Any]], compare_by: str = "role") -> dict[str, dict[str, Any]]:
    """K8S Node JSON 목록 → ``{node: api 사실}`` (순수 함수)."""
    out: dict[str, dict[str, Any]] = {}
    for n in items or []:
        meta = n.get("metadata") or {}
        name = meta.get("name")
        if not name:
            continue
        status = n.get("status") or {}
        info = status.get("nodeInfo") or {}
        labels = meta.get("labels") or {}
        roles = _roles(labels)
        ready = None
        for c in status.get("conditions") or []:
            if c.get("type") == "Ready":
                ready = c.get("status") == "True"
        ip = next((a.get("address") for a in status.get("addresses") or [] if a.get("type") == "InternalIP"), None)
        out[name] = {
            "roles": roles,
            "group": group_of(roles, compare_by),
            "internal_ip": ip,
            "ready": ready,
            "kubelet": info.get("kubeletVersion"),
            "runtime": info.get("containerRuntimeVersion"),
            "kernel": info.get("kernelVersion"),
            "os_image": info.get("osImage"),
            "kube_proxy": info.get("kubeProxyVersion") or None,
            "arch": info.get("architecture"),
            # 용량 — 라이프사이클 「노드 스펙이 설계와 같음」(services/lifecycle/probes.py) 이 쓴다.
            "cpu": (status.get("capacity") or {}).get("cpu"),
            "memory": (status.get("capacity") or {}).get("memory"),
        }
    return out


def fetch_api_nodes(cluster: Cluster, compare_by: str = "role") -> tuple[Optional[dict[str, dict]], Optional[str]]:
    """K8S 노드 목록(watch cache) → (사실, 실패 사유). 스레드에서 불러도 된다(DB 안 씀)."""
    try:
        from kubernetes import client as k8s_client

        from app.routers import k8s_resources as KR
        from app.services.k8s_raw import raw_call

        api = KR._api_client(cluster)
        command_trace.record("k8s-api", cluster.name, "GET /api/v1/nodes?resourceVersion=0")
        body = raw_call(k8s_client.CoreV1Api(api).list_node, timeout=KR._LIST_TIMEOUT, resource_version="0")
        data = body.to_dict() if hasattr(body, "to_dict") else {}
        return parse_nodes(data.get("items") or [], compare_by), None
    except Exception as e:  # noqa: BLE001
        msg = getattr(e, "detail", None) or str(e)
        _log.info("node inspector: K8S 노드 조회 실패 (%s)", str(msg)[:200])
        return None, f"K8S 노드 조회 실패: {str(msg)[:300]}"


def agent_facts(db: Session, cluster: Cluster) -> tuple[dict[str, dict[str, Any]], Optional[str]]:
    """노드 파라미터 에이전트 마지막 보고 → ``{node: agent 사실}``. OS 파라미터 감시 화면과 같은 판정(``node_states``)."""
    try:
        from app.services.node_param_watch.service import node_states

        view = node_states(db, cluster)
    except Exception as e:  # noqa: BLE001
        db.rollback()
        _log.info("node inspector: 에이전트 보고 조회 실패 (%s)", e)
        return {}, f"에이전트 보고 조회 실패: {str(e)[:300]}"
    out: dict[str, dict[str, Any]] = {}
    for n in view.get("nodes") or []:
        out[n["node"]] = {
            "state": n.get("state"),
            "version": n.get("agent_version"),
            "host_ip": n.get("host_ip"),
            "age_sec": n.get("last_seen_age_sec"),
            "snapshot_at": n.get("snapshot_at"),
            "params": {p["param"]: {k: p.get(k) for k in ("runtime", "persistent", "ok", "operator", "expected",
                                                          "reason", "reported", "persisted_ok")}
                       for p in n.get("params") or []},
        }
    return out, None


def merge_facts(api: Optional[dict[str, dict]], api_error: Optional[str],
                agent: dict[str, dict], agent_error: Optional[str]) -> dict[str, dict[str, Any]]:
    """노드별 사실 묶기 — K8S 노드 ∪ 에이전트 보고 노드. 없는 쪽은 ``errors`` 에 사유."""
    nodes = set(api or {}) | set(agent or {})
    out: dict[str, dict[str, Any]] = {}
    for n in sorted(nodes):
        fact: dict[str, Any] = {"errors": {}}
        if api and n in api:
            fact["api"] = api[n]
        else:
            fact["errors"]["api"] = api_error or "K8S API 에 없는 노드"
        if n in (agent or {}):
            fact["agent"] = agent[n]
        else:
            fact["errors"]["agent"] = agent_error or "에이전트 보고 없음"
        out[n] = fact
    return out
