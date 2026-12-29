"""권장 설정 점검·제거 API 점검·업그레이드 영향·서비스 경로 진단."""
from types import SimpleNamespace as NS

import pytest

from app.services.inspector.checks import probe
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


FLOW = {"level": "crit", "kind": "FlowSchema", "namespace": "", "name": "global", "release": "", "source": "live",
        "api_version": "flowcontrol.apiserver.k8s.io/v1beta3", "replacement": "flowcontrol.apiserver.k8s.io/v1", "removed_in": "1.32"}


@pytest.mark.parametrize("target,found,errors,status,text", [
    ("", [], [], "pass", "1.31 → 1.32 제거 API 사용 없음"),
    ("1.33", [FLOW], ["Helm 릴리스 조회 실패"], "warn", "1.31 → 1.33 제거 API 사용 1건 · 확인 못 함: Helm 릴리스 조회 실패"),
    ("1.33", [], ["Helm 릴리스 조회 실패"], "pending", "확인 못 함"),
    ("최신", [], [], "pending", "읽지 못했습니다"),
])
def test_removed_api_check(monkeypatch, target, found, errors, status, text):
    from app.services.registered_checks.removed_api_checker import RemovedApiChecker

    monkeypatch.setattr(RemovedApiChecker, "_v1", lambda self, ctx: NS(api_client=None))
    monkeypatch.setattr(U, "server_minor", lambda api: (31, "v1.31.4"))
    monkeypatch.setattr(U, "scan", lambda api, current, to: (found, errors))
    out = probe("removed_api")(NS(cluster=NS(name="c1")), {"target_version": target})
    assert out["status"] == status and text in out["evidence"]
    if found:
        [row] = out["nodes"]
        assert row["name"] == "FlowSchema/global" and "1.32 제거" in row["value"]


def test_scan_reports_versions_beyond_the_verified_list(monkeypatch):
    monkeypatch.setattr(U.helm_releases, "latest_records", lambda api: [])
    monkeypatch.setattr(U, "_get", lambda api, path: [])
    assert U.scan(None, U.VERIFIED_MINOR - 1, U.VERIFIED_MINOR) == ([], [])
    findings, [error] = U.scan(None, U.VERIFIED_MINOR, U.VERIFIED_MINOR + 1)
    assert findings == [] and f"1.{U.VERIFIED_MINOR + 1}" in error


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
