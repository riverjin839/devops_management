"""노드 목록(선택 창·대상 계산)."""
from __future__ import annotations

from typing import Any

from kubernetes import client as k8s

from app.models.cluster import Cluster
from app.services import command_trace
from app.services.k8s_client_pool import get_api_client
from app.services.k8s_raw import raw_call

_CP_LABELS = ("node-role.kubernetes.io/control-plane", "node-role.kubernetes.io/master")


class NodeListError(Exception):
    pass


def list_nodes(cluster: Cluster) -> list[dict[str, Any]]:
    """[{name, role, ip, ready, labels}] — 조회 실패는 ``NodeListError``."""
    try:
        api = k8s.CoreV1Api(get_api_client(cluster))
        command_trace.record("k8s-api", cluster.name, "GET /api/v1/nodes")
        items = raw_call(api.list_node, timeout=20, resource_version="0").to_dict().get("items") or []
    except Exception as e:  # noqa: BLE001
        raise NodeListError(f"K8S 노드 조회 실패: {str(getattr(e, 'reason', None) or e)[:300]}") from e
    out = []
    for n in items:
        meta, status = n.get("metadata") or {}, n.get("status") or {}
        labels = meta.get("labels") or {}
        ip = next((a.get("address") for a in status.get("addresses") or [] if a.get("type") == "InternalIP"), None)
        ready = any(c.get("type") == "Ready" and c.get("status") == "True" for c in status.get("conditions") or [])
        out.append({"name": meta.get("name"), "role": "control-plane" if any(k in labels for k in _CP_LABELS) else "worker",
                    "ip": ip, "ready": ready, "labels": labels})
    return sorted(out, key=lambda n: n["name"])


def select(job: Any, nodes: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], list[str]]:
    """작업의 대상 범위 → (대상 노드, 클러스터에 없는 고른 이름). 「전체」·「역할」은 실행 시점의 목록을 쓴다."""
    if job.target_mode == "pick":
        by_name = {n["name"]: n for n in nodes}
        return ([by_name[n] for n in job.target_nodes if n in by_name],
                [n for n in job.target_nodes if n not in by_name])
    if job.target_mode == "role":
        return [n for n in nodes if n["role"] == job.target_role], []
    return nodes, []
