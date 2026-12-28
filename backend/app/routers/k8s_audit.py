"""K8S 인스펙터 「권장 설정 점검」「업그레이드 영향」과 상세 서랍 「경로」 — 전부 K8S API 조회 전용.

경로의 ``cluster_id`` 는 마운트 의존성(``enforce_cluster_access``)이 read 를 판정한다. 감사 설정 저장은 admin.
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.auth.deps import get_current_user, require_admin
from app.database import get_db
from app.models import Cluster
from app.models.user import User
from app.services import audit_logger
from app.services.k8s_audit import best_practice as B
from app.services.k8s_audit import service as A
from app.services.k8s_audit import settings as S
from app.services.analyzers import get_analyzer
from app.services.llm.service import llm_tenant_context
from app.services.tenant_scope import resolve_llm_tenant

logger = logging.getLogger(__name__)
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


@router.get("/k8s/{cluster_id}/resources/{kind}/{namespace}/{name}/investigate")
async def investigate(cluster_id: UUID, kind: str, namespace: str, name: str, request: Request,
                      db: Session = Depends(get_db), user: User = Depends(get_current_user)) -> dict[str, Any]:
    """읽기 전용 근거 수집 → 규칙 발견 → 분석기 결론·제안. 클러스터를 바꾸지 않는다."""
    cluster = _cluster(db, cluster_id)
    target = f"{kind}/{namespace}/{name}"
    try:
        found = await run_in_threadpool(A.investigate, db, cluster, kind, namespace, name)
    except A.AuditError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    analyzer_error = None
    try:
        with llm_tenant_context(resolve_llm_tenant(db, user)):
            result = await get_analyzer(db).analyze(found["context"])
    except Exception as exc:  # noqa: BLE001 — 분석기가 죽어도 근거·발견은 돌려준다
        result, analyzer_error = None, f"{type(exc).__name__}: {str(exc)[:200]}"
    try:
        audit_logger.record(db, action="k8s.investigate", actor=user, target_type="cluster", target_id=str(cluster_id),
                            status="failure" if analyzer_error else "success", request=request,
                            details={"target": target, "findings": len(found["findings"]),
                                     "analyzer": result.analyzed_by if result else None,
                                     "degraded": bool(result and result.degraded), "error": analyzer_error})
    except Exception as exc:  # noqa: BLE001 — 감사 실패가 응답을 막으면 안 된다
        logger.warning("k8s.investigate 감사 기록 실패 — 무시: %s", exc)
    material = found["material"]
    return {
        "target": {"kind": kind, "namespace": namespace, "name": name},
        "conclusion": result.root_cause if result else "",
        "severity": result.severity if result else None,
        "confidence": result.confidence if result else None,
        "analyzed_by": result.analyzed_by if result else None,
        "degraded": bool(result.degraded) if result else True,
        "degraded_reason": (result.degraded_reason if result else f"분석기 호출 실패 — {analyzer_error}"),
        "actions": list(result.suggested_actions) if result else [],
        "findings": found["findings"],
        "errors": material["errors"],
        "investigated_at": datetime.now(timezone.utc).isoformat(),
    }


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
