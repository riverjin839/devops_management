"""Batch job registration + execution.

Pattern (extending with new job types):
  1. Add a `BatchJobExecutor` subclass under `app/services/batch_jobs/`.
  2. Decorate it with `@register_executor`.
  3. Import it from `app/services/batch_jobs/__init__.py` so the registration
     side-effect runs.
That's it — `GET /api/v1/batch-jobs/types` will surface it and the existing
CRUD/run endpoints work unchanged.
"""
from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy.orm import Session

from app.auth.deps import require_operator
from app.database import get_db
from app.models import BatchJob, BatchJobRun, Cluster, User
from app.services import active_runs, audit_logger
from app.services.cluster_access import has_cluster_access, require_cluster_access
from app.schemas.batch_job import (
    BatchJobBulkRunItem,
    BatchJobBulkRunRequest,
    BatchJobBulkRunResponse,
    BatchJobCreate,
    BatchJobListResponse,
    BatchJobResponse,
    BatchJobRunListResponse,
    BatchJobRunRequest,
    BatchJobRunResponse,
    BatchJobStopResponse,
    BatchJobTestConnectionRequest,
    BatchJobTestConnectionResponse,
    BatchJobTypeListResponse,
    BatchJobUpdate,
)
from app.services.batch_job_service import (
    BatchJobNotFound,
    UnknownJobType,
    execute_job,
    get_job_or_404,
)
from app.services.batch_jobs import get_executor, list_executors
from app.services.secret_box import decrypt as decrypt_secret
from app.services.secret_box import encrypt as encrypt_secret
from app.services.ssh_runner import SSHTarget, test_connection as ssh_test_connection

router = APIRouter(prefix="/batch-jobs", tags=["batch-jobs"])


def _requires_ssh(job_type: str) -> bool:
    """job_type 의 executor 가 SSH 를 요구하는지. 미등록 타입은 보수적으로 True."""
    executor = get_executor(job_type)
    return True if executor is None else executor.requires_ssh


def _validate_script_selection(db: Session, *, script_id, script_version_id) -> None:
    """execution_mode='script' 생성/수정 시 공통 검증 (create_job 전용 — job_type/
    script 는 생성 후 변경 불가라 update 경로는 이 검증을 타지 않는다)."""
    from app.models.executable_script import ExecutableScript, ExecutableScriptVersion

    if not script_id:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="execution_mode='script' 는 script_id 가 필요합니다.",
        )
    script = db.query(ExecutableScript).filter(ExecutableScript.id == script_id).first()
    if script is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="스크립트를 찾을 수 없습니다.")
    if script.kind not in ("shell", "ansible_playbook"):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=(
                "Python 스크립트는 아직 Batch Job 실행을 지원하지 않습니다 — 대상 클러스터의 "
                "일회용 K8s Job 실행기가 Phase 2 에 구현될 예정입니다."
            ),
        )
    if script_version_id:
        version = (
            db.query(ExecutableScriptVersion)
            .filter(ExecutableScriptVersion.id == script_version_id, ExecutableScriptVersion.script_id == script_id)
            .first()
        )
        if version is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="해당 스크립트 버전을 찾을 수 없습니다.")


def _require_cron_credentials(
    *,
    cron: str | None,
    has_password: bool,
    has_private_key: bool,
    default_host: str | None = None,
    job_type: str | None = None,
) -> None:
    """Raise 422 if a cron schedule is set but is missing what unattended runs need.

    Design Ref: §2.3.3 — shared invariant for create + update.
    Plan SC: SC-2 (POST 422) / SC-3 (PUT 422 after merge).

    Arguments reflect the *final* post-merge state — for PUT the caller
    must merge ``payload`` with the existing DB row first.

    ``default_host`` 검증은 자격증명 검증과 같은 이유로 필요하다 — host 가 없으면
    ``execute_job`` 이 매 실행마다 ``ValueError`` 를 raise 하는데, 그 시점이
    ``last_run_at`` 갱신 *이전*이라 디스패처가 이 잡을 계속 due 로 보고 매분
    재큐잉하는 retry storm 이 된다. 저장 시점에 막아 애초에 그런 잡이 등록되지
    않게 한다.
    """
    if not (cron and cron.strip()):
        return
    if job_type is not None and not _requires_ssh(job_type):
        # 클러스터 스코프(non-SSH) 잡 — 무인 실행에 host/자격증명이 필요 없다.
        return
    if not (has_password or has_private_key):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=(
                "cron 을 사용하려면 saved_password 또는 saved_private_key 중 "
                "하나가 필요합니다. 둘 다 비우면 스케줄러가 매분 silent skip 합니다."
            ),
        )
    if not (default_host and default_host.strip()):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=(
                "cron 을 사용하려면 default_host 가 필요합니다. 비우면 무인 실행마다 "
                "실패하면서 디스패처가 매분 재시도합니다."
            ),
        )


def _to_response(job: BatchJob) -> dict:
    """Serialise a BatchJob row into the response shape, hiding ciphertext
    behind boolean has_* flags."""
    script_name = None
    script_kind = None
    if job.execution_mode == "script" and job.script is not None:
        script_name = job.script.name
        script_kind = job.script.kind
    return {
        "id": job.id,
        "cluster_id": job.cluster_id,
        "name": job.name,
        "description": job.description,
        "job_type": job.job_type,
        "default_host": job.default_host,
        "default_port": job.default_port or 22,
        "default_username": job.default_username or "root",
        "params": job.params,
        "cron": job.cron,
        "enabled": job.enabled if job.enabled is not None else True,
        "last_status": job.last_status or "unknown",
        "last_run_at": job.last_run_at,
        "last_schedule_check_at": job.last_schedule_check_at,
        "last_schedule_note": job.last_schedule_note,
        "created_at": job.created_at,
        "updated_at": job.updated_at,
        "has_saved_password": bool(job.encrypted_password),
        "has_saved_private_key": bool(job.encrypted_private_key),
        "requires_ssh": _requires_ssh(job.job_type),
        "execution_mode": job.execution_mode or "system",
        "script_id": job.script_id,
        "script_version_id": job.script_version_id,
        "script_name": script_name,
        "script_kind": script_kind,
    }


# ── job type registry ────────────────────────────────────────────────────────

@router.get("/types", response_model=BatchJobTypeListResponse)
def list_job_types():
    """Registered batch job types — drives the 'New Job' UI."""
    return BatchJobTypeListResponse(data=list_executors())


# ── CRUD ─────────────────────────────────────────────────────────────────────

@router.get("", response_model=BatchJobListResponse)
def list_jobs(
    cluster_id: UUID | None = Query(default=None),
    job_type: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    q = db.query(BatchJob)
    if cluster_id:
        q = q.filter(BatchJob.cluster_id == cluster_id)
    if job_type:
        q = q.filter(BatchJob.job_type == job_type)
    jobs = q.order_by(BatchJob.created_at.desc()).all()
    return BatchJobListResponse(data=[_to_response(j) for j in jobs])


@router.post("", response_model=BatchJobResponse, status_code=status.HTTP_201_CREATED)
def create_job(
    payload: BatchJobCreate,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
):
    if not db.query(Cluster).filter(Cluster.id == payload.cluster_id).first():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cluster not found")
    require_cluster_access(db, actor, payload.cluster_id)

    effective_job_type = payload.job_type
    if payload.execution_mode == "script":
        effective_job_type = "script"
        _validate_script_selection(db, script_id=payload.script_id, script_version_id=payload.script_version_id)
    elif get_executor(payload.job_type) is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Unknown job_type '{payload.job_type}'. See GET /batch-jobs/types.",
        )

    # Block silent-skip case at registration (Plan SC-2).
    _require_cron_credentials(
        cron=payload.cron,
        has_password=bool(payload.saved_password),
        has_private_key=bool(payload.saved_private_key),
        default_host=payload.default_host,
        job_type=effective_job_type,
    )

    data = payload.model_dump()
    saved_password = data.pop("saved_password", None)
    saved_private_key = data.pop("saved_private_key", None)
    data["job_type"] = effective_job_type

    job = BatchJob(**data)
    if saved_password:
        job.encrypted_password = encrypt_secret(saved_password)
    if saved_private_key:
        job.encrypted_private_key = encrypt_secret(saved_private_key)
    db.add(job)
    db.commit()
    db.refresh(job)

    audit_logger.record(
        db, action="batch_job.create", actor=actor, target_type="batch_job", target_id=job.id,
        details={
            "name": job.name, "job_type": job.job_type, "cluster_id": str(job.cluster_id),
            "cron": job.cron,
        },
        request=request,
    )
    return _to_response(job)


@router.post("/bulk-run", response_model=BatchJobBulkRunResponse)
def bulk_run_jobs(
    payload: BatchJobBulkRunRequest,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
):
    """선택한 여러 잡(여러 클러스터)을 백그라운드로 일괄 실행.

    저장된 자격증명을 사용하므로 자격증명이 없는 잡은 스킵한다(평문 비밀번호를 broker 로
    내보내지 않기 위함 — 스케줄 실행과 동일). 각 잡은 Celery 로 비동기 큐잉되며 결과는
    Batch Job 실행 이력에서 확인. 큐잉을 요청한 사용자는 triggered_by 로 전달되어
    각 BatchJobRun 에 남는다(admin 이 "누가 일괄 실행을 걸었는지" 추적 가능).
    """
    from app.celery_app import run_batch_job  # lazy import — celery 의존 분리

    results: list[BatchJobBulkRunItem] = []
    queued = 0
    for jid in payload.job_ids:
        job = db.query(BatchJob).filter(BatchJob.id == jid).first()
        if job is None:
            results.append(BatchJobBulkRunItem(job_id=jid, queued=False, reason="잡을 찾을 수 없음"))
            continue
        if not job.enabled:
            results.append(BatchJobBulkRunItem(job_id=jid, queued=False, reason="비활성 잡"))
            continue
        if not has_cluster_access(db, actor, job.cluster_id, "operate"):
            results.append(BatchJobBulkRunItem(job_id=jid, queued=False, reason="클러스터 실행 권한 없음(테넌트 바인딩)"))
            continue
        if _requires_ssh(job.job_type) and not (job.encrypted_password or job.encrypted_private_key):
            results.append(BatchJobBulkRunItem(job_id=jid, queued=False, reason="저장된 자격증명 없음"))
            continue
        try:
            run_batch_job.delay(
                str(job.id), trigger="bulk",
                triggered_by_user_id=str(actor.id), triggered_by_username=actor.username,
            )
            queued += 1
            results.append(BatchJobBulkRunItem(job_id=jid, queued=True))
        except Exception as exc:  # noqa: BLE001 — 큐잉 실패도 결과로 반환
            results.append(BatchJobBulkRunItem(job_id=jid, queued=False, reason=f"큐잉 실패: {exc}"))

    audit_logger.record(
        db, action="batch_job.bulk_run", actor=actor, target_type="batch_job",
        details={"job_ids": [str(j) for j in payload.job_ids], "queued": queued, "skipped": len(results) - queued},
        request=request,
    )
    return BatchJobBulkRunResponse(queued=queued, skipped=len(results) - queued, results=results)


@router.get("/{job_id}", response_model=BatchJobResponse)
def get_job(job_id: UUID, db: Session = Depends(get_db)):
    try:
        return _to_response(get_job_or_404(db, job_id))
    except BatchJobNotFound:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="BatchJob not found")


@router.put("/{job_id}", response_model=BatchJobResponse)
def update_job(
    job_id: UUID,
    payload: BatchJobUpdate,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
):
    try:
        job = get_job_or_404(db, job_id)
    except BatchJobNotFound:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="BatchJob not found")
    require_cluster_access(db, actor, job.cluster_id)

    update = payload.model_dump(exclude_unset=True)
    saved_password = update.pop("saved_password", None)
    saved_private_key = update.pop("saved_private_key", None)
    clear_password = update.pop("clear_saved_password", False)
    clear_private_key = update.pop("clear_saved_private_key", False)

    # Compute the final post-merge state and enforce the invariant before
    # mutating. ``saved_password=""`` is treated as "set to empty" → clears
    # the cipher, matching the assignment branch below.
    final_cron = update.get("cron", job.cron) if "cron" in update else job.cron
    if clear_password:
        final_has_pw = False
    elif saved_password is not None:
        final_has_pw = bool(saved_password)
    else:
        final_has_pw = bool(job.encrypted_password)
    if clear_private_key:
        final_has_key = False
    elif saved_private_key is not None:
        final_has_key = bool(saved_private_key)
    else:
        final_has_key = bool(job.encrypted_private_key)
    final_default_host = update.get("default_host", job.default_host) if "default_host" in update else job.default_host
    _require_cron_credentials(
        cron=final_cron,
        has_password=final_has_pw,
        has_private_key=final_has_key,
        default_host=final_default_host,
        job_type=job.job_type,
    )

    for field, value in update.items():
        setattr(job, field, value)

    if clear_password:
        job.encrypted_password = None
    elif saved_password is not None:
        job.encrypted_password = encrypt_secret(saved_password) if saved_password else None
    if clear_private_key:
        job.encrypted_private_key = None
    elif saved_private_key is not None:
        job.encrypted_private_key = encrypt_secret(saved_private_key) if saved_private_key else None

    db.commit()
    db.refresh(job)

    audit_logger.record(
        db, action="batch_job.update", actor=actor, target_type="batch_job", target_id=job.id,
        details={"name": job.name, "job_type": job.job_type, "changed_fields": list(update.keys())},
        request=request,
    )
    return _to_response(job)


@router.delete("/{job_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_job(
    job_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
):
    try:
        job = get_job_or_404(db, job_id)
    except BatchJobNotFound:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="BatchJob not found")
    require_cluster_access(db, actor, job.cluster_id)
    job_name, job_type, cluster_id = job.name, job.job_type, job.cluster_id
    # Cascade deletes BatchJobRun rows via the relationship's
    # `cascade="all, delete-orphan"`.
    db.delete(job)
    db.commit()

    audit_logger.record(
        db, action="batch_job.delete", actor=actor, target_type="batch_job", target_id=job_id,
        details={"name": job_name, "job_type": job_type, "cluster_id": str(cluster_id)},
        request=request,
    )
    return None


# ── execution + run history ──────────────────────────────────────────────────

@router.post("/{job_id}/run", response_model=BatchJobRunResponse)
async def run_job(
    job_id: UUID,
    payload: BatchJobRunRequest,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
):
    try:
        job = get_job_or_404(db, job_id)
    except BatchJobNotFound:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="BatchJob not found")
    require_cluster_access(db, actor, job.cluster_id)

    # 비활성 잡은 즉시 실행도 막는다 — 예전엔 스케줄(디스패처)/일괄 실행만 enabled 를
    # 지켰고 단일 잡 "즉시 실행" 버튼은 이 검사가 없어, 꺼둔 잡을 클릭 한 번으로 실행할
    # 수 있었다(꺼짐 = 앞으로 새 실행을 막는다는 의미와 어긋남).
    if not job.enabled:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="비활성화된 잡입니다 — 실행하려면 먼저 활성화하세요.",
        )

    # Either the request supplies credentials, or the job has saved ones.
    # Non-SSH (cluster-scoped) job types need neither.
    has_saved = bool(job.encrypted_password or job.encrypted_private_key)
    if _requires_ssh(job.job_type) and not payload.password and not payload.private_key and not has_saved:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="password 또는 private_key 중 하나는 필수입니다 (또는 잡에 저장된 자격증명 등록).",
        )

    try:
        run, _ = await execute_job(
            db,
            job,
            host=payload.host,
            port=payload.port,
            username=payload.username,
            password=payload.password,
            private_key=payload.private_key,
            param_override=payload.param_override,
            timeout=payload.timeout,
            trigger="manual",
            triggered_by_user_id=str(actor.id),
            triggered_by_username=actor.username,
        )
    except UnknownJobType as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Unknown job_type '{exc}'.",
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))

    audit_logger.record(
        db, action="batch_job.run", actor=actor, target_type="batch_job", target_id=job.id,
        status="success" if run.status == "ok" else "failure",
        details={"name": job.name, "job_type": job.job_type, "run_status": run.status, "host": run.host},
        request=request,
    )
    return run


@router.post("/{job_id}/stop", response_model=BatchJobStopResponse)
def stop_job(
    job_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
):
    """갑자기 부하/문제가 생겨 실행 중인 잡을 중지한다.

    수동(동기 HTTP) 실행은 이 요청을 처리하는 프로세스에 살아있는 in-process
    핸들(SSH 채널/kubectl 프로세스)을 닫아 중지하고, 스케줄/일괄(Celery) 실행은
    `celery_app.control.revoke(terminate=True)` 로 워커 프로세스를 강제 종료해
    중지한다(브로커를 통해 프로세스 경계를 넘어 동작). 어느 쪽이든 실제 강제종료가
    씹혔거나 이미 끝나 있었어도(레이스) DB 상태는 이 요청에서 항상 정확하게
    정리한다 — "실행 중"에 영원히 갇히는 화면을 만들지 않기 위함.
    """
    try:
        job = get_job_or_404(db, job_id)
    except BatchJobNotFound:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="BatchJob not found")
    require_cluster_access(db, actor, job.cluster_id)

    run = (
        db.query(BatchJobRun)
        .filter(BatchJobRun.job_id == job.id, BatchJobRun.status == "running")
        .order_by(BatchJobRun.started_at.desc())
        .first()
    )
    if run is None and job.last_status != "running" and not job.active_task_id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="실행 중인 작업이 없습니다.",
        )

    interrupted = False
    if job.active_task_id:
        try:
            from app.celery_app import celery_app  # lazy import — celery 의존 분리
            celery_app.control.revoke(job.active_task_id, terminate=True, signal="SIGTERM")
            interrupted = True
        except Exception:  # noqa: BLE001 — 강제종료 실패해도 아래에서 DB 는 정리
            interrupted = False
    else:
        interrupted = active_runs.try_cancel(str(job.id))

    now = datetime.utcnow()
    if run is not None:
        run.status = "cancelled"
        run.error = run.error or "사용자에 의해 중지됨"
        run.finished_at = now
        run.duration_ms = int((now - run.started_at).total_seconds() * 1000)
    job.last_status = "cancelled"
    job.active_task_id = None
    db.commit()
    if run is not None:
        db.refresh(run)

    audit_logger.record(
        db, action="batch_job.stop", actor=actor, target_type="batch_job", target_id=job.id,
        details={"name": job.name, "job_type": job.job_type, "interrupted": interrupted},
        request=request,
    )
    return BatchJobStopResponse(
        stopped=True,
        interrupted=interrupted,
        message=(
            "중지 요청을 보냈습니다."
            if interrupted
            else "실행 중인 프로세스를 찾지 못해 상태만 정리했습니다 (이미 끝났을 수 있음)."
        ),
        run=run,
    )


async def _k8s_preflight(job: BatchJob, *, timeout: int) -> BatchJobTestConnectionResponse:
    """non-SSH(K8s) 잡의 사전 연결 점검 — 실행하지 않고 단계별로 검증만.

    체크 순서 (실패 시 이후 체크는 ok=None 으로 "확인 불가" 처리):
      1. kubeconfig — resolve_kubeconfig 로 해석 (실패 사유 그대로 노출)
      2. kubectl_binary — 컨테이너에 kubectl 존재 여부
      3. api_server — `kubectl get --raw /healthz` (인증 프로브)
      4. rbac_jobs — `kubectl auth can-i list jobs -A` (이 잡이 필요로 하는 권한)
    """
    import asyncio
    import shutil
    import subprocess
    import time as _time

    from app.services.k8s_diagnose import classify_kubectl_failure
    from app.services.kubeconfig import resolve_kubeconfig

    start = _time.monotonic()
    checks: list[dict] = []
    overall_status = "ok"
    error: str | None = None
    cluster_name = job.cluster.name if job.cluster is not None else "(클러스터 없음)"

    def _skip_rest(names: list[str]) -> None:
        for n in names:
            checks.append({"check": n, "ok": None, "detail": "선행 단계 실패로 확인 불가"})

    # 1) kubeconfig 해석
    kc_path, kc_reason = resolve_kubeconfig(job.cluster)
    if not kc_path:
        checks.append({"check": "kubeconfig", "ok": False, "detail": kc_reason})
        _skip_rest(["kubectl_binary", "api_server", "rbac_jobs"])
        overall_status, error = "error", kc_reason
    else:
        checks.append({"check": "kubeconfig", "ok": True, "detail": "kubeconfig 파일 확보됨"})

        # 2) kubectl 바이너리
        if not shutil.which("kubectl"):
            detail = "kubectl 을 찾을 수 없습니다 — 백엔드/워커 이미지에 kubectl 이 필요합니다."
            checks.append({"check": "kubectl_binary", "ok": False, "detail": detail})
            _skip_rest(["api_server", "rbac_jobs"])
            overall_status, error = "error", detail
        else:
            checks.append({"check": "kubectl_binary", "ok": True, "detail": "kubectl 사용 가능"})

            def _kubectl(*args: str) -> subprocess.CompletedProcess:
                return subprocess.run(
                    ["kubectl", "--kubeconfig", kc_path, *args],
                    capture_output=True, text=True, timeout=timeout,
                )

            # 3) 인증 healthz 프로브
            try:
                proc = await asyncio.to_thread(_kubectl, "get", "--raw", "/healthz")
                if proc.returncode == 0:
                    checks.append({"check": "api_server", "ok": True,
                                   "detail": f"/healthz 응답: {(proc.stdout or '').strip()[:40] or 'ok'}"})
                else:
                    st, headline = classify_kubectl_failure(proc.stderr or "", host=cluster_name)
                    checks.append({"check": "api_server", "ok": False, "detail": headline[:300]})
                    _skip_rest(["rbac_jobs"])
                    overall_status, error = st, headline[:500]
            except subprocess.TimeoutExpired:
                detail = f"/healthz 프로브 타임아웃 ({timeout:,}s)"
                checks.append({"check": "api_server", "ok": False, "detail": detail})
                _skip_rest(["rbac_jobs"])
                overall_status, error = "timeout", detail

            # 4) RBAC — 이 잡이 실제로 쓰는 권한 (선행 성공 시에만)
            if overall_status == "ok":
                try:
                    proc = await asyncio.to_thread(_kubectl, "auth", "can-i", "list", "jobs", "-A")
                    allowed = proc.returncode == 0 and "yes" in (proc.stdout or "").lower()
                    if allowed:
                        checks.append({"check": "rbac_jobs", "ok": True, "detail": "jobs 조회 권한 있음"})
                    else:
                        detail = (
                            "jobs 조회 권한 없음(RBAC) — 이 kubeconfig 계정에 batch/jobs list 권한이 필요합니다."
                        )
                        checks.append({"check": "rbac_jobs", "ok": False, "detail": detail})
                        overall_status, error = "auth_error", detail
                except subprocess.TimeoutExpired:
                    checks.append({"check": "rbac_jobs", "ok": False, "detail": f"권한 확인 타임아웃 ({timeout:,}s)"})
                    overall_status, error = "timeout", f"권한 확인 타임아웃 ({timeout:,}s)"

    return BatchJobTestConnectionResponse(
        status=overall_status,
        latency_ms=int((_time.monotonic() - start) * 1000),
        host=cluster_name,
        port=0,
        username="-",
        used_saved_password=False,
        used_saved_private_key=False,
        error=error,
        mode="k8s",
        checks=checks,
    )


@router.post("/{job_id}/test-connection", response_model=BatchJobTestConnectionResponse)
async def test_job_connection(
    job_id: UUID,
    payload: BatchJobTestConnectionRequest,
    db: Session = Depends(get_db),
    _: User = Depends(require_operator),
):
    """SSH 자격증명/네트워크만 검증. 명령은 실행하지 않고 BatchJobRun 도 생성하지 않음.

    요청 자격증명이 비어있고 잡에 저장된 자격증명도 없으면 422. 저장된 자격증명을
    사용한 경우 응답의 used_saved_password / used_saved_private_key 로 표시한다 —
    UI 가 "저장된 자격증명으로 테스트됨" 라벨을 보여줄 수 있게.
    """
    import asyncio

    try:
        job = get_job_or_404(db, job_id)
    except BatchJobNotFound:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="BatchJob not found")

    if not _requires_ssh(job.job_type):
        # 클러스터 스코프(non-SSH) 잡 — SSH 대신 K8s 사전 점검을 수행한다.
        # 예전엔 422 로 거부해 실행해 보기 전까지는 연결 문제를 알 수 없었다.
        return await _k8s_preflight(job, timeout=payload.timeout)

    target_host = payload.host or job.default_host
    if not target_host:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="host 가 필요합니다 (잡에 default_host 가 설정되지 않음).",
        )

    password = payload.password
    private_key = payload.private_key
    used_saved_password = False
    used_saved_private_key = False

    if not password and not private_key:
        if job.encrypted_password:
            try:
                password = decrypt_secret(job.encrypted_password)
                used_saved_password = True
            except ValueError:
                pass
        if not password and job.encrypted_private_key:
            try:
                private_key = decrypt_secret(job.encrypted_private_key)
                used_saved_private_key = True
            except ValueError:
                pass

    if not password and not private_key:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="password 또는 private_key 가 필요합니다 (또는 잡에 저장된 자격증명 등록).",
        )

    port = payload.port or job.default_port or 22
    username = payload.username or job.default_username or "root"

    target = SSHTarget(
        host=target_host,
        port=port,
        username=username,
        password=password,
        private_key=private_key,
    )

    # paramiko 호출은 blocking 이므로 thread pool 에서 실행.
    result = await asyncio.get_event_loop().run_in_executor(
        None, ssh_test_connection, target, payload.timeout
    )

    return BatchJobTestConnectionResponse(
        status=result.status,
        latency_ms=result.duration_ms,
        host=target_host,
        port=port,
        username=username,
        used_saved_password=used_saved_password,
        used_saved_private_key=used_saved_private_key,
        error=result.error,
    )


@router.get("/{job_id}/runs", response_model=BatchJobRunListResponse)
def list_runs(
    job_id: UUID,
    limit: int = Query(default=50, ge=1, le=500),
    db: Session = Depends(get_db),
):
    try:
        get_job_or_404(db, job_id)
    except BatchJobNotFound:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="BatchJob not found")

    runs = (
        db.query(BatchJobRun)
        .filter(BatchJobRun.job_id == job_id)
        .order_by(BatchJobRun.started_at.desc())
        .limit(limit)
        .all()
    )
    return BatchJobRunListResponse(data=runs)


@router.get("/runs/{run_id}", response_model=BatchJobRunResponse)
def get_run(run_id: UUID, db: Session = Depends(get_db)):
    run = db.query(BatchJobRun).filter(BatchJobRun.id == run_id).first()
    if not run:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Run not found")
    return run
