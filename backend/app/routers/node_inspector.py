"""노드 인스펙터 라우터 — 노드 OS 기준 준수·노드 간 일관성 검사(K8S 허브 ▸ 점검 ▸ 노드 인스펙터).

경로의 ``cluster_id`` 는 마운트 의존성(``enforce_cluster_access``)이 read/operate 를 판정한다.
실행은 조회형(노드를 바꾸지 않음)이지만 노드·클러스터에 명령을 보내므로 operator 이상.
판정·실행 로직은 ``services/node_inspector/`` 에 있다.
"""
from __future__ import annotations

from datetime import datetime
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
from app.services import audit_logger, command_trace, run_control, ssh_session
from app.services.node_inspector import checks as C
from app.services.node_inspector import prejoin as PREJOIN
from app.services.node_inspector import report as REPORT
from app.services.node_inspector import service as svc
from app.services.node_inspector.settings import COMPARE_BY, SSH_ADDRESS, get_settings, set_settings
from app.services.node_inspector.ssh_collect import SshCreds
from app.services.sse import Emit, stream_async_job

router = APIRouter(prefix="/node-inspector", tags=["Node Inspector"])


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
    pair_sample: Optional[int] = Field(default=None, ge=1, le=200)
    gate_max_age_hours: Optional[int] = Field(default=None, ge=1, le=720)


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

class SshAuth(BaseModel):
    """SSH 접속 정보 — 이 요청 동안만 쓰고 실행 기록·감사·로그에 남기지 않는다."""
    username: str = Field(default="root", min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_.][A-Za-z0-9_.@-]*$")
    port: int = Field(default=22, ge=1, le=65535)
    # SecretStr — repr·검증 오류 응답·디버그 출력에 값이 나오지 않는다.
    password: Optional[SecretStr] = Field(default=None, max_length=1024)
    private_key: Optional[SecretStr] = Field(default=None, max_length=32_000)
    use_sudo: bool = True


@router.get("/clusters/{cluster_id}/checks")
def list_checks(cluster_id: UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)) -> dict[str, Any]:
    """이 클러스터에 적용되는 정의(공통 + 클러스터 재정의·전용). SSH 명령 원문은 관리자만."""
    _cluster(db, cluster_id)
    is_admin = command_trace.is_admin_user(user)
    return {"items": [C.visible(d, is_admin=is_admin) for d in C.load_checks(db, cluster_id)]}


class CheckBody(BaseModel):
    """검사 정의 — 만들 때는 check_id·group·scope·fact·op·severity·title·msg_pass·msg_fail 가 필요하고,
    고칠 때는 바꿀 필드만 보낸다. 검증 규칙은 ``services/node_inspector/checks.validate``."""
    check_id: Optional[str] = Field(default=None, max_length=64)
    group: Optional[str] = Field(default=None, max_length=32)
    scope: Optional[str] = Field(default=None, max_length=8)
    fact: Optional[str] = Field(default=None, max_length=200)
    command: Optional[str] = Field(default=None, max_length=4000)
    extract: Optional[str] = Field(default=None, max_length=32)
    op: Optional[str] = Field(default=None, max_length=16)
    expected: Optional[str] = Field(default=None, max_length=500)
    params: Optional[dict[str, Any]] = None
    severity: Optional[str] = Field(default=None, max_length=8)
    node_glob: Optional[str] = Field(default=None, max_length=500)
    modes: Optional[list[str]] = Field(default=None, max_length=3)
    enabled: Optional[bool] = None
    title: Optional[str] = Field(default=None, max_length=300)
    msg_pass: Optional[str] = Field(default=None, max_length=500)
    msg_fail: Optional[str] = Field(default=None, max_length=500)
    remediation: Optional[dict[str, Any]] = None
    sort_order: Optional[int] = Field(default=None, ge=0, le=100000)


def _check_error(e: C.CheckError) -> HTTPException:
    first = next(iter(e.errors.values()), "저장할 수 없습니다")
    return HTTPException(status_code=e.status, detail={"message": first, "errors": e.errors})


def _audit_check(db: Session, request: Request, user: User, action: str, check_id: str,
                 cluster_id: Optional[UUID], details: dict[str, Any]) -> None:
    # 바뀐 필드 이름만 남긴다(값은 정의 행에 있고, SSH 명령 원문을 감사 목록에 퍼뜨리지 않는다).
    audit_logger.record(db, action=f"node_inspector.check.{action}", actor=user, target_type="node_inspect_check",
                        target_id=check_id, details={"cluster_id": str(cluster_id) if cluster_id else None, **details},
                        request=request)


@router.post("/checks/validate")
def validate_check(body: CheckBody, db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    """저장 전 검증 — {errors: {필드: 사유}}. 편집기가 「쓰기 명령 포함 — 저장 불가」를 입력 중에 보인다."""
    from app.services.node_inspector import script as SCRIPT

    defn = body.model_dump(exclude_unset=True)
    base = {"origin": "custom", "params": {}, "remediation": {}, "modes": list(C.MODES), **defn}
    base["sources"] = C.sources_of(base.get("fact") or "")
    errors = C.validate(base)
    return {"errors": errors, "command_reasons": SCRIPT.validate_command(defn.get("command"))}


@router.post("/checks", status_code=201)
def create_common_check(body: CheckBody, request: Request, db: Session = Depends(get_db),
                        user: User = Depends(require_admin)) -> dict[str, Any]:
    """공통 직접 추가 검사(모든 클러스터) — admin."""
    try:
        out = C.create(db, body.model_dump(exclude_unset=True), cluster_id=None, actor=user.username, is_admin=True)
    except C.CheckError as e:
        raise _check_error(e) from None
    _audit_check(db, request, user, "create", out["check_id"], None, {"fields": sorted(body.model_fields_set)})
    return {"check": C.visible(out, is_admin=True)}


@router.put("/checks/{check_id}")
def update_common_check(check_id: str, body: CheckBody, request: Request, db: Session = Depends(get_db),
                        user: User = Depends(require_admin)) -> dict[str, Any]:
    """공통 정의 수정 — admin. 기본 검사는 읽는 방식(사실·명령·파서·범위·연산자·그룹)을 바꿀 수 없다."""
    try:
        out, changes = C.update(db, check_id, body.model_dump(exclude_unset=True, exclude={"check_id"}),
                                cluster_id=None, actor=user.username, is_admin=True)
    except C.CheckError as e:
        raise _check_error(e) from None
    _audit_check(db, request, user, "update", check_id, None, {"fields": sorted(changes)})
    return {"check": C.visible(out, is_admin=True)}


@router.delete("/checks/{check_id}")
def delete_common_check(check_id: str, request: Request, db: Session = Depends(get_db),
                        user: User = Depends(require_admin)) -> dict[str, Any]:
    """공통 직접 추가 검사 삭제(같은 id 의 클러스터 행 포함) — admin. 기본 검사는 409(끄기만)."""
    try:
        out = C.delete(db, check_id, cluster_id=None)
    except C.CheckError as e:
        raise _check_error(e) from None
    _audit_check(db, request, user, "delete", check_id, None, out)
    return out


@router.post("/checks/{check_id}/reset")
def reset_common_check(check_id: str, request: Request, db: Session = Depends(get_db),
                       user: User = Depends(require_admin)) -> dict[str, Any]:
    """기본 검사를 시드 값으로 되돌림 — admin. 클러스터 재정의는 그대로."""
    try:
        out = C.reset(db, check_id, user.username)
    except C.CheckError as e:
        raise _check_error(e) from None
    _audit_check(db, request, user, "reset", check_id, None, {})
    return {"check": C.visible(out, is_admin=True)}


@router.post("/clusters/{cluster_id}/checks", status_code=201)
def create_cluster_check(cluster_id: UUID, body: CheckBody, request: Request, db: Session = Depends(get_db),
                         user: User = Depends(require_operator)) -> dict[str, Any]:
    """이 클러스터 전용 직접 추가 검사 — operator(+ 그 클러스터 operate). SSH 명령은 관리자만."""
    _cluster(db, cluster_id)
    is_admin = command_trace.is_admin_user(user)
    try:
        out = C.create(db, body.model_dump(exclude_unset=True), cluster_id=cluster_id, actor=user.username,
                       is_admin=is_admin)
    except C.CheckError as e:
        raise _check_error(e) from None
    _audit_check(db, request, user, "create", out["check_id"], cluster_id, {"fields": sorted(body.model_fields_set)})
    return {"check": C.visible(out, is_admin=is_admin)}


@router.put("/clusters/{cluster_id}/checks/{check_id}")
def update_cluster_check(cluster_id: UUID, check_id: str, body: CheckBody, request: Request,
                         db: Session = Depends(get_db), user: User = Depends(require_operator)) -> dict[str, Any]:
    """이 클러스터에서 재정의(공통 행을 복사해 고침) 또는 클러스터 전용 검사 수정 — operator."""
    _cluster(db, cluster_id)
    is_admin = command_trace.is_admin_user(user)
    try:
        out, changes = C.update(db, check_id, body.model_dump(exclude_unset=True, exclude={"check_id"}),
                                cluster_id=cluster_id, actor=user.username, is_admin=is_admin)
    except C.CheckError as e:
        raise _check_error(e) from None
    _audit_check(db, request, user, "override", check_id, cluster_id, {"fields": sorted(changes)})
    return {"check": C.visible(out, is_admin=is_admin)}


@router.delete("/clusters/{cluster_id}/checks/{check_id}")
def delete_cluster_check(cluster_id: UUID, check_id: str, request: Request, db: Session = Depends(get_db),
                         user: User = Depends(require_operator)) -> dict[str, Any]:
    """재정의 해제(공통 정의로 되돌림) 또는 클러스터 전용 검사 삭제 — operator."""
    _cluster(db, cluster_id)
    try:
        out = C.delete(db, check_id, cluster_id=cluster_id)
    except C.CheckError as e:
        raise _check_error(e) from None
    _audit_check(db, request, user, "delete", check_id, cluster_id, out)
    return out


class TestRequest(BaseModel):
    node: Optional[str] = Field(default=None, max_length=253, description="노드 단독 검사의 대상(비우면 첫 노드)")
    draft: Optional[CheckBody] = Field(default=None, description="저장하지 않은 편집 내용으로 시험(비우면 저장된 정의)")
    ssh: Optional[SshAuth] = None


@router.post("/clusters/{cluster_id}/checks/{check_id}/test")
async def run_check_test(cluster_id: UUID, check_id: str, body: TestRequest, request: Request,
                     db: Session = Depends(get_db), user: User = Depends(require_operator)):
    """검사 1개 시험 실행 SSE(log·result) — 저장하지 않는다. ``draft`` 로 저장 전 편집 내용을 시험할 수 있다."""
    cluster = _cluster(db, cluster_id)
    is_admin = command_trace.is_admin_user(user)
    saved = next((d for d in C.load_checks(db, cluster_id) if d["check_id"] == check_id), None)
    patch = body.draft.model_dump(exclude_unset=True, exclude={"check_id"}) if body.draft else {}
    if saved is None and not patch:
        raise HTTPException(status_code=404, detail="검사를 찾을 수 없습니다.")
    base = saved or {"check_id": check_id, "origin": "custom", "params": {}, "remediation": {}, "enabled": True}
    if "command" in patch and not is_admin and (patch.get("command") or None) != (base.get("command") or None):
        raise HTTPException(status_code=403, detail="SSH 명령은 관리자만 정할 수 있습니다.")
    try:
        if saved is not None:
            C._guard_locked(saved, C._clean_patch(patch))
        defn = C._finalize({**base, **C._clean_patch(patch), "check_id": check_id})
    except C.CheckError as e:
        raise _check_error(e) from None
    creds = _creds(body.ssh)
    audit_logger.record(db, action="node_inspector.check.test", actor=user, target_type="node_inspect_check",
                        target_id=check_id, details={"cluster_id": str(cluster_id), "node": body.node,
                                                     "draft": bool(patch), "ssh": creds is not None}, request=request)

    async def job(sdb: Session, emit: Emit) -> dict[str, Any]:
        try:
            out = await svc.test_check(sdb, cluster, defn, body.node, creds, emit)
        except ValueError as e:
            raise HTTPException(status_code=422, detail=str(e)) from None
        return {**out, "check": C.visible(defn, is_admin=is_admin)}

    return stream_async_job(job, name="node-inspector-check-test")


# ── 실행 ─────────────────────────────────────────────────────────────────────

def _creds(ssh: Optional[SshAuth]) -> Optional[SshCreds]:
    """요청의 SSH 접속 정보 → 실행 함수에만 넘기는 객체(저장 안 함)."""
    if ssh is None:
        return None
    pw = ssh_session.mark(ssh.password.get_secret_value()) if ssh.password else None
    key = ssh.private_key.get_secret_value() if ssh.private_key else None
    if not (pw or key):
        raise HTTPException(status_code=422, detail="SSH 비밀번호 또는 개인 키를 넣으세요.")
    return SshCreds(username=ssh.username, port=ssh.port, password=pw, private_key=key, use_sudo=ssh.use_sudo)


def _ensure_not_busy(db: Session, cluster_id: UUID) -> None:
    run_control.lock(db, NodeInspectRun, cluster_id)
    run_control.close_stale(db, NodeInspectRun, cluster_id)
    if busy := run_control.running(db, NodeInspectRun, cluster_id):
        raise HTTPException(status_code=409, detail=f"이 클러스터에서 인스펙터 #{busy.seq} 이 실행 중입니다.")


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
    _ensure_not_busy(db, cluster_id)
    creds = _creds(body.ssh)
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
    run_control.close_stale(db, NodeInspectRun, cluster_id)
    db.commit()
    rows = (db.query(NodeInspectRun).filter(NodeInspectRun.cluster_id == cluster_id)
            .order_by(NodeInspectRun.started_at.desc()).limit(limit).all())
    is_admin = command_trace.is_admin_user(user)
    return {"items": [svc.run_out(r, is_admin=is_admin, detail=False) for r in rows]}


@router.get("/clusters/{cluster_id}/runs/latest")
def latest_run(cluster_id: UUID, db: Session = Depends(get_db),
               user: User = Depends(get_current_user)) -> dict[str, Any]:
    _cluster(db, cluster_id)
    run_control.close_stale(db, NodeInspectRun, cluster_id)
    db.commit()
    # 노드 추가 전 실행은 마법사가 보여 준다 — 실행 화면의 「최근 결과」는 운영 중인 노드 검사만.
    r = (db.query(NodeInspectRun).filter(NodeInspectRun.cluster_id == cluster_id, NodeInspectRun.mode != "prejoin")
         .order_by(NodeInspectRun.started_at.desc()).first())
    return {"run": svc.run_out(r, is_admin=command_trace.is_admin_user(user)) if r else None}


@router.get("/clusters/{cluster_id}/runs/{run_id}")
def get_run(cluster_id: UUID, run_id: UUID, db: Session = Depends(get_db),
            user: User = Depends(get_current_user)) -> dict[str, Any]:
    return {"run": svc.run_out(_run(db, cluster_id, run_id), is_admin=command_trace.is_admin_user(user))}


@router.post("/clusters/{cluster_id}/runs/{run_id}/cancel")
def cancel_run(cluster_id: UUID, run_id: UUID, request: Request, db: Session = Depends(get_db),
               user: User = Depends(require_operator)) -> dict[str, Any]:
    """중지 요청 — 실행하는 쪽이 1초 안에 읽고 열린 SSH 접속을 끊는다. 이미 끝난 실행이면 그 상태를 돌려준다."""
    run = _run(db, cluster_id, run_id)
    run_control.request_cancel(db, NodeInspectRun, run)
    audit_logger.record(db, action="node_inspector.cancel", actor=user, target_type="cluster", target_id=str(cluster_id),
                        details={"run_id": str(run_id), "seq": run.seq}, request=request)
    return {"status": run.status}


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


# ── 게이트(D10) — 노드 추가 전·업그레이드 전 ──────────────────────────────────────

@router.get("/clusters/{cluster_id}/gate")
def get_gate(cluster_id: UUID, mode: Literal["preupgrade", "prejoin", "regular"] = "preupgrade",
             run_id: Optional[UUID] = None, db: Session = Depends(get_db),
             _: User = Depends(get_current_user)) -> dict[str, Any]:
    """계속해도 되는가 — 실패 있으면 막힘, 경고·수집 실패는 확인 후 통과. 업그레이드 전은 실행 시각 제한도 본다."""
    _cluster(db, cluster_id)
    if run_id is not None:
        run = _run(db, cluster_id, run_id)
    else:
        run = (db.query(NodeInspectRun)
               .filter(NodeInspectRun.cluster_id == cluster_id, NodeInspectRun.mode == mode,
                       NodeInspectRun.status.in_(("done", "failed")))
               .order_by(NodeInspectRun.started_at.desc()).first())
    max_age = get_settings(db)["gate_max_age_hours"] if mode == "preupgrade" else None
    return {"mode": mode, **PREJOIN.gate(run, max_age_hours=max_age)}


# ── 노드 추가 전 마법사(D9) ──────────────────────────────────────────────────────

class ResolveRequest(BaseModel):
    hosts: str = Field(min_length=1, max_length=20000, description="호스트 지정 — 줄·쉼표로 여러 개, [01-10] 숫자 범위")
    port: int = Field(default=22, ge=1, le=65535)


@router.post("/clusters/{cluster_id}/prejoin/resolve")
async def prejoin_resolve(cluster_id: UUID, body: ResolveRequest, request: Request, db: Session = Depends(get_db),
                          user: User = Depends(require_operator)):
    """1단계 「확인」 — 패턴 전개 + 이름 해석 + SSH 포트 응답 + 이미 노드인지. 로그는 SSE(관리자는 보낸 확인 cmd 줄)."""
    _cluster(db, cluster_id)
    try:
        hosts = PREJOIN.expand_hosts(body.hosts)
    except PREJOIN.PatternError as e:
        raise HTTPException(status_code=422, detail=str(e))
    cfg = get_settings(db)
    audit_logger.record(db, action="node_inspector.prejoin.resolve", actor=user, target_type="cluster",
                        target_id=str(cluster_id), details={"hosts": len(hosts), "port": body.port}, request=request)
    port = body.port

    async def job(sdb: Session, emit: Emit) -> dict[str, Any]:
        import asyncio

        from app.services.node_inspector import collect as COL

        def log(level: str, message: str) -> None:
            emit({"type": "log", "level": level, "ts": datetime.utcnow().isoformat(), "message": message})

        with command_trace.bind(lambda line: log(command_trace.CMD_LEVEL, line)):
            log("info", f"호스트 {len(hosts):,}대 확인 — 이름 해석 · {port} 포트 응답 (노드에 로그인하지 않음)")
            cluster = sdb.get(Cluster, cluster_id)  # 요청 세션은 스트림 동안 쓰지 않는다
            api, api_err = await asyncio.to_thread(COL.fetch_api_nodes, cluster, cfg["compare_by"])
            if api_err:
                log("warn", f"기존 노드 목록을 읽지 못해 '이미 노드' 판정은 빠집니다: {api_err}")
            existing = {n: (f or {}).get("internal_ip") for n, f in (api or {}).items()}
            rows = await asyncio.to_thread(PREJOIN.resolve_hosts, hosts, port=port,
                                           timeout=float(min(cfg["ssh_connect_timeout"], 5)),
                                           parallel=int(cfg["ssh_parallel"]) * 2, existing=existing, log=log)
            ok = sum(1 for r in rows if r["ok"])
            log("info" if ok == len(rows) else "warn", f"확인 끝 — 사용 가능 {ok:,}/{len(rows):,}대")
        return {"rows": rows, "existing_count": len(existing), "port": port}

    return stream_async_job(job, name="node-inspector-prejoin-resolve")


class PrejoinHost(BaseModel):
    name: str = Field(min_length=1, max_length=253)
    address: Optional[str] = Field(default=None, max_length=64)


class PrejoinRunRequest(BaseModel):
    hosts: list[PrejoinHost] = Field(min_length=1, max_length=PREJOIN.MAX_HOSTS)
    groups: Optional[list[str]] = Field(default=None, max_length=20)
    ssh: SshAuth


@router.post("/clusters/{cluster_id}/prejoin/stream")
async def prejoin_stream(cluster_id: UUID, body: PrejoinRunRequest, request: Request, db: Session = Depends(get_db),
                         user: User = Depends(require_operator)):
    """3단계 「검사」 — 새 호스트를 SSH 로 읽어 노드 추가 전 검사(mode prejoin). 자격증명은 저장하지 않는다."""
    cluster = _cluster(db, cluster_id)
    _ensure_not_busy(db, cluster_id)
    creds = _creds(body.ssh)
    hosts = [{"name": h.name.strip().lower(), "address": (h.address or "").strip() or None} for h in body.hosts]
    run = svc.create_run(db, cluster, mode="prejoin", source="prejoin", requested_by=user.username,
                         options={"groups": body.groups, "check_ids": None, "node_glob": None,
                                  "include_maintenance": True, "_prejoin": {"hosts": hosts}})
    audit_logger.record(db, action="node_inspector.prejoin.run", actor=user, target_type="cluster",
                        target_id=str(cluster_id), details={"run_id": str(run.id), "seq": run.seq, "hosts": len(hosts)},
                        request=request)
    run_id = run.id
    is_admin = command_trace.is_admin_user(user)

    async def job(sdb: Session, emit: Emit) -> dict[str, Any]:
        r = await svc.run_inspection(sdb, run_id, emit, ssh=creds)
        return {"run": svc.run_out(r, is_admin=is_admin),
                "gate": PREJOIN.gate(r)}

    return stream_async_job(job, name="node-inspector-prejoin")


@router.get("/clusters/{cluster_id}/prejoin/groups")
def prejoin_groups(cluster_id: UUID, hosts: str = Query(default="", max_length=20000), db: Session = Depends(get_db),
                   _: User = Depends(get_current_user)) -> dict[str, Any]:
    """4단계 「노드 그룹」 — 서비스 구성 노드 그룹과 새 호스트가 드는 그룹(서비스별 처음 일치 하나)."""
    from app.models.service_config import ServiceConfigGroup

    _cluster(db, cluster_id)
    names = [h.strip().lower() for h in hosts.split(",") if h.strip()][: PREJOIN.MAX_HOSTS]
    groups = db.query(ServiceConfigGroup).filter(ServiceConfigGroup.cluster_id == cluster_id).all()
    return {"items": PREJOIN.match_groups(groups, names)}


class PrejoinCompleteRequest(BaseModel):
    group_ids: list[str] = Field(default_factory=list, max_length=50)
    note: Optional[str] = Field(default=None, max_length=500)


@router.post("/clusters/{cluster_id}/runs/{run_id}/prejoin/complete")
def prejoin_complete(cluster_id: UUID, run_id: UUID, body: PrejoinCompleteRequest, request: Request,
                     db: Session = Depends(get_db), user: User = Depends(require_operator)) -> dict[str, Any]:
    """마법사 「완료」 — 게이트가 통과일 때만(실패 0, 경고·수집 실패는 확인됨) 결정·확인자를 실행 기록에 남긴다."""
    run = _run(db, cluster_id, run_id)
    if run.mode != "prejoin":
        raise HTTPException(status_code=409, detail="노드 추가 전 실행이 아닙니다.")
    g = PREJOIN.gate(run)
    if not g["ready"]:
        raise HTTPException(status_code=409, detail=g["reason"])
    opts = dict(run.options or {})
    pj = dict(opts.get("_prejoin") or {})
    pj["decision"] = {"by": user.username, "at": datetime.utcnow().isoformat(), "group_ids": body.group_ids,
                      "note": (body.note or "")[:500]}
    opts["_prejoin"] = pj
    run.options = opts
    db.commit()
    audit_logger.record(db, action="node_inspector.prejoin.complete", actor=user, target_type="cluster",
                        target_id=str(cluster_id),
                        details={"run_id": str(run_id), "hosts": len(pj.get("hosts") or []), "group_ids": body.group_ids},
                        request=request)
    return {"run": svc.run_out(run, is_admin=command_trace.is_admin_user(user)), "gate": PREJOIN.gate(run)}
