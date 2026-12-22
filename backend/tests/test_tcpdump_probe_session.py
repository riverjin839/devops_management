"""TCPDUMP 대상 추천(probe)·캡처 세션(WebSocket) — SSH 는 가짜 캡처로 대신한다."""
import json
import threading
import time
from types import SimpleNamespace as NS

import pytest
from starlette.websockets import WebSocketDisconnect

from app.services import tcpdump_multi as TM
from app.services import tcpdump_probe as TP
from app.services import tcpdump_session as TS

NODES = [TP.Node("client", "10.0.1.5"), TP.Node("lb", "10.0.1.10"), TP.Node("node-a", "10.0.2.11"),
         TP.Node("node-b", "10.0.2.12"), TP.Node("idle", "10.0.2.13"), TP.Node("down", "10.0.2.14", ready=False)]
EPS = [TP.Endpoint("shop", "api-a", "10.244.1.7", "node-a", 8443),
       TP.Endpoint("shop", "api-b", "10.244.2.8", "node-b", 8443)]


def _target():
    return TP.Target(host="10.0.9.9", port=443, service="shop/api", endpoints=EPS,
                     ips={"10.0.9.9", "10.244.1.7", "10.244.2.8"})


def _test(method="nc", target="10.0.9.9 443"):
    return TM.TestSpec(method=method, sender="client", target=target, count=2, gap=0.5, sport=40000)


@pytest.mark.parametrize("command,expected", [
    ("curl --local-port {sport} https://api.shop.svc/healthz", ("api.shop.svc", 443)),
    ("curl http://10.0.9.9:8080/", ("10.0.9.9", 8080)),
    ("nc -vz -w5 10.0.9.9 443", ("10.0.9.9", 443)),
    ("grpcurl -plaintext 10.0.9.9:9090 list", ("10.0.9.9", 9090)),
    ("ping -c1 10.0.9.9", ("", None)),
])
def test_guess_target_from_custom_command(command, expected):
    assert TP.guess_target(_test("custom", command)) == expected


def test_probe_filter_is_narrow_and_needs_something_to_match():
    f = TP.build_probe_filter(_test(), TM.Options(), _target())
    assert f.startswith("tcp and tcp[tcpflags] & (tcp-syn|tcp-rst) != 0 and (portrange 40000-40001 or ")
    assert "port 443 or port 8443" in f and "host 10.244.1.7" in f
    with pytest.raises(TM.TcpdumpMultiError, match="sport"):
        TP.build_probe_filter(_test("custom", "ping -c1 10.0.9.9"), TM.Options(), TP.Target())


def test_pick_nodes_keeps_relevant_nodes_when_capped():
    assert [n.name for n in TP.pick_nodes(NODES, "10.0.1.5", _target(), 3)] == ["client", "node-a", "node-b"]
    assert "down" not in [n.name for n in TP.pick_nodes(NODES, "10.0.1.5", _target(), 50)]


def _svc(**spec):
    base = dict(cluster_ip="10.96.0.10", cluster_i_ps=["10.96.0.10"], external_i_ps=None, load_balancer_ip=None,
                ports=[NS(name="https", port=443, node_port=30443)])
    return NS(metadata=NS(name="api", namespace="shop"), spec=NS(**{**base, **spec}),
              status=NS(load_balancer=NS(ingress=[NS(ip="10.0.9.9", hostname=None)])))


@pytest.mark.parametrize("host,port,hit", [
    ("10.0.9.9", 443, True), ("10.96.0.10", 443, True), ("api.shop.svc.cluster.local", 443, True),
    ("10.0.1.10", 30443, True), ("10.0.1.10", 443, False), ("10.0.9.9", 80, False),
])
def test_resolve_target_finds_service_backends(monkeypatch, host, port, hit):
    from kubernetes import client as k8s

    slices = [NS(ports=[NS(name="https", port=8443)], endpoints=[
        NS(conditions=NS(ready=True), addresses=["10.244.1.7"], node_name="node-a", target_ref=NS(name="api-a")),
        NS(conditions=NS(ready=False), addresses=["10.244.3.9"], node_name="node-b", target_ref=NS(name="api-x"))])]
    monkeypatch.setattr(k8s, "CoreV1Api", lambda _: NS(
        list_service_for_all_namespaces=lambda **_: NS(items=[_svc()])))
    monkeypatch.setattr(k8s, "DiscoveryV1Api", lambda _: NS(
        list_namespaced_endpoint_slice=lambda *a, **_: NS(items=slices)))
    t = TP.resolve_target(None, host, port, NODES)
    assert t.service == ("shop/api" if hit else "")
    assert [e.pod for e in t.endpoints] == (["api-a"] if hit else [])


# ── 가짜 캡처 — SSH 없이 노드별 정해진 줄을 흘린다 ────────────────────────────

SYN = "1700000000.30 eth0 In IP 10.0.1.5.40000 > {dst}: Flags [S], seq 1, length 0"
LINES = {
    "10.0.1.5": [SYN.format(dst="10.0.9.9.443")],
    "10.0.1.10": ["1700000000.31 eth0 In IP 10.0.1.5.40000 > 10.0.9.9.443: Flags [S], seq 1, length 0"],
    # SNAT 로 출발 포트가 바뀐 백엔드 노드
    "10.0.2.11": ["1700000000.32 eth0 In IP 10.0.1.10.51000 > 10.244.1.7.8443: Flags [S], seq 1, length 0"],
    "10.0.2.13": ["1700000000.32 eth0 In IP 10.9.9.9.51000 > 10.9.9.8.443: Flags [S], seq 1, length 0"],
}
OUTPUT = "1700000000.300 40000 0 succeeded\n1700000000.900 40001 0 succeeded\n"


@pytest.fixture
def fake_ssh(monkeypatch):
    opened, stopped = [], []

    def _open(self, tgt, opts, bpf, connect_timeout):
        opened.append(tgt.host)
        self.command, self.pid, self.client = "tcpdump", 1, NS(close=lambda: None)
        if tgt.host == "10.0.2.12":
            self.error = "sudo: a password is required"
            self.ended.set()
        else:
            self._flush(LINES.get(tgt.host, []))
        self.ready.set()

    def _stop(self):
        if not self.ended.is_set():
            stopped.append(self.point.host)
            self.ended.set()
            if self.on_end:
                self.on_end(self)

    monkeypatch.setattr(TM.Capture, "open", _open)
    monkeypatch.setattr(TM.Capture, "stop", _stop)
    monkeypatch.setattr(TM, "STOP_GRACE_SEC", 0)
    for mod in (TP, TS):
        monkeypatch.setattr(mod, "_exec_ssh", lambda *a, **k: NS(stdout=OUTPUT, stderr="", status="ok", error=None))
    return NS(opened=opened, stopped=stopped)


def test_probe_recommends_sender_seen_nodes_and_reached_pod(fake_ssh):
    steps = []
    out = TP.run_probe(TP.pick_nodes(NODES, "10.0.1.5", _target(), 50), NODES, _target(), NODES[0], _test(),
                       TM.Options(), lambda h: NS(host=h), lambda *a: steps.append(a))
    by = {c["name"]: c for c in out["candidates"]}
    assert [c["name"] for c in out["candidates"] if c["recommended"]] == ["client", "lb", "node-a", "api-a"]
    assert by["client"]["role"] == "src" and "테스트 실행 노드" in by["client"]["reason"]
    assert "출발 포트 일치" in by["lb"]["reason"]
    assert by["node-a"]["port"] == 8443 and by["node-a"]["backend"] and "목적지·시각 일치" in by["node-a"]["reason"]
    assert by["node-b"]["error"] and not by["node-b"]["recommended"]
    assert not by["idle"]["recommended"] and not by["api-b"]["recommended"]  # 무관한 443 트래픽은 세지 않는다
    assert sorted(fake_ssh.stopped) == ["10.0.1.10", "10.0.1.5", "10.0.2.11", "10.0.2.13"]  # 탐색 캡처는 남지 않는다
    assert steps[-1][2] == "done"


def test_probe_recommends_sender_even_without_packets(fake_ssh, monkeypatch):
    monkeypatch.setitem(LINES, "10.0.1.5", [])
    out = TP.run_probe(NODES[:2], NODES, _target(), NODES[0], _test(), TM.Options(), lambda h: NS(host=h), lambda *a: None)
    sender = out["candidates"][0]
    assert sender["name"] == "client" and sender["recommended"] and "안 보임" in sender["reason"]


# ── WebSocket 세션 ───────────────────────────────────────────────────────────

REQUEST = {
    "points": [{"role": "src", "name": "client", "host": "10.0.1.5", "ip": "10.0.1.5"},
               {"role": "hop", "name": "lb", "host": "10.0.1.10", "ip": "10.0.9.9", "port": 443}],
    "test": {"method": "nc", "sender": "client", "target": "10.0.9.9 443", "count": 2, "gap": 1, "sport": 40000},
    "password": "secret",
}


@pytest.fixture
def ws_as():
    import uuid

    from fastapi.testclient import TestClient

    from app.auth.security import create_access_token
    from app.database import SessionLocal
    from app.main import app
    from app.models.user import User

    db = SessionLocal()
    users = []

    def connect(role="operator"):
        u = User(username=f"tcpdump-ws-{role}-{uuid.uuid4().hex[:8]}", hashed_password="x", role=role)
        db.add(u)
        db.commit()
        users.append(u)
        token = create_access_token(u.username, role=role)
        return TestClient(app).websocket_connect(f"/api/v1/tcpdump/session?token={token}")
    yield connect
    for u in users:
        db.delete(u)
    db.commit()
    db.close()


def _until(ws, kind):
    seen = []
    while True:
        seen.append(json.loads(ws.receive_text()))
        if seen[-1]["type"] == kind:
            return seen


def test_ws_streams_then_stops_individually_and_all(ws_as, fake_ssh):
    with ws_as() as ws:
        ws.send_json({"type": "init", "request": REQUEST})
        events = _until(ws, "result")
        assert {e["point"] for e in events if e["type"] == "lines"} == {"client", "lb"}
        assert [c["outcome"] for c in events[-1]["result"]["calls"]] == ["ok", "ok"]
        assert fake_ssh.stopped == []  # 판정이 끝나도 캡처는 계속된다
        ws.send_json({"type": "stop", "points": ["lb"]})
        assert _until(ws, "state")[-1]["point"] == "lb"
        assert fake_ssh.stopped == ["10.0.1.10"]
        ws.send_json({"type": "stop"})
        assert _until(ws, "state")[-1]["point"] == "client"


def test_ws_disconnect_stops_captures(ws_as, fake_ssh):
    with ws_as() as ws:
        ws.send_json({"type": "init", "request": REQUEST})
        _until(ws, "result")
    assert sorted(fake_ssh.stopped) == ["10.0.1.10", "10.0.1.5"]


def test_ws_exec_goes_only_to_picked_windows(ws_as, fake_ssh, monkeypatch):
    ran = []
    monkeypatch.setattr(TS.CaptureSession, "_exec_one", lambda self, c, cmd: (
        ran.append((c.point.name, cmd)), self.emit({"type": "exec_end", "point": c.point.name})))
    with ws_as() as ws:
        ws.send_json({"type": "init", "request": REQUEST})
        _until(ws, "result")
        ws.send_json({"type": "exec", "points": ["lb", "nope"], "command": "ss -s"})
        _until(ws, "exec_end")
    assert ran == [("lb", "ss -s")]


def test_exec_keeps_output_when_server_closes_first():
    """서버가 먼저 닫은 채널은 정상 종료다 — 남은 출력과 종료 코드를 버리지 않는다."""
    class Closed:
        closed, exit_status = True, 0
        data = [b"eth0 UP\n", b""]

        def recv(self, _n):
            return self.data.pop(0)

    events: list[dict] = []
    s = TS.CaptureSession.__new__(TS.CaptureSession)
    s.opts, s.emit = TM.Options(), events.append
    assert s._pump("lb", Closed()) == (0, None)
    assert events[0]["lines"] == ["eth0 UP"]


def test_ws_rejects_viewer_and_bad_input(ws_as, fake_ssh):
    with ws_as("viewer") as ws, pytest.raises(WebSocketDisconnect) as e:
        ws.receive_text()
    assert e.value.code == 4402
    for request in ({**REQUEST, "password": None}, {**REQUEST, "points": []},
                    {**REQUEST, "points": [{**REQUEST["points"][0], "iface": "eth0;id"}]}):
        with ws_as() as ws:
            ws.send_json({"type": "init", "request": request})
            assert json.loads(ws.receive_text())["type"] == "error"
            with pytest.raises(WebSocketDisconnect):
                ws.receive_text()
    assert fake_ssh.opened == []


def test_stop_all_while_connecting_leaves_nothing_running(fake_ssh, monkeypatch):
    gate = threading.Event()
    real_open = TM.Capture.open

    def slow_open(self, *a):
        gate.wait(5)
        real_open(self, *a)
    monkeypatch.setattr(TM.Capture, "open", slow_open)
    points = [TM.Point(role="src", name="client", host="10.0.1.5")]
    s = TS.CaptureSession(points, _test(), TM.Options(), lambda h: NS(host=h), lambda e: None)
    out = []
    t = threading.Thread(target=lambda: out.append(s.run()))
    t.start()
    time.sleep(0.1)
    s.stop()
    gate.set()
    t.join(5)
    assert out == [None] and fake_ssh.stopped == ["10.0.1.5"]
