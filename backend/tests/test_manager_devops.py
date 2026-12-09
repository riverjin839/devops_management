"""DevOps Manager — DevOps 관리 서비스(공통 서비스 인스턴스 + Isilon 서버) 목록·상세·등록·수집."""
import json
import os
import uuid
from datetime import datetime
from types import SimpleNamespace as NS

import pytest

os.environ["DATABASE_URL"] = os.environ.get(
    "DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test"
)
os.environ["REDIS_URL"] = os.environ.get("REDIS_URL", "redis://localhost:6379/0")

from app.services import manager_devops as D  # noqa: E402

SETTINGS = {"quota_warn": 85, "quota_crit": 95}


def test_quota_rows_thresholds_and_field_fallbacks():
    snap = {"results": [
        {"section": "quotas", "ok": True, "parsed": {"quotas": [
            {"path": "/ifs/data/ai", "thresholds": {"hard": 100}, "usage": {"fslogical": 97}},
            {"path": "/ifs/data/logs", "thresholds": {"soft": 200}, "usage": {"logical": 176}},
            {"path": "/ifs/data/backup", "thresholds": {"advisory": 100}, "usage": {"physical": 10}},
            {"path": "/ifs/none", "thresholds": {}, "usage": {"logical": 5}},
        ]}},
        {"section": "quotas", "ok": False, "parsed": [{"path": "/ignored"}]},
        {"section": "exports", "ok": True, "parsed": [{"id": 1, "paths": ["/ifs/data/ai"], "clients": ["10.0.0.0/16"],
                                                       "root_clients": ["10.0.0.5"]}]},
    ]}
    rows = D.quota_rows(snap, SETTINGS)
    assert [(r["path"], r["level"]) for r in rows[:2]] == [("/ifs/data/ai", "critical"), ("/ifs/data/logs", "warning")]
    by = {r["path"]: r for r in rows}
    assert by["/ifs/data/backup"]["pct"] == 10.0 and by["/ifs/none"]["pct"] is None
    assert "/ignored" not in by
    ex = D.export_rows(snap)
    assert ex == [{"id": 1, "paths": ["/ifs/data/ai"], "clients": ["10.0.0.0/16", "10.0.0.5"], "clients_total": 2,
                   "read_only": False}]
    assert D.quota_rows(None, SETTINGS) == []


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

    c = Cluster(id=uuid.uuid4(), name=f"mgr-dv-{uuid.uuid4().hex[:6]}", api_endpoint="https://a",
                kubeconfig_content="apiVersion: v1")
    db.add(c)
    db.commit()
    yield c
    db.query(Cluster).filter(Cluster.id == c.id).delete(synchronize_session=False)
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


def _sse(text):
    return [json.loads(line[6:]) for line in text.splitlines() if line.startswith("data: ")]


def test_common_service_crud_list_detail(db, cluster, client_for):
    from app.models.alert_event import AlertEvent
    from app.models.common_service import CommonServiceChange, CommonServiceInstance, CommonServiceSnapshot

    name = f"jenkins-{uuid.uuid4().hex[:6]}"
    body = {"name": name, "host_kind": "external", "endpoint_url": "https://jenkins.example.com",
            "username": "pep", "secret": "tok", "owner": "ops-park", "cluster_ids": [str(cluster.id)]}
    assert client_for("viewer").post("/api/v1/manager/devops/jenkins", json=body).status_code == 403
    assert client_for("admin").post("/api/v1/manager/devops/jenkins", json={**body, "host_kind": None}).status_code == 422
    assert client_for("admin").post("/api/v1/manager/devops/argocd", json=body).status_code == 422  # ArgoCD 는 K8S 만
    r = client_for("admin").post("/api/v1/manager/devops/jenkins", json=body)
    assert r.status_code == 201, r.text
    sid = r.json()["id"]
    try:
        assert client_for("admin").post("/api/v1/manager/devops/jenkins", json=body).status_code == 409
        rows = [x for x in client_for("viewer").get("/api/v1/manager/devops").json()["items"] if x["id"] == sid]
        assert len(rows) == 1
        row = rows[0]
        assert row["level"] == "unknown" and row["reasons"] == ["아직 수집 안 됨"]
        assert row["owner"] == "ops-park" and row["clusters"] == [{"id": str(cluster.id), "name": cluster.name}]

        inst = db.query(CommonServiceInstance).filter(CommonServiceInstance.id == sid).one()
        inst.status, inst.last_collected_at = "ok", datetime.utcnow()
        db.add(CommonServiceSnapshot(instance_id=inst.id, component="app:system", data={"flat": {}, "meta": {"version": "2.462.3"}},
                                     content_hash="x"))
        db.add(CommonServiceChange(instance_id=inst.id, component="app:plugins", key="git", old_value="1", new_value="2"))
        db.add(AlertEvent(source="common-service", fingerprint=uuid.uuid4().hex, alertname="CommonServiceUnreachable",
                          severity="critical", status="firing", labels={"service": "jenkins", "instance": name}))
        db.commit()
        d = client_for("viewer").get(f"/api/v1/manager/devops/jenkins/{sid}").json()
        s = d["service"]
        assert s["version"] == "2.462.3" and s["changes24h"] == 1 and s["alerts"] == {"critical": 1, "warning": 0}
        assert s["level"] == "critical"
        assert d["edit"]["credentials"][0]["has_secret"] is True and "secret" not in d["edit"]["credentials"][0]
        assert d["common"]["changes"][0]["key"] == "git"
        assert client_for("viewer").get(f"/api/v1/manager/devops/argocd/{sid}").status_code == 404

        upd = client_for("admin").put(f"/api/v1/manager/devops/jenkins/{sid}", json={**body, "secret": None, "owner": "ops-lee",
                                                                                     "cluster_ids": []})
        assert upd.status_code == 200, upd.text
        d = client_for("viewer").get(f"/api/v1/manager/devops/jenkins/{sid}").json()
        assert d["service"]["owner"] == "ops-lee" and d["service"]["clusters"] == []
        assert d["edit"]["credentials"][0]["has_secret"] is True   # 비우면 기존 비밀 유지
    finally:
        db.query(AlertEvent).filter(AlertEvent.labels["instance"].astext == name).delete(synchronize_session=False)
        db.commit()
        assert client_for("admin").delete(f"/api/v1/manager/devops/jenkins/{sid}").status_code == 200
    from app.models.manager_service import ManagerDevopsMeta
    assert db.query(ManagerDevopsMeta).filter(ManagerDevopsMeta.service_id == sid).count() == 0


def test_isilon_crud_collect_and_settings(db, cluster, client_for, monkeypatch):
    from app.services import isilon_service as I
    from app.services import ssh_runner

    name = f"isilon-{uuid.uuid4().hex[:6]}"
    body = {"name": name, "host": "10.1.2.3", "port": 22, "username": "pep-ro", "secret": "pw",
            "owner": "ops-park", "cluster_ids": [str(cluster.id), str(uuid.uuid4())]}
    r = client_for("admin").post("/api/v1/manager/devops/isilon", json=body)
    assert r.status_code == 201, r.text
    sid = r.json()["id"]
    try:
        d = client_for("viewer").get(f"/api/v1/manager/devops/isilon/{sid}").json()
        assert d["service"]["clusters"] == [{"id": str(cluster.id), "name": cluster.name}]   # 없는 클러스터는 버린다
        assert d["edit"]["has_secret"] is True and d["service"]["reasons"] == ["아직 수집 안 됨"]

        class FakeClient:
            def close(self):
                pass

        def fake_run(_client, cmd):
            parsed = ([{"path": "/ifs/data/ai", "thresholds": {"hard": 100}, "usage": {"fslogical": 97}}]
                      if cmd.section == "quotas" else [])
            return {"key": cmd.key, "label": cmd.label, "section": cmd.section, "ok": True, "parsed": parsed,
                    "error": None, "duration_ms": 1}

        from app.main import _seed_default_isilon_commands

        _seed_default_isilon_commands()
        monkeypatch.setattr(ssh_runner, "_build_client", lambda *a, **k: FakeClient())
        monkeypatch.setattr(I, "_run_one", fake_run)
        assert client_for("viewer").post(f"/api/v1/manager/devops/isilon/{sid}/collect/stream").status_code == 403
        ev = _sse(client_for("admin").post(f"/api/v1/manager/devops/isilon/{sid}/collect/stream").text)
        res = [e for e in ev if e.get("type") == "result"][-1]["result"]
        assert res["connection_ok"] is True and res["over"] == 1
        assert any(e.get("type") == "log" and "쿼터" in e["message"] for e in ev)
        row = next(x for x in client_for("viewer").get("/api/v1/manager/devops").json()["items"] if x["id"] == sid)
        assert row["level"] == "critical" and "/ifs/data/ai 97%" in row["reasons"][0]

        assert client_for("operator").put("/api/v1/manager/devops/settings", json={"quota_crit": 99}).status_code == 403
        assert client_for("admin").put("/api/v1/manager/devops/settings", json={"quota_warn": 99, "quota_crit": 90}).status_code == 422
        assert client_for("admin").put("/api/v1/manager/devops/settings", json={"quota_warn": 98, "quota_crit": 99}).status_code == 200
        row = next(x for x in client_for("viewer").get("/api/v1/manager/devops").json()["items"] if x["id"] == sid)
        assert row["level"] == "ok"
    finally:
        client_for("admin").put("/api/v1/manager/devops/settings", json=SETTINGS)
        I.clear_cache(sid)
        assert client_for("admin").delete(f"/api/v1/manager/devops/isilon/{sid}").status_code == 200
