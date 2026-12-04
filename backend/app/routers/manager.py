"""DevOps Manager 홈(`/manager`) — 여러 클러스터 상태를 한 화면에.

- ``GET /manager/overview``           클러스터별 K8S 서비스·노드 OS·점검·알람 집계(읽기 전용, 새 수집 없음)
- ``GET /manager/charts?range=1h``    클러스터별 차트 시계열(Prometheus 범위 질의, 연동 꺼진 클러스터는 offline)
- ``GET /manager/settings``           차트 정의(AppSetting ``manager.charts``)
- ``PUT /manager/settings``           차트 정의 저장(admin, 감사)

볼 수 없는 클러스터(사용자 지정·테넌트)는 빠진다 — ``get_cluster_scope``.
"""
from __future__ import annotations

from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth.deps import get_cluster_scope, get_current_user, require_admin
from app.database import get_db
from app.models.user import User
from app.services import audit_logger
from app.services import manager_overview as M

router = APIRouter(prefix="/manager", tags=["manager"])


@router.get("/overview")
def get_overview(db: Session = Depends(get_db), scope=Depends(get_cluster_scope)) -> dict[str, Any]:
    return M.overview(db, scope.visible)


@router.get("/charts")
async def get_charts(
    range: str = Query("1h"),
    db: Session = Depends(get_db),
    scope=Depends(get_cluster_scope),
) -> dict[str, Any]:
    try:
        return await M.charts(db, scope.visible, range)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


class ChartDef(BaseModel):
    key: str = Field(default="", max_length=40)
    title: str = Field(min_length=1, max_length=60)
    unit: str = Field(default="", max_length=16)
    max: Optional[float] = None
    promql: str = Field(min_length=1, max_length=2000)


class ChartSettings(BaseModel):
    charts: list[ChartDef] = Field(max_length=M.MAX_CHARTS)


@router.get("/settings")
def read_settings(db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    return {"charts": M.get_charts(db), "defaults": M.DEFAULT_CHARTS}


@router.put("/settings")
def write_settings(
    body: ChartSettings,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(require_admin),
) -> dict[str, Any]:
    try:
        charts = M.set_charts(db, [c.model_dump() for c in body.charts])
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    audit_logger.record(db, action="manager.settings.update", actor=user, target_type="app_setting",
                        target_id=M.CHARTS_KEY, details={"charts": [c["key"] for c in charts]}, request=request)
    return {"charts": charts, "defaults": M.DEFAULT_CHARTS}
