"""화면(라우터)과 MCP 도구가 같이 쓰는 진입점 — 조회 실패는 ``AuditError`` 하나로 올린다."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.services.chart_maker import prometheus_url_for
from app.services.k8s_audit import best_practice as B
from app.services.k8s_audit import investigate as I
from app.services.k8s_audit import service_path as P
from app.services.k8s_audit import settings as S
from app.services.k8s_audit import upgrade as U
from app.services.k8s_client_pool import K8sClientError, get_api_client


class AuditError(Exception):
    pass


def _client(cluster: Any) -> Any:
    try:
        return get_api_client(cluster)
    except K8sClientError as exc:
        raise AuditError(str(exc)[:300]) from exc


def best_practices(db: Session, cluster: Any) -> dict[str, Any]:
    objects, pdbs, errors = B.load(_client(cluster))
    if errors and not objects:
        raise AuditError("; ".join(errors)[:300])
    out = B.audit(objects, pdbs, S.get_settings(db, B.RULE_KEYS))
    return {**out, "errors": errors, "scanned_at": datetime.now(timezone.utc).isoformat()}


def upgrade(cluster: Any, target: Optional[str]) -> dict[str, Any]:
    api = _client(cluster)
    try:
        current, git_version = U.server_minor(api)
    except Exception as exc:  # noqa: BLE001
        raise AuditError(f"API 서버 버전 조회 실패: {str(exc)[:200]}") from exc
    if current is None:
        raise AuditError(f"API 서버 버전을 해석하지 못했습니다: {git_version}")
    choices = [f"1.{m}" for m in range(current + 1, current + U.MAX_STEPS + 1)]
    want = U.minor_of(target) if target else current + 1
    if want is None or not current < want <= current + U.MAX_STEPS:
        raise AuditError(f"목표 버전은 {choices[0]} ~ {choices[-1]} 중 하나여야 합니다")
    prometheus = prometheus_url_for(cluster) if cluster.prometheus_enabled else None
    return {**U.analyze(api, current, git_version, want, prometheus), "choices": choices}


def service_path(cluster: Any, kind: str, namespace: str, name: str) -> dict[str, Any]:
    if kind not in P.KINDS:
        raise AuditError("경로 진단은 Ingress·Service 만 지원합니다")
    api = _client(cluster)
    try:
        return P.load(api, kind, namespace, name)
    except Exception as exc:  # noqa: BLE001
        raise AuditError(f"경로 진단 조회 실패: {str(exc)[:300]}") from exc


def investigate(db: Session, cluster: Any, kind: str, namespace: str, name: str) -> dict[str, Any]:
    """근거 수집 + 규칙 발견. 분석기 호출은 비동기라 라우터가 이어서 한다."""
    if kind not in I.KINDS:
        raise AuditError("조사는 Deployment·StatefulSet·DaemonSet·Pod·Service 만 지원합니다")
    api = _client(cluster)
    try:
        obj, material = I.load(db, cluster.id, api, kind, namespace, name)
    except Exception as exc:  # noqa: BLE001
        raise AuditError(f"조사 대상 조회 실패: {str(exc)[:300]}") from exc
    findings = I.build_findings(kind, obj, material)
    return {"material": material, "findings": findings,
            "context": I.build_context(kind, namespace, name, material, findings)}
