"""인스펙터 정기 실행 — (클러스터, 그룹)마다 cron 1개. 배치잡 디스패처와 같은 규칙으로 돈다.

매분 ``dispatch`` 가 때가 된 스케줄마다 실행 기록(``InspectorRun``, ``queued``)을 만들고 Celery 작업에 넘긴다. 워커가
집지 못한 실행도 이력에 남아야 하므로 큐에 넣기 전에 기록부터 만든다. SSH 접속 정보가 없으면 Bash·Ansible 항목만
빼고 나머지를 돌리고, 뺀 수를 기록한다. 인스펙터는 클러스터마다 한 번에 하나만 돌아(D-317) 앞 실행이 있으면 JOB 은
대기로 남아 차례를 기다린다. cron 시간대는 ``settings.batch_jobs_timezone``.
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Iterable, Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from croniter import croniter
from sqlalchemy.orm import Session, defer

from app.config import settings
from app.models.cluster import Cluster
from app.models.inspector import InspectorGroup, InspectorRun, InspectorSchedule
from app.services import run_control
from app.services.cluster_build import live_clusters
from app.services.inspector import catalog as CAT
from app.services.inspector import service as svc
from app.services.node_inspector.ssh_collect import SshCreds
from app.services.secret_box import decrypt

_log = logging.getLogger(__name__)

DEFAULT_CRON = "15 9,13,18 * * *"
MIN_INTERVAL_MINUTES = 5
ACTIVE = ("queued", "running")
JOB_TRIGGERS = ("schedule", "job")
MAX_WAIT = timedelta(hours=1)         # 대기가 이보다 길면 작업자가 없거나 앞 실행이 끝나지 않는 것이다
RECENT = 14
SEEDED_KEY = "inspector.schedule_seeded"


def timezone_name() -> str:
    try:
        ZoneInfo(settings.batch_jobs_timezone)
        return settings.batch_jobs_timezone
    except (ZoneInfoNotFoundError, ValueError, OSError):
        return "Asia/Seoul"


def validate_cron(expr: str) -> None:
    if len(expr.split()) != 5 or not croniter.is_valid(expr):
        raise ValueError("cron 은 「분 시 일 월 요일」 5칸이어야 합니다.")
    # 「0,4 * * * *」 처럼 간격이 고르지 않은 식도 걸리도록 연속 시각 여러 개의 최소 간격을 본다.
    it = croniter(expr, datetime(2024, 1, 1))
    times = [it.get_next(datetime) for _ in range(30)]
    if min(b - a for a, b in zip(times, times[1:])) < timedelta(minutes=MIN_INTERVAL_MINUTES):
        raise ValueError(f"실행 간격은 {MIN_INTERVAL_MINUTES}분 이상이어야 합니다.")


def next_fire(expr: str, after_utc: datetime) -> datetime:
    """``after_utc``(naive UTC) 다음 실행 시각(naive UTC)."""
    tz = ZoneInfo(timezone_name())
    local = after_utc.replace(tzinfo=timezone.utc).astimezone(tz).replace(tzinfo=None)
    fire = croniter(expr, local).get_next(datetime)
    return fire.replace(tzinfo=tz).astimezone(timezone.utc).replace(tzinfo=None)


def save(db: Session, cluster_id: Any, group_key: str, value: dict[str, Any], user: str) -> InspectorSchedule:
    """cron·켜짐·상태 반영 저장(SSH 접속 정보는 그대로). commit 은 부르는 쪽이 한다. 잘못된 cron 은 ``ValueError``."""
    cron = " ".join(value["cron"].split())
    validate_cron(cron)
    sch = db.query(InspectorSchedule).filter(InspectorSchedule.cluster_id == cluster_id, InspectorSchedule.group_key == group_key).first()
    if sch is None:
        sch = InspectorSchedule(cluster_id=cluster_id, group_key=group_key, enabled=False)
        db.add(sch)
    # 새 주기·다시 켠 스케줄은 지난 시각을 따라잡아 바로 돌지 않게 지금을 기준점으로 삼는다.
    if sch.cron != cron or (value["enabled"] and not sch.enabled):
        sch.last_run_at = datetime.utcnow()
        sch.last_note = None
    sch.cron, sch.enabled, sch.affects_status, sch.updated_by = cron, value["enabled"], value["affects_status"], user
    return sch


def creds_of(sch: InspectorSchedule) -> Optional[SshCreds]:
    if not (sch.encrypted_password or sch.encrypted_private_key):
        return None
    return SshCreds(username=sch.ssh_username or "root", port=sch.ssh_port, password=decrypt(sch.encrypted_password),
                    private_key=decrypt(sch.encrypted_private_key), use_sudo=sch.use_sudo)


# ── 실행 ──────────────────────────────────────────────────────────────────────

def enqueue(db: Session, sch: InspectorSchedule, *, trigger: str, requested_by: str) -> InspectorRun:
    """실행 기록을 만들고 워커에 넘긴다. 실행할 수 없으면 ``InspectorError``."""
    cluster = db.get(Cluster, sch.cluster_id)
    if _active_run(db, sch):
        raise svc.InspectorError(409, "이전 실행이 아직 끝나지 않았습니다.")
    pool = svc.resolve(db, cluster, [sch.group_key], None)
    has_ssh = bool(sch.encrypted_password or sch.encrypted_private_key)
    usable = pool if has_ssh else [it for it in pool if not svc.needs_ssh([it])]
    if not usable:
        raise svc.InspectorError(422, "SSH 접속 정보 없음 — 이 그룹은 SSH 항목뿐입니다.")
    run = svc.create_run(db, cluster, [sch.group_key], usable, requested_by,
                         {"ssh": has_ssh, "ssh_user": sch.ssh_username if has_ssh else None,
                          "skipped_ssh": len(pool) - len(usable)}, trigger=trigger, status="queued")
    from app.celery_app import run_inspector_job
    try:
        run_inspector_job.delay(str(run.id), str(sch.id))
    except Exception as e:  # noqa: BLE001 — 브로커 장애도 이력에 실패로 남긴다
        _fail(run, f"작업 큐에 넣지 못함: {str(e)[:300]}")
        db.commit()
        raise svc.InspectorError(503, run.error) from None
    return run


class ClusterBusy(Exception):
    """같은 클러스터의 앞 실행이 아직 돌고 있다 — 잠시 뒤 다시."""


def execute(db: Session, run_id: Any, schedule_id: Any) -> Optional[InspectorRun]:
    """워커 본문. 이미 시작했거나 끝난 실행은 다시 돌리지 않는다."""
    run = db.get(InspectorRun, run_id)
    if run is None or run.status != "queued":
        return None
    run_control.lock(db, InspectorRun, run.cluster_id)
    run_control.close_stale(db, InspectorRun, run.cluster_id)
    if run_control.running(db, InspectorRun, run.cluster_id):
        db.commit()
        raise ClusterBusy
    claimed = db.query(InspectorRun).filter(InspectorRun.id == run_id, InspectorRun.status == "queued").update(
        {"status": "running", "started_at": datetime.utcnow()}, synchronize_session=False)
    db.commit()
    if not claimed:
        return None
    sch = db.get(InspectorSchedule, schedule_id)
    try:
        creds = creds_of(sch) if sch else None
    except ValueError:
        _fail(run, "저장된 SSH 접속 정보를 풀 수 없음 — 다시 저장하세요.")
        db.commit()
    else:
        run = svc.run_sync(db, run_id, creds, lambda _ev: None)
    if run.trigger == "schedule" and run.status != "cancelled":
        from app.services.llm_ops.auto import maybe_enqueue_analysis
        from app.services.notifier import notify_for_inspector_run
        try:
            notify_for_inspector_run(db, run)
        except Exception:  # noqa: BLE001 — 알림 실패가 실행 결과를 바꾸지 않는다
            db.rollback()
            _log.exception("inspector notify failed run=%s", run_id)
        maybe_enqueue_analysis(db, run.cluster_id, svc.run_level(run))
    return run


def _fail(run: InspectorRun, error: str) -> None:
    run.status = "failed"
    run.error = error
    run.finished_at = datetime.utcnow()


def _jobs(db: Session, sch: InspectorSchedule):
    return db.query(InspectorRun).options(*LIGHT).filter(
        InspectorRun.cluster_id == sch.cluster_id, InspectorRun.trigger.in_(JOB_TRIGGERS),
        InspectorRun.group_keys.contains([sch.group_key]))


def _active_run(db: Session, sch: InspectorSchedule) -> Optional[InspectorRun]:
    return _jobs(db, sch).filter(InspectorRun.status.in_(ACTIVE)).first()


def cancel(db: Session, run: InspectorRun) -> None:
    """대기 중이면 바로 접고, 돌고 있으면 실행하는 쪽에 중지를 요청한다."""
    db.query(InspectorRun).filter(InspectorRun.id == run.id, InspectorRun.status == "queued").update(
        {"status": "cancelled", "finished_at": datetime.utcnow()}, synchronize_session=False)
    run_control.request_cancel(db, InspectorRun, run)


def reap_stale(db: Session) -> None:
    """작업자가 죽어 끝나지 못한 실행과 너무 오래 기다린 JOB 을 실패로 닫는다."""
    for (cid,) in db.query(InspectorRun.cluster_id).filter(InspectorRun.status == "running").distinct().all():
        run_control.close_stale(db, InspectorRun, cid)
    for r in db.query(InspectorRun).filter(InspectorRun.status == "queued",
                                           InspectorRun.started_at < datetime.utcnow() - MAX_WAIT):
        _fail(r, "1시간 안에 시작하지 못함 — 작업자가 없거나 앞 실행이 끝나지 않음")
    db.commit()


def dispatch(db: Session) -> list[str]:
    """때가 된 스케줄을 큐에 넣고 판단을 ``last_note`` 에 남긴다."""
    reap_stale(db)
    now = datetime.utcnow()
    queued: list[str] = []
    live = {c.id for c in live_clusters(db)}
    for sch in db.query(InspectorSchedule).filter(InspectorSchedule.enabled.is_(True), InspectorSchedule.cluster_id.in_(live)).all():
        sch_id, anchor = sch.id, sch.last_run_at or sch.created_at
        try:
            due = next_fire(sch.cron, anchor) <= now
        except Exception:  # noqa: BLE001 — 손으로 고친 DB 의 잘못된 식 하나가 나머지를 막지 않게
            sch.last_note, sch.last_checked_at = "cron 오류", now
            db.commit()
            continue
        note = "대기"
        if due:
            # 기준점을 먼저 민다 — 디스패처가 겹쳐 돌아도 한 번만 집는다.
            claimed = db.query(InspectorSchedule).filter(
                InspectorSchedule.id == sch_id, InspectorSchedule.last_run_at.is_not_distinct_from(sch.last_run_at),
            ).update({"last_run_at": now}, synchronize_session=False)
            db.commit()
            if not claimed:
                continue
            try:
                queued.append(str(enqueue(db, sch, trigger="schedule", requested_by="정기 실행").id))
                note = "실행"
            except svc.InspectorError as e:
                note = f"건너뜀 — {e.message}"
            except Exception as e:  # noqa: BLE001
                db.rollback()
                _log.exception("inspector schedule %s", sch_id)
                note = f"건너뜀 — {str(e)[:200]}"
        db.query(InspectorSchedule).filter(InspectorSchedule.id == sch_id).update(
            {"last_note": note[:300], "last_checked_at": now}, synchronize_session=False)
        db.commit()
    return queued


# ── 조회·시드 ─────────────────────────────────────────────────────────────────

# 목록에는 쓰지 않는 큰 열.
LIGHT = (defer(InspectorRun.results), defer(InspectorRun.steps), defer(InspectorRun.log_lines))


def schedule_out(db: Session, sch: InspectorSchedule, cluster: Cluster, view: CAT.ClusterView) -> dict[str, Any]:
    mine = [it for it in view.items if it.enabled and sch.group_key in it.groups]
    group = next((g for g in view.groups if g.key == sch.group_key), None)
    recent = [svc.run_out(r, is_admin=False, detail=False)
              for r in _jobs(db, sch).order_by(InspectorRun.started_at.desc()).limit(RECENT)]
    try:
        upcoming = next_fire(sch.cron, datetime.utcnow()) if sch.enabled else None
    except Exception:  # noqa: BLE001
        upcoming = None
    return {
        "id": str(sch.id), "cluster_id": str(cluster.id), "cluster_name": cluster.name,
        "group_key": sch.group_key, "group_name": group.name if group else sch.group_key,
        "cron": sch.cron, "enabled": sch.enabled, "affects_status": sch.affects_status,
        "item_count": len(mine), "ssh_item_count": sum(1 for it in mine if svc.needs_ssh([it])),
        "ssh": {"saved": "key" if sch.encrypted_private_key else "password" if sch.encrypted_password else None,
                "username": sch.ssh_username, "port": sch.ssh_port, "use_sudo": sch.use_sudo},
        "next_run_at": svc._iso(upcoming), "last_note": sch.last_note, "updated_by": sch.updated_by,
        "recent": recent,
    }


def list_out(db: Session, clusters: Iterable[Cluster]) -> list[dict[str, Any]]:
    by_id = {c.id: c for c in clusters}
    views = CAT.cluster_views(db, list(by_id))
    rows = db.query(InspectorSchedule).filter(InspectorSchedule.cluster_id.in_(by_id)).all()
    order = list(by_id)
    seq = {(cid, g.key): i for cid, v in views.items() for i, g in enumerate(v.groups)}
    rows.sort(key=lambda s: (order.index(s.cluster_id), seq.get((s.cluster_id, s.group_key), 0)))
    return [schedule_out(db, s, by_id[s.cluster_id], views[s.cluster_id]) for s in rows]


def seed(db: Session) -> int:
    """클러스터마다 「정기 점검」 그룹의 기본 정기 실행을 한 번만 만든다(지운 것은 되살리지 않음)."""
    from app.models.app_setting import AppSetting

    row = db.query(AppSetting).filter(AppSetting.key == SEEDED_KEY).first()
    done = set(row.value) if row else set()
    CAT.ensure_seeded(db)
    if db.get(InspectorGroup, "regular") is None:
        return 0
    have = {c for (c,) in db.query(InspectorSchedule.cluster_id)}
    ids = [c for (c,) in db.query(Cluster.id)]
    new = [c for c in ids if str(c) not in done and c not in have]
    now = datetime.utcnow()
    for cid in new:
        db.add(InspectorSchedule(cluster_id=cid, group_key="regular", cron=DEFAULT_CRON, last_run_at=now))
    value = sorted({str(c) for c in ids})
    if row:
        row.value = value
    else:
        db.add(AppSetting(key=SEEDED_KEY, value=value))
    db.commit()
    return len(new)
