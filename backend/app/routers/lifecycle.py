"""클러스터 라이프사이클(Day 0~3) · K8S 인스펙터 라우터.

- DevOps Manager ▸ 라이프사이클 탭: ``GET /lifecycle/overview`` (저장된 결과만 — 판정 없음)
- K8S 허브 ▸ K8S 인스펙터: 클러스터 상세·실행(SSE)·수동 확인·단계 전환·점검 종류·이력

경로의 ``cluster_id`` 는 마운트 의존성(``enforce_cluster_access``)이 read/operate 를 판정한다. 실행은 조회형이지만
클러스터에 K8S API 조회를 보내므로 operator 이상. 판정·실행 로직은 ``services/lifecycle/``.
"""
from __future__ import annotations

from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth.deps import get_cluster_scope, get_current_user, require_admin, require_operator
from app.database import get_db
from app.models.cluster import Cluster
from app.models.lifecycle import LifecycleCheck, LifecycleKind, LifecycleRun
from app.models.user import User
from app.services import audit_logger, command_trace
from app.services.lifecycle import catalog as CAT
from app.services.lifecycle import service as svc
from app.services.sse import Emit, stream_async_job

router = APIRouter(prefix="/lifecycle", tags=["Lifecycle"])


def _cluster(db: Session, cluster_id: UUID) -> Cluster:
    c = db.query(Cluster).filter(Cluster.id == cluster_id).first()
    if c is None:
        raise HTTPException(status_code=404, detail="클러스터를 찾을 수 없습니다.")
    return c


def _http(e: svc.LifecycleError) -> HTTPException:
    return HTTPException(status_code=e.status, detail=e.message)


# ── 개요·항목 ────────────────────────────────────────────────────────────────

@router.get("/overview")
def get_overview(db: Session = Depends(get_db), scope=Depends(get_cluster_scope)) -> dict[str, Any]:
    clusters = [c for c in db.query(Cluster).order_by(Cluster.name).all() if scope.visible(c.id)]
    return svc.overview(db, clusters)


@router.get("/checks")
def list_checks(db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    return {"items": [CAT.check_out(c) for c in CAT.load_checks(db, include_disabled=True)]}


class CheckUpdate(BaseModel):
    required: Optional[bool] = None
    enabled: Optional[bool] = None
    params: Optional[dict[str, Any]] = None
    title: Optional[str] = Field(default=None, min_length=1, max_length=200)
    hint: Optional[str] = Field(default=None, max_length=500)
    link: Optional[str] = Field(default=None, max_length=300)


@router.put("/checks/{key}")
def update_check(key: str, body: CheckUpdate, request: Request, db: Session = Depends(get_db),
                 user: User = Depends(require_admin)) -> dict[str, Any]:
    """항목 편집(필수 여부·켜기/끄기·기준 값·이름·설명·링크) — admin. 판정기·단계·대상은 바꾸지 않는다."""
    c = db.query(LifecycleCheck).filter(LifecycleCheck.key == key).first()
    if c is None:
        raise HTTPException(status_code=404, detail="체크 항목을 찾을 수 없습니다.")
    patch = body.model_dump(exclude_unset=True)
    for k, v in patch.items():
        setattr(c, k, v)
    c.updated_by = user.username
    db.commit()
    audit_logger.record(db, action="lifecycle.check.update", actor=user, target_type="lifecycle_check",
                        target_id=key, details={"fields": sorted(patch)}, request=request)
    return {"check": CAT.check_out(c)}


# ── 점검 종류(사용자 정의) ─────────────────────────────────────────────────────

class KindBody(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    label: Optional[str] = Field(default=None, max_length=12)
    hint: str = Field(default="", max_length=500)
    check_keys: list[str] = Field(min_length=1, max_length=200)


@router.get("/kinds")
def list_kinds(db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    return {"items": [svc.kind_out(k) for k in db.query(LifecycleKind).order_by(LifecycleKind.created_at).all()]}


def _kind_fields(db: Session, body: KindBody) -> dict[str, Any]:
    try:
        keys = svc.validate_keys(db, body.check_keys)
    except svc.LifecycleError as e:
        raise _http(e) from None
    name = body.name.strip()
    return {"name": name, "label": (body.label or "").strip()[:12] or name[:6], "hint": body.hint.strip(),
            "check_keys": keys}


@router.post("/kinds", status_code=201)
def create_kind(body: KindBody, request: Request, db: Session = Depends(get_db),
                user: User = Depends(require_operator)) -> dict[str, Any]:
    k = LifecycleKind(**_kind_fields(db, body), created_by=user.username)
    db.add(k)
    db.commit()
    audit_logger.record(db, action="lifecycle.kind.create", actor=user, target_type="lifecycle_kind",
                        target_id=str(k.id), details={"name": k.name, "checks": len(k.check_keys)}, request=request)
    return {"kind": svc.kind_out(k)}


def _own_kind(db: Session, kind_id: UUID, user: User) -> LifecycleKind:
    k = db.get(LifecycleKind, kind_id)
    if k is None:
        raise HTTPException(status_code=404, detail="점검 종류를 찾을 수 없습니다.")
    if user.role != "admin" and k.created_by and k.created_by != user.username:
        raise HTTPException(status_code=403, detail="만든 사람 또는 관리자만 고칠 수 있습니다.")
    return k


@router.put("/kinds/{kind_id}")
def update_kind(kind_id: UUID, body: KindBody, request: Request, db: Session = Depends(get_db),
                user: User = Depends(require_operator)) -> dict[str, Any]:
    k = _own_kind(db, kind_id, user)
    for f, v in _kind_fields(db, body).items():
        setattr(k, f, v)
    db.commit()
    audit_logger.record(db, action="lifecycle.kind.update", actor=user, target_type="lifecycle_kind",
                        target_id=str(k.id), details={"name": k.name, "checks": len(k.check_keys)}, request=request)
    return {"kind": svc.kind_out(k)}


@router.delete("/kinds/{kind_id}")
def delete_kind(kind_id: UUID, request: Request, db: Session = Depends(get_db),
                user: User = Depends(require_operator)) -> dict[str, Any]:
    k = _own_kind(db, kind_id, user)
    name = k.name
    db.delete(k)
    db.commit()
    audit_logger.record(db, action="lifecycle.kind.delete", actor=user, target_type="lifecycle_kind",
                        target_id=str(kind_id), details={"name": name}, request=request)
    return {"deleted": True}


# ── 클러스터 ──────────────────────────────────────────────────────────────────

@router.get("/clusters/{cluster_id}")
def cluster_detail(cluster_id: UUID, db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    return svc.cluster_detail(db, _cluster(db, cluster_id))


class RunRequest(BaseModel):
    kind_id: str = Field(min_length=1, max_length=64)
    check_keys: Optional[list[str]] = Field(default=None, max_length=200)
    node_mode: Optional[str] = Field(default=None, max_length=16)


@router.post("/clusters/{cluster_id}/runs")
async def start_run(cluster_id: UUID, body: RunRequest, request: Request, db: Session = Depends(get_db),
              user: User = Depends(require_operator)):
    """판정 실행 — SSE(log·step·check·result). 조회형이라 확인 없이 실행한다."""
    cluster = _cluster(db, cluster_id)
    if body.node_mode and body.node_mode not in CAT.NODE_MODES:
        raise HTTPException(status_code=422, detail="node_mode 가 올바르지 않습니다.")
    try:
        label, stage, pool = svc.resolve_selection(db, body.kind_id, body.check_keys, body.node_mode)
    except svc.LifecycleError as e:
        raise _http(e) from None
    run = svc.create_run(db, cluster, body.kind_id, label, stage, pool, user.username)
    audit_logger.record(db, action="lifecycle.run", actor=user, target_type="cluster", target_id=str(cluster_id),
                        details={"run_id": str(run.id), "seq": run.seq, "kind": body.kind_id, "checks": len(pool)},
                        request=request)
    run_id, keys = run.id, [c.key for c in pool]
    is_admin = command_trace.is_admin_user(user)

    async def job(sdb: Session, emit: Emit) -> dict[str, Any]:
        r = await svc.run_lifecycle(sdb, run_id, keys, emit)
        return {"run": svc.run_out(r, is_admin=is_admin), **svc.cluster_detail(sdb, sdb.get(Cluster, cluster_id))}

    return stream_async_job(job, name="lifecycle-run")


@router.get("/clusters/{cluster_id}/runs")
def list_runs(cluster_id: UUID, limit: int = Query(default=30, ge=1, le=200), db: Session = Depends(get_db),
              user: User = Depends(get_current_user)) -> dict[str, Any]:
    _cluster(db, cluster_id)
    rows = (db.query(LifecycleRun).filter(LifecycleRun.cluster_id == cluster_id)
            .order_by(LifecycleRun.started_at.desc()).limit(limit).all())
    return {"items": [svc.run_out(r, is_admin=False, detail=False) for r in rows]}


@router.get("/clusters/{cluster_id}/runs/{run_id}")
def get_run(cluster_id: UUID, run_id: UUID, db: Session = Depends(get_db),
            user: User = Depends(get_current_user)) -> dict[str, Any]:
    r = db.query(LifecycleRun).filter(LifecycleRun.id == run_id, LifecycleRun.cluster_id == cluster_id).first()
    if r is None:
        raise HTTPException(status_code=404, detail="실행 기록을 찾을 수 없습니다.")
    return {"run": svc.run_out(r, is_admin=command_trace.is_admin_user(user))}


class ConfirmRequest(BaseModel):
    note: Optional[str] = Field(default=None, max_length=500)
    undo: bool = False


@router.post("/clusters/{cluster_id}/checks/{key}/confirm")
def confirm_check(cluster_id: UUID, key: str, body: ConfirmRequest, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(require_operator)) -> dict[str, Any]:
    """수동 항목 확인 표시(또는 취소)."""
    cluster = _cluster(db, cluster_id)
    try:
        out = svc.confirm(db, cluster, key, user.username, body.note, body.undo)
    except svc.LifecycleError as e:
        raise _http(e) from None
    audit_logger.record(db, action="lifecycle.confirm" + (".undo" if body.undo else ""), actor=user,
                        target_type="cluster", target_id=str(cluster_id), details={"key": key}, request=request)
    return {"result": out}


class AdvanceRequest(BaseModel):
    ack_warns: bool = False
    note: Optional[str] = Field(default=None, max_length=500)


@router.post("/clusters/{cluster_id}/advance")
def advance(cluster_id: UUID, body: AdvanceRequest, request: Request, db: Session = Depends(get_db),
            user: User = Depends(require_operator)) -> dict[str, Any]:
    """다음 단계로 전환 — 현재 단계 게이트(필수 실패·대기 0, 경고 확인)를 통과해야 한다."""
    cluster = _cluster(db, cluster_id)
    before = svc.state_out(svc.state_of(db, cluster.id))["stage"]
    try:
        st = svc.advance(db, cluster, user.username, ack_warns=body.ack_warns, note=body.note)
    except svc.LifecycleError as e:
        raise _http(e) from None
    audit_logger.record(db, action="lifecycle.advance", actor=user, target_type="cluster", target_id=str(cluster_id),
                        details={"from": before, "to": st["stage"], "ack_warns": body.ack_warns}, request=request)
    return {"state": st}


class StateUpdate(BaseModel):
    stage: Optional[str] = Field(default=None, max_length=8)
    owner: Optional[str] = Field(default=None, max_length=128)
    note: Optional[str] = Field(default=None, max_length=500)


@router.put("/clusters/{cluster_id}/state")
def update_state(cluster_id: UUID, body: StateUpdate, request: Request, db: Session = Depends(get_db),
                 user: User = Depends(require_operator)) -> dict[str, Any]:
    """담당자 변경(operator) · 단계 직접 지정(admin — 게이트 무시, 이력에 남김)."""
    cluster = _cluster(db, cluster_id)
    if body.stage is not None and user.role != "admin":
        raise HTTPException(status_code=403, detail="단계 직접 지정은 관리자만 할 수 있습니다.")
    try:
        st = svc.set_state(db, cluster, user.username, stage=body.stage, owner=body.owner, note=body.note)
    except svc.LifecycleError as e:
        raise _http(e) from None
    audit_logger.record(db, action="lifecycle.state", actor=user, target_type="cluster", target_id=str(cluster_id),
                        details=body.model_dump(exclude_unset=True), request=request)
    return {"state": st}
