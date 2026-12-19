"""K8S 인스펙터 「모범 사례」「업그레이드 영향」과 상세 서랍 「경로」 — 전부 K8S API 조회 전용.

경로의 ``cluster_id`` 는 마운트 의존성(``enforce_cluster_access``)이 read 를 판정한다. 감사 설정 저장은 admin.
"""
from __future__ import annotations

from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.auth.deps import require_admin
from app.database import get_db
from app.models import Cluster
from app.models.user import User
from app.services import audit_logger
from app.services.k8s_audit import best_practice as B
from app.services.k8s_audit import service as A
from app.services.k8s_audit import settings as S

router = APIRouter(tags=["k8s-audit"])


def _cluster(db: Session, cluster_id: UUID) -> Cluster:
    c = db.query(Cluster).filter(Cluster.id == cluster_id).first()
    if c is None:
        raise HTTPException(status_code=404, detail="클러스터를 찾을 수 없습니다.")
    return c


@router.get("/k8s/{cluster_id}/audit/best-practices")
def best_practices(cluster_id: UUID, db: Session = Depends(get_db)) -> dict[str, Any]:
    try:
        return A.best_practices(db, _cluster(db, cluster_id))
    except A.AuditError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.get("/k8s/{cluster_id}/audit/upgrade")
def upgrade_impact(cluster_id: UUID, target: Optional[str] = Query(None, max_length=16),
                   db: Session = Depends(get_db)) -> dict[str, Any]:
    try:
        return A.upgrade(_cluster(db, cluster_id), target)
    except A.AuditError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.get("/k8s/{cluster_id}/resources/{kind}/{namespace}/{name}/path")
def service_path(cluster_id: UUID, kind: str, namespace: str, name: str,
                 db: Session = Depends(get_db)) -> dict[str, Any]:
    try:
        return A.service_path(_cluster(db, cluster_id), kind, namespace, name)
    except A.AuditError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


class AuditSettingsIn(BaseModel):
    excluded_namespaces: Optional[list[str]] = None
    disabled_rules: Optional[list[str]] = None


@router.get("/k8s-audit/settings")
def get_audit_settings(db: Session = Depends(get_db)) -> dict[str, Any]:
    return {**S.get_settings(db, B.RULE_KEYS), "rules": B.rule_list()}


@router.put("/k8s-audit/settings")
def put_audit_settings(body: AuditSettingsIn, db: Session = Depends(get_db),
                       user: User = Depends(require_admin)) -> dict[str, Any]:
    value = S.set_settings(db, body.model_dump(exclude_none=True), B.RULE_KEYS)
    audit_logger.record(db, action="k8s_audit.settings.update", actor=user, target_type="app_setting",
                        target_id=S.SETTINGS_KEY, details=value)
    return {**value, "rules": B.rule_list()}
