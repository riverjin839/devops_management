"""노드 허브 — Manager 클러스터 화면 ▸ 노드(`/manager/clusters/:clusterId/nodes`).

- ``GET  /clusters/{cluster_id}/node-overview``                 노드 한 행 집계(K8S·에이전트·알람·DC 위치·유지보수)
- ``GET  /clusters/{cluster_id}/maintenance``                   유지보수 창 목록(진행 중·예정·최근 종료)
- ``POST /clusters/{cluster_id}/maintenance``                   유지보수 시작(operator)
- ``POST /clusters/{cluster_id}/maintenance/{window_id}/end``   유지보수 종료(operator)

`_cluster_scoped` 로 마운트 — 경로의 ``cluster_id`` 에 조회 read, 변경 operate 권한을 강제한다.
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth.deps import get_current_user, require_operator
from app.database import get_db
from app.models.cluster import Cluster
from app.models.maintenance_window import MaintenanceWindow
from app.models.user import User
from app.services import audit_logger
from app.services import maintenance as M
from app.services import node_hub as H

_log = logging.getLogger(__name__)

router = APIRouter(tags=["node-hub"])


def _cluster(db: Session, cluster_id: UUID) -> Cluster:
    c = db.query(Cluster).filter(Cluster.id == cluster_id).first()
    if c is None:
        raise HTTPException(status_code=404, detail="클러스터를 찾을 수 없습니다.")
    return c


def _naive_utc(v: Optional[datetime]) -> Optional[datetime]:
    """프런트는 ISO(타임존 포함)로 보낸다 — DB 는 naive UTC 로 저장한다."""
    if v is None:
        return None
    if v.tzinfo is not None:
        v = v.astimezone(timezone.utc).replace(tzinfo=None)
    return v


@router.get("/clusters/{cluster_id}/node-overview")
def node_overview(
    cluster_id: UUID,
    refresh: bool = False,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
) -> dict[str, Any]:
    cluster = _cluster(db, cluster_id)
    items, k8s_error, cache = H.fetch_k8s_nodes(cluster, refresh=refresh)
    try:
        body = H.build_overview(db, cluster, items, k8s_error)
    except Exception as e:  # noqa: BLE001
        db.rollback()
        _log.exception("node overview 집계 실패")
        raise HTTPException(status_code=500, detail=f"노드 집계 실패: {type(e).__name__}: {str(e)[:300]}") from e
    return {**body, **cache}


@router.get("/clusters/{cluster_id}/maintenance")
def list_maintenance(
    cluster_id: UUID,
    days: int = Query(default=7, ge=1, le=90, description="종료된 창은 최근 N일만"),
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
) -> dict[str, Any]:
    _cluster(db, cluster_id)
    now = datetime.utcnow()
    since = now - timedelta(days=days)
    rows = (
        db.query(MaintenanceWindow)
        .filter(MaintenanceWindow.cluster_id == cluster_id, MaintenanceWindow.ends_at >= since)
        .order_by(MaintenanceWindow.starts_at.desc())
        .limit(200)
        .all()
    )
    items = [M.serialize(w, now) for w in rows]
    order = {"active": 0, "scheduled": 1, "ended": 2}
    items.sort(key=lambda x: (order.get(x["state"], 9), x["ends_at"] or ""))
    return {"items": items, "settings": M.get_settings(db)}


class MaintenanceCreate(BaseModel):
    scope: str = Field(default="node", pattern="^(node|cluster)$")
    target: Optional[str] = Field(default=None, max_length=500)
    reason: str = Field(min_length=1, max_length=2000)
    starts_at: Optional[datetime] = None
    ends_at: datetime
    suppress_alerts: bool = True
    exclude_bulk: bool = True


@router.post("/clusters/{cluster_id}/maintenance", status_code=201)
def create_maintenance(
    cluster_id: UUID,
    body: MaintenanceCreate,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(require_operator),
) -> dict[str, Any]:
    cluster = _cluster(db, cluster_id)
    try:
        w = M.create_window(
            db, cluster.id, scope=body.scope, target=body.target, reason=body.reason,
            starts_at=_naive_utc(body.starts_at), ends_at=_naive_utc(body.ends_at),
            suppress_alerts=body.suppress_alerts, exclude_bulk=body.exclude_bulk, actor=user.username,
        )
    except M.MaintenanceError as e:
        db.rollback()
        raise HTTPException(status_code=422, detail=str(e)) from e
    db.commit()
    audit_logger.record(db, action="maintenance.start", actor=user, target_type="cluster", target_id=str(cluster.id),
                        details={"scope": w.scope, "target": w.target, "ends_at": w.ends_at.isoformat(),
                                 "reason": w.reason[:200], "suppress_alerts": w.suppress_alerts,
                                 "exclude_bulk": w.exclude_bulk}, request=request)
    return M.serialize(w)


@router.post("/clusters/{cluster_id}/maintenance/{window_id}/end")
def end_maintenance(
    cluster_id: UUID,
    window_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(require_operator),
) -> dict[str, Any]:
    _cluster(db, cluster_id)
    w = db.query(MaintenanceWindow).filter(MaintenanceWindow.id == window_id,
                                           MaintenanceWindow.cluster_id == cluster_id).first()
    if w is None:
        raise HTTPException(status_code=404, detail="유지보수를 찾을 수 없습니다.")
    try:
        M.end_window(w, user.username)
    except M.MaintenanceError as e:
        raise HTTPException(status_code=409, detail=str(e)) from e
    db.commit()
    audit_logger.record(db, action="maintenance.end", actor=user, target_type="cluster", target_id=str(cluster_id),
                        details={"window_id": str(w.id), "scope": w.scope, "target": w.target}, request=request)
    return M.serialize(w)
