"""인스펙터 정기 실행 — 주기 검사·디스패치·JOB 이력·API, 옛 자동 점검 설정 이관, 내장 점검 판정기."""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta
from types import SimpleNamespace as NS

import pytest
from sqlalchemy import text

from app.models import AppSetting, Cluster, StatusEnum
from app.models.inspector import InspectorGroup, InspectorItem, InspectorResult, InspectorRun, InspectorSchedule
from app.services.inspector import catalog as CAT
from app.services.inspector import checks as CHK
from app.services.inspector import migrate_checks as MIG
from app.services.inspector import schedule as SCH
from app.services.inspector import service as svc


@pytest.fixture
def db():
    from app.database import Base, SessionLocal, engine
    from app.main import _ensure_pgvector_extension

    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    s = SessionLocal()
    CAT.seed_defaults(s)
    try:
        yield s
    finally:
        s.rollback()
        s.close()


@pytest.fixture
def cluster(db):
    c = Cluster(name=f"sch-{uuid.uuid4().hex[:8]}", api_endpoint="https://127.0.0.1:65535")
    db.add(c)
    db.commit()
    yield c
    db.rollback()
    for m in (InspectorSchedule, InspectorRun, InspectorResult):
        db.query(m).filter(m.cluster_id == c.id).delete(synchronize_session=False)
    db.query(Cluster).filter(Cluster.id == c.id).delete()
    db.commit()


@pytest.fixture
def group(db):
    """API 항목 1개·SSH 항목 1개가 든 그룹."""
    key = f"g-{uuid.uuid4().hex[:8]}"
    db.add(InspectorGroup(key=key, name="주간", builtin=False))
    for name, executor, target, spec in (("api", "python", "cluster", {"builtin": "k8s.x"}),
                                         ("ssh", "bash", "all", {"command": "true"})):
        db.add(InspectorItem(key=f"{key}.{name}", title=name, area="k8s", executor=executor, target=target, parse="text",
                             op="not_empty", spec=spec, severity="fail", groups=[key], enabled=True, cluster_ids=[],
                             origin="user"))
    db.commit()
    yield key
    db.rollback()
    db.query(InspectorItem).filter(InspectorItem.key.like(f"{key}.%")).delete(synchronize_session=False)
    db.query(InspectorGroup).filter(InspectorGroup.key == key).delete()
    db.commit()


@pytest.fixture
def queue(monkeypatch):
    from app import celery_app

    calls = []
    monkeypatch.setattr(celery_app.run_inspector_job, "delay", lambda *a: calls.append(a))
    return calls


@pytest.fixture
def client_for():
    from fastapi.testclient import TestClient

    from app.auth.deps import get_current_user
    from app.main import app

    def make(role):
        app.dependency_overrides[get_current_user] = lambda: NS(id=uuid.uuid4(), username=f"{role}-user", role=role,
                                                                 display_name=role)
        return TestClient(app)

    yield make
    app.dependency_overrides.pop(get_current_user, None)


def _schedule(db, cluster, group, **kw):
    sch = InspectorSchedule(cluster_id=cluster.id, group_key=group, **{
        "cron": "0 * * * *", "last_run_at": datetime.utcnow() - timedelta(hours=2), **kw})
    db.add(sch)
    db.commit()
    return sch


def _runs(db, cluster):
    db.expire_all()
    return db.query(InspectorRun).filter(InspectorRun.cluster_id == cluster.id).order_by(InspectorRun.seq).all()


# ── 주기 ─────────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("expr", ["", "* * * * *", "*/2 * * * *", "0,3 * * * *", "0 9 * *", "0 0 9 * * *", "99 9 * * *"])
def test_validate_cron_rejects(expr):
    with pytest.raises(ValueError):
        SCH.validate_cron(expr)


def test_next_fire_uses_kst(monkeypatch):
    monkeypatch.setattr(SCH.settings, "batch_jobs_timezone", "Asia/Seoul")
    SCH.validate_cron(SCH.DEFAULT_CRON)
    assert SCH.next_fire("15 9 * * *", datetime(2026, 1, 1, 0, 0)) == datetime(2026, 1, 1, 0, 15)
    assert SCH.next_fire("15 9 * * *", datetime(2026, 1, 1, 0, 15)) == datetime(2026, 1, 2, 0, 15)


# ── 디스패치·이력 ────────────────────────────────────────────────────────────

def test_dispatch_queues_once_and_drops_ssh_items(db, cluster, group, queue):
    sch = _schedule(db, cluster, group)
    first = SCH.dispatch(db)
    SCH.dispatch(db)
    run, = _runs(db, cluster)
    assert str(run.id) in first and [str(run.id), str(sch.id)] in [list(c) for c in queue]
    assert run.trigger == "schedule" and run.status == "queued"
    assert run.item_keys == [f"{group}.api"] and run.options["skipped_ssh"] == 1


def test_dispatch_skips_disabled_and_reports_active_run(db, cluster, group, queue):
    sch = _schedule(db, cluster, group, enabled=False)
    SCH.dispatch(db)
    assert _runs(db, cluster) == []
    sch.enabled = True
    db.commit()
    SCH.dispatch(db)
    sch.last_run_at = datetime.utcnow() - timedelta(hours=2)
    db.commit()
    SCH.dispatch(db)
    assert len(_runs(db, cluster)) == 1
    db.refresh(sch)
    assert sch.last_note.startswith("건너뜀")


def test_broken_cron_does_not_block_others(db, cluster, group, queue):
    bad = _schedule(db, cluster, group, cron="nope")
    _schedule(db, cluster, "regular")
    SCH.dispatch(db)
    db.refresh(bad)
    assert bad.last_note == "cron 오류"
    assert [r.group_keys for r in _runs(db, cluster)] == [["regular"]]


def test_broker_failure_is_kept_in_history(db, cluster, group, monkeypatch):
    from app import celery_app

    def boom(*_a):
        raise ConnectionError("redis down")
    monkeypatch.setattr(celery_app.run_inspector_job, "delay", boom)
    sch = _schedule(db, cluster, group)
    with pytest.raises(svc.InspectorError):
        SCH.enqueue(db, sch, trigger="job", requested_by="t")
    run, = _runs(db, cluster)
    assert run.status == "failed" and "redis down" in run.error


def test_execute_runs_once_and_notifies_schedule_only(db, cluster, group, queue, monkeypatch):
    from app.services import notifier
    from app.services.llm_ops import auto

    sent, analyzed = [], []
    monkeypatch.setattr(auto, "maybe_enqueue_analysis", lambda _db, cid, level: analyzed.append((cid, level)))
    monkeypatch.setattr(notifier, "notify_for_inspector_run", lambda _db, r: sent.append(r.seq))
    monkeypatch.setattr(svc, "run_sync", lambda s, rid, creds, emit: s.get(InspectorRun, rid))
    sch = _schedule(db, cluster, group)
    for trigger in ("job", "schedule"):
        run = SCH.enqueue(db, sch, trigger=trigger, requested_by="t")
        assert SCH.execute(db, run.id, sch.id) is not None
        assert SCH.execute(db, run.id, sch.id) is None  # 같은 작업이 두 번 배달돼도 한 번만
        run.status = "done"
        db.commit()
    assert sent == [2] and analyzed == [(cluster.id, "healthy")]


def test_reap_closes_dead_jobs(db, cluster, group, queue):
    sch = _schedule(db, cluster, group)
    run = SCH.enqueue(db, sch, trigger="job", requested_by="t")
    run.started_at = datetime.utcnow() - timedelta(hours=2)
    db.commit()
    SCH.reap_stale(db)
    db.refresh(run)
    assert run.status == "failed" and "시작하지 못함" in run.error


def test_job_waits_for_running_inspector_and_can_be_cancelled(db, cluster, group, queue, monkeypatch):
    """클러스터마다 한 번에 하나 — 앞 실행이 있으면 건너뛰지 않고 차례를 기다린다."""
    monkeypatch.setattr(svc, "run_sync", lambda s, rid, creds, emit: s.get(InspectorRun, rid))
    sch = _schedule(db, cluster, group)
    front = svc.create_run(db, cluster, [], [], "t", {})
    job = SCH.enqueue(db, sch, trigger="job", requested_by="t")
    with pytest.raises(SCH.ClusterBusy):
        SCH.execute(db, job.id, sch.id)
    db.refresh(job)
    assert job.status == "queued"
    front.status = "done"
    db.commit()
    SCH.execute(db, job.id, sch.id)
    db.refresh(job)
    assert job.status == "running"
    SCH.cancel(db, job)
    assert job.status == "running" and job.cancel_requested      # 실행하는 쪽이 읽고 멈춘다
    job.status = "done"
    db.commit()
    waiting = SCH.enqueue(db, sch, trigger="job", requested_by="t")
    SCH.cancel(db, waiting)
    assert waiting.status == "cancelled" and SCH.execute(db, waiting.id, sch.id) is None


@pytest.mark.parametrize("status,summary,expected", [
    ("done", {"pass": 3, "fail": 2}, "done"),      # 점검이 문제를 찾은 것은 JOB 실패가 아니다
    ("done", {"pass": 3, "error": 1}, "partial"),
    ("done", {"error": 4}, "failed"),
    ("failed", {}, "failed"),
    ("queued", {}, "queued"),
])
def test_job_status(status, summary, expected):
    assert svc.job_status(NS(status=status, summary=summary)) == expected


def test_seed_does_not_revive_deleted(db, cluster):
    SCH.seed(db)
    q = db.query(InspectorSchedule).filter(InspectorSchedule.cluster_id == cluster.id)
    assert q.one().group_key == "regular"
    q.delete()
    db.commit()
    SCH.seed(db)
    assert q.count() == 0


# ── API ──────────────────────────────────────────────────────────────────────

def test_schedule_api(db, cluster, group, queue, client_for):
    url = f"/api/v1/inspector/clusters/{cluster.id}/schedules/{group}"
    body = {"cron": "30  8 * * 1", "ssh": {"username": "ops", "port": 22, "password": "s3cret-pw", "use_sudo": True}}
    assert client_for("viewer").put(url, json=body).status_code == 403
    op = client_for("operator")
    assert op.put(url, json={**body, "cron": "* * * * *"}).status_code == 422
    r = op.put(url, json=body)
    assert r.status_code == 200, r.text
    assert "s3cret-pw" not in r.text
    out = r.json()["schedule"]
    assert out["cron"] == "30 8 * * 1" and out["ssh"]["saved"] == "password" and out["item_count"] == 2
    sch = db.query(InspectorSchedule).filter(InspectorSchedule.cluster_id == cluster.id).one()
    assert "s3cret-pw" not in sch.encrypted_password and SCH.creds_of(sch).password == "s3cret-pw"
    # 접속 정보 없이 저장하면 그대로 둔다.
    assert op.put(url, json={"cron": "0 9 * * *"}).json()["schedule"]["ssh"]["saved"] == "password"

    run = op.post(f"{url}/run").json()["run"]
    assert run["trigger"] == "job" and run["job_status"] == "queued" and run["skipped_ssh"] == 0
    assert op.post(f"{url}/run").status_code == 409
    listed = op.get("/api/v1/inspector/schedules")
    mine = next(s for s in listed.json()["items"] if s["cluster_id"] == str(cluster.id))
    assert "s3cret-pw" not in listed.text and mine["recent"][0]["seq"] == run["seq"]
    jobs = op.get(f"/api/v1/inspector/clusters/{cluster.id}/runs", params={"group_key": group, "jobs": True}).json()
    assert [r["seq"] for r in jobs["items"]] == [run["seq"]]

    assert op.put(url, json={"cron": "0 9 * * *", "clear_ssh": True}).json()["schedule"]["ssh"]["saved"] is None
    assert op.delete(url).status_code == 200 and op.delete(url).status_code == 404
    assert len(_runs(db, cluster)) == 1


# ── 옛 설정 이관 ─────────────────────────────────────────────────────────────

def test_migrate_carries_settings_once_then_old_tables_are_dropped(db, cluster):
    """옛 버전에서 바로 올라온 DB — 설정을 옮기기 전에는 표를 지우지 않고, 옮긴 뒤에 지운다."""
    from app.main import _drop_check_engine, _relation_exists

    db.query(AppSetting).filter(AppSetting.key == MIG.DONE_KEY).delete()
    db.query(InspectorSchedule).filter(InspectorSchedule.cluster_id == cluster.id).delete()
    db.commit()
    existing = {k for (k,) in db.query(InspectorItem.key)}
    gid, cid, hid = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    ins = text("INSERT INTO deep_check_definitions (id, cluster_id, parent_id, check_type, name, enabled, thresholds, params)"
               " VALUES (:id, :c, :p, :t, :n, :e, CAST(:th AS jsonb), '{}')")
    db.execute(text("DROP TABLE IF EXISTS check_matrix_schedules, check_matrix_items, deep_check_definitions CASCADE"))
    db.execute(text("CREATE TABLE deep_check_definitions (id uuid PRIMARY KEY, cluster_id uuid, parent_id uuid, check_type varchar,"
                    " name varchar, description text, enabled boolean, thresholds jsonb, params jsonb,"
                    " created_at timestamp DEFAULT now())"))
    db.execute(text("CREATE TABLE check_matrix_items (id uuid PRIMARY KEY, enabled boolean)"))
    db.execute(text("CREATE TABLE check_matrix_schedules (item_id uuid, cluster_id uuid, cron_expr varchar, enabled boolean)"))
    db.execute(text("ALTER TABLE clusters ADD COLUMN IF NOT EXISTS check_cron_expr varchar(100),"
                    " ADD COLUMN IF NOT EXISTS check_cron_enabled boolean NOT NULL DEFAULT true,"
                    " ADD COLUMN IF NOT EXISTS check_last_run_at timestamp"))
    db.execute(ins, {"id": gid, "c": None, "p": None, "t": "pvc_health", "n": "PVC", "e": False,
                     "th": '{"warning_pending": 3}'})
    db.execute(ins, {"id": cid, "c": cluster.id, "p": gid, "t": "pvc_health", "n": "PVC c", "e": True,
                     "th": '{"warning_pending": 7}'})
    db.execute(ins, {"id": hid, "c": None, "p": None, "t": "custom_http", "n": "포털", "e": True, "th": "{}"})
    db.execute(text("UPDATE clusters SET check_cron_expr = '0 7 * * *', check_cron_enabled = true WHERE id = :c"),
               {"c": cluster.id})
    db.commit()
    before = {it.key: (it.enabled, dict(it.spec)) for it in db.query(InspectorItem)}
    try:
        _drop_check_engine()
        assert _relation_exists("deep_check_definitions")
        assert MIG.migrate(db) is True
        assert MIG.migrate(db) is False
        pvc = db.query(InspectorItem).filter(InspectorItem.key == "check.pvc_health").one()
        assert pvc.enabled is False and pvc.spec["params"]["warning_pending"] == 3
        assert pvc.spec["cluster_params"][0]["cluster_id"] == str(cluster.id)
        assert pvc.spec["cluster_params"][0]["params"]["warning_pending"] == 7
        http = db.query(InspectorItem).filter(InspectorItem.key == f"check.custom_http.{str(hid)[:8]}").one()
        assert http.title == "포털" and http.groups == ["regular"]
        sch = db.query(InspectorSchedule).filter(InspectorSchedule.cluster_id == cluster.id).one()
        assert (sch.cron, sch.enabled, sch.group_key) == ("0 7 * * *", True, "regular")
        db.commit()
        _drop_check_engine()
        assert not any(map(_relation_exists, ("deep_check_definitions", "check_matrix_items", "check_matrix_schedules")))
        assert db.execute(text("SELECT count(*) FROM clusters WHERE check_cron_expr IS NOT NULL")).scalar() == 0
        _drop_check_engine()
    finally:
        db.rollback()
        db.execute(text("ALTER TABLE clusters DROP COLUMN check_cron_expr, DROP COLUMN check_cron_enabled,"
                        " DROP COLUMN check_last_run_at"))
        db.query(InspectorItem).filter(InspectorItem.key.notin_(existing)).delete(synchronize_session=False)
        for it in db.query(InspectorItem):
            it.enabled, it.spec = before[it.key]
        db.commit()


# ── 내장 점검 ────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("outcome,expected", [
    ({"status": StatusEnum.healthy, "message": "정상"}, "pass"),
    ({"status": StatusEnum.warning, "message": "대기 3건"}, "warn"),
    ({"status": StatusEnum.critical, "message": "Pending", "details": {"pending_pvcs": [{"namespace": "a", "name": "b"}]}},
     "fail"),
    ({"status": StatusEnum.critical, "message": "연결 실패", "collection_error": "connection"}, "pending"),
    ({"status": StatusEnum.critical, "message": "(404)", "details": {"error": "Not Found"}}, "pending"),
])
def test_builtin_check_maps_outcome(monkeypatch, outcome, expected):
    from app.services.registered_checks.base import DeepCheckOutcome
    from app.services.registered_checks.registry import REGISTRY

    cls, _ = REGISTRY["pvc_health"]
    monkeypatch.setattr(cls, "safe_run", lambda _self, _ctx: DeepCheckOutcome(**outcome))
    out = CHK.probe("pvc_health")(NS(db=None, cluster=None), {})
    assert out["status"] == expected
    if expected == "fail":
        assert out["nodes"] == [{"name": "a/b", "value": ""}]


def test_every_builtin_check_has_item_and_fields():
    from app.services.registered_checks.registry import REGISTRY

    keys = {i["spec"]["builtin"] for i in CHK.default_items()}
    assert {CHK.PREFIX + t for t in REGISTRY if not t.startswith("custom_")} <= keys
    assert all(f["label"] for s in CHK.field_specs() for f in s["fields"])
