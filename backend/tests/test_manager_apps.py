"""DevOps Manager — 앱 서비스·노드 OS 서비스(판정 단위 + 실제 DB API, K8S 는 가짜)."""
import json
import os
import uuid
from datetime import datetime, timedelta
from types import SimpleNamespace as NS

import pytest

os.environ["DATABASE_URL"] = os.environ.get(
    "DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test"
)
os.environ["REDIS_URL"] = os.environ.get("REDIS_URL", "redis://localhost:6379/0")

from app.services import manager_apps as A  # noqa: E402
from app.services import manager_overview as M  # noqa: E402


# ── 순수 판정 ────────────────────────────────────────────────────────────────

def test_parse_and_match_selector():
    sel = A.parse_selector("app.kubernetes.io/part-of=payment,tier!=db,env in (prod, stage),canary,!legacy")
    assert A.selector_matches(sel, {"app.kubernetes.io/part-of": "payment", "tier": "web", "env": "prod", "canary": ""})
    assert not A.selector_matches(sel, {"app.kubernetes.io/part-of": "payment", "env": "prod", "canary": "", "legacy": "1"})
    assert not A.selector_matches(sel, {"app.kubernetes.io/part-of": "payment", "env": "dev", "canary": ""})
    assert not A.selector_matches(A.parse_selector("a notin (x)"), {"a": "x"})
    for bad in ("", "a=b=c", "in (x)"):
        with pytest.raises(ValueError):
            A.parse_selector(bad)


def _w(kind, name, desired=3, ready=3, labels=None, **extra):
    return {"kind": kind, "name": name, "desired": desired, "ready": ready, "labels": labels or {"app": "pay"},
            "images": [f"{name}:1"], "selector": {"app": name}, **extra}


def test_workload_level_policies_and_cronjob():
    assert A.workload_level(_w("deployments", "a", 4, 4), "all") == ("ok", None)
    assert A.workload_level(_w("deployments", "a", 4, 2), "all")[0] == "warning"
    assert A.workload_level(_w("deployments", "a", 4, 2), "half") == ("ok", None)
    assert A.workload_level(_w("deployments", "a", 4, 0), "half")[0] == "critical"
    assert A.workload_level(_w("deployments", "a", 0, 0), "all") == ("ok", None)
    failed = _w("cronjobs", "c", last_schedule="2026-12-04T03:00:00", last_success="2026-12-03T03:00:00", active=0)
    assert A.workload_level(failed, "all")[0] == "warning"
    assert A.workload_level({**failed, "suspend": True}, "all") == ("ok", None)
    assert A.workload_level({**failed, "last_success": "2026-12-04T03:01:00"}, "all") == ("ok", None)


def _app(**kw):
    base = dict(id=uuid.uuid4(), name="payment", namespace="payments", owner="ops", health_policy="all",
                selector_mode="label", label_selector="app=pay", resources=[])
    base.update(kw)
    return NS(**base)


def test_evaluate_app_label_pick_and_alarms():
    fetched = {"deployments": [_w("deployments", "payment-api", 3, 2), _w("deployments", "other", labels={"app": "x"})],
               "statefulsets": [], "daemonsets": [], "cronjobs": []}
    alerts = [NS(namespace="payments", labels={"deployment": "payment-api"}, resource=None, severity="warning"),
              NS(namespace="payments", labels={}, resource="other-7d9f", severity="critical"),
              NS(namespace="elsewhere", labels={}, resource="payment-api-1", severity="critical")]
    r = A.evaluate_app(_app(), fetched, alerts)
    assert r["level"] == "warning" and r["total"] == 1 and r["ready"] == 0
    assert r["alerts"] == {"critical": 0, "warning": 1}
    assert any("Ready 2/3" in x for x in r["reasons"])
    picked = A.evaluate_app(_app(selector_mode="pick", resources=[{"kind": "deployments", "name": "other"}]), fetched, alerts)
    assert picked["level"] == "critical" and picked["alerts"]["critical"] == 1
    none = A.evaluate_app(_app(label_selector="app=nope"), fetched, [])
    assert none["level"] == "unknown" and "일치하는 워크로드 없음" in none["reasons"][0]
    assert A.evaluate_app(_app(), None, [], "K8S 응답 시간 초과")["level"] == "unknown"


def test_judge_nodes_baseline_majority_and_settings():
    nodes = [{"name": f"n{i}", "ready": True, "os_image": "Rocky Linux 9.4", "kernel": "5.14.0-427", "runtime": "containerd://1.7.20"}
             for i in range(3)]
    nodes.append({"name": "n3", "ready": False, "os_image": "Rocky Linux 9.4", "kernel": "6.5.0-41", "runtime": "containerd://1.7.20"})
    agents = {"n1": {"state": "offline", "violations": 2}}
    insp = {"n2": {"fail": 1, "warn": 0}}
    rows, base, summary = A.judge_nodes(nodes, None, agents, insp)
    by = {r["name"]: r for r in rows}
    assert base["kernel"] == "5.14.0-427" and base["source"]["kernel"] == "다수결"
    assert by["n0"]["level"] == "ok"
    assert by["n1"]["level"] == "warning" and "에이전트 무응답" in by["n1"]["reasons"]
    assert by["n2"]["level"] == "critical"
    assert by["n3"]["level"] == "critical" and "커널 기준과 다름" in by["n3"]["reasons"]
    assert "커널 버전 불일치 1대" in summary and "NotReady 1대" in summary
    rows2, base2, _ = A.judge_nodes(nodes, NS(baseline_os=None, baseline_kernel="6.5", baseline_runtime=None), {}, {})
    assert base2["source"]["kernel"] == "설정"
    assert sum(1 for r in rows2 if "커널 기준과 다름" in r["reasons"]) == 3


# ── 실제 DB + API ────────────────────────────────────────────────────────────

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
    from app.models.manager_service import ManagerAppService, ManagerOsService

    c = Cluster(id=uuid.uuid4(), name=f"mgr-app-{uuid.uuid4().hex[:6]}", api_endpoint="https://a",
                kubeconfig_content="apiVersion: v1")
    db.add(c)
    db.commit()
    M.invalidate()
    yield c
    db.query(ManagerAppService).filter(ManagerAppService.cluster_id == c.id).delete(synchronize_session=False)
    db.query(ManagerOsService).filter(ManagerOsService.cluster_id == c.id).delete(synchronize_session=False)
    db.query(Cluster).filter(Cluster.id == c.id).delete(synchronize_session=False)
    db.commit()
    M.invalidate()


NODES = [{"name": "cp-01", "ready": True, "roles": ["control-plane"], "unschedulable": False,
          "os_image": "Rocky Linux 9.4", "kernel": "5.14.0-427", "runtime": "containerd://1.7.20", "kubelet": "v1.30.2"},
         {"name": "wk-01", "ready": True, "roles": [], "unschedulable": False,
          "os_image": "Rocky Linux 9.4", "kernel": "6.5.0-41", "runtime": "containerd://1.7.20", "kubelet": "v1.30.2"},
         {"name": "wk-02", "ready": True, "roles": [], "unschedulable": False,
          "os_image": "Rocky Linux 9.4", "kernel": "5.14.0-427", "runtime": "containerd://1.7.20", "kubelet": "v1.30.2"}]


@pytest.fixture
def fake_k8s(monkeypatch):
    state = {"payment-api": [3, 3], "batch": None, "patched": []}

    def fetch_namespace(_c, ns, kinds=A.WORKLOAD_KINDS):
        dep = [_w("deployments", "payment-api", *state["payment-api"], labels={"app.kubernetes.io/part-of": "payment"})]
        out = {k: [] for k in kinds}
        out["deployments"] = dep
        if "services" in out:
            out["services"] = [{"kind": "services", "name": "payment-api", "labels": {"app.kubernetes.io/part-of": "payment"},
                                "summary": "ClusterIP 10.0.0.1 8080/TCP"}]
        return out

    def patch(_c, kind, ns, name, body, scale=False):
        state["patched"].append((kind, name, scale, body))
        if scale:
            state["payment-api"] = [body["spec"]["replicas"], body["spec"]["replicas"]]

    monkeypatch.setattr(A, "fetch_namespace", fetch_namespace)
    monkeypatch.setattr(A, "fetch_nodes", lambda _c: [dict(n) for n in NODES])
    monkeypatch.setattr(A, "list_namespaces", lambda _c: ["default", "payments"])
    monkeypatch.setattr(A, "fetch_pods_events", lambda _c, _ns: (
        [{"name": "payment-api-1", "labels": {"app": "payment-api"}, "phase": "Running", "restarts": 4, "last_reason": "OOMKilled"}],
        [{"type": "Warning", "reason": "BackOff", "message": "x", "object": "payment-api-1", "kind": "Pod", "count": 2,
          "ts": "2026-12-04T00:00:00+00:00"}]))
    monkeypatch.setattr(A, "_patch", patch)
    return state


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


def test_app_crud_overview_detail_and_actions(db, cluster, fake_k8s, client_for):
    body = {"cluster_id": str(cluster.id), "namespace": "payments", "name": "payment",
            "selector_mode": "label", "label_selector": "app.kubernetes.io/part-of=payment", "owner": "ops-kim"}
    assert client_for("viewer").post("/api/v1/manager/apps", json=body).status_code == 403
    assert client_for("admin").post("/api/v1/manager/apps", json={**body, "label_selector": "a=b=c"}).status_code == 422
    assert client_for("admin").post("/api/v1/manager/apps", json={**body, "selector_mode": "pick"}).status_code == 422
    r = client_for("admin").post("/api/v1/manager/apps", json=body)
    assert r.status_code == 201, r.text
    app_id = r.json()["id"]
    assert client_for("admin").post("/api/v1/manager/apps", json=body).status_code == 409

    cand = client_for("viewer").get(f"/api/v1/manager/clusters/{cluster.id}/app-candidates",
                      params={"namespace": "payments", "selector": "app.kubernetes.io/part-of=payment"}).json()
    assert {(x["kind"], x["matched"]) for x in cand["resources"]} == {("deployments", True), ("services", True)}
    assert "app.kubernetes.io/part-of=payment" in cand["suggestions"]
    assert client_for("viewer").get(f"/api/v1/manager/clusters/{cluster.id}/namespaces").json()["items"] == ["default", "payments"]

    ov = client_for("viewer").get("/api/v1/manager/overview").json()
    row = next(c for c in ov["clusters"] if c["id"] == str(cluster.id))
    assert [a["name"] for a in row["apps"]["items"]] == ["payment"]
    assert row["apps"]["items"][0]["level"] == "ok"
    assert "커널 버전 불일치 1대" in row["os"]["reasons"] and row["os"]["os_label"].startswith("Rocky Linux 9.4")

    fake_k8s["payment-api"] = [3, 1]
    M.invalidate()
    row = next(c for c in client_for("viewer").get("/api/v1/manager/overview").json()["clusters"] if c["id"] == str(cluster.id))
    assert row["apps"]["items"][0]["level"] == "warning" and row["apps"]["level"] == "warning"

    d = client_for("viewer").get(f"/api/v1/manager/apps/{app_id}").json()
    kinds = {x["kind"]: x for x in d["resources"]}
    assert kinds["deployments"]["restarts"] == 4 and kinds["deployments"]["last_reason"] == "OOMKilled"
    assert kinds["services"]["status"].startswith("ClusterIP")
    assert d["events"][0]["reason"] == "BackOff"

    ch = client_for("viewer").get(f"/api/v1/manager/apps/{app_id}/charts", params={"range": "1h"}).json()
    assert ch["offline"] and [c["key"] for c in ch["charts"]] == [c["key"] for c in M.DEFAULT_APP_CHARTS]

    # 재시작 — SSE, 마지막 이벤트 result, 관리자에겐 kubectl 동등 명령 줄
    assert client_for("viewer").post(f"/api/v1/manager/apps/{app_id}/restart/stream", json={"wait": False}).status_code == 403
    fake_k8s["payment-api"] = [3, 3]
    res = client_for("admin").post(f"/api/v1/manager/apps/{app_id}/restart/stream", json={"wait": True})
    assert res.status_code == 200, res.text
    evts = _sse(res.text)
    assert evts[-1]["type"] == "result" and evts[-1]["result"]["restarted"] == ["payment-api"]
    assert evts[-1]["result"]["ready"] is True
    assert fake_k8s["patched"][0][:3] == ("deployments", "payment-api", False)

    sc = client_for("admin").post(f"/api/v1/manager/apps/{app_id}/scale/stream",
                    json={"kind": "deployments", "name": "payment-api", "replicas": 5, "wait": False})
    assert _sse(sc.text)[-1]["result"]["replicas"] == 5
    bad = client_for("admin").post(f"/api/v1/manager/apps/{app_id}/scale/stream",
                     json={"kind": "deployments", "name": "nope", "replicas": 1})
    assert _sse(bad.text)[-1]["type"] == "error"

    upd = client_for("admin").put(f"/api/v1/manager/apps/{app_id}", json={**body, "selector_mode": "pick",
                                                            "resources": [{"kind": "deployments", "name": "payment-api"}]})
    assert upd.status_code == 200 and upd.json()["label_selector"] is None
    assert client_for("viewer").get("/api/v1/manager/apps", params={"cluster_id": str(cluster.id)}).json()["items"][0]["selector_mode"] == "pick"
    assert client_for("admin").delete(f"/api/v1/manager/apps/{app_id}").status_code == 200
    assert client_for("viewer").get(f"/api/v1/manager/apps/{app_id}").status_code == 404


def test_os_service_detail_and_settings(db, cluster, fake_k8s, client_for):
    from app.models.node_param_watch import NodeParamAgent
    from app.models.os_param_change import OsParamChange

    db.add(NodeParamAgent(cluster_id=cluster.id, node="wk-02", last_seen_at=datetime.utcnow() - timedelta(days=1),
                          violation_count=2))
    db.add(OsParamChange(cluster_id=cluster.id, node="wk-02", param="vm.swappiness", old_value="60", new_value="1"))
    db.commit()
    try:
        d = client_for("viewer").get(f"/api/v1/manager/clusters/{cluster.id}/os").json()
        by = {n["name"]: n for n in d["nodes"]}
        assert d["settings"]["registered"] is False and d["baseline"]["kernel"] == "5.14.0-427"
        assert by["wk-01"]["level"] == "warning" and "커널 기준과 다름" in by["wk-01"]["reasons"]
        assert by["wk-02"]["agent"]["state"] == "offline" and "파라미터 위반 2" in by["wk-02"]["reasons"]
        assert d["changes"][0]["param"] == "vm.swappiness"
        assert d["level"] in ("warning", "unknown", "critical")

        assert client_for("viewer").put(f"/api/v1/manager/clusters/{cluster.id}/os", json={"baseline_kernel": "6.5"}).status_code == 403
        s = client_for("admin").put(f"/api/v1/manager/clusters/{cluster.id}/os", json={"baseline_kernel": " 6.5 ", "owner": "ops-lee"})
        assert s.status_code == 200 and s.json()["baseline_kernel"] == "6.5" and s.json()["registered"] is True
        d2 = client_for("viewer").get(f"/api/v1/manager/clusters/{cluster.id}/os").json()
        assert d2["baseline"]["source"]["kernel"] == "설정"
        assert {n["name"] for n in d2["nodes"] if "커널 기준과 다름" in n["reasons"]} == {"cp-01", "wk-02"}
        assert client_for("viewer").get(f"/api/v1/manager/clusters/{cluster.id}/os/charts").json()["offline"]
    finally:
        db.query(NodeParamAgent).filter(NodeParamAgent.cluster_id == cluster.id).delete(synchronize_session=False)
        db.query(OsParamChange).filter(OsParamChange.cluster_id == cluster.id).delete(synchronize_session=False)
        db.commit()


def test_scoped_chart_settings(db, client_for):
    from app.models.app_setting import AppSetting

    try:
        r = client_for("admin").put("/api/v1/manager/settings", json={"app_charts": [{"key": "x", "title": "X", "promql": "up"}]})
        assert r.status_code == 200, r.text
        j = r.json()
        assert [c["key"] for c in j["app_charts"]] == ["x"]
        assert [c["key"] for c in j["charts"]] == [c["key"] for c in M.DEFAULT_CHARTS]  # 다른 범위는 그대로
        assert [c["key"] for c in j["os_charts"]] == [c["key"] for c in M.DEFAULT_OS_CHARTS]
    finally:
        db.query(AppSetting).filter(AppSetting.key == M.CHARTS_KEY).delete()
        db.commit()
