"""K8S 인젝터 라우터 — 클러스터를 바꾸는 작업의 정의·실행(SSE)·정기 실행·실행기 설정.

- 작업 정의·정기 실행·실행기 설정은 admin, 실행·중지·기능 확인은 operator.
- 실행은 클러스터 이름을 다시 입력해야 한다(``confirm``).
- SSH 접속 정보는 실행 요청에만 — 정기 실행용만 암호화해 저장하고 응답에는 저장 여부만 준다.
- 경로의 ``cluster_id`` 는 마운트 의존성(``enforce_cluster_access``)이 read/operate 를 판정한다.
"""
from __future__ import annotations

import asyncio
from datetime import datetime
from typing import Any, Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth.deps import get_current_user, require_admin, require_operator
from app.database import get_db
from app.models.cluster import Cluster
from app.models.injector import InjectorJob, InjectorRun
from app.models.user import User
from app.routers.node_inspector import SshAuth, _creds
from app.services import audit_logger, run_control, ssh_session
from app.services.injector import catalog as CAT
from app.services.injector import check as CHK
from app.services.injector import nodes as N
from app.services.injector import service as svc
from app.services.injector import settings as ST
from app.services.inspector import catalog as ICAT
from app.services.inspector.schedule import next_fire, validate_cron
from app.services.secret_box import encrypt
from app.services.sse import Emit, stream_async_job

router = APIRouter(prefix="/injector", tags=["K8S Injector"])


def _cluster(db: Session, cluster_id: UUID) -> Cluster:
    c = db.query(Cluster).filter(Cluster.id == cluster_id).first()
    if c is None:
        raise HTTPException(status_code=404, detail="클러스터를 찾을 수 없습니다.")
    return c


def _job(db: Session, cluster_id: UUID, job_id: UUID) -> InjectorJob:
    j = db.query(InjectorJob).filter(InjectorJob.id == job_id, InjectorJob.cluster_id == cluster_id).first()
    if j is None:
        raise HTTPException(status_code=404, detail="작업을 찾을 수 없습니다.")
    return j


def _iso(v: Optional[datetime]) -> Optional[str]:
    return v.isoformat() + "Z" if v else None


def _run_out(r: InjectorRun, *, detail: bool = True) -> dict[str, Any]:
    out = {"id": str(r.id), "seq": r.seq, "job_id": str(r.job_id) if r.job_id else None, "job_name": r.job_name,
           "trigger": r.trigger, "status": r.status, "target_count": len(r.targets or []), "error": r.error,
           "requested_by": r.requested_by, "started_at": _iso(r.started_at), "finished_at": _iso(r.finished_at)}
    if detail:
        out["results"] = r.results or []
    return out


def _job_out(j: InjectorJob, user: User, last: Optional[InjectorRun]) -> dict[str, Any]:
    can_see = user.role in ("admin", "operator")
    return {
        "id": str(j.id), "name": j.name, "executor": j.executor,
        "spec": j.spec if can_see else {}, "params": j.params if can_see else [],
        "target_mode": j.target_mode, "target_role": j.target_role, "target_nodes": j.target_nodes or [],
        "parallel": j.parallel, "stop_on_fail": j.stop_on_fail, "timeout": j.timeout, "risk": j.risk,
        "pre_checks": j.pre_checks or [], "post_checks": j.post_checks or [], "enabled": j.enabled,
        "cron": j.cron, "cron_enabled": j.cron_enabled, "last_note": j.last_note,
        "next_run_at": _iso(next_fire(j.cron, j.last_run_at or j.created_at)) if j.cron and j.cron_enabled else None,
        "has_ssh": bool(j.encrypted_password or j.encrypted_private_key), "ssh_username": j.ssh_username,
        "ssh_port": j.ssh_port, "use_sudo": j.use_sudo,
        "last_run": _run_out(last, detail=False) if last else None,
    }


def _ensure_idle(db: Session, job: InjectorJob) -> None:
    if db.query(InjectorRun.id).filter(InjectorRun.job_id == job.id, InjectorRun.status.in_(("queued", "running"))).first():
        raise HTTPException(status_code=409, detail="실행 중인 작업입니다. 끝나거나 중지한 뒤에 바꾸세요.")


def _audit(db: Session, user: User, request: Request, action: str, cluster_id: UUID, target: str, **details: Any) -> None:
    audit_logger.record(db, action=f"injector.{action}", actor=user, target_type="k8s", target_id=target,
                        details={"cluster_id": str(cluster_id), **details}, request=request)


class Param(BaseModel):
    """기준 값 1개 — 이름이 JSON 키가 아니라 값이라 화면의 키 표기 변환(camelCase)을 타지 않는다."""
    name: str = Field(pattern=r"^[a-z][a-z0-9_]{0,39}$")
    value: str = Field(max_length=500)


@router.get("/meta")
def meta(db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    cfg = ST.get_settings(db)
    return {"executors": [{"value": k, "label": v, "settings": cfg[k]} for k, v in ST.EXECUTOR_LABEL.items()],
            "templates": CAT.TEMPLATES,
            "checks": [{"key": i.key, "title": i.title} for i in ICAT.load_items(db, include_disabled=False)]}


@router.put("/executors/{executor}")
def put_executor(executor: str, body: dict[str, Any], request: Request, db: Session = Depends(get_db),
                 user: User = Depends(require_admin)) -> dict[str, Any]:
    if executor not in ST.DEFAULTS:
        raise HTTPException(status_code=404, detail="알 수 없는 EXECUTOR 입니다.")
    value = ST.set_settings(db, {executor: body})[executor]
    audit_logger.record(db, action="injector.executors.update", actor=user, target_type="system",
                        target_id=ST.SETTINGS_KEY, details={"executor": executor, "value": value}, request=request)
    return value


class JobBody(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    executor: str
    spec: dict[str, str] = Field(default_factory=dict)
    params: list[Param] = Field(default_factory=list, max_length=30)
    target_mode: Literal["all", "role", "pick"] = "all"
    target_role: Optional[Literal["control-plane", "worker"]] = None
    target_nodes: list[str] = Field(default_factory=list, max_length=5000)
    parallel: int = Field(default=1, ge=1, le=50)
    stop_on_fail: bool = True
    timeout: int = Field(default=600, ge=10, le=7200)
    risk: Literal["low", "caution", "danger"] = "caution"
    pre_checks: list[str] = Field(default_factory=list, max_length=20)
    post_checks: list[str] = Field(default_factory=list, max_length=20)
    enabled: bool = True


def _apply(db: Session, job: InjectorJob, body: JobBody, user: User) -> None:
    data = body.model_dump()
    errs = CAT.validate(data, {i.key: i.executor for i in ICAT.load_items(db)})
    if errs:
        raise HTTPException(status_code=422, detail="; ".join(errs)[:500])
    data["target_nodes"] = list(dict.fromkeys(data["target_nodes"]))
    for k, v in data.items():
        setattr(job, k, v)
    # 정기 실행은 위험 low 만 — 올리면 꺼진다.
    if job.risk != "low":
        job.cron_enabled = False
    job.updated_by = user.username


@router.get("/clusters/{cluster_id}/jobs")
def list_jobs(cluster_id: UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)) -> dict[str, Any]:
    _cluster(db, cluster_id)
    jobs = db.query(InjectorJob).filter(InjectorJob.cluster_id == cluster_id).order_by(InjectorJob.created_at).all()
    lasts = {r.job_id: r for r in db.query(InjectorRun).filter(InjectorRun.cluster_id == cluster_id)
             .distinct(InjectorRun.job_id).order_by(InjectorRun.job_id, InjectorRun.started_at.desc()).all()}
    return {"jobs": [_job_out(j, user, lasts.get(j.id)) for j in jobs]}


@router.post("/clusters/{cluster_id}/jobs")
def create_job(cluster_id: UUID, body: JobBody, request: Request, db: Session = Depends(get_db),
               user: User = Depends(require_admin)) -> dict[str, Any]:
    _cluster(db, cluster_id)
    job = InjectorJob(cluster_id=cluster_id)
    _apply(db, job, body, user)
    db.add(job)
    db.commit()
    _audit(db, user, request, "job.create", cluster_id, job.name, executor=job.executor)
    return _job_out(job, user, None)


@router.put("/clusters/{cluster_id}/jobs/{job_id}")
def update_job(cluster_id: UUID, job_id: UUID, body: JobBody, request: Request, db: Session = Depends(get_db),
               user: User = Depends(require_admin)) -> dict[str, Any]:
    job = _job(db, cluster_id, job_id)
    _ensure_idle(db, job)
    _apply(db, job, body, user)
    db.commit()
    _audit(db, user, request, "job.update", cluster_id, job.name, executor=job.executor)
    return _job_out(job, user, None)


@router.delete("/clusters/{cluster_id}/jobs/{job_id}")
def delete_job(cluster_id: UUID, job_id: UUID, request: Request, db: Session = Depends(get_db),
               user: User = Depends(require_admin)) -> dict[str, bool]:
    job = _job(db, cluster_id, job_id)
    _ensure_idle(db, job)
    name = job.name
    db.delete(job)
    db.commit()
    _audit(db, user, request, "job.delete", cluster_id, name)
    return {"deleted": True}


@router.get("/clusters/{cluster_id}/nodes")
def nodes(cluster_id: UUID, db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    try:
        rows = N.list_nodes(_cluster(db, cluster_id))
    except N.NodeListError as e:
        raise HTTPException(status_code=502, detail=str(e)) from None
    # 라벨 이름이 JSON 키가 되면 화면에서 표기가 바뀐다 — "이름=값" 목록으로.
    return {"nodes": [{**n, "labels": [f"{k}={v}" for k, v in n["labels"].items()]} for n in rows]}


@router.get("/clusters/{cluster_id}/jobs/{job_id}/plan")
def plan(cluster_id: UUID, job_id: UUID, db: Session = Depends(get_db),
         _: User = Depends(require_operator)) -> dict[str, Any]:
    """실행 확인창 — 대상·실제 명령·막는 사유."""
    p = svc.plan(db, _cluster(db, cluster_id), _job(db, cluster_id, job_id))
    return {**p, "targets": [t["name"] for t in p["targets"]],
            "excluded": [{**x, "ends_at": _iso(x["ends_at"])} for x in p["excluded"]]}


class RunBody(BaseModel):
    confirm: str = Field(max_length=200)
    ssh: Optional[SshAuth] = None
    include_maintenance: list[str] = Field(default_factory=list, max_length=5000)  # 유지보수 중이어도 실행할 노드


@router.post("/clusters/{cluster_id}/jobs/{job_id}/runs")
async def start_run(cluster_id: UUID, job_id: UUID, body: RunBody, request: Request, db: Session = Depends(get_db),
                    user: User = Depends(require_operator)):
    """실행 — SSE(run·step·item·result)."""
    cluster = _cluster(db, cluster_id)
    job = _job(db, cluster_id, job_id)
    if body.confirm != cluster.name:
        raise HTTPException(status_code=422, detail="클러스터 이름이 다릅니다.")
    creds = _creds(body.ssh)
    if job.executor in ST.NODE_EXECUTORS and creds is None:
        raise HTTPException(status_code=422, detail="SSH 접속 정보를 넣으세요.")
    try:
        run = svc.create_run(db, cluster, job, user.username)
    except svc.InjectorError as e:
        raise HTTPException(status_code=e.status, detail=e.message) from None
    _audit(db, user, request, "run", cluster_id, job.name, run_id=str(run.id), executor=job.executor,
           include_maintenance=body.include_maintenance)
    run_id = run.id

    async def work(sdb: Session, emit: Emit) -> dict[str, Any]:
        done = await asyncio.to_thread(svc.execute, sdb, run_id, creds, emit, body.include_maintenance)
        return _run_out(done)

    return stream_async_job(work, name="injector-run")


@router.post("/clusters/{cluster_id}/runs/{run_id}/cancel")
def cancel_run(cluster_id: UUID, run_id: UUID, request: Request, db: Session = Depends(get_db),
               user: User = Depends(require_operator)) -> dict[str, Any]:
    run = db.query(InjectorRun).filter(InjectorRun.id == run_id, InjectorRun.cluster_id == cluster_id).first()
    if run is None:
        raise HTTPException(status_code=404, detail="실행 기록을 찾을 수 없습니다.")
    db.query(InjectorRun).filter(InjectorRun.id == run.id, InjectorRun.status == "queued").update(
        {"status": "cancelled", "finished_at": datetime.utcnow()}, synchronize_session=False)
    run_control.request_cancel(db, InjectorRun, run)
    _audit(db, user, request, "cancel", cluster_id, run.job_name, run_id=str(run.id))
    return _run_out(run)


@router.get("/clusters/{cluster_id}/runs")
def list_runs(cluster_id: UUID, job_id: Optional[UUID] = None, limit: int = Query(default=20, ge=1, le=100),
              db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    q = db.query(InjectorRun).filter(InjectorRun.cluster_id == cluster_id)
    if job_id:
        q = q.filter(InjectorRun.job_id == job_id)
    return {"runs": [_run_out(r, detail=False) for r in q.order_by(InjectorRun.started_at.desc()).limit(limit)]}


@router.get("/clusters/{cluster_id}/runs/{run_id}")
def get_run(cluster_id: UUID, run_id: UUID, db: Session = Depends(get_db),
            user: User = Depends(get_current_user)) -> dict[str, Any]:
    run = db.query(InjectorRun).filter(InjectorRun.id == run_id, InjectorRun.cluster_id == cluster_id).first()
    if run is None:
        raise HTTPException(status_code=404, detail="실행 기록을 찾을 수 없습니다.")
    # 결과는 노드·파드 명령의 출력이다 — 명령과 같이 operator 이상만.
    return _run_out(run, detail=user.role in ("admin", "operator"))


class ScheduleBody(BaseModel):
    cron: str = Field(default="", max_length=120)
    enabled: bool = False
    ssh: Optional[SshAuth] = None      # 없으면 저장해 둔 접속 정보를 그대로
    clear_ssh: bool = False


@router.put("/clusters/{cluster_id}/jobs/{job_id}/schedule")
def put_schedule(cluster_id: UUID, job_id: UUID, body: ScheduleBody, request: Request, db: Session = Depends(get_db),
                 user: User = Depends(require_admin)) -> dict[str, Any]:
    job = _job(db, cluster_id, job_id)
    cron = " ".join(body.cron.split())
    if body.enabled and job.risk != "low":
        raise HTTPException(status_code=422, detail="정기 실행은 위험이 「낮음」인 작업만 됩니다.")
    if cron:
        try:
            validate_cron(cron)
        except ValueError as e:
            raise HTTPException(status_code=422, detail=str(e)) from None
    elif body.enabled:
        raise HTTPException(status_code=422, detail="주기(cron)를 넣으세요.")
    if body.ssh and body.ssh.password and body.ssh.password.get_secret_value() == ssh_session.SENTINEL:
        raise HTTPException(status_code=422, detail="정기 실행에는 비밀번호를 직접 입력하세요(로그인 세션 계정은 저장할 수 없음).")
    if body.clear_ssh:
        job.ssh_username, job.encrypted_password, job.encrypted_private_key = None, None, None
    elif body.ssh and (body.ssh.password or body.ssh.private_key):
        job.ssh_username, job.ssh_port, job.use_sudo = body.ssh.username, body.ssh.port, body.ssh.use_sudo
        job.encrypted_password = encrypt(body.ssh.password.get_secret_value()) if body.ssh.password else None
        job.encrypted_private_key = encrypt(body.ssh.private_key.get_secret_value()) if body.ssh.private_key else None
    if body.enabled and job.executor in ST.NODE_EXECUTORS and not (job.encrypted_password or job.encrypted_private_key):
        raise HTTPException(status_code=422, detail="정기 실행에 쓸 SSH 접속 정보를 저장하세요.")
    # 새 주기·다시 켠 스케줄은 지난 시각을 따라잡아 바로 돌지 않게 지금을 기준점으로 삼는다.
    if job.cron != cron or (body.enabled and not job.cron_enabled):
        job.last_run_at, job.last_note = datetime.utcnow(), None
    job.cron, job.cron_enabled, job.updated_by = cron or None, body.enabled, user.username
    db.commit()
    _audit(db, user, request, "schedule.update", cluster_id, job.name, cron=cron, enabled=body.enabled)
    return _job_out(job, user, None)


class CheckBody(BaseModel):
    node: Optional[str] = Field(default=None, max_length=253)
    ssh: Optional[SshAuth] = None


@router.post("/clusters/{cluster_id}/executors/{executor}/check")
def check_executor(cluster_id: UUID, executor: str, body: CheckBody, db: Session = Depends(get_db),
                   _: User = Depends(require_operator)) -> dict[str, Any]:
    cluster = _cluster(db, cluster_id)
    cfg = ST.get_settings(db).get(executor)
    if cfg is None:
        raise HTTPException(status_code=404, detail="알 수 없는 EXECUTOR 입니다.")
    node = None
    if executor in ST.NODE_EXECUTORS and body.node:
        try:
            node = next((n for n in N.list_nodes(cluster) if n["name"] == body.node), None)
        except N.NodeListError as e:
            raise HTTPException(status_code=502, detail=str(e)) from None
    return {"rows": CHK.run_check(cluster, executor, cfg, node, _creds(body.ssh))}
