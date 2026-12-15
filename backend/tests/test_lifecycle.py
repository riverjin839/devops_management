"""라이프사이클(Day 0~3) · K8S 인스펙터 — 카탈로그·판정기·게이트·실행 SSE·수동 확인·단계 전환·점검 종류."""
from __future__ import annotations

import json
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
        if c["target"] == "node":
            assert c["node_mode"] in CAT.NODE_MODES
    assert {s for s in CAT.STAGES} == {c["stage"] for c in CAT.DEFAULT_CHECKS}


def test_quantity_parsers():
    assert P.parse_mem_gib("1048576Ki") == pytest.approx(1.0)
    assert P.parse_mem_gib("512Gi") == pytest.approx(512)
    assert P.parse_mem_gib("bogus") is None
    assert P.parse_cpu("64") == 64 and P.parse_cpu("2500m") == 2.5 and P.parse_cpu(None) is None


def test_parse_nodes_includes_capacity():
    out = COL.parse_nodes([{"metadata": {"name": "a"}, "status": {"capacity": {"cpu": "32", "memory": "131072Mi"}}}])
    assert out["a"]["cpu"] == "32" and out["a"]["memory"] == "131072Mi"


def _chk(key, stage, required=True, target="cluster"):
    return NS(key=key, stage=stage, required=required, target=target, title=key)


def test_gate_blocks_on_required_fail_or_pending_and_lists_warns():
    from app.services.lifecycle import service as svc

    checks = [_chk("a", "day0"), _chk("b", "day0"), _chk("c", "day0", required=False), _chk("d", "day1")]
    res = {"a": NS(status="pass"), "b": NS(status="warn"), "c": NS(status="fail")}
    g = svc.gate(checks, res, "day0")
    assert g["total"] == 3 and g["blockers"] == [] and [w["key"] for w in g["warns"]] == ["b"]
    g1 = svc.gate(checks, res, "day1")
    assert [b["key"] for b in g1["blockers"]] == ["d"] and g1["blockers"][0]["status"] == "pending"
    assert g1["next"] == "day2" and svc.gate(checks, res, "day3")["next"] is None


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
    CAT.seed_default_checks(s)
    try:
        yield s
    finally:
        s.rollback()
        s.close()


@pytest.fixture
def cluster(db):
    from app.models import Cluster
    from app.models.lifecycle import LifecycleCheckResult, LifecycleClusterState, LifecycleRun

    c = Cluster(id=uuid.uuid4(), name=f"lc-{uuid.uuid4().hex[:6]}", api_endpoint="https://x")
    db.add(c)
    db.commit()
    yield c
    db.rollback()
    for m in (LifecycleRun, LifecycleCheckResult, LifecycleClusterState):
        db.query(m).filter(m.cluster_id == c.id).delete(synchronize_session=False)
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


def _sse(resp):
    return [json.loads(line[6:]) for line in resp.text.splitlines() if line.startswith("data: ")]


@pytest.fixture
def fake_nodes(monkeypatch):
    api = {
        "cp-01": {"roles": ["control-plane"], "group": "control-plane", "internal_ip": "10.0.0.1",
                  "kubelet": "v1.30.2", "runtime": "containerd://1.7.0", "cpu": "16", "memory": "65536Mi"},
        "wk-01": {"roles": ["worker"], "group": "worker", "internal_ip": "10.0.1.1",
                  "kubelet": "v1.30.2", "runtime": "containerd://1.7.0", "cpu": "32", "memory": "131072Mi"},
        "wk-02": {"roles": ["worker"], "group": "worker", "internal_ip": "192.168.9.9",
                  "kubelet": "v1.30.2", "runtime": "containerd://1.7.0", "cpu": "32", "memory": "131072Mi"},
    }

    def fake_api(cluster, compare_by="role"):
        from app.services import command_trace
        command_trace.record("k8s-api", cluster.name, "GET /api/v1/nodes?resourceVersion=0")
        return dict(api), None

    monkeypatch.setattr(COL, "fetch_api_nodes", fake_api)
    monkeypatch.setattr(COL, "agent_facts", lambda db, cluster: ({}, None))
    return api


def test_run_stream_judges_and_records(db, cluster, client_for, fake_nodes, monkeypatch):
    from app.models.node_server_spec import NodeServerSpec
    from app.services import command_trace

    db.add(NodeServerSpec(cluster_id=cluster.id, hostname="wk-01", node_name="wk-01", cpu_threads=32, memory_gb=128))
    db.add(NodeServerSpec(cluster_id=cluster.id, hostname="wk-02", node_name="wk-02", cpu_threads=64, memory_gb=128))
    db.commit()
    try:
        monkeypatch.setattr(command_trace, "viewer_is_admin", lambda: True)
        admin = client_for("admin")
        r = admin.post(f"/api/v1/lifecycle/clusters/{cluster.id}/runs",
                       json={"kind_id": "day0", "check_keys": ["arch", "n.spec", "dr"]})
        assert r.status_code == 200
        evts = _sse(r)
        assert evts[-1]["type"] == "result", evts[-1]
        run = evts[-1]["result"]["run"]
        run["results"] = {r["key"]: r for r in run["results"]}
        assert run["status"] == "done" and run["seq"] == 1 and run["check_count"] == 3
        assert run["results"]["arch"]["status"] == "fail"
        spec = run["results"]["n.spec"]
        assert spec["status"] == "warn"
        assert {n["name"] for n in spec["nodes"]} == {"cp-01", "wk-02"}  # cp 스펙 미등록 · wk-02 CPU 다름
        assert run["results"]["dr"]["status"] == "pending"  # 수동 항목은 판정하지 않는다
        checks = [e for e in evts if e["type"] == "check" and e.get("status") != "running"]
        assert {e["key"] for e in checks} == {"arch", "n.spec", "dr"}
        assert any(e["type"] == "log" and e["level"] == "cmd" for e in evts)  # 관리자는 K8S 조회를 본다
        detail = evts[-1]["result"]
        arch = next(r for r in detail["results"] if r["key"] == "arch")
        assert arch["status"] == "fail" and detail["state"]["stage_set"] is False

        # 운영자 — 저장 로그에서 cmd 줄이 빠진다
        op = client_for("operator")
        got = op.get(f"/api/v1/lifecycle/clusters/{cluster.id}/runs/{run['id']}").json()["run"]
        assert not any(line[1] == "cmd" for line in got["log_lines"])
        lst = op.get(f"/api/v1/lifecycle/clusters/{cluster.id}/runs").json()["items"]
        assert [x["seq"] for x in lst] == [1] and "results" not in lst[0]
    finally:
        db.query(NodeServerSpec).filter(NodeServerSpec.cluster_id == cluster.id).delete(synchronize_session=False)
        db.commit()


def test_viewer_cannot_run_and_unknown_kind(db, cluster, client_for):
    viewer = client_for("viewer")
    assert viewer.post(f"/api/v1/lifecycle/clusters/{cluster.id}/runs", json={"kind_id": "day0"}).status_code == 403
    op = client_for("operator")
    r = op.post(f"/api/v1/lifecycle/clusters/{cluster.id}/runs", json={"kind_id": str(uuid.uuid4())})
    assert r.status_code == 404


def test_confirm_and_advance_gate(db, cluster, client_for):
    from app.models.lifecycle import LifecycleCheck
    from app.services.lifecycle import service as svc

    op = client_for("operator")
    base = f"/api/v1/lifecycle/clusters/{cluster.id}"
    # 자동 항목은 확인 표시 불가
    assert op.post(f"{base}/checks/arch/confirm", json={}).status_code == 409
    r = op.post(f"{base}/checks/dr/confirm", json={"note": "RPO 1h 문서"})
    assert r.status_code == 200 and r.json()["result"]["status"] == "pass"
    assert r.json()["result"]["confirmed_by"] == "operator-user"

    # 관리자가 day0 으로 지정 → 필수 미통과라 전환 거절
    assert client_for("operator").put(f"{base}/state", json={"stage": "day0"}).status_code == 403
    admin = client_for("admin")  # override 는 앱 전역 — 마지막으로 만든 역할이 쓰인다
    st = admin.put(f"{base}/state", json={"stage": "day0", "owner": "박설계"}).json()["state"]
    assert st["stage"] == "day0" and st["owner"] == "박설계" and st["history"][-1]["kind"] == "set"
    r = admin.post(f"{base}/advance", json={})
    assert r.status_code == 409 and "필수" in r.json()["detail"]

    # day0 필수 항목 통과 + 경고 1건 → 경고 확인해야 전환
    day0 = [c for c in CAT.load_checks(db) if c.stage == "day0"]
    for c in day0:
        status = "warn" if c.key == "ipam" else "pass"
        svc._upsert_result(db, cluster.id, c.key, {"status": status, "evidence": "t"})
    db.commit()
    r = admin.post(f"{base}/advance", json={})
    assert r.status_code == 409 and "경고" in r.json()["detail"]
    r = admin.post(f"{base}/advance", json={"ack_warns": True, "note": "ipam 다음 주"})
    assert r.status_code == 200 and r.json()["state"]["stage"] == "day1"
    assert r.json()["state"]["history"][-1]["warns"] == ["ipam"]

    ov = client_for("operator").get("/api/v1/lifecycle/overview").json()
    row = next(c for c in ov["clusters"] if c["id"] == str(cluster.id))
    # 개요 집계는 K8S 인스펙터 DAY 그룹 결과를 읽는다(아직 실행 전 — 모두 대기)
    assert row["stage"] == "day1" and row["stages"]["day0"]["total"] > 0
    assert row["stages"]["day0"]["counts"]["pending"] == row["stages"]["day0"]["total"]
    assert any(c["key"] == "pep.node_spec" for c in ov["checks"])
    assert db.query(LifecycleCheck).count() >= len(CAT.DEFAULT_CHECKS)


def test_kinds_crud_and_custom_run(db, cluster, client_for, fake_nodes):
    op = client_for("operator")
    r = op.post("/api/v1/lifecycle/kinds", json={"name": "보안 점검", "check_keys": ["nope"]})
    assert r.status_code == 422
    r = op.post("/api/v1/lifecycle/kinds", json={"name": "보안 점검", "label": "보안", "check_keys": ["critical", "n.ip"]})
    assert r.status_code == 201
    kind = r.json()["kind"]
    try:
        assert kind["label"] == "보안" and kind["created_by"] == "operator-user"
        evts = _sse(op.post(f"/api/v1/lifecycle/clusters/{cluster.id}/runs", json={"kind_id": kind["id"]}))
        run = evts[-1]["result"]["run"]
        run["results"] = {r["key"]: r for r in run["results"]}
        assert run["kind_label"] == "보안 점검" and run["stage"] is None
        assert run["results"]["critical"]["status"] == "pass"
        assert run["results"]["n.ip"]["status"] == "pending"  # DC Prefix 없음
        # 다른 운영자는 고칠 수 없다
        other = client_for("operator")
        from app.auth.deps import get_current_user
        from app.main import app
        app.dependency_overrides[get_current_user] = lambda: NS(id=uuid.uuid4(), username="someone",
                                                                 role="operator", display_name="x")
        assert other.put(f"/api/v1/lifecycle/kinds/{kind['id']}",
                         json={"name": "x", "check_keys": ["critical"]}).status_code == 403
    finally:
        assert client_for("admin").delete(f"/api/v1/lifecycle/kinds/{kind['id']}").status_code == 200


def test_check_update_admin_only(db, client_for):
    from app.models.lifecycle import LifecycleCheck

    assert client_for("operator").put("/api/v1/lifecycle/checks/cert", json={"required": False}).status_code == 403
    row = db.query(LifecycleCheck).filter(LifecycleCheck.key == "cert").first()
    before = (row.required, dict(row.params or {}))
    try:
        r = client_for("admin").put("/api/v1/lifecycle/checks/cert",
                                    json={"params": {"warn_days": 45, "fail_days": 10}})
        assert r.status_code == 200 and r.json()["check"]["params"]["warn_days"] == 45
    finally:
        db.expire_all()
        row = db.query(LifecycleCheck).filter(LifecycleCheck.key == "cert").first()
        row.required, row.params = before
        db.commit()
