"""정기 실행 — 작업의 cron 을 매분 평가한다. cron 시간대·간격 규칙은 인스펙터 정기 실행과 같다."""
from __future__ import annotations

from datetime import datetime
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.models.injector import InjectorJob, InjectorRun
from app.services.injector import service as svc
from app.services.inspector.schedule import next_fire
from app.services.node_inspector.ssh_collect import SshCreds
from app.services.secret_box import decrypt


def creds_of(job: InjectorJob) -> Optional[SshCreds]:
    if not (job.encrypted_password or job.encrypted_private_key):
        return None
    return SshCreds(username=job.ssh_username or "root", port=job.ssh_port, password=decrypt(job.encrypted_password),
                    private_key=decrypt(job.encrypted_private_key), use_sudo=job.use_sudo)


def dispatch(db: Session) -> list[str]:
    """때가 된 작업의 실행 기록을 만들고 워커에 넘긴다."""
    from app.celery_app import run_injector_job

    for (cid,) in db.query(InjectorRun.cluster_id).filter(InjectorRun.status.in_(("queued", "running"))).distinct().all():
        svc.close_abandoned(db, cid)
    db.commit()
    now = datetime.utcnow()
    queued: list[str] = []
    jobs = db.query(InjectorJob).filter(InjectorJob.cron_enabled.is_(True), InjectorJob.enabled.is_(True),
                                        InjectorJob.risk == "low").all()
    for job in jobs:
        anchor = job.last_run_at or job.created_at
        if not job.cron or next_fire(job.cron, anchor) > now:
            continue
        # 기준점을 먼저 민다 — 디스패처가 겹쳐 돌아도 한 번만 집는다.
        claimed = db.query(InjectorJob).filter(InjectorJob.id == job.id, InjectorJob.last_run_at == job.last_run_at) \
            .update({"last_run_at": now, "last_note": None}, synchronize_session=False)
        db.commit()
        if not claimed:
            continue
        try:
            run = svc.create_run(db, db.get(Cluster, job.cluster_id), job, "system", trigger="schedule", status="queued")
        except svc.InjectorError as e:
            # 앞 실행이 있으면 이번 차례를 건너뛰고 사유를 남긴다.
            db.query(InjectorJob).filter(InjectorJob.id == job.id).update({"last_note": e.message[:300]})
            db.commit()
            continue
        try:
            run_injector_job.delay(str(run.id))
            queued.append(str(run.id))
        except Exception as e:  # noqa: BLE001 — 브로커 장애도 이력에 실패로 남기고 다음 작업으로
            run.status, run.error, run.finished_at = "failed", f"작업 큐에 넣지 못함: {str(e)[:300]}", datetime.utcnow()
            db.commit()
    return queued


def execute(db: Session, run_id: Any) -> Optional[InjectorRun]:
    """워커 본문. 이미 시작했거나 끝난 실행은 다시 돌리지 않는다."""
    claimed = db.query(InjectorRun).filter(InjectorRun.id == run_id, InjectorRun.status == "queued") \
        .update({"status": "running", "started_at": datetime.utcnow()}, synchronize_session=False)
    db.commit()
    if not claimed:
        return None
    run = db.get(InjectorRun, run_id)
    job = db.get(InjectorJob, run.job_id) if run.job_id else None
    try:
        creds = creds_of(job) if job else None
    except ValueError:
        creds = None
    run = svc.execute(db, run_id, creds, lambda _ev: None)
    if run.status == "failed":
        from app.services.notifier import notify_for_injector_run

        notify_for_injector_run(db, run)
    return run
