"""드롭 추적 — 출력 해석·판정(첫 일치)·설정 검증·추적 파드·실행 API."""
import json
import re
import uuid
from datetime import datetime, timedelta
from types import SimpleNamespace as NS

import pytest
from kubernetes import client as k8s

from app.services import tcpdump_multi as TM
from app.services import tcpdump_probe as TP
from app.services.drop_trace import kernel as K
from app.services.drop_trace import parse as P
from app.services.drop_trace import runner as R
from app.services.drop_trace import settings as S

SPORTS = [40102, 40104]
CLIENT, VIP = "10.0.0.10", "10.30.0.80"


def _pwru(func, sport=40102, skb="0xffff9a0c4b1e6b00", src=CLIENT, dst=f"{VIP}:443"):
    """pwru output.go 의 Print 형식 그대로."""
    return (f"{skb:<18} {3:<3} {'<empty>:0':<16} {4026531840:<10} {0:<8} {'ens192:2':^16} 0x0800 {1500:<5} {60:<5}"
            f" {src}:{sport}->{dst}(tcp) {func}")


RPF = [_pwru(f) for f in ("ip_rcv", "ip_rcv_finish_core.constprop.0", "ip_route_input_noref", "fib_validate_source",
                          "kfree_skb_reason(SKB_DROP_REASON_IP_RPFILTER)", "skb_release_head_state", "kfree_skbmem")]


def _node(name="node-b", syn=SPORTS, sender=False, **kw):
    n = P.NodeTrace(name, "10.0.1.1", sender=sender, syn={p: 100.0 + i for i, p in enumerate(syn)}, cilium=[], drops=[], counters={})
    for k, v in kw.items():
        setattr(n, k, v)
    return n


def _calls(*outcomes):
    return [{"sport": p, "outcome": o, "message": "", "ts": 1.0} for p, o in zip(SPORTS, outcomes or ("no_response",) * 2)]


def _verdict(*nodes, calls=None, watched=None, total=None, xdp=False, kernel_on=True):
    total = total if total is not None else sum(1 for n in nodes if not n.sender)
    return P.verdict(list(nodes), calls or _calls(), watched=total if watched is None else watched, total_nodes=total,
                     xdp=xdp, kernel_on=kernel_on)


# ── 해석 ─────────────────────────────────────────────────────────────────────

def test_pwru_stops_at_the_function_that_dropped():
    n = _node()
    other = _pwru("kfree_skb_reason(SKB_DROP_REASON_NO_SOCKET)", sport=51111, skb="0xffff000000000001")
    consumed = [_pwru("tcp_v4_rcv", 40104, "0xffff000000000002"),
                _pwru("kfree_skb_reason(SKB_CONSUMED)", 40104, "0xffff000000000002")]
    P.read_pwru(n, ["Listening for events..", *RPF, other, *consumed], set(SPORTS))
    assert n.drops == [P.KernelDrop(40102, "fib_validate_source", "IP_RPFILTER")]
    assert n.last_func == "fib_validate_source"
    assert "51111" not in n.raw["pwru"]


@pytest.mark.parametrize("func", ["kfree_skb", "kfree_skb_reason (134)"])
def test_pwru_without_reason_names_uses_last_function(func):
    """커널 5.17 미만이거나 BTF 에 이유 이름이 없으면 마지막 함수로 판정한다."""
    n = _node()
    P.read_pwru(n, [_pwru("fib_validate_source"), _pwru(func)], set(SPORTS))
    assert n.drops[0].reason == ""
    assert _verdict(n)["layer"] == "rp_filter"


def test_cilium_drop_matches_our_ports_only():
    line = ("xx drop (Policy denied) flow 0x0 to endpoint 1234, ifindex 5, file bpf_lxc.c:2053, , identity world->12345: "
            "10.0.0.10:{} -> 10.244.1.7:8443 tcp SYN")
    drops, lines = P.read_cilium("\n".join(["Listening for events on 4 CPUs", line.format(40104), line.format(1)]), set(SPORTS))
    assert drops == [(40104, "Policy denied")] and len(lines) == 1


def test_tcpdump_arrival_and_receiving_iface():
    text = "\n".join([
        f"100.1 ens1 In IP {CLIENT}.40102 > {VIP}.443: Flags [S], seq 1, length 0",
        f"100.1 bond0 In IP {CLIENT}.40102 > {VIP}.443: Flags [S], seq 1, length 0",
        f"100.1 lxc1 Out IP {CLIENT}.40102 > 10.244.1.7.8443: Flags [S], seq 1, length 0",
        f"100.2 bond0 Out IP {VIP}.443 > {CLIENT}.40102: Flags [S.], seq 1, ack 2, length 0",
        f"100.3 bond0 In IP {CLIENT}.51111 > {VIP}.443: Flags [S], seq 1, length 0"])
    n = P.NodeTrace("node-b", "h")
    P.read_tcpdump(n, TM.parse_packets(text), set(SPORTS), "any")
    assert (set(n.syn), n.synack, n.iface) == ({40102}, {40102}, "bond0")


def test_cells_pending_na_and_tone():
    n = P.NodeTrace("node-b", "h")
    assert set(P.cells(n, 2, set()).values()) == {None}  # 수집 전
    n = _node(rp_filter=(1, 0), counters={"TcpExtIPReversePathFilter": 3}, ct=0,
              drops=[P.KernelDrop(40102, "fib_validate_source", "IP_RPFILTER")], last_func="fib_validate_source")
    got = {k: (v["text"], v["tone"]) for k, v in P.cells(n, 2, set(SPORTS)).items()}
    assert got == {"syn": ("2/2", ""), "synack": ("0/2", "bad"), "cilium": ("없음", "muted"),
                   "func": ("fib_validate_source", "bad"), "reason": ("IP_RPFILTER 1", "bad"), "counter": ("+3", "bad"),
                   "rp_filter": ("1 / 0", "warn"), "ct": ("없음", "muted")}
    n.errors["pwru"] = "막힘"
    assert P.cells(n, 2, set())["func"] == {"text": "—", "tone": "warn"}


# ── 판정 ─────────────────────────────────────────────────────────────────────

SENDER = _node("client", sender=True)
FAR = _node("node-a", syn=[])
RP = [P.KernelDrop(40102, "fib_validate_source", "IP_RPFILTER")]


@pytest.mark.parametrize("nodes,kw,level,layer,node", [
    ([_node()], {"calls": _calls("ok", "ok")}, "ok", "none", ""),
    ([_node()], {"calls": _calls("ok", "rst")}, "warn", "rst", ""),
    ([_node("client", syn=[], sender=True), FAR], {}, "error", "sender", "client"),
    ([SENDER, FAR], {}, "error", "upstream", ""),
    ([SENDER, FAR], {"watched": 1, "total": 9}, "warn", "unknown", ""),
    ([SENDER, _node("node-a", syn=[], errors={"tcpdump": "x"})], {}, "warn", "unknown", ""),
    ([SENDER, _node(cilium=[(40102, "Policy denied")], drops=RP)], {}, "error", "cilium", "node-b"),
    ([SENDER, _node("lb"), _node(drops=RP)], {}, "error", "rp_filter", "node-b"),
    ([SENDER, _node(counters={"TcpExtIPReversePathFilter": 2}, errors={"pwru": "x"})], {}, "error", "rp_filter", "node-b"),
    ([SENDER, _node(counters={"TcpExtIPReversePathFilter": 1})], {}, "warn", "unknown", "node-b"),  # 다른 연결의 드롭일 수 있다
    ([_node("client", sender=True, counters={"TcpExtIPReversePathFilter": 9}), FAR], {}, "error", "upstream", ""),
    ([SENDER, _node(drops=[P.KernelDrop(40102, "nf_hook_slow", "NETFILTER_DROP")])], {}, "error", "kernel", "node-b"),
    ([SENDER, _node(drops=[P.KernelDrop(40102, "tcf_classify", "TC_INGRESS")])], {}, "error", "cilium", "node-b"),
    ([SENDER, _node(drops=[P.KernelDrop(51111, "x", "NETFILTER_DROP")])], {}, "warn", "unknown", "node-b"),
    ([SENDER, _node(synack=set(SPORTS))], {}, "error", "return", "node-b"),
    ([_node("client", sender=True, synack=set(SPORTS)), _node(synack=set(SPORTS))], {}, "error", "sender", "client"),
    ([SENDER, _node()], {"kernel_on": False}, "warn", "unknown", "node-b"),
])
def test_verdict_first_match(nodes, kw, level, layer, node):
    v = _verdict(*nodes, **kw)
    assert (v["level"], v["layer"], v["node"]) == (level, layer, node)


def test_verdict_wording():
    assert _verdict(SENDER, _node(drops=RP))["text"] == "node-b 커널 rp_filter 가 버림"
    assert "XDP" in _verdict(SENDER, FAR, xdp=True)["text"]
    v = _verdict(SENDER, _node(drops=RP), calls=_calls("no_response", "ok"))
    assert (v["dropped"], v["total"]) == (1, 2)


# ── 설정·명령 ─────────────────────────────────────────────────────────────────

def test_defaults_are_valid_and_render():
    S.validate(S.DEFAULTS)
    assert S.render(S.DEFAULTS["tcpdump_cmd"], client_ip=CLIENT, ports=[443, 8443]) == (
        f"tcpdump -i any -n -tt -l 'host {CLIENT} and tcp port (443 or 8443)'")
    assert S.render_pwru(S.DEFAULTS["pwru_cmd"], client_ip=CLIENT, ports=[443]) == [
        "pwru", "--output-limit-lines", "5000", "--output-tuple", "--output-meta", f"host {CLIENT} and tcp port 443"]


@pytest.mark.parametrize("key,cmd", [
    ("tcpdump_cmd", "bash -c 'host {client_ip}'"),
    ("tcpdump_cmd", "tcpdump -i any -w /etc/x 'host {client_ip}'"),
    ("tcpdump_cmd", "tcpdump -nz /tmp/x 'host {client_ip}'"),
    ("tcpdump_cmd", "tcpdump 'host {client_ip}'; id"),
    ("tcpdump_cmd", "tcpdump -i any 'tcp port {port}'"),
    ("tcpdump_cmd", "tcpdump -i any 'host {client_ip}"),
    ("tcpdump_cmd", "tcpdump -i any 'host {client_ip} and port {sport}'"),
    ("pwru_cmd", "pwru --output-file /etc/x 'host {client_ip}'"),
    ("pwru_cmd", "pwru --output-tuple"),
    ("pwru_cmd", "/bin/sh 'host {client_ip}'"),
    ("cilium_cmd", "cilium-dbg config PolicyEnforcement=never"),
    ("cilium_cmd", "cilium-dbg monitor --type drop && id"),
    ("nstat_cmd", "nstat -d 1"),
    ("nstat_cmd", "nstat"),
])
def test_settings_reject_commands_beyond_reading(key, cmd):
    with pytest.raises(TM.TcpdumpMultiError):
        S.validate({**S.DEFAULTS, key: cmd})


def test_fire_reuses_failed_ports():
    test = TM.TestSpec(method="nc", sender="client", target=f"{VIP} 443", count=6, sport=40101)
    cmd = TM.build_test_command(R.fire_test(test, SPORTS), SPORTS)
    assert cmd.startswith("for p in 40102 40104; do")
    assert "seq 40101 40106" in TM.build_test_command(test)


def test_pick_keeps_captured_nodes_first_and_maps_names():
    nodes = [TP.Node("node-a", "10.0.1.1"), TP.Node("node-b", "10.0.1.2"), TP.Node("node-c", "10.0.1.3")]
    got = R.pick([("lb", "10.0.9.1", "eth1"), ("b", "10.0.1.2", "any")], nodes, TP.Node("client", CLIENT), TP.Target(host=VIP, port=443), 3)
    assert [(n.name, n.k8s, n.sender) for n in got] == [
        ("client", False, True), ("lb", False, False), ("node-b", True, False), ("node-a", True, False)]


# ── 추적 파드 ─────────────────────────────────────────────────────────────────

class FakeCore:
    """만들어진 파드를 기억하는 CoreV1Api."""
    pods: dict = {}
    log = "Listening for events..\n" + "\n".join(RPF)
    create_error = None
    waiting = None

    def __init__(self, *_a):
        pass

    def create_namespaced_pod(self, ns, body, **_k):
        if self.create_error:
            raise self.create_error
        FakeCore.pods[body["metadata"]["name"]] = body

    def read_namespaced_pod(self, name, ns, **_k):
        waiting = NS(reason=self.waiting, message="pull access denied") if self.waiting else None
        return NS(status=NS(phase="Pending" if waiting else "Running", reason=None,
                            container_statuses=[NS(state=NS(waiting=waiting))]))

    def read_namespaced_pod_log(self, name, ns, **_k):
        return self.log

    def delete_namespaced_pod(self, name, ns, **_k):
        FakeCore.pods.pop(name, None)

    def delete_collection_namespaced_pod(self, ns, label_selector, **_k):
        run = label_selector.split("=")[1]
        for k in [k for k, v in FakeCore.pods.items() if v["metadata"]["labels"][K.RUN_LABEL] == run]:
            del FakeCore.pods[k]


@pytest.fixture
def core(monkeypatch):
    FakeCore.pods = {}
    monkeypatch.setattr(k8s, "CoreV1Api", FakeCore)
    return FakeCore


def _pod():
    return K.PwruPod(None, K.pod_manifest("p1", "run1", "node-b", "kube-system", "img", ["pwru"], 60))


def test_pod_is_pinned_and_self_terminating(core):
    pod = _pod()
    assert pod.start(5, lambda: None) is None
    spec = core.pods["p1"]["spec"]
    assert (spec["nodeName"], spec["activeDeadlineSeconds"], spec["hostPID"]) == ("node-b", 60, True)
    assert spec["containers"][0]["securityContext"] == {"privileged": True}
    assert pod.delete() and core.pods == {}


def test_pod_failure_reasons(core, monkeypatch):
    monkeypatch.setattr(core, "create_error", k8s.ApiException(status=403, reason="violates PodSecurity"))
    pod = _pod()
    assert "403" in pod.start(5, lambda: None) and not pod.created
    monkeypatch.setattr(core, "create_error", TimeoutError("read timed out"))
    pod = _pod()
    assert "timed out" in pod.start(5, lambda: None) and pod.created  # 떴을 수도 있으니 지운다
    monkeypatch.setattr(core, "create_error", None)
    monkeypatch.setattr(core, "waiting", "ImagePullBackOff")
    assert "ImagePullBackOff" in _pod().start(5, lambda: None)


# ── 실행 API ──────────────────────────────────────────────────────────────────

CFG_CMDS = re.compile(r"nstat|rp_filter|kill")


@pytest.fixture
def api(monkeypatch, core):
    """노드·K8S 를 흉내 내고 실제 라우터를 부른다. ``world`` 로 상황을 바꾼다."""
    from fastapi.testclient import TestClient

    from app.auth.security import create_access_token
    from app.database import Base, SessionLocal, engine
    from app.main import app
    from app.models.app_setting import AppSetting
    from app.models.cluster import Cluster
    from app.models.user import User
    from app.routers import drop_trace as RT

    world = NS(nstat=[0, 6], outcome="timed out", opened=[], closed=[], core=core)
    world.fire = lambda: None

    def _open(self, tgt, opts, bpf, timeout):
        world.opened.append((self.point.name, "pwru" if "pwru" in self.custom else "tcpdump"))
        self.command, self.client = self.custom, NS(close=lambda: world.closed.append(self.point.name))
        if self.point.name in ("client", "node-b"):
            self._flush([f"100.1 ens192 In IP {CLIENT}.40102 > {VIP}.443: Flags [S], seq 1, length 0"])
        self.ready.set()

    def _ssh(tgt, cmd, *a, **k):
        if "ip -4 route get" in cmd:
            return NS(stdout=f"{VIP}\n{VIP} via 10.0.0.1 dev eth0 src {CLIENT} uid 0\n", stderr="", status="ok", error=None)
        world.fire()
        return NS(stdout=f"100.0 40102 1 {world.outcome}\n", stderr="", status="ok", error=None)

    def _short(client, host, cmd, timeout=10):
        assert CFG_CMDS.search(cmd)
        if cmd.startswith("nstat"):
            v = world.nstat[host in seen]
            seen.symmetric_difference_update({host})  # 앞 → 뒤 → 다음 실행의 앞
            return 0, f"#kernel\nTcpExtIPReversePathFilter   {v}   0.0\n", ""
        return 0, "/proc/sys/net/ipv4/conf/all/rp_filter:1\n/proc/sys/net/ipv4/conf/ens192/rp_filter:1\n", ""

    seen: set = set()
    monkeypatch.setattr(TM.Capture, "open", _open)
    monkeypatch.setattr(TM, "_exec_short", _short)
    monkeypatch.setattr(R, "_exec_ssh", _ssh)
    monkeypatch.setattr(R, "WARMUP_SEC", 0)
    monkeypatch.setattr(R, "SETTLE_SEC", 0)
    monkeypatch.setattr(R, "Cilium", lambda *a: NS(daemonset=lambda: None, config=lambda: {}))
    monkeypatch.setattr(RT, "get_api_client", lambda c: None)
    monkeypatch.setattr(TP, "load_nodes", lambda a: [TP.Node("node-a", "10.0.1.1"), TP.Node("node-b", "10.0.1.2")])
    monkeypatch.setattr(TP, "resolve_target", lambda a, h, p, n: TP.Target(host=h, port=p))

    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    tag = uuid.uuid4().hex[:8]
    cluster = Cluster(name=f"drop-{tag}", api_endpoint="https://x")
    users = {r: User(username=f"drop-{r}-{tag}", hashed_password="x", role=r) for r in ("admin", "operator", "viewer")}
    db.add_all([cluster, *users.values()])
    db.commit()
    client = TestClient(app)
    world.db, world.cid = db, str(cluster.id)

    def call(method, path, role="operator", **kw):
        token = create_access_token(users[role].username, role=role)
        return client.request(method, f"/api/v1/tcpdump/trace{path}", headers={"Authorization": f"Bearer {token}"}, **kw)

    def run(**over):
        body = {"cluster_id": world.cid, "test": {"method": "nc", "sender": "client", "target": f"{VIP} 443", "count": 6,
                                                  "gap": 1, "sport": 40101},
                "sender_host": CLIENT, "sports": [40102], "nodes": [{"name": "node-b", "host": "10.0.1.2"}],
                "password": "s3cret-pw", **over}
        res = call("POST", "/stream", json=body)
        if res.status_code != 200:
            return res
        return [json.loads(ln[6:]) for ln in res.text.splitlines() if ln.startswith("data: ")]

    world.call, world.run = call, run
    yield world
    db.rollback()
    db.query(AppSetting).filter(AppSetting.key == S.SETTINGS_KEY).delete()
    db.delete(db.get(Cluster, cluster.id))
    for u in users.values():
        db.delete(u)
    db.commit()
    db.close()


def test_run_finds_rp_filter_and_leaves_nothing(api):
    events = api.run()
    done = events[-1]
    assert done["type"] == "result", done
    got = done["result"]
    assert got["verdict"]["text"] == "node-b 커널 rp_filter 가 버림"
    assert (got["target"], got["client_ip"], got["status"]) == (f"{VIP}:443", CLIENT, "done")
    rows = {n["name"]: n for n in got["result"]["nodes"]}
    assert set(rows) == {"node-a", "node-b"}  # 보내는 쪽은 K8S 노드가 아니면 행이 없다
    assert rows["node-b"]["cells"]["reason"]["text"] == "IP_RPFILTER 1"
    assert rows["node-b"]["cells"]["counter"]["text"] == "+6"
    assert None not in rows["node-a"]["cells"].values() and not rows["node-a"]["arrived"]
    assert api.core.pods == {} and sorted(api.closed) == ["client", "node-a", "node-b"]
    assert [e["name"] for e in events if e["type"] == "step" and e["status"] == "done"] == [
        "arrive", "cilium", "kernel", "counter", "verdict"]
    # 자격증명은 어디에도 남지 않는다
    listed = api.call("GET", f"/runs?cluster_id={api.cid}", role="viewer").json()
    detail = api.call("GET", f"/runs/{listed[0]['id']}", role="viewer")
    assert detail.json()["result"] == got["result"] and "s3cret-pw" not in detail.text


def test_pod_refused_falls_back_to_ssh_only_in_auto(api, monkeypatch):
    monkeypatch.setattr(api.core, "create_error", k8s.ApiException(status=403, reason="PodSecurity"))
    api.run()
    assert ("node-b", "pwru") in api.opened
    api.opened.clear()
    cfg = {**S.DEFAULTS, "kernel_source": "pod"}
    assert api.call("PUT", f"/settings?cluster_id={api.cid}", role="operator", json=cfg).status_code == 403
    assert api.call("PUT", f"/settings?cluster_id={api.cid}", role="admin", json=cfg).status_code == 200
    got = api.run()[-1]["result"]
    assert ("node-b", "pwru") not in api.opened
    node_b = next(n for n in got["result"]["nodes"] if n["name"] == "node-b")
    assert "403" in node_b["errors"]["pwru"] and got["verdict"]["layer"] == "rp_filter"  # 카운터로 판정


def test_success_on_retry_skips_kernel(api):
    api.outcome = "succeeded!"
    api_out = api.run()[-1]["result"]
    assert api_out["verdict"]["short"] in ("재현 안 됨", "호출 오류")
    assert not any(kind == "pwru" for _, kind in api.opened)


def test_cancel_stops_and_removes_pods(api):
    """2차 호출 중에 중지해도 파드·캡처가 남지 않는다."""
    from app.models.drop_trace import DropTraceRun

    def cancel():
        if api.core.pods:
            run = api.db.query(DropTraceRun).filter_by(cluster_id=api.cid).one()
            assert api.call("POST", f"/runs/{run.id}/cancel").status_code == 200
            import time
            time.sleep(1.6)  # RunWatch 는 1초마다 읽는다
    api.fire = cancel
    got = api.run()[-1]
    assert got["type"] == "result" and got["result"]["status"] == "cancelled" and got["result"]["verdict"] is None
    assert api.core.pods == {} and len(api.closed) == 3


def test_one_run_per_cluster_and_input_checks(api):
    from app.models.drop_trace import DropTraceRun

    assert api.run(password=None).status_code == 422
    assert api.run(sports=[]).status_code == 422
    assert api.run(test={"method": "custom", "sender": "client", "target": "curl http://x/", "sport": 40000}).status_code == 422
    row = DropTraceRun(cluster_id=api.cid, heartbeat_at=datetime.utcnow())
    api.db.add(row)
    api.db.commit()
    assert api.run().status_code == 409
    row.heartbeat_at = datetime.utcnow() - timedelta(minutes=10)
    api.db.commit()
    assert api.run()[-1]["type"] == "result"  # 죽은 실행은 닫고 새로 시작한다


def test_viewer_mask_hides_addresses(api):
    from app.models.app_setting import AppSetting
    from app.services.cluster_network_mask import CLUSTER_VIEWER_MASK_KEY

    api.run()
    api.db.merge(AppSetting(key=CLUSTER_VIEWER_MASK_KEY, value={"enabled": True}))
    api.db.commit()
    try:
        row = api.call("GET", f"/runs?cluster_id={api.cid}", role="viewer").json()[0]
        text = api.call("GET", f"/runs/{row['id']}", role="viewer").text
        assert row["target"] == "" and VIP not in text and CLIENT not in text and "10.0.1." not in text
        assert VIP in api.call("GET", f"/runs/{row['id']}").text
    finally:
        api.db.query(AppSetting).filter(AppSetting.key == CLUSTER_VIEWER_MASK_KEY).delete()
        api.db.commit()


def test_cleanup_removes_pods_of_dead_runs(api, monkeypatch):
    from app.models.drop_trace import DropTraceRun

    monkeypatch.setattr(K, "get_api_client", lambda c: None)
    dead = DropTraceRun(cluster_id=api.cid, pod_namespace="kube-system", heartbeat_at=datetime.utcnow() - timedelta(minutes=10))
    live = DropTraceRun(cluster_id=api.cid, pod_namespace="kube-system", heartbeat_at=datetime.utcnow())
    api.db.add_all([dead, live])
    api.db.commit()
    for row in (dead, live):
        api.core.pods[str(row.id)] = K.pod_manifest("p", str(row.id), "n", "kube-system", "i", [], 60)
    assert K.cleanup(api.db)["cleaned"] == 1
    assert list(api.core.pods) == [str(live.id)] and dead.status == "failed"
