"""라이프사이클(Day 0~3) — 판정기 카탈로그·판정기·단계 상태·개요."""
from __future__ import annotations

import uuid
from types import SimpleNamespace as NS

import pytest

from app.services.lifecycle import catalog as CAT
from app.services.lifecycle import probes as P
from app.services.node_inspector import collect as COL


# ── 순수 함수 ────────────────────────────────────────────────────────────────

def test_catalog_keys_unique_and_probes_registered():
    keys = [c["key"] for c in CAT.DEFAULT_CHECKS]
    assert len(keys) == len(set(keys))
    for c in CAT.DEFAULT_CHECKS:
        assert c["stage"] in CAT.STAGES and c["target"] in ("cluster", "node")
        if c["manual"]:
            assert c["probe"] is None
        else:
            assert c["probe"] in P.PROBES, c["key"]
    assert {s for s in CAT.STAGES} == {c["stage"] for c in CAT.DEFAULT_CHECKS}


def test_quantity_parsers():
    assert P.parse_mem_gib("1048576Ki") == pytest.approx(1.0)
    assert P.parse_mem_gib("512Gi") == pytest.approx(512)
    assert P.parse_mem_gib("bogus") is None
    assert P.parse_cpu("64") == 64 and P.parse_cpu("2500m") == 2.5 and P.parse_cpu(None) is None


def test_parse_nodes_includes_capacity():
    out = COL.parse_nodes([{"metadata": {"name": "a"}, "status": {"capacity": {"cpu": "32", "memory": "131072Mi"}}}])
    assert out["a"]["cpu"] == "32" and out["a"]["memory"] == "131072Mi"


def test_combine_inspector_findings():
    r = P._combine([{"check_id": "x", "status": "pass", "message": "ok"},
                    {"check_id": "y", "status": "fail", "message": "bad", "nodes": ["n1"]}])
    assert r["status"] == "fail" and r["nodes"] == [{"name": "n1", "value": "y"}]
    assert P._combine([])["status"] == "pending"
    assert P._combine([{"check_id": "x", "status": "skip", "message": "-"}])["status"] == "na"


def test_run_probe_is_fail_safe(monkeypatch):
    def boom(ctx, params):
        raise RuntimeError("kaboom")

    monkeypatch.setitem(P.PROBES, "boom", boom)
    ctx = NS(db=NS(rollback=lambda: None))
    out = P.run_probe(ctx, NS(probe="boom", params={}, node_mode=None))
    assert out["status"] == "pending" and "kaboom" in out["evidence"]


# ── 실제 DB ──────────────────────────────────────────────────────────────────

@pytest.fixture
def db():
    from app.database import Base, SessionLocal, engine
    from app.main import _ensure_pgvector_extension

    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    s = SessionLocal()
    try:
        yield s
    finally:
        s.rollback()
        s.close()


@pytest.fixture
def cluster(db):
    from app.models import Cluster
    from app.models.lifecycle import LifecycleClusterState

    c = Cluster(id=uuid.uuid4(), name=f"lc-{uuid.uuid4().hex[:6]}", api_endpoint="https://x")
    db.add(c)
    db.commit()
    yield c
    db.rollback()
    db.query(LifecycleClusterState).filter(LifecycleClusterState.cluster_id == c.id).delete(synchronize_session=False)
    db.query(Cluster).filter(Cluster.id == c.id).delete(synchronize_session=False)
    db.commit()


@pytest.fixture
def client_for():
    from fastapi.testclient import TestClient

    from app.auth.deps import get_current_user
    from app.main import app

    def make(role):
        app.dependency_overrides[get_current_user] = lambda: NS(id=uuid.uuid4(), username=f"{role}-user",
                                                                 role=role, display_name=role)
        return TestClient(app)

    yield make
    app.dependency_overrides.pop(get_current_user, None)


def test_state_move_and_overview(db, cluster, client_for):
    from app.services.lifecycle import service as svc

    assert svc.state_out(svc.state_of(db, cluster.id))["stage_set"] is False
    st = svc.ensure_state(db, cluster)
    svc.move(st, "day3", "admin-user", "t", warns=["x"], kind="advance")
    db.commit()
    out = svc.state_out(svc.state_of(db, cluster.id))
    assert out["stage"] == "day3" and out["stage_set"] and out["history"][-1]["warns"] == ["x"]

    ov = client_for("viewer").get("/api/v1/lifecycle/overview").json()
    row = next(c for c in ov["clusters"] if c["id"] == str(cluster.id))
    # 개요 집계는 K8S 인스펙터 DAY 그룹 결과를 읽는다(아직 실행 전 — 모두 대기)
    assert row["stage"] == "day3" and row["stages"]["day0"]["total"] > 0
    assert row["stages"]["day0"]["counts"]["pending"] == row["stages"]["day0"]["total"]
    assert any(c["key"] == "pep.node_spec" for c in ov["checks"])


def test_overview_region_and_open_findings(db, cluster, client_for):
    from app.models.llm_ops import LlmOpsFinding

    cluster.region = " 판교 "
    db.add_all([LlmOpsFinding(cluster_id=cluster.id, fingerprint=f"fp-{st}", title=st, state=st)
                for st in ("open", "acked", "resolved", "dismissed")])
    db.commit()
    row = next(c for c in client_for("viewer").get("/api/v1/lifecycle/overview").json()["clusters"]
               if c["id"] == str(cluster.id))
    assert row["region"] == "판교" and row["open_findings"] == 2


def test_old_lifecycle_endpoints_removed(cluster, client_for):
    admin = client_for("admin")
    assert admin.get("/api/v1/lifecycle/checks").status_code == 404
    assert admin.get("/api/v1/lifecycle/kinds").status_code == 404
    assert admin.get(f"/api/v1/lifecycle/clusters/{cluster.id}").status_code == 404
    assert admin.post(f"/api/v1/lifecycle/clusters/{cluster.id}/advance", json={}).status_code == 404


def test_migration_drops_retired_lifecycle_tables(db):
    from sqlalchemy import inspect, text

    from app.database import engine
    from app.main import _run_migrations

    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE IF NOT EXISTS lifecycle_kinds (id integer)"))
        conn.execute(text("CREATE TABLE IF NOT EXISTS lifecycle_runs (id integer)"))
    _run_migrations()
    tables = set(inspect(engine).get_table_names())
    assert not tables & {"lifecycle_checks", "lifecycle_check_results", "lifecycle_runs", "lifecycle_kinds"}
    assert "lifecycle_cluster_states" in tables
