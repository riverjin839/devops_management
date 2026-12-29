"""노드 OS(커널) 파라미터 감시 라우터.

- ``ingest_router`` : **JWT 없음**. 노드 에이전트(DaemonSet)가 Bearer ``NODE_PARAM_INGEST_TOKEN`` 으로 보고한다.
  토큰 미설정 시 **503 fail-closed**.
- ``router``        : JWT. 감시 규칙 CRUD, 노드별 현재 상태·변경 이력, 에이전트 설치 매니페스트, 설정.
  경로의 ``cluster_id`` 는 마운트 의존성(``enforce_cluster_access``)이 read/operate 를 판정하고,
  본문으로 클러스터를 받는 규칙 쓰기는 핸들러가 직접 판정한다.

판정 로직은 ``services/node_param_watch/`` 에 있다.
"""
from __future__ import annotations

import logging
import secrets
import time
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session

from app.auth.deps import get_cluster_scope, get_current_user, require_admin, require_operator
from app.config import settings
from app.database import get_db
from app.models import OsParamChange
from app.models.cluster import Cluster
from app.models.node_param_watch import NodeParamAgent, NodeParamWatchRule
from app.models.user import User
from app.services import audit_logger
from app.services.cluster_access import ClusterScope, require_cluster_access
from app.services.node_param_watch import rules as R
from app.services.node_param_watch import service as svc
from app.services.node_param_watch.manifest import render_manifest
from app.services.node_param_watch.settings import get_settings, is_backend_image, manifest_image, set_settings

logger = logging.getLogger(__name__)

ingest_router = APIRouter(prefix="/node-params", tags=["Node Params Ingest"])
router = APIRouter(prefix="/node-params", tags=["Node Params"])


# ── 수신 (에이전트) ──────────────────────────────────────────────────────────

def _verify_token(authorization: str = Header(default="")) -> None:
    expected = (settings.node_param_ingest_token or "").strip()
    if not expected:
        raise HTTPException(
            status_code=503,
            detail=(
                "노드 파라미터 수신 비활성화: NODE_PARAM_INGEST_TOKEN 이 설정되지 않았습니다. "
                "backend 환경변수에 토큰을 설정한 뒤 에이전트 Secret 에 같은 값을 넣으세요."
            ),
        )
    token = ""
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization.split(None, 1)[1].strip()
    if not secrets.compare_digest(token, expected):
        raise HTTPException(status_code=401, detail="수신 토큰이 올바르지 않습니다.")


class AgentReport(BaseModel):
    cluster: str = Field(..., min_length=1, max_length=253, description="클러스터 UUID 또는 이름")
    node: str = Field(..., min_length=1, max_length=253)
    host_ip: Optional[str] = Field(default=None, max_length=64)
    agent_version: Optional[str] = Field(default=None, max_length=32)
    collected_at: Optional[str] = None
    runtime: dict[str, Optional[str]] = Field(default_factory=dict)
    persistent: dict[str, dict[str, Any]] = Field(default_factory=dict)
    errors: list[str] = Field(default_factory=list, max_length=200)
    # 서비스 구성 설정 파일(containerd·kubelet) — {id: {sha256, path, content?(바뀐 때만), error?}}. 에이전트 1.1.0+
    files: dict[str, dict[str, Any]] = Field(default_factory=dict)
    # NIC 상태 — {interfaces: [...], errors: [...]}. 에이전트 1.2.0+ 가 응답의 nic 설정이 켜져 있을 때 보낸다.
    nic: Optional[dict[str, Any]] = None
    # 노드 메트릭 원문 — {boot_sec, sources}. 에이전트 2.2.0+ 가 응답의 metric_sources 를 읽어 보낸다.
    metrics: Optional[dict[str, Any]] = None


@ingest_router.post("/agent/report")
def agent_report(
    body: AgentReport,
    db: Session = Depends(get_db),
    _: None = Depends(_verify_token),
) -> dict[str, Any]:
    """에이전트 보고 1건 — 응답으로 다음 보고 주기와 감시 파라미터 목록을 돌려준다."""
    received = time.time()
    cluster = svc.resolve_cluster(db, body.cluster)
    if cluster is None:
        raise HTTPException(status_code=404, detail=f"클러스터 '{body.cluster}' 를 찾을 수 없습니다.")
    try:
        out = svc.handle_report(db, cluster, body.model_dump(exclude={"files", "nic", "metrics"}))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        logger.exception("node-param report 처리 실패 (%s/%s)", body.cluster, body.node)
        raise HTTPException(status_code=500, detail=f"보고 처리 실패: {exc}") from exc
    # 서비스 구성 — 설정 파일 보고(containerd·kubelet)는 변경 감지로, 실패해도 커널 파라미터 보고는 성공으로 둔다.
    from app.services.service_config import watch as W

    try:
        fres = W.ingest_agent_files(db, cluster, body.node, body.host_ip, body.files)
        out["files_stored"] = fres["stored"]
        out["file_errors"] = fres["errors"]
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        logger.warning("service-config 파일 보고 처리 실패 (%s/%s): %s", body.cluster, body.node, exc)
    out["files"] = W.agent_file_targets(db)
    # NIC 상태 — 실패해도 커널 파라미터 보고는 성공으로 둔다. 응답의 nic 설정으로 다음 주기 수집 대상을 정한다.
    from app.services.nic_watch import service as nic_svc
    from app.services.nic_watch.settings import agent_config as nic_agent_config
    from app.services.nic_watch.settings import get_effective as nic_effective

    if body.nic is not None:
        try:
            out["nic_interfaces"] = nic_svc.ingest(db, cluster, body.node, body.host_ip, body.agent_version,
                                                   body.collected_at, body.nic)
        except Exception as exc:  # noqa: BLE001
            db.rollback()
            logger.warning("nic 보고 처리 실패 (%s/%s): %s", body.cluster, body.node, exc)
    out["nic"] = nic_agent_config(nic_effective(db, cluster.id))  # 클러스터별 수집 대상(재정의 반영)
    from app.services.node_metrics import service as metric_svc

    try:
        defs = metric_svc.definitions(db, cluster.id)
        if body.metrics is not None:
            out["metrics"] = metric_svc.ingest(db, defs, cluster.id, body.node, body.metrics)
        out["metric_sources"] = metric_svc.agent_sources(defs, body.agent_version)
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        logger.warning("노드 메트릭 보고 처리 실패 (%s/%s): %s", body.cluster, body.node, exc)
    # 에이전트가 서버와의 시각 차이·왕복 시간을 잰다
    out["server_received"], out["server_sent"] = received, time.time()
    return out


def _agent_host_dirs(db: Session, cluster_id: UUID) -> list[str]:
    """에이전트에 읽기 전용으로 연결할 호스트 경로 — 서비스 구성 설정 파일 디렉터리 + 용량을 재는 파일시스템."""
    import posixpath

    from app.services.node_metrics.service import filesystem_mounts
    from app.services.service_config import watch as W

    return [posixpath.dirname(t["path"]) for t in W.agent_file_targets(db)] + filesystem_mounts(db, cluster_id)


# ── 설정 ─────────────────────────────────────────────────────────────────────

class SettingsUpdate(BaseModel):
    interval_sec: Optional[int] = Field(default=None, ge=15, le=3600)
    offline_minutes: Optional[int] = Field(default=None, ge=0, le=1440)
    agent_image: Optional[str] = Field(default=None, max_length=500)
    agent_namespace: Optional[str] = Field(default=None, max_length=63)
    ingest_base_url: Optional[str] = Field(default=None, max_length=500)
    tls_verify: Optional[bool] = None


def _settings_out(db: Session) -> dict[str, Any]:
    return {**get_settings(db), "token_configured": bool((settings.node_param_ingest_token or "").strip())}


@router.get("/settings")
def read_settings(db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    return _settings_out(db)


@router.put("/settings")
def update_settings(
    body: SettingsUpdate,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(require_admin),
) -> dict[str, Any]:
    if is_backend_image(body.agent_image or ""):
        raise HTTPException(status_code=400, detail="backend 이미지에는 에이전트가 없습니다 — node-agent 이미지를 지정하세요")
    patch = body.model_dump(exclude_unset=True)
    set_settings(db, patch)
    audit_logger.record(db, action="node_params.settings.update", actor=user, target_type="app_setting",
                        target_id="node_param_watch.settings", details={"fields": sorted(patch)}, request=request)
    return _settings_out(db)


# ── 규칙 ─────────────────────────────────────────────────────────────────────

class RuleInput(BaseModel):
    cluster_id: Optional[UUID] = None
    param: str = Field(..., min_length=1, max_length=R.PARAM_NAME_MAX)
    operator: str = "any"
    expected: Optional[str] = Field(default=None, max_length=500)
    node_pattern: Optional[str] = Field(default=None, max_length=500)
    severity: str = "warning"
    check_persistent: bool = True
    description: Optional[str] = Field(default=None, max_length=2000)
    enabled: bool = True

    @field_validator("param")
    @classmethod
    def _param(cls, v: str) -> str:
        v = v.strip().replace("/", ".")
        if not R.valid_param_name(v):
            raise ValueError("파라미터 이름은 sysctl 표기(예: net.core.somaxconn)여야 합니다.")
        return v

    @field_validator("operator")
    @classmethod
    def _op(cls, v: str) -> str:
        if v not in R.OPERATORS:
            raise ValueError(f"operator 는 {', '.join(R.OPERATORS)} 중 하나여야 합니다.")
        return v

    @field_validator("severity")
    @classmethod
    def _sev(cls, v: str) -> str:
        if v not in R.SEVERITIES:
            raise ValueError(f"severity 는 {', '.join(R.SEVERITIES)} 중 하나여야 합니다.")
        return v


def _check_expected_input(body: RuleInput) -> None:
    if body.operator == "any":
        return
    exp = (body.expected or "").strip()
    if not exp:
        raise HTTPException(status_code=422, detail="기준값을 입력하세요 (판정 방식이 '변경만 추적' 이 아니면 필수).")
    if body.operator in ("gte", "lte") and R._as_number(R.normalize_value(exp)) is None:  # noqa: SLF001
        raise HTTPException(status_code=422, detail="'이상'/'이하' 의 기준값은 숫자여야 합니다.")


def _rule_out(r: NodeParamWatchRule, names: dict[UUID, str]) -> dict[str, Any]:
    return {
        "id": str(r.id),
        "cluster_id": str(r.cluster_id) if r.cluster_id else None,
        "cluster_name": names.get(r.cluster_id) if r.cluster_id else None,
        "param": r.param,
        "operator": r.operator,
        "expected": r.expected,
        "node_pattern": r.node_pattern,
        "severity": r.severity,
        "check_persistent": r.check_persistent,
        "description": r.description,
        "enabled": r.enabled,
        "created_by": r.created_by,
        "updated_at": r.updated_at.isoformat() if r.updated_at else None,
    }


def _authorize_rule_write(db: Session, user: User, cluster_id: Optional[UUID]) -> None:
    """공통 규칙(모든 클러스터)은 admin, 클러스터 규칙은 그 클러스터 operate 권한."""
    if cluster_id is None:
        if user.role != "admin":
            raise HTTPException(status_code=403, detail="모든 클러스터에 적용되는 공통 규칙은 관리자만 바꿀 수 있습니다.")
        return
    require_cluster_access(db, user, cluster_id, "operate")
    if not db.query(Cluster.id).filter(Cluster.id == cluster_id).first():
        raise HTTPException(status_code=404, detail="클러스터를 찾을 수 없습니다.")


@router.get("/rules")
def list_rules(
    cluster_id: Optional[UUID] = Query(default=None, description="지정하면 공통 규칙 + 이 클러스터 규칙만"),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
    scope: ClusterScope = Depends(get_cluster_scope),
) -> dict[str, Any]:
    q = db.query(NodeParamWatchRule)
    if cluster_id is not None:
        require_cluster_access(db, user, cluster_id, "read")
        q = q.filter((NodeParamWatchRule.cluster_id.is_(None)) | (NodeParamWatchRule.cluster_id == cluster_id))
    rows = [r for r in q.order_by(NodeParamWatchRule.param.asc(), NodeParamWatchRule.created_at.asc()).all()
            if r.cluster_id is None or scope.visible(r.cluster_id)]
    names = {c.id: c.name for c in db.query(Cluster.id, Cluster.name).all()}
    return {
        "items": [_rule_out(r, names) for r in rows],
        "operators": [{"value": k, "label": v} for k, v in R.OPERATOR_LABELS.items()],
    }


@router.post("/rules", status_code=201)
def create_rule(
    body: RuleInput,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(require_operator),
) -> dict[str, Any]:
    _authorize_rule_write(db, user, body.cluster_id)
    _check_expected_input(body)
    row = NodeParamWatchRule(**body.model_dump(), created_by=user.username)
    db.add(row)
    db.commit()
    db.refresh(row)
    audit_logger.record(db, action="node_params.rule.create", actor=user, target_type="node_param_rule",
                        target_id=str(row.id), details={"param": row.param, "cluster_id": str(row.cluster_id or "")},
                        request=request)
    names = {c.id: c.name for c in db.query(Cluster.id, Cluster.name).all()}
    return _rule_out(row, names)


@router.put("/rules/{rule_id}")
def update_rule(
    rule_id: UUID,
    body: RuleInput,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(require_operator),
) -> dict[str, Any]:
    row = db.query(NodeParamWatchRule).filter(NodeParamWatchRule.id == rule_id).first()
    if row is None:
        raise HTTPException(status_code=404, detail="규칙을 찾을 수 없습니다.")
    _authorize_rule_write(db, user, row.cluster_id)
    if body.cluster_id != row.cluster_id:
        _authorize_rule_write(db, user, body.cluster_id)
    _check_expected_input(body)
    data = body.model_dump()
    changed = sorted(k for k, v in data.items() if getattr(row, k) != v)
    for k, v in data.items():
        setattr(row, k, v)
    db.commit()
    db.refresh(row)
    audit_logger.record(db, action="node_params.rule.update", actor=user, target_type="node_param_rule",
                        target_id=str(row.id), details={"param": row.param, "fields": changed}, request=request)
    names = {c.id: c.name for c in db.query(Cluster.id, Cluster.name).all()}
    return _rule_out(row, names)


@router.delete("/rules/{rule_id}", status_code=204)
def delete_rule(
    rule_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(require_operator),
):
    row = db.query(NodeParamWatchRule).filter(NodeParamWatchRule.id == rule_id).first()
    if row is None:
        raise HTTPException(status_code=404, detail="규칙을 찾을 수 없습니다.")
    _authorize_rule_write(db, user, row.cluster_id)
    param = row.param
    db.delete(row)
    db.commit()
    audit_logger.record(db, action="node_params.rule.delete", actor=user, target_type="node_param_rule",
                        target_id=str(rule_id), details={"param": param}, request=request)


# ── 클러스터별 조회 ──────────────────────────────────────────────────────────

def _cluster(db: Session, cluster_id: UUID) -> Cluster:
    c = db.query(Cluster).filter(Cluster.id == cluster_id).first()
    if c is None:
        raise HTTPException(status_code=404, detail="클러스터를 찾을 수 없습니다.")
    return c


@router.get("/clusters/{cluster_id}/nodes")
def cluster_nodes(cluster_id: UUID, db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    return svc.node_states(db, _cluster(db, cluster_id))


@router.get("/clusters/{cluster_id}/changes")
def cluster_changes(
    cluster_id: UUID,
    node: Optional[str] = Query(default=None, max_length=253),
    param: Optional[str] = Query(default=None, max_length=300),
    limit: int = Query(default=200, ge=1, le=1000),
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
) -> dict[str, Any]:
    """OS 파라미터 변경 이력 — 에이전트 감지분과 SSH 수집 비교(``kernel_param_drift``)분을 함께 보여준다."""
    _cluster(db, cluster_id)
    q = db.query(OsParamChange).filter(OsParamChange.cluster_id == cluster_id)
    if node:
        q = q.filter(OsParamChange.node == node)
    if param:
        q = q.filter(OsParamChange.param == param)
    rows = q.order_by(OsParamChange.detected_at.desc()).limit(limit).all()
    return {"items": [{
        "id": str(r.id),
        "node": r.node,
        "param": r.param,
        "old_value": r.old_value,
        "new_value": r.new_value,
        "change_type": r.change_type,
        "source": (r.extra or {}).get("source") or "ssh",
        "last_unchanged_at": (r.extra or {}).get("last_unchanged_at"),
        "detected_at": r.detected_at.isoformat() if r.detected_at else None,
    } for r in rows]}


@router.delete("/clusters/{cluster_id}/agents/{agent_id}", status_code=204)
def delete_agent(
    cluster_id: UUID,
    agent_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(require_operator),
):
    """없앤 노드의 에이전트를 목록에서 지운다(이력은 남긴다). 노드가 살아 있으면 다음 보고 때 다시 생긴다."""
    cluster = _cluster(db, cluster_id)
    agent = (db.query(NodeParamAgent)
             .filter(NodeParamAgent.id == agent_id, NodeParamAgent.cluster_id == cluster_id).first())
    if agent is None:
        raise HTTPException(status_code=404, detail="에이전트를 찾을 수 없습니다.")
    node = agent.node
    svc.remove_agent(db, cluster, agent)
    from app.services.nic_watch.service import remove_node as remove_nic_state
    from app.services.node_health.view import remove_node as remove_health
    from app.services.node_metrics.service import remove_node as remove_metrics

    remove_nic_state(db, cluster_id, node)
    remove_metrics(db, cluster_id, node)
    remove_health(db, cluster_id, node)
    audit_logger.record(db, action="node_params.agent.delete", actor=user, target_type="cluster",
                        target_id=str(cluster_id), details={"node": node}, request=request)


@router.get("/clusters/{cluster_id}/manifest")
def agent_manifest(
    cluster_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
) -> dict[str, Any]:
    """이 클러스터용 에이전트 설치 매니페스트(토큰은 자리표시자)."""
    from app.services.node_metrics.service import reads_pods

    cluster = _cluster(db, cluster_id)
    cfg = get_settings(db)
    base = cfg["ingest_base_url"] or str(request.base_url).rstrip("/") + "/api/v1"
    yaml_text = render_manifest(
        cluster_id=str(cluster.id), cluster_name=cluster.name, api_base_url=base,
        image=manifest_image(cfg["agent_image"], request.app.version), namespace=cfg["agent_namespace"], tls_verify=cfg["tls_verify"],
        config_dirs=_agent_host_dirs(db, cluster_id), pod_access=reads_pods(db, cluster_id),
    )
    return {
        "yaml": yaml_text,
        "api_base_url": base,
        "api_base_url_from_settings": bool(cfg["ingest_base_url"]),
        "token_configured": bool((settings.node_param_ingest_token or "").strip()),
    }
