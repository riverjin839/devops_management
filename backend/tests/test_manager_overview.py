"""DevOps Manager 홈 — 클러스터 집계·차트 설정·API(실제 DB)."""
import os
import uuid
from datetime import datetime
from types import SimpleNamespace as NS

import pytest

os.environ["DATABASE_URL"] = os.environ.get(
    "DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test"
)
os.environ["REDIS_URL"] = os.environ.get("REDIS_URL", "redis://localhost:6379/0")

from app.services import manager_overview as M  # noqa: E402


def test_worst_orders_levels():
    assert M.worst(["ok", "warning"]) == "warning"
    assert M.worst(["warning", "unknown"]) == "unknown"
    assert M.worst(["ok", "critical", "unknown"]) == "critical"
    assert M.worst([]) == "ok"


def test_clean_chart_drops_incomplete_and_parses_max():
    assert M._clean_chart({"title": "", "promql": "up"}) is None  # noqa: SLF001
    assert M._clean_chart({"title": "x"}) is None  # noqa: SLF001
    c = M._clean_chart({"title": "CPU", "promql": "up", "max": "100", "unit": "%"})  # noqa: SLF001
    assert c == {"key": "CPU", "title": "CPU", "unit": "%", "max": 100.0, "promql": "up"}
    assert M._clean_chart({"title": "a", "promql": "b", "max": "x"})["max"] is None  # noqa: SLF001


@pytest.fixture
def db():
    from app.database import Base, SessionLocal, engine
    from app.main import _ensure_pgvector_extension

    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    session = SessionLocal()
    yield session
    session.close()


@pytest.fixture
def clusters(db):
    from app.models.alert_event import AlertEvent
    from app.models.cluster import Cluster

    a = Cluster(id=uuid.uuid4(), name=f"mgr-a-{uuid.uuid4().hex[:6]}", api_endpoint="https://a",
                operation_level="production", kubeconfig_content="apiVersion: v1")
    b = Cluster(id=uuid.uuid4(), name=f"mgr-b-{uuid.uuid4().hex[:6]}", api_endpoint="https://b")
    db.add_all([a, b])
    db.commit()
    db.add(AlertEvent(cluster_id=a.id, fingerprint=uuid.uuid4().hex, alertname="KubeletDown", severity="critical",
                      status="firing", received_at=datetime.utcnow()))
    db.add(AlertEvent(cluster_id=a.id, fingerprint=uuid.uuid4().hex, alertname="Old", severity="critical",
                      status="resolved", received_at=datetime.utcnow()))
    db.add(AlertEvent(cluster_id=a.id, fingerprint=uuid.uuid4().hex, alertname="ServiceConfigDrift", severity="warning",
                      source="service-config", status="firing", labels={"service": "kubelet"}, resource="node-1",
                      received_at=datetime.utcnow()))
    db.commit()
    M.invalidate()
    yield a, b
    db.query(AlertEvent).filter(AlertEvent.cluster_id.in_([a.id, b.id])).delete(synchronize_session=False)
    db.query(Cluster).filter(Cluster.id.in_([a.id, b.id])).delete(synchronize_session=False)
    db.commit()
    M.invalidate()


def test_overview_collects_groups_and_alarms(db, clusters):
    a, b = clusters
    rows = {r["id"]: r for r in M.overview(db, lambda cid: cid in (a.id, b.id))["clusters"]}
    assert set(rows) == {str(a.id), str(b.id)}
    ra, rb = rows[str(a.id)], rows[str(b.id)]
    assert ra["operation_level"] == "production"
    assert [s["key"] for s in ra["k8s"]["services"]] == list(M.K8S_SERVICES)
    assert [s["key"] for s in ra["os"]["services"]] == list(M.OS_SERVICES)
    assert (ra["alarms"]["critical"], ra["alarms"]["warning"]) == (1, 1)  # resolved 는 빠진다
    # 위험 먼저 — 이름·심각도·귀속(서비스 구성 감시 알람은 labels.service 의 서비스, 그 밖은 없음)
    items = ra["alarms"]["items"]
    assert [i["alertname"] for i in items] == ["KubeletDown", "ServiceConfigDrift"]
    assert items[0]["owner"] is None
    assert items[1]["owner"] == {"kind": "service", "key": "kubelet"}
    assert items[1]["resource"] == "node-1"
    # 서비스 줄은 위험·경고를 나눠 받는다(배지 색 = 알람 심각도)
    kubelet = next(s for s in ra["k8s"]["services"] if s["key"] == "kubelet")
    assert kubelet["alert_counts"] == {"critical": 0, "warning": 1}
    assert ra["level"] == "critical"
    # kubeconfig 없는 클러스터는 문제로 드러난다
    assert rb["has_kubeconfig"] is False
    assert rb["level"] in ("unknown", "critical")
    assert any("kubeconfig" in p for p in rb["problems"])


def test_alarms_attribute_app_by_matched_alert_ids(db, clusters):
    a, _ = clusters
    first = M._alarms(db, a)["items"][0]  # noqa: SLF001
    app = {"id": "app-1", "name": "주문", "alert_ids": [first["id"]]}
    got = M._alarms(db, a, [app])["items"][0]  # noqa: SLF001
    assert got["owner"] == {"kind": "app", "id": "app-1", "name": "주문"}


def test_alarms_items_capped(db, clusters):
    from app.models.alert_event import AlertEvent

    a, _ = clusters
    for i in range(M.ALARM_ITEMS_LIMIT + 3):
        db.add(AlertEvent(cluster_id=a.id, fingerprint=uuid.uuid4().hex, alertname=f"Many{i}", severity="warning",
                          status="firing", received_at=datetime.utcnow()))
    db.commit()
    al = M._alarms(db, a)  # noqa: SLF001
    assert al["critical"] + al["warning"] == M.ALARM_ITEMS_LIMIT + 5
    assert len(al["items"]) == M.ALARM_ITEMS_LIMIT


def test_overview_survives_service_failure(db, clusters, monkeypatch):
    from app.services.service_config import status as S

    a, _ = clusters

    def boom(*_a, **_k):
        raise RuntimeError("boom")

    monkeypatch.setattr(S, "service_status", boom)
    M.invalidate()
    row = M.overview(db, lambda cid: cid == a.id)["clusters"][0]
    assert {s["level"] for s in row["k8s"]["services"]} == {"unknown"}
    assert "boom" in row["k8s"]["services"][0]["reasons"][0]


def test_charts_settings_roundtrip(db):
    from app.models.app_setting import AppSetting

    try:
        assert M.get_charts(db)[0]["key"] == "cpu"
        saved = M.set_charts(db, [{"key": "up", "title": "UP", "promql": "sum(up{cluster=\"$cluster\"})"}])
        assert saved == M.get_charts(db) and saved[0]["max"] is None
        with pytest.raises(ValueError):
            M.set_charts(db, [{"key": "x", "title": "a", "promql": "1"}, {"key": "x", "title": "b", "promql": "2"}])
    finally:
        db.query(AppSetting).filter(AppSetting.key == M.CHARTS_KEY).delete()
        db.commit()


@pytest.fixture
def client_for():
    from fastapi.testclient import TestClient

    from app.auth.deps import get_current_user
    from app.main import app

    def make(role):
        app.dependency_overrides[get_current_user] = lambda: NS(id=uuid.uuid4(), username="tester", role=role,
                                                                 display_name="tester")
        return TestClient(app)

    yield make
    app.dependency_overrides.pop(get_current_user, None)


def test_api_overview_charts_and_settings_permissions(db, clusters, client_for):
    from app.models.app_setting import AppSetting

    a, _ = clusters
    viewer = client_for("viewer")
    r = viewer.get("/api/v1/manager/overview")
    assert r.status_code == 200, r.text
    assert str(a.id) in {c["id"] for c in r.json()["clusters"]}

    ch = viewer.get("/api/v1/manager/charts", params={"range": "1h"})
    assert ch.status_code == 200, ch.text
    names = {o["name"] for o in ch.json()["offline"]}
    assert a.name in names  # Prometheus 연동 꺼짐 → offline
    assert viewer.get("/api/v1/manager/charts", params={"range": "9y"}).status_code == 400
    # 클러스터 화면 상태 탭 — 한 클러스터만
    one = viewer.get("/api/v1/manager/charts", params={"range": "1h", "cluster_id": str(a.id)})
    assert one.status_code == 200, one.text
    assert {o["cluster_id"] for o in one.json()["offline"]} == {str(a.id)}

    body = {"charts": [{"key": "up", "title": "UP", "promql": "sum(up)"}]}
    assert viewer.put("/api/v1/manager/settings", json=body).status_code == 403
    try:
        ok = client_for("admin").put("/api/v1/manager/settings", json=body)
        assert ok.status_code == 200, ok.text
        assert viewer.get("/api/v1/manager/settings").json()["charts"][0]["key"] == "up"
    finally:
        db.query(AppSetting).filter(AppSetting.key == M.CHARTS_KEY).delete()
        db.commit()


def test_api_grafana_settings_inspect_and_live_chart(db, clusters, client_for, monkeypatch):
    """Grafana 연동 — 토큰은 암호화 저장·응답에 없음, 허용 호스트 밖 주소는 막힘, live 차트는 클러스터마다 한 선."""
    from app.models.app_setting import AppSetting
    from app.services import manager_grafana as G

    a, _ = clusters
    url = "https://grafana.example/d/abc/node?orgId=1&viewPanel=4&var-cluster=prod&var-job=node"
    panel = {"id": 4, "type": "timeseries", "title": "CPU", "fieldConfig": {"defaults": {"unit": "percent"}},
             "datasource": {"type": "prometheus", "uid": "P1"},
             "targets": [{"refId": "A", "expr": 'avg(x{cluster="$cluster",job="$job"})'}]}

    async def fake_dash(*_a, **_k):
        return {"dashboard": {"title": "Node", "panels": [{"id": 1, "type": "row", "panels": [panel]}]}}

    async def fake_embed(*_a, **_k):
        return False

    calls = []

    async def fake_query(token, verify, g, cluster, *_a):
        calls.append((token, cluster))
        return {"status": "ok", "points": [[1.0, 2.0], [2.0, 3.0]]}

    monkeypatch.setattr(G, "_get_dashboard", fake_dash)
    monkeypatch.setattr(G, "_embed_allowed", fake_embed)
    monkeypatch.setattr(G, "query_series", fake_query)
    try:
        assert client_for("viewer").get("/api/v1/manager/grafana/settings").status_code == 403
        # 허용 호스트 전에는 패널을 읽지 않는다
        r = client_for("admin").post("/api/v1/manager/grafana/inspect", json={"url": url}).json()
        assert r["host_allowed"] is False and r["panel"] is None
        assert client_for("admin").post("/api/v1/manager/grafana/inspect", json={"url": "nope"}).status_code == 422

        s = client_for("admin").put("/api/v1/manager/grafana/settings",
                      json={"hosts": ["https://Grafana.example/"], "token": "glsa_secret"}).json()
        assert s == {"hosts": ["grafana.example"], "has_token": True, "verify_tls": True}
        row = db.query(AppSetting).filter(AppSetting.key == G.SETTINGS_KEY).first()
        db.refresh(row)
        assert "glsa_secret" not in str(row.value)

        r = client_for("admin").post("/api/v1/manager/grafana/inspect", json={"url": url}).json()
        assert r["error"] is None and r["panel"]["supported"] is True and r["embed_allowed"] is False
        p = r["parsed"]
        chart = {"key": "gf-cpu", "title": "CPU", "unit": "%", "source": "grafana",
                 "grafana": {**{k: p[k] for k in ("base", "uid", "slug", "panel_id", "org_id")}, "mode": "live",
                             "vars": [{"name": "cluster", "value": "$cluster"}, {"name": "job", "value": "node"}], "panel_type": "timeseries",
                             "datasource": r["panel"]["datasource"], "queries": r["panel"]["queries"]}}
        ok = client_for("admin").put("/api/v1/manager/settings", json={"charts": [chart]})
        assert ok.status_code == 200, ok.text
        bad = dict(chart, key="x", grafana=dict(chart["grafana"], base="https://evil.example"))
        assert client_for("admin").put("/api/v1/manager/settings", json={"charts": [bad]}).status_code == 422
        assert client_for("admin").put("/api/v1/manager/settings", json={"app_charts": [chart]}).status_code == 422

        body = client_for("viewer").get("/api/v1/manager/charts", params={"range": "30m"}).json()
        assert body["step"] == "15s"
        c0 = body["charts"][0]
        assert c0["source"] == "grafana" and "queries" not in c0["grafana"]
        assert any(s["name"] == a.name and s["last"] == 3.0 for s in c0["series"])
        assert ("glsa_secret", a.name) in calls

        # 토큰 지우기("") · 그대로(None)
        assert client_for("admin").put("/api/v1/manager/grafana/settings",
                         json={"hosts": ["grafana.example"]}).json()["has_token"] is True
        assert client_for("admin").put("/api/v1/manager/grafana/settings",
                         json={"hosts": ["grafana.example"], "token": ""}).json()["has_token"] is False
    finally:
        db.query(AppSetting).filter(AppSetting.key.in_([M.CHARTS_KEY, G.SETTINGS_KEY])).delete(synchronize_session=False)
        db.commit()
        M.clear_charts_cache()
