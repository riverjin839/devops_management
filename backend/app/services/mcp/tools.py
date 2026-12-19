"""MCP 도구 — 전부 조회 전용. 토큰 소유자가 read 권한을 가진 클러스터만 다룬다.

도구 결과는 화면과 같은 서비스(``k8s_audit``·``k8s_changes``)에서 나온다. Secret 값은 해시로만 나간다.
"""
from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any, Callable
from uuid import UUID

from sqlalchemy.orm import Session

from app.models import Cluster
from app.models.k8s_change import K8sResourceChange
from app.models.user import User
from app.services.cluster_access import has_cluster_access
from app.services.k8s_audit import service as A
from app.services.k8s_changes.compare import read_normalized
from app.services.k8s_changes.relations import SUPPORTED as RESOURCE_KINDS
from app.services.k8s_client_pool import K8sClientError, get_api_client


class ToolError(Exception):
    pass


_CLUSTER = {"type": "string", "description": "클러스터 이름 또는 ID (list_clusters 결과)"}


def _visible(db: Session, user: User) -> list[Cluster]:
    return [c for c in db.query(Cluster).order_by(Cluster.name).all() if has_cluster_access(db, user, c.id, "read")]


def _cluster(db: Session, user: User, ref: Any) -> Cluster:
    ref = str(ref or "").strip()
    if not ref:
        raise ToolError("cluster 가 필요합니다")
    try:
        c = db.query(Cluster).filter(Cluster.id == UUID(ref)).first()
    except ValueError:
        c = db.query(Cluster).filter(Cluster.name == ref).first()
    if c is None or not has_cluster_access(db, user, c.id, "read"):
        raise ToolError(f"클러스터 {ref} 를 찾을 수 없거나 볼 권한이 없습니다")
    return c


def _str(args: dict[str, Any], key: str) -> str:
    v = str(args.get(key) or "").strip()
    if not v:
        raise ToolError(f"{key} 가 필요합니다")
    return v


def list_clusters(db: Session, user: User, _args: dict[str, Any]) -> Any:
    return [{"id": str(c.id), "name": c.name, "status": c.status} for c in _visible(db, user)]


def get_resource(db: Session, user: User, args: dict[str, Any]) -> Any:
    kind = _str(args, "kind")
    if kind not in RESOURCE_KINDS:
        raise ToolError(f"kind 는 {', '.join(sorted(RESOURCE_KINDS))} 중 하나입니다")
    c = _cluster(db, user, args.get("cluster"))
    try:
        body = read_normalized(get_api_client(c), kind, _str(args, "namespace"), _str(args, "name"))
    except K8sClientError as exc:
        raise ToolError(str(exc)[:300]) from exc
    if body is None:
        raise ToolError("리소스가 없습니다")
    return body


def list_changes(db: Session, user: User, args: dict[str, Any]) -> Any:
    c = _cluster(db, user, args.get("cluster"))
    hours = min(max(int(args.get("hours") or 24), 1), 24 * 14)
    q = db.query(K8sResourceChange).filter(K8sResourceChange.cluster_id == c.id,
                                           K8sResourceChange.detected_at >= datetime.utcnow() - timedelta(hours=hours))
    if args.get("namespace"):
        q = q.filter(K8sResourceChange.namespace == str(args["namespace"]))
    rows = q.order_by(K8sResourceChange.detected_at.desc()).limit(200).all()
    return [{"kind": r.kind, "namespace": r.namespace, "name": r.name, "action": r.action, "summary": r.summary,
             "manager": r.manager, "detected_at": r.detected_at.isoformat() + "Z"} for r in rows]


def best_practices(db: Session, user: User, args: dict[str, Any]) -> Any:
    out = A.best_practices(db, _cluster(db, user, args.get("cluster")))
    return {"findings": out["findings"], "passed_count": len(out["passed"]), "errors": out["errors"]}


def upgrade_impact(db: Session, user: User, args: dict[str, Any]) -> Any:
    return A.upgrade(_cluster(db, user, args.get("cluster")), args.get("target") or None)


def service_path(db: Session, user: User, args: dict[str, Any]) -> Any:
    c = _cluster(db, user, args.get("cluster"))
    return A.service_path(c, _str(args, "kind"), _str(args, "namespace"), _str(args, "name"))


# 이름 → (설명, 입력 스키마, 실행)
TOOLS: dict[str, tuple[str, dict[str, Any], Callable[[Session, User, dict[str, Any]], Any]]] = {
    "list_clusters": ("볼 수 있는 클러스터 목록", {"type": "object", "properties": {}}, list_clusters),
    "get_resource": (
        "리소스 정의(spec). Secret 값은 해시로만 나옵니다",
        {"type": "object", "required": ["cluster", "kind", "namespace", "name"], "properties": {
            "cluster": _CLUSTER, "kind": {"type": "string", "enum": sorted(RESOURCE_KINDS)},
            "namespace": {"type": "string"}, "name": {"type": "string"}}},
        get_resource),
    "list_changes": (
        "최근 리소스 변경 기록(최대 200건)",
        {"type": "object", "required": ["cluster"], "properties": {
            "cluster": _CLUSTER, "hours": {"type": "integer", "minimum": 1, "maximum": 336, "default": 24},
            "namespace": {"type": "string"}}},
        list_changes),
    "best_practices": (
        "워크로드 모범 사례 감사 결과(위험·주의)",
        {"type": "object", "required": ["cluster"], "properties": {"cluster": _CLUSTER}},
        best_practices),
    "upgrade_impact": (
        "목표 버전까지 올릴 때 제거되는 API 사용·kubelet 버전 차이",
        {"type": "object", "required": ["cluster"], "properties": {
            "cluster": _CLUSTER, "target": {"type": "string", "description": "예: 1.32 — 비우면 다음 minor"}}},
        upgrade_impact),
    "service_path": (
        "Ingress·Service 에서 Pod 까지 경로를 구간별로 진단",
        {"type": "object", "required": ["cluster", "kind", "namespace", "name"], "properties": {
            "cluster": _CLUSTER, "kind": {"type": "string", "enum": ["ingresses", "services"]},
            "namespace": {"type": "string"}, "name": {"type": "string"}}},
        service_path),
}
TOOL_NAMES = tuple(TOOLS)


def call(db: Session, user: User, name: str, args: dict[str, Any]) -> Any:
    """도구 실행. 사용자에게 보일 실패는 ``ToolError`` 로 올린다."""
    try:
        return TOOLS[name][2](db, user, args)
    except A.AuditError as exc:
        raise ToolError(str(exc)) from exc
    except (TypeError, ValueError) as exc:
        raise ToolError(f"인자가 올바르지 않습니다: {str(exc)[:200]}") from exc
