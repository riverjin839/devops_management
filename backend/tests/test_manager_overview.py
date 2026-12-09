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
    assert ra["alarms"] == {"critical": 1, "warning": 0}  # resolved 는 빠진다
    assert ra["level"] == "critical"
    # kubeconfig 없는 클러스터는 문제로 드러난다
    assert rb["has_kubeconfig"] is False
    assert rb["level"] in ("unknown", "critical")
    assert any("kubeconfig" in p for p in rb["problems"])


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
