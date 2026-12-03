"""노드 인스펙터 라우터 — 노드 OS 기준 준수·노드 간 일관성 검사(K8S 허브 ▸ 점검 ▸ 노드 인스펙터).

경로의 ``cluster_id`` 는 마운트 의존성(``enforce_cluster_access``)이 read/operate 를 판정한다.
실행은 조회형(노드를 바꾸지 않음)이지만 노드·클러스터에 명령을 보내므로 operator 이상.
판정·실행 로직은 ``services/node_inspector/`` 에 있다.
"""
from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any, Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import JSONResponse, PlainTextResponse
from pydantic import BaseModel, Field, SecretStr
from sqlalchemy.orm import Session

from app.auth.deps import get_current_user, require_admin, require_operator
from app.database import get_db
from app.models.cluster import Cluster
from app.models.node_inspector import NodeInspectRun
from app.models.user import User
from app.services import audit_logger, command_trace
from app.services.node_inspector import checks as C
from app.services.node_inspector import report as REPORT
from app.services.node_inspector import service as svc
from app.services.node_inspector.settings import COMPARE_BY, SSH_ADDRESS, get_settings, set_settings
from app.services.node_inspector.ssh_collect import SshCreds
from app.services.sse import Emit, stream_async_job

router = APIRouter(prefix="/node-inspector", tags=["Node Inspector"])

# running 으로 이만큼 남아 있으면 죽은 실행으로 본다.
STALE_RUN = timedelta(minutes=30)


def _cluster(db: Session, cluster_id: UUID) -> Cluster:
    c = db.query(Cluster).filter(Cluster.id == cluster_id).first()
    if c is None:
        raise HTTPException(status_code=404, detail="클러스터를 찾을 수 없습니다.")
    return c


def _run(db: Session, cluster_id: UUID, run_id: UUID) -> NodeInspectRun:
    r = db.query(NodeInspectRun).filter(NodeInspectRun.id == run_id, NodeInspectRun.cluster_id == cluster_id).first()
    if r is None:
        raise HTTPException(status_code=404, detail="실행 기록을 찾을 수 없습니다.")
    return r


# ── 설정 ─────────────────────────────────────────────────────────────────────

class SettingsUpdate(BaseModel):
    compare_by: Optional[str] = Field(default=None, description="role | all")
    min_group_size: Optional[int] = Field(default=None, ge=2, le=50)
    agent_ok_states: Optional[list[str]] = Field(default=None, max_length=4)
    history_limit: Optional[int] = Field(default=None, ge=5, le=200)
    ssh_address: Optional[str] = Field(default=None, description="internal_ip | name")
    ssh_parallel: Optional[int] = Field(default=None, ge=1, le=50)
    ssh_connect_timeout: Optional[int] = Field(default=None, ge=1, le=60)
    ssh_exec_timeout: Optional[int] = Field(default=None, ge=10, le=900)
    ssh_section_timeout: Optional[int] = Field(default=None, ge=5, le=300)
    ssh_peer_max: Optional[int] = Field(default=None, ge=0, le=2000)


@router.get("/settings")
def read_settings(db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    return get_settings(db)


@router.put("/settings")
def update_settings(body: SettingsUpdate, request: Request, db: Session = Depends(get_db),
                    user: User = Depends(require_admin)) -> dict[str, Any]:
    patch = body.model_dump(exclude_unset=True)
    if "compare_by" in patch and patch["compare_by"] not in COMPARE_BY:
        raise HTTPException(status_code=422, detail=f"compare_by 는 {' | '.join(COMPARE_BY)} 중 하나여야 합니다.")
    if "ssh_address" in patch and patch["ssh_address"] not in SSH_ADDRESS:
        raise HTTPException(status_code=422, detail=f"ssh_address 는 {' | '.join(SSH_ADDRESS)} 중 하나여야 합니다.")
    out = set_settings(db, patch)
    audit_logger.record(db, action="node_inspector.settings.update", actor=user, target_type="app_setting",
                        target_id="node_inspector.settings", details={"fields": sorted(patch)}, request=request)
    return out


# ── 검사 정의 ────────────────────────────────────────────────────────────────

@router.get("/clusters/{cluster_id}/checks")
def list_checks(cluster_id: UUID, db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    _cluster(db, cluster_id)
    return {"items": C.load_checks(db, cluster_id)}


# ── 실행 ─────────────────────────────────────────────────────────────────────

class SshAuth(BaseModel):
    """SSH 접속 정보 — 이 요청 동안만 쓰고 실행 기록·감사·로그에 남기지 않는다."""
    username: str = Field(default="root", min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_.][A-Za-z0-9_.@-]*$")
    port: int = Field(default=22, ge=1, le=65535)
    # SecretStr — repr·검증 오류 응답·디버그 출력에 값이 나오지 않는다.
    password: Optional[SecretStr] = Field(default=None, max_length=1024)
    private_key: Optional[SecretStr] = Field(default=None, max_length=32_000)
    use_sudo: bool = True


class RunRequest(BaseModel):
    mode: Literal["regular", "preupgrade"] = "regular"
    groups: Optional[list[str]] = Field(default=None, max_length=20, description="검사 그룹(비우면 전부)")
    check_ids: Optional[list[str]] = Field(default=None, max_length=200, description="검사 id(비우면 전부)")
    node_glob: Optional[str] = Field(default=None, max_length=500, description="대상 노드 glob, 쉼표로 여러 개")
    include_maintenance: bool = False
    ssh: Optional[SshAuth] = Field(default=None, description="SSH 묶음 수집 접속 정보(저장 안 함). 없으면 SSH 검사는 해당 없음")


@router.post("/clusters/{cluster_id}/runs/stream")
async def run_stream(cluster_id: UUID, body: RunRequest, request: Request, db: Session = Depends(get_db),
                     user: User = Depends(require_operator)):
    """인스펙터 실행 — 단계(step)·로그(log)를 SSE 로 흘리고 마지막 이벤트 ``result`` 에 실행 결과."""
    cluster = _cluster(db, cluster_id)
    busy = (db.query(NodeInspectRun)
            .filter(NodeInspectRun.cluster_id == cluster_id, NodeInspectRun.status == "running").first())
    if busy is not None:
        # 워커가 죽어 running 으로 남은 행은 일정 시간 뒤 실패로 닫고 새 실행을 받는다.
        if busy.started_at and datetime.utcnow() - busy.started_at > STALE_RUN:
            busy.status, busy.error, busy.finished_at = "failed", "응답 없이 끝남(실행 중 서버 재시작 등)", datetime.utcnow()
            db.commit()
        else:
            raise HTTPException(status_code=409, detail=f"이 클러스터에서 인스펙터 #{busy.seq} 이 실행 중입니다.")
    creds: Optional[SshCreds] = None
    if body.ssh is not None:
        pw = body.ssh.password.get_secret_value() if body.ssh.password else None
        key = body.ssh.private_key.get_secret_value() if body.ssh.private_key else None
        if not (pw or key):
            raise HTTPException(status_code=422, detail="SSH 비밀번호 또는 개인 키를 넣으세요.")
        creds = SshCreds(username=body.ssh.username, port=body.ssh.port, password=pw, private_key=key,
                         use_sudo=body.ssh.use_sudo)
    # 자격증명은 options(=DB)·감사에 넣지 않는다 — 실행 함수에만 넘긴다.
    run = svc.create_run(db, cluster, mode=body.mode, options=body.model_dump(exclude={"mode", "ssh"}),
                         requested_by=user.username)
    audit_logger.record(db, action="node_inspector.run", actor=user, target_type="cluster", target_id=str(cluster_id),
                        details={"run_id": str(run.id), "seq": run.seq, "mode": body.mode, "ssh": creds is not None},
                        request=request)
    run_id = run.id
    is_admin = command_trace.is_admin_user(user)

    async def job(sdb: Session, emit: Emit) -> dict[str, Any]:
        r = await svc.run_inspection(sdb, run_id, emit, ssh=creds)
        return {"run": svc.run_out(r, is_admin=is_admin)}

    return stream_async_job(job, name="node-inspector-run")


@router.get("/clusters/{cluster_id}/runs")
def list_runs(cluster_id: UUID, limit: int = Query(default=20, ge=1, le=200), db: Session = Depends(get_db),
              user: User = Depends(get_current_user)) -> dict[str, Any]:
    _cluster(db, cluster_id)
    rows = (db.query(NodeInspectRun).filter(NodeInspectRun.cluster_id == cluster_id)
            .order_by(NodeInspectRun.started_at.desc()).limit(limit).all())
    is_admin = command_trace.is_admin_user(user)
    return {"items": [svc.run_out(r, is_admin=is_admin, detail=False) for r in rows]}


@router.get("/clusters/{cluster_id}/runs/latest")
def latest_run(cluster_id: UUID, db: Session = Depends(get_db),
               user: User = Depends(get_current_user)) -> dict[str, Any]:
    _cluster(db, cluster_id)
    r = (db.query(NodeInspectRun).filter(NodeInspectRun.cluster_id == cluster_id)
         .order_by(NodeInspectRun.started_at.desc()).first())
    return {"run": svc.run_out(r, is_admin=command_trace.is_admin_user(user)) if r else None}


@router.get("/clusters/{cluster_id}/runs/{run_id}")
def get_run(cluster_id: UUID, run_id: UUID, db: Session = Depends(get_db),
            user: User = Depends(get_current_user)) -> dict[str, Any]:
    return {"run": svc.run_out(_run(db, cluster_id, run_id), is_admin=command_trace.is_admin_user(user))}


def _attachment(name: str) -> dict[str, str]:
    return {"Content-Disposition": f'attachment; filename="{name}"'}


@router.get("/clusters/{cluster_id}/runs/{run_id}/report.txt", response_class=PlainTextResponse)
def report_text(cluster_id: UUID, run_id: UUID, db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    """텍스트 보고서 — 결과 문장·해당 노드·기준·조치·버전 표(실행 로그·사실 원본 제외)."""
    cluster = _cluster(db, cluster_id)
    run = _run(db, cluster_id, run_id)
    return PlainTextResponse(REPORT.as_text(run, cluster.name),
                             headers=_attachment(f"{REPORT.file_stem(run, cluster.name)}.txt"))


@router.get("/clusters/{cluster_id}/runs/{run_id}/report.json")
def report_json(cluster_id: UUID, run_id: UUID, db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    """JSON 내보내기 — 판정·노드별·버전 표(실행 로그·사실 원본 제외)."""
    cluster = _cluster(db, cluster_id)
    run = _run(db, cluster_id, run_id)
    return JSONResponse(REPORT.as_json(run, cluster.name),
                        headers=_attachment(f"{REPORT.file_stem(run, cluster.name)}.json"))


@router.post("/clusters/{cluster_id}/runs/{run_id}/re-evaluate")
def reevaluate(cluster_id: UUID, run_id: UUID, request: Request, db: Session = Depends(get_db),
               user: User = Depends(require_operator)) -> dict[str, Any]:
    """저장된 사실을 현재 검사 정의로 다시 판정(수집 없음) — 기준을 바꾼 뒤 결과를 바로 확인할 때."""
    cluster = _cluster(db, cluster_id)
    run = _run(db, cluster_id, run_id)
    if run.status != "done":
        raise HTTPException(status_code=409, detail="끝난 실행만 다시 판정할 수 있습니다.")
    svc.reevaluate(db, run, cluster, user.username)
    audit_logger.record(db, action="node_inspector.reevaluate", actor=user, target_type="cluster",
                        target_id=str(cluster_id), details={"run_id": str(run_id)}, request=request)
    return {"run": svc.run_out(run, is_admin=command_trace.is_admin_user(user))}


class AckRequest(BaseModel):
    note: Optional[str] = Field(default=None, max_length=500)


@router.post("/clusters/{cluster_id}/runs/{run_id}/ack")
def acknowledge(cluster_id: UUID, run_id: UUID, body: AckRequest, request: Request, db: Session = Depends(get_db),
                user: User = Depends(require_operator)) -> dict[str, Any]:
    """경고 확인 — 실패가 있으면 확인할 수 없다(고친 뒤 다시 실행)."""
    run = _run(db, cluster_id, run_id)
    if run.status != "done":
        raise HTTPException(status_code=409, detail="끝난 실행만 확인할 수 있습니다.")
    if int((run.summary or {}).get("fail", 0)) > 0:
        raise HTTPException(status_code=409, detail="실패 항목이 있어 확인할 수 없습니다. 고친 뒤 다시 실행하세요.")
    svc.acknowledge(db, run, user.username, body.note)
    audit_logger.record(db, action="node_inspector.ack", actor=user, target_type="cluster",
                        target_id=str(cluster_id), details={"run_id": str(run_id), "warn": run.ack.get("count")},
                        request=request)
    return {"run": svc.run_out(run, is_admin=command_trace.is_admin_user(user))}
