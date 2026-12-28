"""시트 ↔ PEP 데이터 연결 (읽기 전용).

- ``load_source`` — 클러스터·노드 목록을 표(머리글 + 행)로. 화면이 새 시트로 넣고 편집은 시트 안에서만 한다
  (원본 데이터는 바꾸지 않는다). 사용자가 볼 수 있는 클러스터만(``cluster_access``).
- ``prom_value`` — ``=PEP.PROM("쿼리", "클러스터")`` 즉시 쿼리 값 하나. Fail-safe: 모든 실패는 ``error`` 에
  사유를 담아 돌려준다(HTTP 500 없음 — backend/CLAUDE.md §Fail-Safe External Services).
"""
from __future__ import annotations

import logging
from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models import Cluster
from app.models.infra_node import InfraNode
from app.models.user import User
from app.services.cluster_access import cluster_access_level

logger = logging.getLogger(__name__)

SOURCE_KINDS = ("clusters", "nodes")
MAX_ROWS = 20_000

_CLUSTER_COLS = [
    ("name", "클러스터"), ("status", "상태"), ("operation_level", "운영 레벨"), ("region", "지역"),
    ("api_endpoint", "API 주소"), ("node_count", "노드 수"), ("max_pod", "노드당 최대 Pod"),
    ("cidr", "노드 CIDR"), ("pod_cidr", "Pod CIDR"), ("svc_cidr", "Service CIDR"), ("description", "설명"),
]
_NODE_COLS = [
    ("cluster", "클러스터"), ("hostname", "호스트명"), ("role", "역할"), ("ip_address", "관리 IP"),
    ("cpu_cores", "CPU 코어"), ("ram_gb", "메모리(GB)"), ("disk_gb", "디스크(GB)"), ("os_info", "OS"),
    ("rack_name", "랙"), ("switch_name", "스위치"), ("notes", "메모"),
]


def _visible_clusters(db: Session, user: User) -> list[Cluster]:
    rows = db.query(Cluster).order_by(Cluster.seq, Cluster.name).all()
    return [c for c in rows if cluster_access_level(db, user, c.id) is not None]


def _cell(v: Any) -> Any:
    if v is None:
        return None
    if isinstance(v, (str, int, float, bool)):
        return v
    return getattr(v, "value", None) or str(v)


def load_source(db: Session, user: User, kind: str, cluster_id: UUID | None = None) -> dict:
    clusters = _visible_clusters(db, user)
    if cluster_id is not None:
        clusters = [c for c in clusters if c.id == cluster_id]
        if not clusters:
            raise HTTPException(status_code=404, detail="클러스터를 찾을 수 없거나 볼 권한이 없습니다")
    if kind == "clusters":
        cols = _CLUSTER_COLS
        rows = [[_cell(getattr(c, k, None)) for k, _ in cols] for c in clusters]
        title = "클러스터"
    else:
        cols = _NODE_COLS
        names = {c.id: c.name for c in clusters}
        nodes = db.query(InfraNode).filter(InfraNode.cluster_id.in_(list(names) or [None])) \
            .order_by(InfraNode.cluster_id, InfraNode.hostname).limit(MAX_ROWS).all()
        rows = [[names.get(n.cluster_id) if k == "cluster" else _cell(getattr(n, k, None)) for k, _ in cols] for n in nodes]
        title = "노드"
    return {"kind": kind, "title": title, "columns": [label for _, label in cols], "rows": rows[:MAX_ROWS],
            "truncated": len(rows) > MAX_ROWS}


async def prom_value(db: Session, user: User, query: str, cluster_name: str | None) -> dict:
    from app.services.k8s_efficiency.prometheus import service_for_cluster
    from app.services.prometheus_service import aclose_if_private, prometheus_service

    svc = prometheus_service
    if cluster_name:
        cluster = db.query(Cluster).filter(Cluster.name == cluster_name).first()
        if cluster is None or cluster_access_level(db, user, cluster.id) is None:
            return {"value": None, "error": f"클러스터 '{cluster_name}' 을(를) 찾을 수 없거나 볼 권한이 없습니다"}
        svc = service_for_cluster(cluster)
        if svc is None:
            return {"value": None, "error": f"'{cluster_name}' 은(는) Prometheus 연동이 꺼져 있습니다(클러스터 설정)"}
    try:
        res = await svc.query(query)
    except Exception as e:  # noqa: BLE001 — fail-safe
        logger.warning("sheet PEP.PROM failed: %s", e)
        return {"value": None, "error": f"Prometheus 조회 실패 — {type(e).__name__}: {e}"}
    finally:
        if svc is not prometheus_service:
            await aclose_if_private(svc)
    if res.get("status") != "ok":
        return {"value": None, "error": res.get("error") or "Prometheus 에 닿지 않았습니다"}
    if res.get("value") is not None:
        return {"value": res["value"], "error": None}
    results = res.get("results") or []
    if not results:
        return {"value": None, "error": "결과가 비어 있습니다 — 쿼리 대상이 없습니다"}
    if len(results) > 1:
        return {"value": None, "error": f"결과가 {len(results):,}개입니다 — sum() 등으로 값 하나가 되게 묶어 주세요"}
    return {"value": results[0].get("value"), "error": None}
