"""노드 허브 — 유지보수 판정·생성/종료·알람 억제·노드 집계(실제 DB) + API 권한 테스트."""
import os
import uuid
from datetime import datetime, timedelta
from types import SimpleNamespace as NS

import pytest

os.environ["DATABASE_URL"] = os.environ.get(
    "DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test"
)
os.environ["REDIS_URL"] = os.environ.get("REDIS_URL", "redis://localhost:6379/0")

from app.services import maintenance as M  # noqa: E402

NOW = datetime(2026, 12, 2, 12, 0, 0)


def win(scope="node", target="lake-gpu-00[45]", start=-1, end=5, ended=None, suppress=True):
    return NS(scope=scope, target=target, starts_at=NOW + timedelta(hours=start), ends_at=NOW + timedelta(hours=end),
              ended_at=ended, suppress_alerts=suppress, exclude_bulk=True)


# ── 순수 판정 ────────────────────────────────────────────────────────────────

def test_split_patterns_trims_and_drops_empty():
    assert M.split_patterns(" a-*, ,b\nc ") == ["a-*", "b", "c"]
    assert M.split_patterns(None) == []


@pytest.mark.parametrize("node,ok", [("lake-gpu-004", True), ("lake-gpu-005", True), ("lake-gpu-006", False),
                                     ("", False), (None, False)])
def test_window_matches_glob(node, ok):
    assert M.window_matches(win(), node) is ok


def test_cluster_scope_matches_any_node_even_without_name():
    assert M.window_matches(win(scope="cluster", target=None), None) is True


def test_window_state_transitions():
    assert M.window_state(win(start=1, end=3), NOW) == "scheduled"
    assert M.window_state(win(), NOW) == "active"
    assert M.window_state(win(start=-5, end=-1), NOW) == "ended"
    assert M.window_state(win(ended=NOW - timedelta(minutes=1)), NOW) == "ended"


def test_alert_node_candidates_reads_label_keys_only():
    got = M.alert_node_candidates({"instance": "lake-w-1:9100", "node": "lake-w-1", "summary": "lake-w-9 down"}, "pod-x")
    assert got == ["lake-w-1", "pod-x"]  # 중복 제거 · summary 문구는 읽지 않음
    # IPv6 등 콜론이 여러 개면 포트를 떼지 않는다
    assert M.alert_node_candidates({"instance": "fe80::1"}, None) == ["fe80::1"]
    assert M.alert_node_candidates(None, None) == []


# ── 실제 DB ──────────────────────────────────────────────────────────────────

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
def cluster(db):
    from app.models.cluster import Cluster
    from app.models.maintenance_window import MaintenanceWindow

    c = Cluster(id=uuid.uuid4(), name=f"nodehub-{uuid.uuid4().hex[:8]}", api_endpoint="https://x")
    db.add(c)
    db.commit()
    yield c
    db.query(MaintenanceWindow).filter(MaintenanceWindow.cluster_id == c.id).delete()
    db.query(Cluster).filter(Cluster.id == c.id).delete()
    db.commit()


def test_create_window_validation(db, cluster):
    with pytest.raises(M.MaintenanceError, match="사유"):
        M.create_window(db, cluster.id, scope="node", target="a", reason=" ", starts_at=None,
                        ends_at=datetime.utcnow() + timedelta(hours=1))
    with pytest.raises(M.MaintenanceError, match="대상"):
        M.create_window(db, cluster.id, scope="node", target=" , ", reason="x", starts_at=None,
                        ends_at=datetime.utcnow() + timedelta(hours=1))
    with pytest.raises(M.MaintenanceError, match="이미 지났"):
        M.create_window(db, cluster.id, scope="cluster", target=None, reason="x",
                        starts_at=datetime.utcnow() - timedelta(hours=3), ends_at=datetime.utcnow() - timedelta(hours=1))
    with pytest.raises(M.MaintenanceError, match="최대"):
        M.create_window(db, cluster.id, scope="cluster", target=None, reason="x", starts_at=None,
                        ends_at=datetime.utcnow() + timedelta(hours=M.DEFAULT_MAX_HOURS + 1))
    db.rollback()


def test_active_window_and_is_under_maintenance(db, cluster):
    w = M.create_window(db, cluster.id, scope="node", target="lake-gpu-00[45], lake-w-1*", reason="보드 교체",
                        starts_at=None, ends_at=datetime.utcnow() + timedelta(hours=2), suppress_alerts=True,
                        exclude_bulk=False, actor="tester")
    db.commit()
    assert w.target == "lake-gpu-00[45], lake-w-1*"
    assert M.is_under_maintenance(db, cluster.id, "lake-gpu-004")
    assert M.is_under_maintenance(db, cluster.id, "lake-w-120")
    assert not M.is_under_maintenance(db, cluster.id, "lake-w-200")
    assert M.is_under_maintenance(db, cluster.id, "lake-gpu-004", effect="suppress_alerts")
    assert not M.is_under_maintenance(db, cluster.id, "lake-gpu-004", effect="exclude_bulk")
    assert not M.is_under_maintenance(db, None, "lake-gpu-004")

    M.end_window(w, "tester")
    db.commit()
    assert not M.is_under_maintenance(db, cluster.id, "lake-gpu-004")
    with pytest.raises(M.MaintenanceError):
        M.end_window(w, "tester")


def test_scheduled_window_is_not_active_yet(db, cluster):
    M.create_window(db, cluster.id, scope="cluster", target=None, reason="야간 작업",
                    starts_at=datetime.utcnow() + timedelta(hours=1), ends_at=datetime.utcnow() + timedelta(hours=3))
    db.commit()
    assert not M.is_under_maintenance(db, cluster.id, "any-node")


def test_alert_notification_skipped_during_maintenance(db, cluster):
    from app.services.observability.alert_router import apply_notification

    M.create_window(db, cluster.id, scope="node", target="lake-w-1", reason="x", starts_at=None,
                    ends_at=datetime.utcnow() + timedelta(hours=1))
    db.commit()
    hit = NS(status="firing", severity="critical", cluster_id=cluster.id, labels={"node": "lake-w-1"},
             resource=None, suppressed_count=0, last_notified_at=None, occurrences=1)
    assert apply_notification(db, hit, {"severity_min": "warning"}) == "skipped_maintenance"
    assert hit.suppressed_count == 1
    # 다른 노드 알람은 억제 대상이 아니다(유지보수 판정을 지나 다음 단계로 간다)
    miss = NS(status="firing", severity="info", cluster_id=cluster.id, labels={"node": "lake-w-2"},
              resource=None, suppressed_count=0, last_notified_at=None, occurrences=1)
    assert apply_notification(db, miss, {"severity_min": "warning"}) == "skipped_severity"


def test_build_overview_merges_sources(db, cluster):
    from app.models.alert_event import AlertEvent
    from app.models.node_param_watch import NodeParamAgent
    from app.services.node_hub import build_overview

    db.add(NodeParamAgent(cluster_id=cluster.id, node="w-ok", host_ip="10.0.0.1", last_seen_at=datetime.utcnow()))
    db.add(NodeParamAgent(cluster_id=cluster.id, node="w-quiet", host_ip="10.0.0.2",
                          last_seen_at=datetime.utcnow() - timedelta(days=2)))
    db.add(AlertEvent(cluster_id=cluster.id, fingerprint=uuid.uuid4().hex, alertname="KubeletDown",
                      severity="critical", status="firing", labels={"instance": "w-alert:10250"}))
    db.add(AlertEvent(cluster_id=cluster.id, fingerprint=uuid.uuid4().hex, alertname="Old",
                      severity="critical", status="resolved", labels={"node": "w-ok"}))
    M.create_window(db, cluster.id, scope="node", target="w-maint", reason="x", starts_at=None,
                    ends_at=datetime.utcnow() + timedelta(hours=1))
    db.commit()
    try:
        items = [
            {"name": "w-ok", "roles": ["worker"], "conditions": ["Ready"], "version": "v1.32.4"},
            {"name": "w-quiet", "roles": ["worker"], "conditions": ["Ready"]},
            {"name": "w-alert", "roles": ["worker"], "conditions": ["Ready"]},
            {"name": "w-down", "roles": ["worker"], "conditions": ["NotReady"], "unschedulable": True},
            {"name": "w-press", "roles": ["worker"], "conditions": ["Ready", "DiskPressure"]},
            {"name": "w-maint", "roles": ["gpu"], "conditions": ["Ready"]},
        ]
        out = build_overview(db, cluster, items, None)
        by = {r["name"]: r for r in out["items"]}
        assert by["w-ok"]["status"] == "healthy" and by["w-ok"]["ip"] == "10.0.0.1"
        assert by["w-ok"]["alerts"]["critical"] == 0  # resolved 알람은 세지 않음
        assert by["w-quiet"]["status"] == "warning" and "에이전트 무응답" in by["w-quiet"]["reasons"]
        assert by["w-alert"]["status"] == "critical" and by["w-alert"]["alerts"]["critical"] == 1
        assert by["w-down"]["status"] == "critical" and by["w-down"]["unschedulable"] is True
        assert by["w-press"]["status"] == "warning"
        assert by["w-maint"]["in_maintenance"] is True and by["w-maint"]["status"] == "healthy"
        assert by["w-maint"]["agent"] is None
        assert out["items"][0]["status"] == "critical"  # 심각도 순 정렬
        s = out["summary"]
        assert (s["total"], s["critical"], s["warning"], s["in_maintenance"], s["cordoned"]) == (6, 2, 2, 1, 1)

        # K8S 를 못 읽으면 DB 가 아는 노드만 unknown 으로
        down = build_overview(db, cluster, None, "K8S 노드 조회 실패: timeout")
        assert down["k8s_error"].startswith("K8S")
        assert {r["name"] for r in down["items"]} == {"w-ok", "w-quiet"}
        assert all(r["status"] == "unknown" for r in down["items"])
    finally:
        db.query(AlertEvent).filter(AlertEvent.cluster_id == cluster.id).delete()
        db.query(NodeParamAgent).filter(NodeParamAgent.cluster_id == cluster.id).delete()
        db.commit()


# ── API ─────────────────────────────────────────────────────────────────────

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


def test_maintenance_api_roundtrip_and_viewer_forbidden(db, cluster, client_for):
    ends = (datetime.utcnow() + timedelta(hours=2)).isoformat() + "Z"
    body = {"scope": "node", "target": "lake-w-1*", "reason": "커널 패치", "ends_at": ends}

    viewer = client_for("viewer")
    assert viewer.post(f"/api/v1/clusters/{cluster.id}/maintenance", json=body).status_code == 403

    op = client_for("operator")
    r = op.post(f"/api/v1/clusters/{cluster.id}/maintenance", json=body)
    assert r.status_code == 201, r.text
    wid = r.json()["id"]
    assert r.json()["state"] == "active"

    bad = op.post(f"/api/v1/clusters/{cluster.id}/maintenance", json={**body, "target": ""})
    assert bad.status_code == 422 and "대상" in bad.json()["detail"]

    lst = op.get(f"/api/v1/clusters/{cluster.id}/maintenance").json()
    assert [i["id"] for i in lst["items"]] == [wid]
    assert lst["settings"]["max_hours"] == M.DEFAULT_MAX_HOURS

    end = op.post(f"/api/v1/clusters/{cluster.id}/maintenance/{wid}/end")
    assert end.status_code == 200 and end.json()["state"] == "ended"
    assert op.post(f"/api/v1/clusters/{cluster.id}/maintenance/{wid}/end").status_code == 409
    assert op.post(f"/api/v1/clusters/{cluster.id}/maintenance/{uuid.uuid4()}/end").status_code == 404


def test_node_overview_api_survives_k8s_failure(db, cluster, client_for, monkeypatch):
    from app.services import node_hub as H

    monkeypatch.setattr(H, "fetch_k8s_nodes", lambda c, refresh=False: (None, "K8S 노드 조회 실패: boom", {}))
    r = client_for("viewer").get(f"/api/v1/clusters/{cluster.id}/node-overview")
    assert r.status_code == 200, r.text
    assert r.json()["k8s_error"] == "K8S 노드 조회 실패: boom"
    assert r.json()["items"] == []
    assert client_for("viewer").get(f"/api/v1/clusters/{uuid.uuid4()}/node-overview").status_code == 404
