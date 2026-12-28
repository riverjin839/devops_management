"""K8S 노드 목록 읽기 — Ready 여부와 에이전트 없는 노드를 판정할 입력. 못 읽으면 직전 목록과 사유를 남긴다(fail-safe)."""
from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.models.node_health import NodeHealthCluster

logger = logging.getLogger(__name__)
_TIMEOUT = (5, 30)


def cluster_row(db: Session, cluster_id: Any) -> NodeHealthCluster:
    from sqlalchemy.dialects.postgresql import insert

    db.execute(insert(NodeHealthCluster).values(cluster_id=cluster_id).on_conflict_do_nothing())
    return db.get(NodeHealthCluster, cluster_id)


def _iso(text: Optional[str]) -> Optional[str]:
    """``2026-01-02T03:04:05Z`` → UTC naive ISO."""
    return datetime.fromisoformat(text.replace("Z", "+00:00")).astimezone(timezone.utc).replace(tzinfo=None).isoformat() if text else None


def summarize(items: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for n in items:
        meta = n.get("metadata") or {}
        created = _iso(meta.get("creationTimestamp"))
        ready = next((c for c in (n.get("status") or {}).get("conditions") or [] if c.get("type") == "Ready"), None)
        out[meta["name"]] = {
            "ready": bool(ready and ready.get("status") == "True"),
            "since": _iso((ready or {}).get("lastTransitionTime")) or created,
            "reason": (ready or {}).get("reason") or "Ready 조건 없음",
            "created": created,
        }
    return out


def _fetch(cluster: Cluster) -> dict[str, dict[str, Any]]:
    from kubernetes import client

    from app.services.k8s_client_pool import get_api_client

    resp = client.CoreV1Api(get_api_client(cluster)).list_node(resource_version="0", _preload_content=False, _request_timeout=_TIMEOUT)
    return summarize(json.loads(resp.data).get("items") or [])


def observe(db: Session, cluster: Cluster) -> Optional[str]:
    """목록을 새로 읽어 저장한다. 실패하면 사유를 돌려준다."""
    error = None
    nodes: dict[str, dict[str, Any]] = {}
    try:
        nodes = _fetch(cluster)
        if not nodes:
            error = "K8S 노드 목록이 비어 있습니다"
    except Exception as exc:  # noqa: BLE001 — 닿지 않는 클러스터가 있어도 나머지 판정은 계속한다
        error = f"K8S 노드 조회 실패: {str(exc)[:300]}"
        logger.info("node health: %s — %s", cluster.name, error)
    row = cluster_row(db, cluster.id)
    row.k8s_error = error
    if not error:
        row.k8s_nodes, row.k8s_at = nodes, datetime.utcnow()
    db.commit()
    return error
