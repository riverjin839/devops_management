"""노드 메트릭 — 읽기 명령·메트릭 정의(관리자가 고친다)와 노드별 값·이력·계산 과정, 상태 판정 기록과 알림 규칙.

보고 수신은 ``node_param_watch.agent_report`` 가 받아 ``services/node_metrics`` 로 넘긴다.
"""
from __future__ import annotations

from collections import Counter
from typing import Any, Callable, Literal, Optional, TypeVar
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.auth.deps import get_current_user, require_admin
from app.database import get_db
from app.models.node_metric import NodeMetricDef, NodeMetricSource
from app.models.user import User
from app.services import audit_logger
from app.services import cluster_defs as CD
from app.services.node_health import settings as health_settings
from app.services.node_health import view as health_view
from app.services.node_metrics import catalog as K
from app.services.node_metrics import commands as C
from app.services.node_metrics import formula as F
from app.services.node_metrics import service as svc
from app.services.node_metrics.inputs import MetricInput, SourceInput
from app.services.node_metrics.settings import HISTORY_LIMITS, get_settings, set_settings
from app.services.node_param_watch import settings as agent_settings

router = APIRouter(prefix="/node-metrics", tags=["Node Metrics"])
T = TypeVar("T")


def _run(fn: Callable[[], T]) -> T:
    try:
        return fn()
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


class SettingsInput(BaseModel):
    enabled: Optional[bool] = None
    history_hours: Optional[int] = Field(default=None, ge=HISTORY_LIMITS[0], le=HISTORY_LIMITS[1])
    # 노드 에이전트 보고 주기 — OS 파라미터·NIC 보고와 같은 값이다
    interval_sec: Optional[int] = Field(default=None, ge=15, le=3600)


class AlertRule(BaseModel):
    key: str
    enabled: bool
    warn: Optional[int] = Field(default=None, ge=health_settings.VALUE_LIMITS[0], le=health_settings.VALUE_LIMITS[1])
    crit: Optional[int] = Field(default=None, ge=health_settings.VALUE_LIMITS[0], le=health_settings.VALUE_LIMITS[1])


class AlertSettings(BaseModel):
    alerts_enabled: bool
    roles: list[Literal["admin", "operator", "viewer"]] = Field(..., min_length=1)
    repeat: int = Field(..., ge=health_settings.REPEAT_LIMITS[0], le=health_settings.REPEAT_LIMITS[1])
    group_min: int = Field(..., ge=health_settings.GROUP_LIMITS[0], le=health_settings.GROUP_LIMITS[1])
    rules: list[AlertRule]


def _settings_out(db: Session) -> dict[str, Any]:
    return {**get_settings(db), "interval_sec": agent_settings.get_settings(db)["interval_sec"]}


def _source_out(db: Session, s: NodeMetricSource) -> dict[str, Any]:
    return svc.source_dict(s, db.query(NodeMetricDef).filter(NodeMetricDef.source_key == s.key).count())


@router.get("/definitions")
def definitions(db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    used = dict(db.query(NodeMetricDef.source_key, func.count()).group_by(NodeMetricDef.source_key).all())
    return {
        "areas": [{"key": k, "label": v} for k, v in K.AREAS.items()],
        "metrics": [svc.metric_dict(m) for m in svc.load_metrics(db)],
        "sources": [svc.source_dict(s, used.get(s.key, 0)) for s in
                    db.query(NodeMetricSource).order_by(NodeMetricSource.builtin.desc(), NodeMetricSource.name).all()],
        "commands": C.HELP,
        "functions": [{"name": k, "label": v} for k, v in F.FUNCTIONS.items()],
        "settings": _settings_out(db),
    }


@router.put("/settings")
def update_settings(body: SettingsInput, request: Request, db: Session = Depends(get_db),
                    user: User = Depends(require_admin)) -> dict[str, Any]:
    patch = body.model_dump(exclude_none=True)
    set_settings(db, {k: v for k, v in patch.items() if k != "interval_sec"})
    if "interval_sec" in patch:
        agent_settings.set_settings(db, {"interval_sec": patch["interval_sec"]})
    audit_logger.record(db, action="node_metrics.settings.update", actor=user, target_type="app_setting",
                        target_id="node_metrics.settings", details=patch, request=request)
    return _settings_out(db)


@router.get("/alerts")
def alert_settings(db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    return health_settings.describe(health_settings.get_settings(db))


@router.put("/alerts")
def update_alert_settings(body: AlertSettings, request: Request, db: Session = Depends(get_db),
                          user: User = Depends(require_admin)) -> dict[str, Any]:
    before = health_settings.get_settings(db)
    value = {**body.model_dump(exclude={"rules"}), "rules": {r.key: r.model_dump(exclude={"key"}) for r in body.rules}}
    after = _run(lambda: health_settings.set_settings(db, value))
    audit_logger.record(db, action="node_metrics.alerts.update", actor=user, target_type="app_setting", target_id=health_settings.SETTINGS_KEY,
                        details={"changes": {k: [before[k], v] for k, v in after.items() if before[k] != v}}, request=request)
    return health_settings.describe(after)


def _audit(db: Session, request: Request, user: User, kind: str, action: str, key: str, details: dict[str, Any] | None = None) -> None:
    audit_logger.record(db, action=f"node_metrics.{kind}.{action}", actor=user, target_type=f"node_metric_{kind}", target_id=key,
                        details=details or {}, request=request)


@router.post("/metrics/{key}", status_code=201)
def create_metric(key: str, body: MetricInput, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(require_admin)) -> dict[str, Any]:
    row = _run(lambda: svc.save_metric(db, key, body.model_dump(), user.username, create=True))
    _audit(db, request, user, "metric", "create", key, {"formula": body.formula, "source": body.source_key})
    return svc.metric_dict(row)


@router.put("/metrics/{key}")
def update_metric(key: str, body: MetricInput, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(require_admin)) -> dict[str, Any]:
    old = db.get(NodeMetricDef, key)
    before = svc.metric_dict(old) if old else {}
    data = body.model_dump()
    row = _run(lambda: svc.save_metric(db, key, data, user.username, create=False))
    _audit(db, request, user, "metric", "update", key,
           {"changes": {k: [before.get(k), v] for k, v in data.items() if before.get(k) != v}})
    return svc.metric_dict(row)


@router.post("/metrics/{key}/reset")
def reset_metric(key: str, request: Request, db: Session = Depends(get_db), user: User = Depends(require_admin)) -> dict[str, Any]:
    _run(lambda: svc.reset(db, "metric", key, user.username))
    _audit(db, request, user, "metric", "reset", key)
    return svc.metric_dict(db.get(NodeMetricDef, key))


@router.delete("/metrics/{key}", status_code=204)
def delete_metric(key: str, request: Request, db: Session = Depends(get_db), user: User = Depends(require_admin)):
    _run(lambda: svc.delete_metric(db, key))
    _audit(db, request, user, "metric", "delete", key)


@router.post("/sources/{key}", status_code=201)
def create_source(key: str, body: SourceInput, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(require_admin)) -> dict[str, Any]:
    row = _run(lambda: svc.save_source(db, key, body.model_dump(), user.username, create=True))
    _audit(db, request, user, "source", "create", key, {"command": body.command})
    return _source_out(db, row)


@router.put("/sources/{key}")
def update_source(key: str, body: SourceInput, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(require_admin)) -> dict[str, Any]:
    old = db.get(NodeMetricSource, key)
    before = old.command if old else None
    row = _run(lambda: svc.save_source(db, key, body.model_dump(), user.username, create=False))
    _audit(db, request, user, "source", "update", key, {"command": [before, row.command]})
    return _source_out(db, row)


@router.post("/sources/{key}/reset")
def reset_source(key: str, request: Request, db: Session = Depends(get_db), user: User = Depends(require_admin)) -> dict[str, Any]:
    _run(lambda: svc.reset(db, "source", key, user.username))
    _audit(db, request, user, "source", "reset", key)
    return _source_out(db, db.get(NodeMetricSource, key))


@router.delete("/sources/{key}", status_code=204)
def delete_source(key: str, request: Request, db: Session = Depends(get_db), user: User = Depends(require_admin)):
    _run(lambda: svc.delete_source(db, key))
    _audit(db, request, user, "source", "delete", key)


# ── 클러스터별 정의(D-321) ────────────────────────────────────────────────────

@router.get("/clusters/{cluster_id}/definitions")
def cluster_definitions(cluster_id: UUID, db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    """이 클러스터가 쓰는 정의 — 공통 정의에 이 클러스터의 차이를 합친 값. ``off`` 는 이 클러스터에서 뺀 것."""
    metrics, sources = svc.cluster_metrics(db, cluster_id), svc.cluster_sources(db, cluster_id)
    used = Counter(m["source_key"] for m in metrics)
    over = CD.rows(db, [cluster_id], ("metric", "source"))[cluster_id]
    return {
        "metrics": metrics,
        "sources": [{"changed": False, **s, "used": used[s["key"]]} for s in sorted(sources.values(), key=lambda s: (not s["builtin"], s["name"]))],
        "off": {"metrics": CD.off(over["metric"], dict(db.query(NodeMetricDef.key, NodeMetricDef.name).all())),
                "sources": CD.off(over["source"], dict(db.query(NodeMetricSource.key, NodeMetricSource.name).all()))},
    }


@router.put("/clusters/{cluster_id}/metrics/{key}")
def update_cluster_metric(cluster_id: UUID, key: str, body: MetricInput, request: Request, db: Session = Depends(get_db),
                          user: User = Depends(require_admin)) -> dict[str, Any]:
    """이 클러스터에서만 다른 값 — 공통과 같은 값은 저장하지 않는다."""
    prev = next((m for m in svc.cluster_metrics(db, cluster_id) if m["key"] == key), None)
    if prev is None:
        raise HTTPException(status_code=404, detail="메트릭을 찾을 수 없습니다")
    data = body.model_dump()
    _run(lambda: svc.save_cluster_metric(db, cluster_id, key, {**data, "seq": prev["seq"]}, user.username))
    db.commit()
    _audit(db, request, user, "metric", "cluster_update", key,
           {"cluster_id": str(cluster_id), "changes": {k: [prev[k], v] for k, v in data.items() if prev[k] != v}})
    return cluster_definitions(cluster_id, db, user)


@router.put("/clusters/{cluster_id}/sources/{key}")
def update_cluster_source(cluster_id: UUID, key: str, body: SourceInput, request: Request, db: Session = Depends(get_db),
                          user: User = Depends(require_admin)) -> dict[str, Any]:
    prev = svc.cluster_sources(db, cluster_id).get(key)
    if prev is None:
        raise HTTPException(status_code=404, detail="읽기 명령을 찾을 수 없습니다")
    _run(lambda: svc.save_cluster_source(db, cluster_id, key, body.model_dump(), user.username))
    db.commit()
    _audit(db, request, user, "source", "cluster_update", key, {"cluster_id": str(cluster_id), "command": [prev["command"], body.command]})
    return cluster_definitions(cluster_id, db, user)


@router.delete("/clusters/{cluster_id}/definitions/{kind}/{key}")
def reset_cluster_definition(cluster_id: UUID, kind: Literal["metrics", "sources"], key: str, request: Request, db: Session = Depends(get_db),
                             user: User = Depends(require_admin)) -> dict[str, Any]:
    """이 클러스터의 차이를 지우고 공통 정의로 되돌린다. 이 클러스터에만 있는 정의면 지워진다."""
    if not CD.drop(db, cluster_id, kind[:-1], key):
        raise HTTPException(status_code=404, detail="이 클러스터에서 바꾼 값이 없습니다")
    try:
        svc.check_cluster(db, cluster_id)
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    db.commit()
    _audit(db, request, user, kind[:-1], "cluster_reset", key, {"cluster_id": str(cluster_id)})
    return cluster_definitions(cluster_id, db, user)


# ── 클러스터별 조회 ──────────────────────────────────────────────────────────

@router.get("/clusters/{cluster_id}/nodes")
def cluster_nodes(cluster_id: UUID, db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    return svc.overview(db, cluster_id)


@router.get("/clusters/{cluster_id}/health")
def cluster_health(cluster_id: UUID, hours: int = Query(default=24, ge=1, le=C.HEALTH_HOURS_MAX), db: Session = Depends(get_db),
                   _: User = Depends(get_current_user)) -> dict[str, Any]:
    return health_view.overview(db, cluster_id, hours)


@router.get("/clusters/{cluster_id}/health/events")
def health_events(cluster_id: UUID, node: Optional[str] = Query(default=None, max_length=253), before: Optional[int] = None,
                  limit: int = Query(default=50, ge=1, le=200), db: Session = Depends(get_db),
                  _: User = Depends(get_current_user)) -> dict[str, Any]:
    return health_view.events(db, cluster_id, node, before, limit)


@router.get("/clusters/{cluster_id}/nodes/{node}")
def node_detail(cluster_id: UUID, node: str, db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    return _run(lambda: svc.node_detail(db, cluster_id, node))


@router.get("/clusters/{cluster_id}/nodes/{node}/history")
def node_history(cluster_id: UUID, node: str, metric: str = Query(..., max_length=64),
                 minutes: int = Query(default=60, ge=5, le=HISTORY_LIMITS[1] * 60),
                 db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    return svc.history(db, cluster_id, node, metric, minutes)


@router.get("/clusters/{cluster_id}/nodes/{node}/raw")
def source_raw(cluster_id: UUID, node: str, source: str = Query(..., max_length=64), db: Session = Depends(get_db),
               _: User = Depends(get_current_user)) -> dict[str, Any]:
    return _run(lambda: svc.source_raw(db, cluster_id, node, source))


@router.get("/clusters/{cluster_id}/nodes/{node}/process")
def metric_process(cluster_id: UUID, node: str, metric: str = Query(..., max_length=64),
                   db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    """저장된 메트릭이 이 노드에서 계산된 과정 — 명령·원문·꺼낸 값·식·결과."""
    row = next((m for m in svc.cluster_metrics(db, cluster_id) if m["key"] == metric), None)
    if row is None:
        raise HTTPException(status_code=404, detail="메트릭을 찾을 수 없습니다")
    return _run(lambda: svc.process(db, cluster_id, node, row))


@router.post("/clusters/{cluster_id}/nodes/{node}/process")
def draft_process(cluster_id: UUID, node: str, body: MetricInput, db: Session = Depends(get_db),
                  _: User = Depends(require_admin)) -> dict[str, Any]:
    """저장하지 않은 정의를 마지막 원문으로 시험한다."""
    return _run(lambda: svc.process(db, cluster_id, node, body.model_dump()))
