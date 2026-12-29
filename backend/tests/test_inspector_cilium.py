"""K8S 인스펙터 Cilium 내장 판정기 — 조회 결과(가짜) → 판정, 에이전트 스크립트·노드 명령(실제 셸)."""
from __future__ import annotations

import json
import os
import subprocess
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace as NS

import pytest

from app.services.inspector import catalog as CAT
from app.services.inspector import cilium as C
from app.services.inspector.executors import K8sGetError
from app.services.lifecycle import probes as P

NOW = datetime.now(timezone.utc)
SPEC = {i["key"]: i for i in CAT.CILIUM_ITEMS}


def ago(**kw) -> str:
    return (NOW - timedelta(**kw)).strftime("%Y-%m-%dT%H:%M:%SZ")


def agent(node, image="quay.io/cilium/cilium:v1.17.2@sha256:ab", start=None, ready="True", **status):
    return {"metadata": {"name": f"cilium-{node}", "namespace": "kube-system"},
            "spec": {"nodeName": node, "hostNetwork": True, "containers": [{"name": "cilium-agent", "image": image}]},
            "status": {"phase": "Running", "startTime": start or ago(days=1),
                       "conditions": [{"type": "Ready", "status": ready, "message": "probe failed"}], **status}}


def pod(name, node="n1", **spec):
    return {"metadata": {"name": name, "namespace": "app", "creationTimestamp": ago(hours=2)},
            "spec": {"nodeName": node, **spec}, "status": {"phase": "Running"}}


def named(name, **kw):
    return {"metadata": {"name": name}, "spec": {}, "status": {}, **kw}


def daemonset(desired=2, ready=2, updated=2):
    return {"spec": {"selector": {"matchLabels": {"k8s-app": "cilium"}}},
            "status": {"desiredNumberScheduled": desired, "numberReady": ready, "updatedNumberScheduled": updated}}


@pytest.fixture
def world(monkeypatch):
    """bodies = 경로(쿼리 제외) → 응답, agents = 노드 → 구간별 JSON 또는 오류. 없는 경로는 404."""
    from app.routers import k8s_resources as KR

    ns, apps = "/api/v1/namespaces/kube-system", "/apis/apps/v1/namespaces/kube-system"
    w = NS(ns=ns, apps=apps, execs=0, agents={}, bodies={
        f"{apps}/daemonsets/cilium": daemonset(),
        f"{ns}/pods": {"items": [agent("n1"), agent("n2")]},
        f"{ns}/configmaps/cilium-config": {"metadata": {}, "data": {"kube-proxy-replacement": "true", "ipam": "cluster-pool"}},
        "/api/v1/nodes": {"items": [named("n1"), named("n2")]},
    })

    def fetch(api, name, path, timeout):
        key = path.partition("?")[0]
        if key not in w.bodies:
            raise K8sGetError(404, f"GET {key} 실패 404")
        if isinstance(w.bodies[key], Exception):
            raise w.bodies[key]
        return w.bodies[key]

    def fake_exec(self, p, timeout):
        w.execs += 1
        return w.agents.get(p["spec"]["nodeName"], {"error": "403 Forbidden"})

    monkeypatch.setattr(KR, "_api_client", lambda cluster: object())
    monkeypatch.setattr(C, "k8s_fetch", fetch)
    monkeypatch.setattr(C.Cilium, "_exec", fake_exec)
    w.ctx = P.Ctx(NS(rollback=lambda: None), NS(name="c1"))

    def run(key, **params):
        spec = SPEC["cilium." + key]["spec"]
        return P.run_probe(w.ctx, NS(probe=spec["builtin"], params={**spec["params"], **params}, node_mode=None))
    w.run = run
    return w


def test_items_are_in_day3_and_own_group():
    assert len(SPEC) == 23
    assert all(i["groups"] == ["day3", "cilium"] and len(i["hint"]) <= 500 for i in SPEC.values())
    assert {i["spec"]["builtin"] for i in SPEC.values() if i["executor"] == "python"} == set(C.PROBES)


def test_other_cni_is_not_applicable(world):
    del world.bodies[f"{world.apps}/daemonsets/cilium"]
    for key, item in SPEC.items():
        if item["executor"] == "python":
            r = world.run(key.removeprefix("cilium."))
            assert r["status"] == "na" and "DaemonSet 없음" in r["evidence"], key


def test_forbidden_is_error_with_reason(world):
    world.bodies["/api/v1/nodes"] = K8sGetError(403, "GET /api/v1/nodes 실패 403: Forbidden")
    r = world.run("nodes")
    assert r["status"] == "pending" and "403" in r["evidence"]


def test_workload(world):
    assert world.run("agent")["status"] == "pass"
    assert world.run("operator")["status"] == "fail"
    assert world.run("envoy")["status"] == "na"
    world.bodies[f"{world.apps}/deployments/hubble-relay"] = {
        "spec": {"replicas": 2, "selector": {"matchLabels": {}}}, "status": {"readyReplicas": 1, "updatedReplicas": 2}}
    assert world.run("hubble_relay")["status"] == "warn"


def test_agent_not_ready_names_node(world):
    world.bodies[f"{world.apps}/daemonsets/cilium"] = daemonset(ready=1)
    world.bodies[f"{world.ns}/pods"] = {"items": [agent("n1"), agent("n2", ready="False")]}
    r = world.run("agent")
    assert r["status"] == "fail" and r["nodes"] == [{"name": "n2", "value": "probe failed"}]


def test_agent_rollout_unfinished(world):
    world.bodies[f"{world.apps}/daemonsets/cilium"] = daemonset(updated=1)
    assert world.run("agent")["status"] == "warn"


def test_restarts(world):
    def cs(hours, waiting=None):
        return [{"name": "cilium-agent", "restartCount": 4, "state": {"waiting": {"reason": waiting}} if waiting else {},
                 "lastState": {"terminated": {"finishedAt": ago(hours=hours), "reason": "OOMKilled", "exitCode": 137}}}]
    world.bodies[f"{world.ns}/pods"] = {"items": [agent("n1", containerStatuses=cs(30)), agent("n2", containerStatuses=cs(2))]}
    r = world.run("restarts")
    assert r["status"] == "warn" and [n["name"] for n in r["nodes"]] == ["cilium-n2/cilium-agent"]
    assert "OOMKilled" in r["nodes"][0]["value"]


def test_version_and_config_applied(world):
    world.bodies[f"{world.apps}/deployments/cilium-operator"] = {"spec": {"template": {"spec": {"containers": [
        {"name": "cilium-operator", "image": "reg.local:5000/cilium/operator-generic:v1.16.0"}]}}}}
    r = world.run("version")
    assert r["status"] == "warn" and r["nodes"] == [{"name": "cilium-operator", "value": "v1.16.0"}]
    world.bodies[f"{world.ns}/pods"] = {"items": [agent("n1", start=ago(days=3)), agent("n2", start=ago(hours=1))]}
    world.bodies[f"{world.ns}/configmaps/cilium-config"]["metadata"] = {"managedFields": [
        {"time": ago(days=1), "fieldsV1": {"f:data": {}}}, {"time": ago(minutes=1), "fieldsV1": {"f:metadata": {}}}]}
    world.ctx.cache.clear()
    r = world.run("config_applied")
    assert r["status"] == "warn" and [n["name"] for n in r["nodes"]] == ["n1"]


def test_kube_proxy_mismatch(world):
    assert world.run("kube_proxy")["status"] == "pass"
    world.bodies[f"{world.apps}/daemonsets/kube-proxy"] = daemonset()
    world.ctx.cache.clear()
    assert world.run("kube_proxy")["status"] == "warn"


def _status(k8s="Ok", failures=0, **extra):
    return {"cilium": {"state": "Ok"}, "kubernetes": {"state": k8s, "msg": "x"}, "kvstore": {"state": "Disabled"},
            "controllers": [{"name": "sync-x", "status": {"consecutive-failure-count": failures, "last-failure-msg": "boom"}}], **extra}


def _metric(name, value, **labels):
    return {"name": f"cilium_{name}", "value": value, "labels": labels}


def test_agent_items_share_one_exec(world):
    world.agents = {
        "n1": {"status": _status(), "metrics": [_metric("bpf_map_pressure", 0.2, map_name="lb"),
                                                _metric("drop_count_total", 900, reason="Policy denied"),
                                                _metric("forward_count_total", 1000)]},
        "n2": {"status": _status("Failure", 5), "metrics": [_metric("bpf_map_pressure", 0.95, map_name="policy"),
                                                            _metric("drop_count_total", 30, reason="CT: Map insertion failed"),
                                                            _metric("forward_count_total", 970)]},
    }
    r = world.run("agent_status")
    assert r["status"] == "fail" and [n["name"] for n in r["nodes"]] == ["n2"]
    assert world.run("controllers")["status"] == "warn"
    r = world.run("bpf_maps")
    assert r["status"] == "fail" and "policy 95%" in r["nodes"][0]["value"]
    r = world.run("drops")
    assert r["status"] == "warn" and "3.0%" in r["nodes"][0]["value"] and len(r["nodes"]) == 1
    assert world.run("bgp")["status"] == "na"
    assert world.execs == 2


def test_unreadable_agents_are_not_hidden(world):
    r = world.run("agent_status")
    assert r["status"] == "pending" and "403" in r["evidence"]
    world.ctx.cache.clear()
    world.agents = {"n1": {"status": _status()}}
    r = world.run("agent_status")
    assert r["status"] == "warn" and r["nodes"][0]["name"] == "n2"


def test_connectivity_grouped_by_target(world):
    def health(**bad):
        return {"nodes": [{"name": "default/n1", "host": {"primary-address": {"http": {}, "icmp": {}}}},
                          {"name": "default/n2", "host": {"primary-address": {"http": bad.get("http", {}), "icmp": bad.get("icmp", {})}}}]}
    world.agents = {"n1": {"health": health(icmp={"status": "timeout"})}, "n2": {"health": health()}}
    r = world.run("connectivity")
    assert r["status"] == "warn" and r["nodes"][0]["name"] == "n2"
    world.ctx.cache.clear()
    world.agents["n1"] = {"health": health(http={"status": "refused"})}
    assert world.run("connectivity")["status"] == "fail"


def test_bgp_sessions(world):
    world.bodies[f"{world.ns}/configmaps/cilium-config"]["data"]["enable-bgp-control-plane"] = "true"
    world.agents = {"n1": {"bgp": [{"peer-address": "10.0.0.1", "session-state": "established"}]},
                    "n2": {"bgp": [{"peer-address": "10.0.0.1", "session-state": "active"}]}}
    r = world.run("bgp")
    assert r["status"] == "fail" and r["nodes"] == [{"name": "n2", "value": "10.0.0.1 active"}]


def test_nodes_and_ipam(world):
    world.bodies["/apis/cilium.io/v2/ciliumnodes"] = {"items": [
        named("n1", spec={"ipam": {"podCIDRs": ["10.0.0.0/28", "fd00::/120"]}}),
        named("gone", status={"ipam": {"operator-status": {"error": "no more CIDRs"}}})]}
    r = world.run("nodes")
    assert r["status"] == "fail" and [n["name"] for n in r["nodes"]] == ["n2", "gone"]
    world.bodies["/api/v1/pods"] = {"items": [pod(f"p{i}") for i in range(10)] + [pod("h", hostNetwork=True)]}
    r = world.run("ipam")
    assert r["status"] == "fail" and {n["name"]: n["value"] for n in r["nodes"]}["n1"] == "12/14 (86%)"


def test_node_network(world):
    assert world.run("node_network")["status"] == "pass"
    world.ctx.cache.clear()
    world.bodies["/api/v1/nodes"]["items"][0]["spec"] = {"taints": [{"key": "node.cilium.io/agent-not-ready"}]}
    assert world.run("node_network")["nodes"][0]["name"] == "n1"


def test_endpoints_unmanaged_and_policies(world):
    assert world.run("endpoints")["status"] == "na" and world.run("policies")["status"] == "na"
    world.ctx.cache.clear()
    world.bodies["/api/v1/pods"] = {"items": [pod("a"), pod("b"), pod("old"), pod("h", hostNetwork=True)]}
    world.bodies["/apis/cilium.io/v2/ciliumendpoints"] = {"items": [
        {"metadata": {"namespace": "app", "name": n}, "status": {"state": s}} for n, s in (("a", "ready"), ("b", "not-ready"))]}
    world.bodies["/apis/cilium.io/v2/ciliumnetworkpolicies"] = {"items": [
        {"metadata": {"namespace": "app", "name": "web"}, "status": {"conditions": [
            {"type": "Valid", "status": "False", "message": "bad selector"}]}}]}
    assert [n["name"] for n in world.run("endpoints")["nodes"]] == ["app/b"]
    assert [n["name"] for n in world.run("unmanaged")["nodes"]] == ["app/old"]
    assert world.run("policies")["nodes"] == [{"name": "app/web", "value": "bad selector"}]


@pytest.mark.parametrize("binary", ["cilium-dbg", "cilium"])
def test_agent_script_runs_in_shell(tmp_path, binary):
    exe = tmp_path / binary
    exe.write_text('#!/bin/sh\ncase "$1" in status) echo \'{"cilium": {"state": "Ok"}}\';; metrics) echo null;; *) echo err >&2; exit 1;; esac\n')
    exe.chmod(0o755)
    out = subprocess.run(["sh", "-c", C.AGENT_SCRIPT], capture_output=True, text=True, timeout=10,
                         env={"PATH": f"{tmp_path}:{os.environ['PATH']}"}).stdout
    with pytest.raises(ValueError):
        json.loads(out)  # 통째로 JSON 이면 kubernetes 클라이언트가 dict 문자열로 바꿔 버린다
    assert C.parse_agent_output(out) == {"status": {"cilium": {"state": "Ok"}}, "health": None, "metrics": [], "bgp": None}


def _sh(key, tmp_path, old):
    cmd = SPEC[key]["spec"]["command"].replace(old, str(tmp_path))
    return subprocess.run(["bash", "-c", cmd], capture_output=True, text=True, timeout=10).stdout.strip()


def test_node_commands(tmp_path):
    for name, files, want in (("a", ["10-calico.conflist"], "0"), ("b", ["05-cilium.conflist", "10-x.conf"], "0"),
                              ("c", ["00-multus.conf", "05-cilium.conflist", "README"], "1"), ("d", [], "0")):
        d = tmp_path / name
        d.mkdir()
        for f in files:
            (d / f).touch()
        assert _sh("cilium.cni_conf", d, "/etc/cni/net.d") == want, name
    conf = tmp_path / "conf"
    for iface, v in (("all", "0"), ("lxc1", "1"), ("lxc2", "0"), ("eth0", "1")):
        (conf / iface).mkdir(parents=True)
        (conf / iface / "rp_filter").write_text(v + "\n")
    assert _sh("cilium.rp_filter", conf, "/proc/sys/net/ipv4/conf") == "1"
    (conf / "all" / "rp_filter").write_text("2\n")
    assert _sh("cilium.rp_filter", conf, "/proc/sys/net/ipv4/conf") == "0"  # 느슨 모드(2)는 끊기지 않는다
