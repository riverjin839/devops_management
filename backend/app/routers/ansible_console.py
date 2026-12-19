"""클러스터 콘솔 ▸ Ansible — 모듈(ad-hoc) 실행·프리셋 설정. 플레이북 실행은 ``routers/playbooks.py``.

실행은 ``playbooks`` 의 백그라운드 실행과 같은 모양이다: 시작 → ``run_id`` → ``?since=N`` 진행 조회 → 취소.
"""
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy.orm import Session

from app.auth.deps import get_cluster_scope, get_current_user, require_admin, require_operator
from app.database import get_db
from app.models import AnsibleAdhocRun, Cluster
from app.models.user import User
from app.schemas.ansible_console import (
    AdhocRunEntry,
    AdhocRunListResponse,
    AdhocRunProgress,
    AdhocRunRequest,
    AdhocRunStartResponse,
    AnsibleConsoleSettings,
    AnsibleConsoleSettingsUpdate,
    AnsiblePresetsUpdate,
)
from app.services import ansible_adhoc, audit_logger, command_trace
from app.services.cluster_access import ClusterScope, require_cluster_access

router = APIRouter(prefix="/ansible-console", tags=["ansible-console"])


@router.get("/settings", response_model=AnsibleConsoleSettings)
def get_settings(db: Session = Depends(get_db), _user: User = Depends(get_current_user)):
    return ansible_adhoc.load_settings(db)


@router.put("/settings/presets", response_model=AnsibleConsoleSettings)
def update_presets(
    payload: AnsiblePresetsUpdate,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
):
    ids = [p.id for p in payload.presets]
    if len(ids) != len(set(ids)):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="프리셋 id 가 겹칩니다")
    value = ansible_adhoc.save_settings(db, {"presets": [p.model_dump() for p in payload.presets]})
    audit_logger.record(
        db, action="ansible_console.presets.update", actor=actor, status="success",
        target_type="app_setting", target_id=ansible_adhoc.SETTINGS_KEY,
        details={"names": [p.name for p in payload.presets]}, request=request,
    )
    return value


@router.put("/settings", response_model=AnsibleConsoleSettings)
def update_settings(
    payload: AnsibleConsoleSettingsUpdate,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_admin),
):
    patch = payload.model_dump(exclude_none=True)
    if "read_modules" in patch:
        patch["read_modules"] = sorted({m.strip() for m in patch["read_modules"] if m.strip()})
    value = ansible_adhoc.save_settings(db, patch)
    audit_logger.record(
        db, action="ansible_console.settings.update", actor=actor, status="success",
        target_type="app_setting", target_id=ansible_adhoc.SETTINGS_KEY, details=patch, request=request,
    )
    return value


def _progress(run: AnsibleAdhocRun, since: int) -> AdhocRunProgress:
    lines = list(run.log_lines or [])
    since = max(0, min(since, len(lines)))
    return AdhocRunProgress(
        **AdhocRunEntry.model_validate(run).model_dump(),
        finished=run.status != "running",
        cancel_requested=bool(run.cancel_requested),
        cancelled_by=run.cancelled_by,
        # 실행 명령(cmd) 줄은 관리자에게만 — 거른 뒤에도 next 는 원본 줄 수.
        log_lines=command_trace.visible_lines(lines[since:]),
        next=len(lines),
    )


def _get_run(db: Session, run_id: UUID, scope: ClusterScope) -> AnsibleAdhocRun:
    run = db.query(AnsibleAdhocRun).filter(AnsibleAdhocRun.id == run_id).first()
    if run is None or not scope.visible(run.cluster_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="실행 기록이 없습니다")
    return run


@router.post("/clusters/{cluster_id}/adhoc", response_model=AdhocRunStartResponse, status_code=status.HTTP_202_ACCEPTED)
def start_adhoc_run(
    cluster_id: UUID,
    payload: AdhocRunRequest,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
):
    """모듈 1개를 백그라운드로 실행한다. 같은 클러스터에 실행 중인 모듈이 있으면 409."""
    cluster = db.query(Cluster).filter(Cluster.id == cluster_id).first()
    if cluster is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="클러스터가 없습니다")
    busy = ansible_adhoc.active_run(db, cluster_id)
    if busy is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"이 클러스터에서 모듈 실행이 이미 진행 중입니다({busy.module}, {busy.triggered_by_username or '-'}) — 끝나거나 중지한 뒤 다시 실행하세요.",
        )
    audit_logger.record(
        db, action="ansible.adhoc.run", actor=actor, status="success",
        target_type="cluster", target_id=cluster_id,
        details={
            "cluster": cluster.name, "module": payload.module, "args": command_trace.mask(payload.args),
            "limit": payload.limit, "become": bool(payload.become), "check_mode": payload.check_mode,
        },
        request=request,
    )
    run = ansible_adhoc.begin_run(
        db, cluster,
        module=payload.module, args=payload.args, target=payload.limit,
        become=bool(payload.become), check_mode=payload.check_mode,
        user_id=str(actor.id), username=actor.display_name or actor.username,
    )
    ansible_adhoc.start_background_run(run.id, {
        "args": payload.args,
        "ssh_username": payload.ssh_username,
        "ssh_password": payload.ssh_password,
        "ssh_port": payload.ssh_port,
        "ssh_private_key": payload.ssh_private_key,
        "become_password": payload.become_password,
    })
    return AdhocRunStartResponse(run_id=run.id, status=run.status)


@router.get("/clusters/{cluster_id}/adhoc", response_model=AdhocRunListResponse)
def list_adhoc_runs(
    cluster_id: UUID,
    limit: int = Query(default=50, ge=1, le=500),
    db: Session = Depends(get_db),
):
    runs = (
        db.query(AnsibleAdhocRun)
        .filter(AnsibleAdhocRun.cluster_id == cluster_id)
        .order_by(AnsibleAdhocRun.started_at.desc())
        .limit(limit)
        .all()
    )
    return AdhocRunListResponse(data=runs)


@router.get("/adhoc/{run_id}", response_model=AdhocRunProgress)
def get_adhoc_run(
    run_id: UUID,
    since: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    scope: ClusterScope = Depends(get_cluster_scope),
):
    run = _get_run(db, run_id, scope)
    ansible_adhoc.reap_if_stale(db, run)
    return _progress(run, since)


@router.post("/adhoc/{run_id}/cancel", response_model=AdhocRunProgress)
def cancel_adhoc_run(
    run_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
    scope: ClusterScope = Depends(get_cluster_scope),
):
    """실행 취소 — 실행 스레드가 1초 안에 보고 ansible 프로세스 그룹을 끊는다. 끝난 실행이면 그대로(멱등)."""
    run = _get_run(db, run_id, scope)
    require_cluster_access(db, actor, run.cluster_id)
    if run.status == "running" and not ansible_adhoc.reap_if_stale(db, run):
        run.cancel_requested = True
        run.cancelled_by = (actor.display_name or actor.username or "")[:64]
        db.commit()
        audit_logger.record(
            db, action="ansible.adhoc.cancel", actor=actor, status="success",
            target_type="cluster", target_id=run.cluster_id,
            details={"run_id": str(run.id), "module": run.module}, request=request,
        )
        db.refresh(run)
    return _progress(run, 0)
