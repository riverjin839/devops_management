"""클러스터 라이프사이클(Day 0~3) 개요 라우터 — DevOps Manager ▸ 라이프사이클 탭.

단계별 수·문제는 K8S 인스펙터 DAY 그룹 결과(저장된 것만)로 센다. 판정·실행·단계 전환은 ``routers/inspector.py``.
"""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.auth.deps import get_cluster_scope
from app.database import get_db
from app.models.cluster import Cluster
from app.services.lifecycle import service as svc

router = APIRouter(prefix="/lifecycle", tags=["Lifecycle"])


@router.get("/overview")
def get_overview(db: Session = Depends(get_db), scope=Depends(get_cluster_scope)) -> dict[str, Any]:
    clusters = [c for c in db.query(Cluster).order_by(Cluster.name).all() if scope.visible(c.id)]
    return svc.overview(db, clusters)
