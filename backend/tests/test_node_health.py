"""노드 상태 판정 — 규칙·연속 판정, 구간·기록, 알림(묶음·중복·유지보수·복구), K8S 목록, API(실제 DB)."""
import os
import uuid
from datetime import datetime, timedelta

import pytest

os.environ["DATABASE_URL"] = os.environ.get("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test")
os.environ["REDIS_URL"] = os.environ.get("REDIS_URL", "redis://localhost:6379/0")

from app.services.node_health import judge as J  # noqa: E402
from app.services.node_health import observe as O  # noqa: E402
from app.services.node_health import settings as S  # noqa: E402
from app.services.node_health import view as V  # noqa: E402
from app.services.node_metrics import commands as C  # noqa: E402
from app.services.node_metrics import engine as E  # noqa: E402

T0 = datetime.utcnow().replace(microsecond=0) - timedelta(hours=2)


def at(seconds):
    return T0 + timedelta(seconds=seconds)


@pytest.mark.parametrize("before,levels,expected", [
    (None, ["critical"], None),                                   # 아직 한 번
    (None, ["critical", "critical", "critical"], "critical"),
    (None, ["critical", "warning", "critical"], "warning"),       # 세 번 모두 넘은 등급까지만
    (None, ["ok", "critical", "critical"], None),
    ("critical", ["ok", "critical", "critical"], "critical"),     # 한 번 내려갔다고 풀지 않는다
    ("critical", ["ok", "warning", "ok"], "warning"),
    ("critical", ["ok", "ok", "ok"], None),
    ("warning", [None, None, None], None),                        # 디스크가 없어짐
    ("warning", [None, "warning", "warning"], "warning"),
])
def test_confirm(before, levels, expected):
    assert E.confirm(before, levels, 3) == expected


def test_confirm_once():
    assert E.confirm(None, ["warning"], 1) == "warning"
    assert E.confirm("warning", ["ok"], 1) is None


@pytest.mark.parametrize("command", ["pep health", "pep health 0h", "pep health 24", "pep health 2161h", "pep health 24h 1h", "pep run"])
def test_health_command_rejects(command):
    with pytest.raises(C.CommandError):
        C.parse(command)


def test_summarize_k8s_nodes():
    nodes = O.summarize([
        {"metadata": {"name": "a", "creationTimestamp": "2026-01-01T00:00:00Z"}, "status": {"conditions": [
            {"type": "Ready", "status": "Unknown", "reason": "NodeStatusUnknown", "lastTransitionTime": "2026-01-02T00:00:00Z"}]}},
        {"metadata": {"name": "b", "creationTimestamp": "2026-01-01T00:00:00Z"}, "status": {}},
    ])
    assert nodes["a"] == {"ready": False, "since": "2026-01-02T00:00:00", "reason": "NodeStatusUnknown", "created": "2026-01-01T00:00:00"}
    assert nodes["b"]["ready"] is False and nodes["b"]["since"] == "2026-01-01T00:00:00"


@pytest.fixture
def db():
    from app.database import Base, SessionLocal, engine

    try:
        engine.connect().close()
    except Exception:  # noqa: BLE001
        pytest.skip("PostgreSQL 이 필요합니다")
    Base.metadata.create_all(bind=engine)
    s = SessionLocal()
    yield s
    s.rollback()
    from app.models.app_setting import AppSetting
    s.query(AppSetting).filter(AppSetting.key.in_([S.SETTINGS_KEY, "node_param_watch.settings"])).delete()
    s.commit()
    s.close()


@pytest.fixture
def cluster(db):
    from app.models.cluster import Cluster

    c = Cluster(name=f"nh-{uuid.uuid4().hex[:8]}", api_endpoint="https://x:6443")
    db.add(c)
    db.commit()
    yield c
    db.rollback()
    db.delete(c)
    db.commit()


@pytest.fixture
def people(db):
    from app.models.user import User
    from app.models.user_notification import UserNotification

    rows = {r: User(username=f"nh-{r}-{uuid.uuid4().hex[:6]}", hashed_password="x", role=r) for r in S.ROLES}
    db.add_all(rows.values())
    db.commit()
    yield rows
    db.rollback()
    ids = [str(u.id) for u in rows.values()]
    db.query(UserNotification).filter(UserNotification.type == "node_alert").delete()
    db.query(User).filter(User.id.in_(ids)).delete(synchronize_session=False)
    db.commit()


def agents(db, cluster, *names, seen=T0, **extra):
    from app.models.node_param_watch import NodeParamAgent

    for n in names:
        row = db.query(NodeParamAgent).filter_by(cluster_id=cluster.id, node=n).first() or NodeParamAgent(cluster_id=cluster.id, node=n)
        row.last_seen_at = seen
        for k, v in extra.items():
            setattr(row, k, v)
        db.add(row)
    db.commit()


def k8s(db, cluster, now, **ready):
    row = O.cluster_row(db, cluster.id)
    row.k8s_nodes = {n: {"ready": r, "since": T0.isoformat(), "reason": "KubeletNotReady", "created": (T0 - timedelta(days=1)).isoformat()}
                     for n, r in ready.items()}
    row.k8s_at = now
    db.commit()


def alerts_on(db, **over):
    cfg = S.get_settings(db)
    return S.set_settings(db, {**cfg, "alerts_enabled": True, **over})


def state(db, cluster, node):
    from app.models.node_health import NodeHealthState
    db.expire_all()
    s = db.query(NodeHealthState).filter_by(cluster_id=cluster.id, node=node).first()
    return s and s.state


def log(db, cluster, node=None):
    return [(e["node"], e["kind"], e["level"], e["rule"], bool(e["alerted_at"])) for e in reversed(V.events(db, cluster.id, node, None, 100)["items"])]


def inbox(db, user):
    from app.models.user_notification import UserNotification
    return [n.title for n in db.query(UserNotification).filter(UserNotification.recipient_user_id == str(user.id)).order_by(UserNotification.created_at)]


def run(db, cluster, start, end, step=30, report=()):
    """start~end 초를 30초마다 판정한다. ``report`` 노드는 계속 보고한다."""
    for sec in range(start, end + 1, step):
        if report:
            agents(db, cluster, *report, seen=at(sec))
        J.judge(db, cluster, at(sec))


def test_silent_agent_is_recorded_and_alerted_once(db, cluster, people):
    alerts_on(db, roles=["operator"])
    agents(db, cluster, "w1", "w2")
    run(db, cluster, 0, 150, report=["w2"])
    assert state(db, cluster, "w1") == "good"
    run(db, cluster, 180, 270, report=["w2"])           # 60초 주기 3회
    assert state(db, cluster, "w1") == "concerning"
    run(db, cluster, 300, 600, report=["w2"])           # 5회
    assert state(db, cluster, "w1") == "bad"
    run(db, cluster, 630, 690, report=["w1", "w2"])
    assert state(db, cluster, "w1") == "good" and state(db, cluster, "w2") == "good"
    assert log(db, cluster) == [("w1", "opened", "warning", "heartbeat", True), ("w1", "raised", "critical", "heartbeat", True),
                                ("w1", "closed", "info", "heartbeat", False)]
    head = f"{cluster.name} w1 에이전트 무응답"
    assert inbox(db, people["operator"]) == [f"[경고] {head}", f"[위험] {head}", f"[복구] {head}"]
    assert inbox(db, people["admin"]) == inbox(db, people["viewer"]) == []

    node = next(n for n in V.overview(db, cluster.id, 3)["nodes"] if n["node"] == "w1")
    assert [s["state"] for s in node["spans"]] == ["good", "concerning", "bad", "good"]
    assert node["alerts"] == 2
    text = V.raw_text(db, cluster.id, "w1", 1, at(690))
    assert "observed_seconds 690\ngood_seconds 240\nconcerning_seconds 120\nbad_seconds 330\n" in text
    assert text.endswith("events_critical 1\nevents_warning 1\nevents_info 1\nalerts 2\n")


def test_many_nodes_become_one_alert(db, cluster, people):
    alerts_on(db)
    names = [f"w{i:02d}" for i in range(12)]
    agents(db, cluster, *names)
    run(db, cluster, 0, 180)
    from app.models.user_notification import UserNotification
    rows = db.query(UserNotification).filter(UserNotification.recipient_user_id == str(people["admin"].id)).all()
    assert [r.title for r in rows] == [f"[경고] {cluster.name} 노드 12대 에이전트 무응답"]
    assert rows[0].body == ", ".join(names[:10]) + " 외 2대"
    assert sum(e[-1] for e in log(db, cluster)) == 12    # 노드마다 알림 1건으로 센다


def test_record_only_then_switch_on(db, cluster, people):
    agents(db, cluster, "w1")
    run(db, cluster, 0, 240)
    assert log(db, cluster) == [("w1", "opened", "warning", "heartbeat", False)] and inbox(db, people["admin"]) == []
    alerts_on(db)
    run(db, cluster, 270, 270)
    assert inbox(db, people["admin"]) == [f"[경고] {cluster.name} w1 에이전트 무응답"]


def test_maintenance_holds_alert_until_it_ends(db, cluster, people):
    from app.models.maintenance_window import MaintenanceWindow
    alerts_on(db)
    db.add(MaintenanceWindow(cluster_id=cluster.id, scope="node", target="w1", reason="교체", starts_at=at(0), ends_at=at(400)))
    agents(db, cluster, "w1")
    run(db, cluster, 0, 390)
    assert state(db, cluster, "w1") == "disabled"
    assert [e[1] for e in log(db, cluster)] == ["opened", "raised"] and inbox(db, people["admin"]) == []
    run(db, cluster, 420, 480)
    assert state(db, cluster, "w1") == "bad"
    assert inbox(db, people["admin"]) == [f"[위험] {cluster.name} w1 에이전트 무응답"]


def test_pep_outage_is_unknown_not_silence(db, cluster):
    agents(db, cluster, "w1")
    J.judge(db, cluster, at(0))
    run(db, cluster, 3600, 3660)                         # 한 시간 멈췄다 다시 — 에이전트는 아직 보고 전
    assert log(db, cluster) == []
    spans = [(s["state"]) for s in V.overview(db, cluster.id, 3)["nodes"][0]["spans"]]
    assert spans == ["good", "unknown", "good"] or spans == ["unknown", "good"]   # 0초짜리 첫 구간은 남아도 된다


def test_k8s_rules_hold_when_list_is_stale(db, cluster):
    agents(db, cluster, "w1")
    k8s(db, cluster, at(0), w1=False, w2=True)
    run(db, cluster, 90, 90, report=["w1"])
    assert state(db, cluster, "w1") == "bad" and state(db, cluster, "w2") == "unknown"
    k8s(db, cluster, at(700), w1=False, w2=True)
    run(db, cluster, 120, 720, report=["w1"])
    assert state(db, cluster, "w2") == "concerning"       # 에이전트 없이 10분
    run(db, cluster, 750, 1200, report=["w1"])            # K8S 를 못 읽는 동안 판정을 바꾸지 않는다
    assert (state(db, cluster, "w1"), state(db, cluster, "w2")) == ("bad", "concerning")
    k8s(db, cluster, at(1230), w1=True)
    run(db, cluster, 1230, 1230, report=["w1"])
    assert (state(db, cluster, "w1"), state(db, cluster, "w2")) == ("good", None)   # w2 는 K8S 에서 빠졌다


def test_param_rule_levels(db, cluster):
    agents(db, cluster, "w1", violation_count=2, critical_count=0)
    J.judge(db, cluster, at(0))
    assert state(db, cluster, "w1") == "concerning"
    agents(db, cluster, "w1", violation_count=2, critical_count=1)
    J.judge(db, cluster, at(30))
    assert state(db, cluster, "w1") == "bad"
    cfg = S.get_settings(db)
    cfg["rules"]["param"]["enabled"] = False
    S.set_settings(db, cfg)
    J.judge(db, cluster, at(60))
    assert state(db, cluster, "w1") == "good"


def test_switching_a_rule_off_is_not_a_recovery(db, cluster, people):
    cfg = alerts_on(db)
    agents(db, cluster, "w1", violation_count=1)
    J.judge(db, cluster, at(0))
    cfg["rules"]["param"]["enabled"] = False
    S.set_settings(db, cfg)
    J.judge(db, cluster, at(30))
    assert [e[1] for e in log(db, cluster)] == ["opened", "closed"]
    assert inbox(db, people["admin"]) == [f"[경고] {cluster.name} w1 커널 기준 위반"]


def test_shorter_interval_is_not_silence(db, cluster):
    from app.services.node_param_watch.settings import set_settings

    set_settings(db, {"interval_sec": 600})
    now = datetime.utcnow()
    agents(db, cluster, "w1", seen=now)
    J.judge(db, cluster, now)
    set_settings(db, {"interval_sec": 15})
    J.judge(db, cluster, now + timedelta(seconds=200))    # 에이전트는 아직 옛 주기로 쉬는 중
    assert state(db, cluster, "w1") == "good"
    J.judge(db, cluster, now + timedelta(seconds=490))
    J.judge(db, cluster, now + timedelta(seconds=700))
    assert state(db, cluster, "w1") == "bad"


def test_metric_issue_reaches_state_and_health_metrics_do_not(db, cluster):
    from app.models.node_metric import NodeMetricDef, NodeMetricSource, NodeMetricState
    from app.services.node_metrics import service as svc

    svc.seed(db)
    try:
        good = {**svc.metric_dict(db.get(NodeMetricDef, "health_good_rate")), "direction": "lte", "crit": 100}
        svc.save_metric(db, "health_good_rate", good, "t", create=False)
        rev = C.parse(db.get(NodeMetricSource, "loadavg").command).rev
        svc.save_metric(db, "load_1", {**svc.metric_dict(db.get(NodeMetricDef, "load_1")), "warn": 5, "crit": 10}, "t", create=False)

        def report(n, load):
            svc.ingest(db, cluster.id, "w1", {"boot_sec": 100 + n * 60, "sources": {
                "loadavg": {"rev": rev, "items": [{"target": "", "raw": f"{load} 1 1 1/2 3\n"}]}}})
            return [(i["key"], i["level"]) for i in db.query(NodeMetricState).filter_by(cluster_id=cluster.id).one().issues]

        assert [report(n, v) for n, v in enumerate((20, 20, 20, 1, 1, 1))] == [
            [], [], [("load_1", "critical")], [("load_1", "critical")], [("load_1", "critical")], []]
        for n in range(6, 9):
            report(n, 7)
        agents(db, cluster, "w1", seen=datetime.utcnow())
        J.judge(db, cluster)
        assert state(db, cluster, "w1") == "concerning"
        p = V.overview(db, cluster.id, 1)["nodes"][0]["problems"][0]
        assert (p["rule"], p["metric"], p["detail"]) == ("metric", "load_1", "7")
        # 판정 기록이 생긴 뒤 보고에는 PEP 가 읽은 원문이 들어간다 — 에이전트에는 시키지 않는다
        assert "health" not in {s["key"] for s in svc.agent_sources(db)}
        db.execute(__import__("sqlalchemy").text("UPDATE node_health_spans SET started_at = started_at - interval '1 hour'"))
        report(9, 7)
        values = {i["key"]: i["values"] for i in svc.node_detail(db, cluster.id, "w1")["items"]}
        assert values["health_concerning_rate"][0]["value"] == 100 and values["events_important_rate"][0]["value"] == 1
        proc = svc.process(db, cluster.id, "w1", svc.metric_dict(db.get(NodeMetricDef, "health_concerning_rate")))
        assert proc["command"] == "pep health 24h" and proc["waiting"] is None and proc["checks"] == []
        # 알림을 끈 메트릭은 상태에서 빠진다
        svc.save_metric(db, "load_1", {**svc.metric_dict(db.get(NodeMetricDef, "load_1")), "alert": False}, "t", create=False)
        assert report(10, 7) == []
    finally:
        db.rollback()
        db.query(NodeMetricDef).delete()
        db.query(NodeMetricSource).delete()
        db.commit()


def test_observe_failure_keeps_last_list(db, cluster, monkeypatch):
    k8s(db, cluster, at(0), w1=True)
    monkeypatch.setattr(O, "_fetch", lambda c: (_ for _ in ()).throw(RuntimeError("timeout")))
    assert "timeout" in O.observe(db, cluster)
    row = O.cluster_row(db, cluster.id)
    assert list(row.k8s_nodes) == ["w1"] and "timeout" in row.k8s_error
    monkeypatch.setattr(O, "_fetch", lambda c: {})
    assert O.observe(db, cluster) and list(O.cluster_row(db, cluster.id).k8s_nodes) == ["w1"]


def test_api(db, cluster):
    from fastapi.testclient import TestClient

    from app.auth.deps import get_current_user
    from app.main import app
    from app.models.user import User

    user = User(id=uuid.uuid4(), username="nh", role="admin", is_active=True)
    app.dependency_overrides[get_current_user] = lambda: user
    try:
        c = TestClient(app)
        body = c.get("/api/v1/node-metrics/alerts").json()
        assert body["alerts_enabled"] is False and [r["key"] for r in body["rules"]] == list(S.RULES)
        body["rules"][0]["warn"] = 9
        r = c.put("/api/v1/node-metrics/alerts", json=body)
        assert r.status_code == 422 and "에이전트 무응답" in r.json()["detail"]
        body["rules"][0]["crit"] = 12
        assert c.put("/api/v1/node-metrics/alerts", json=body).json()["rules"][0]["warn"] == 9
        assert c.put("/api/v1/node-metrics/alerts", json={**body, "roles": []}).status_code == 422
        user.role = "operator"
        assert c.put("/api/v1/node-metrics/alerts", json=body).status_code == 403
        agents(db, cluster, "w1", seen=datetime.utcnow())
        J.judge(db, cluster)
        out = c.get(f"/api/v1/node-metrics/clusters/{cluster.id}/health").json()
        assert [n["state"] for n in out["nodes"]] == ["good"]
        assert c.get(f"/api/v1/node-metrics/clusters/{cluster.id}/health/events").json() == {"more": False, "items": []}
    finally:
        app.dependency_overrides.pop(get_current_user, None)
