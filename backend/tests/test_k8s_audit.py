"""모범 사례 감사·업그레이드 영향·서비스 경로 진단(순수 함수)과 읽기 전용 MCP 엔드포인트(PostgreSQL)."""
import json
import uuid

import pytest

from app.services.k8s_audit import best_practice as B
from app.services.k8s_audit import service_path as P
from app.services.k8s_audit import upgrade as U

_SETTINGS = {"excluded_namespaces": ["kube-system"], "disabled_rules": []}


def _deploy(name, ns="apps", replicas=1, container=None, pod=None, labels=None):
    c = {"name": "app", "image": "reg/app:1.0", "readinessProbe": {"httpGet": {}},
         "resources": {"limits": {"cpu": "1", "memory": "1Gi"}, "requests": {"cpu": "1", "memory": "1Gi"}},
         "securityContext": {"runAsNonRoot": True}, **(container or {})}
    return {"_kind": "deployments", "metadata": {"name": name, "namespace": ns},
            "spec": {"replicas": replicas, "selector": {"matchLabels": labels or {"app": name}},
                     "template": {"metadata": {"labels": labels or {"app": name}}, "spec": {"containers": [c], **(pod or {})}}}}


def test_audit_clean_workload_passes():
    out = B.audit([_deploy("ok")], [], _SETTINGS)
    assert out["findings"] == [] and out["passed"][0]["name"] == "ok"


def test_audit_finds_and_orders_by_level():
    bad = _deploy("bad", replicas=3, container={
        "image": "reg/app:latest", "resources": {}, "securityContext": {"privileged": True},
        "readinessProbe": None, "volumeMounts": [{"name": "h", "mountPath": "/x"}]},
        pod={"volumes": [{"name": "h", "hostPath": {"path": "/var/log"}}], "hostNetwork": True})
    rules = [(f["level"], f["rule"]) for f in B.audit([bad], [], _SETTINGS)["findings"]]
    assert rules[:3] == [("crit", "host_namespace"), ("crit", "host_path_write"), ("crit", "privileged")]
    assert {r for lv, r in rules[3:] if lv == "warn"} == {"latest_tag", "no_limits", "no_pdb", "no_readiness",
                                                         "no_requests", "run_as_root"}


def test_audit_root_levels_pdb_match_and_settings():
    root = _deploy("root", container={"securityContext": {"runAsUser": 0}})
    unset = _deploy("unset", container={"securityContext": {}})
    [f1] = B.audit([root], [], _SETTINGS)["findings"]
    [f2] = B.audit([unset], [], _SETTINGS)["findings"]
    assert (f1["level"], f2["level"]) == ("crit", "warn")
    ha = _deploy("ha", replicas=2)
    pdb = {"metadata": {"namespace": "apps"}, "spec": {"selector": {"matchLabels": {"app": "ha"}}}}
    assert B.audit([ha], [pdb], _SETTINGS)["findings"] == []
    assert B.audit([unset], [], {"excluded_namespaces": ["apps"], "disabled_rules": []})["passed"] == []
    off = B.audit([unset], [], {"excluded_namespaces": [], "disabled_rules": ["run_as_root"]})
    assert off["findings"] == [] and off["active_rules"] == len(B.RULES) - 1


def test_upgrade_minor_and_scans():
    assert [U.minor_of(v) for v in ("v1.29.8", "1.32", "29+", "x")] == [29, 32, 29, None]
    fs = {"metadata": {"name": "global", "managedFields": [{"apiVersion": "flowcontrol.apiserver.k8s.io/v1beta3"}]}}
    other = {"metadata": {"name": "new", "managedFields": [{"apiVersion": "flowcontrol.apiserver.k8s.io/v1"}]}}
    found = U.scan_objects(29, 32, {"flowschemas": [fs, other]})
    assert [(f["name"], f["removed_in"], f["replacement"]) for f in found] == [
        ("global", "1.32", "flowcontrol.apiserver.k8s.io/v1")]
    assert U.scan_objects(32, 33, {"flowschemas": [fs]}) == []
    manifest = "apiVersion: policy/v1beta1\nkind: PodDisruptionBudget\nmetadata:\n  name: p\n---\napiVersion: v1\nkind: Service\nmetadata:\n  name: s\n"
    [h] = U.scan_helm(30, [{"name": "web", "namespace": "apps", "manifest": manifest}])
    assert (h["source"], h["release"], h["kind"], h["namespace"]) == ("helm", "apps/web", "PodDisruptionBudget", "apps")
    nodes = [{"metadata": {"name": n}, "status": {"nodeInfo": {"kubeletVersion": v}}} for n, v in (("a", "v1.29.1"), ("b", "v1.28.3"))]
    assert [n["name"] for n in U.kubelet_skew(32, nodes)["incompatible"]] == ["b"]
    [s1, s2, s3] = U.steps(29, 32, found)
    assert (s1["to"], s3["found"], s2["removed_apis"]) == ("1.30", 1, [])


def _svc(name, selector, ports):
    return {"metadata": {"name": name, "namespace": "web"}, "spec": {"selector": selector, "ports": ports}}


def _pod(name, ready=True, port=8081):
    cs = [{"ready": ready, "state": {"running": {}} if ready else {"waiting": {"reason": "CrashLoopBackOff"}}}]
    return {"metadata": {"name": name, "labels": {"app": "front"}},
            "spec": {"containers": [{"name": "nginx", "ports": [{"containerPort": port}]}]},
            "status": {"phase": "Running", "containerStatuses": cs}}


def test_service_path_ingress_chain():
    ing = {"metadata": {"name": "shop", "namespace": "web"}, "spec": {"rules": [{"host": "shop.example.com", "http": {"paths": [
        {"path": "/", "backend": {"service": {"name": "front", "port": {"number": 80}}}},
        {"path": "/api", "backend": {"service": {"name": "gone", "port": {"number": 80}}}}]}}]}}
    ctx = {"services": {"front": _svc("front", {"app": "front"}, [{"port": 80, "targetPort": 8080}])},
           "endpointslices": [{"metadata": {"labels": {"kubernetes.io/service-name": "front"}},
                               "endpoints": [{"conditions": {"ready": False}}]}],
           "pods": [_pod("front-1", ready=False)],
           "netpols": [{"metadata": {"name": "allow-nginx"}, "spec": {"podSelector": {}, "policyTypes": ["Ingress"]}}]}
    out = P.diagnose("ingresses", ing, ctx)
    front, gone = out["chains"]
    results = {h["step"]: h["result"] for h in front["hops"]}
    assert results == {"Ingress → Service": "pass", "Service → Endpoint": "fail", "Endpoint → Pod": "warn",
                       "Service 포트": "warn", "NetworkPolicy": "info"}
    assert [n["kind"] for n in front["nodes"]] == ["Ingress", "Service", "EndpointSlice", "Pod", "컨테이너"]
    assert gone["hops"][0]["result"] == "fail"


def test_service_path_named_target_port_missing():
    ctx = {"services": {"front": _svc("front", {"app": "front"}, [{"port": 80, "targetPort": "http"}])},
           "endpointslices": [], "pods": [_pod("front-1")], "netpols": []}
    out = P.diagnose("services", ctx["services"]["front"], ctx)
    port = next(h for h in out["chains"][0]["hops"] if h["step"] == "Service 포트")
    assert port["result"] == "fail" and "http" in port["reason"]


# ── MCP (PostgreSQL) ──────────────────────────────────────────────────

@pytest.fixture
def mcp_env():
    from fastapi.testclient import TestClient

    from app.database import Base, SessionLocal, engine
    from app.main import _ensure_pgvector_extension, app
    from app.models.app_setting import AppSetting
    from app.models.mcp_token import McpToken
    from app.models.user import User
    from app.services.mcp import settings as S
    from app.services.mcp import tokens as T
    from app.services.mcp.tools import TOOL_NAMES

    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    prev = db.query(AppSetting).filter(AppSetting.key == S.SETTINGS_KEY).first()
    prev_value = prev.value if prev else None
    user = User(username=f"mcp-{uuid.uuid4().hex[:8]}", role="admin", is_active=True)
    db.add(user)
    db.commit()
    _, raw = T.issue(db, user, "t", 1)
    S.set_settings(db, {"enabled": True, "tools": {"upgrade_impact": False}}, TOOL_NAMES)
    try:
        yield db, TestClient(app), raw
    finally:
        db.rollback()
        db.query(McpToken).filter(McpToken.user_id == user.id).delete()
        db.query(User).filter(User.id == user.id).delete()
        row = db.query(AppSetting).filter(AppSetting.key == S.SETTINGS_KEY).first()
        if prev_value is None and row:
            db.delete(row)
        elif row:
            row.value = prev_value
        db.commit()
        db.close()


def _call(client, raw, method, params=None, id_=1):
    body = {"jsonrpc": "2.0", "method": method, "params": params or {}}
    if id_ is not None:
        body["id"] = id_
    return client.post("/api/v1/mcp", json=body, headers={"Authorization": f"Bearer {raw}"})


def test_mcp_rejects_bad_token(mcp_env):
    _db, client, _raw = mcp_env
    r = _call(client, "pep_mcp_nope", "ping")
    assert r.status_code == 401 and r.headers["www-authenticate"] == "Bearer"


def test_mcp_protocol_and_tools(mcp_env):
    _db, client, raw = mcp_env
    init = _call(client, raw, "initialize", {"protocolVersion": "2025-03-26"}).json()["result"]
    assert init["protocolVersion"] == "2025-03-26" and init["serverInfo"]["name"] == "pep"
    assert _call(client, raw, "notifications/initialized", id_=None).status_code == 202
    names = [t["name"] for t in _call(client, raw, "tools/list").json()["result"]["tools"]]
    assert "list_clusters" in names and "upgrade_impact" not in names
    res = _call(client, raw, "tools/call", {"name": "list_clusters", "arguments": {}}).json()["result"]
    assert res["isError"] is False and isinstance(json.loads(res["content"][0]["text"]), list)
    bad = _call(client, raw, "tools/call", {"name": "get_resource", "arguments": {"cluster": "no-such", "kind": "pods",
                                                                                 "namespace": "a", "name": "b"}}).json()
    assert bad["result"]["isError"] is True and "no-such" in bad["result"]["content"][0]["text"]
    assert _call(client, raw, "tools/call", {"name": "upgrade_impact", "arguments": {}}).json()["error"]["code"] == -32602
    assert _call(client, raw, "resources/list").json()["error"]["code"] == -32601


def test_mcp_disabled_returns_403(mcp_env):
    from app.services.mcp import settings as S
    from app.services.mcp.tools import TOOL_NAMES

    db, client, raw = mcp_env
    S.set_settings(db, {"enabled": False}, TOOL_NAMES)
    assert _call(client, raw, "ping").status_code == 403
