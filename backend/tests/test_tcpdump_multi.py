"""TCPDUMP 다지점 캡처 — 명령 만들기·출력 해석·호출 × 지점 대조·판정 (노드 접속 없음)."""
import time
from types import SimpleNamespace

import pytest

from app.services import tcpdump_multi as TM

SRC = TM.Point(role="src", name="client", host="10.0.1.5", ip="10.0.1.5")
HOP = TM.Point(role="hop", name="lb", host="10.0.1.10", ip="10.0.9.9", port=443)
POD_A = TM.Point(role="pod", name="api-a", host="10.0.2.11", ip="10.244.1.7", port=8443, pod_ip="10.244.1.7")
POD_B = TM.Point(role="pod", name="api-b", host="10.0.2.12", ip="10.244.2.8", port=8443, pod_ip="10.244.2.8")
POINTS = [SRC, HOP, POD_A, POD_B]


def _nc(count=3, gap=1.0):
    return TM.TestSpec(method="nc", sender="client", target="10.0.9.9 443", count=count, gap=gap, sport=40000)


def test_capture_command_prints_pid_and_quotes_filter():
    cmd = TM.build_capture_command("eth0", TM.Options(duration=30), "tcp and (port 443)")
    assert cmd.startswith("sh -c ")
    assert "PEP_PID=$$" in cmd
    assert "timeout 30 tcpdump -i eth0 -n -tt -l" in cmd
    assert "'\"'\"'tcp and (port 443)'\"'\"'" in cmd  # 바깥 sh -c 따옴표 안의 shlex 따옴표


def test_capture_command_rejects_bad_iface():
    with pytest.raises(TM.TcpdumpMultiError):
        TM.build_capture_command("eth0;rm", TM.Options(), "")


def test_filter_joins_ports_and_rejects_shell_chars():
    assert TM.build_filter(TM.Options(proto="tcp"), [443, 8443, 443, 0]) == "tcp and (port 443 or port 8443)"
    assert TM.build_filter(TM.Options(proto="any", extra_filter="host 10.0.0.1"), []) == "(host 10.0.0.1)"
    with pytest.raises(TM.TcpdumpMultiError):
        TM.build_filter(TM.Options(extra_filter="port 1; reboot"), [])


def test_nc_test_command_uses_fixed_source_ports():
    cmd = TM.build_test_command(_nc(count=3, gap=0.5))
    assert "seq 40000 40002" in cmd
    assert "nc -vz -w5 -p $p 10.0.9.9 443" in cmd
    assert "sleep 0.5" in cmd


def test_nc_target_accepts_colon_or_space():
    for target in ("10.0.0.10:443", "10.0.0.10 443", " 10.0.0.10  443 "):
        assert TM.parse_target(TM.TestSpec(method="nc", sender="client", target=target)) == ("10.0.0.10", 443)


def test_curl_target_validation():
    ok = TM.TestSpec(method="curl", sender="client", target="https://api.example.com:8443/healthz")
    assert TM.parse_target(ok) == ("api.example.com", 8443)
    assert "--local-port $p" in TM.build_test_command(ok)
    with pytest.raises(TM.TcpdumpMultiError):
        TM.parse_target(TM.TestSpec(method="curl", sender="c", target="http://x/$(id)"))
    with pytest.raises(TM.TcpdumpMultiError):
        TM.parse_target(TM.TestSpec(method="nc", sender="c", target="10.0.0.1"))


def test_plan_checks_sender_and_duration():
    with pytest.raises(TM.TcpdumpMultiError, match="보내는 곳"):
        TM.plan(POINTS, TM.TestSpec(method="nc", sender="nope", target="10.0.9.9 443"), TM.Options())
    with pytest.raises(TM.TcpdumpMultiError, match="최소"):
        TM.plan(POINTS, _nc(count=10, gap=1), TM.Options(duration=20))
    out = TM.plan(POINTS, _nc(), TM.Options())
    kinds = [c["kind"] for c in out["commands"]]
    assert kinds == ["capture"] * 4 + ["test"]
    pod_cmd = out["commands"][2]
    assert "-i <veth>" in pod_cmd["command"] and "10.244.1.7" in pod_cmd["note"]


def test_classify_and_parse_test_output():
    text = "\n".join([
        "1700000000.100 40000 0 Connection to 10.0.9.9 443 port [tcp/https] succeeded!",
        "1700000001.200 40001 1 nc: connect to 10.0.9.9 port 443 (tcp) failed: Connection refused",
        "1700000002.300 40002 1 nc: connect to 10.0.9.9 port 443 (tcp) timed out: Operation now in progress",
        "1700000003.400 40003 1 nc: bind failed: Address already in use",
        "garbage line",
    ])
    calls = TM.parse_test_output("nc", text)
    assert [c["outcome"] for c in calls] == ["ok", "rst", "no_response", "test_error"]
    assert TM.classify_call("curl", 0, "503") == "http_error"
    assert TM.classify_call("curl", 28, "000curl: (28) Connection timed out") == "no_response"


PKTS = """\
1700000002.301 eth0 Out IP 10.0.1.5.40002 > 10.0.9.9.443: Flags [S], seq 1, length 0
1700000003.302 eth0 Out IP 10.0.1.5.40002 > 10.0.9.9.443: Flags [S], seq 1, length 0
not a packet line
"""


def test_parse_packets_any_iface_format():
    pk = TM.parse_packets(PKTS)
    assert len(pk) == 2
    assert pk[0]["sport"] == 40002 and pk[0]["dst"] == "10.0.9.9" and pk[0]["dport"] == 443
    assert TM.cell_text(pk) == "SYN ×2"
    assert TM.cell_text([]) == "—"


def test_verdict_locates_lost_segment_between_hop_and_pod():
    call = {"ts": 1700000002.3, "sport": 40002, "rc": 1, "message": "timed out", "outcome": "no_response"}
    captured = {
        "client": TM.parse_packets(PKTS),
        "lb": TM.parse_packets(
            "1700000002.302 IP 10.0.1.5.40002 > 10.0.9.9.443: Flags [S], seq 1, length 0\n"
            "1700000002.303 IP 10.0.1.5.40002 > 10.244.1.7.8443: Flags [S], seq 1, length 0\n"),
        "api-a": [], "api-b": [],
    }
    row = TM.analyze([call], POINTS, captured)[0]
    assert row["verdict"] == {"level": "error", "text": "lb → api-a 구간 유실"}
    assert [c["text"] for c in row["cells"]] == ["SYN ×2", "SYN ×2", "—", "—"]


def test_verdict_pod_no_reply_and_return_path():
    call = {"ts": 1700000002.3, "sport": 40002, "rc": 1, "message": "timed out", "outcome": "no_response"}
    syn = "1700000002.31 IP 10.0.1.5.40002 > 10.244.1.7.8443: Flags [S], seq 1, length 0\n"
    synack = "1700000002.32 IP 10.244.1.7.8443 > 10.0.1.5.40002: Flags [S.], seq 2, ack 2, length 0\n"
    base = {"client": TM.parse_packets(PKTS), "lb": TM.parse_packets(syn), "api-b": []}
    v = TM.analyze([call], POINTS, {**base, "api-a": TM.parse_packets(syn)})[0]["verdict"]
    assert v["text"].startswith("api-a 응답 없음")
    v = TM.analyze([call], POINTS, {**base, "api-a": TM.parse_packets(syn + synack)})[0]["verdict"]
    assert v["text"].startswith("응답 돌아오는 길 유실")


def test_verdict_ignores_other_backend_node():
    """백엔드 노드 두 대는 직렬이 아니다 — 이 호출이 가지 않은 노드를 유실 구간으로 짚지 않는다."""
    node_a = TM.Point(role="hop", name="node-a", host="10.0.2.11", backend=True)
    node_b = TM.Point(role="hop", name="node-b", host="10.0.2.12", backend=True)
    call = {"ts": 1700000002.3, "sport": 40002, "rc": 1, "message": "timed out", "outcome": "no_response"}
    syn = TM.parse_packets("1700000002.31 IP 10.0.1.5.40002 > 10.244.1.7.8443: Flags [S], seq 1, length 0\n")
    captured = {"client": syn, "lb": syn, "node-a": syn, "node-b": [], "api-a": []}
    pts = [SRC, HOP, node_a, node_b]
    assert TM.analyze([call], pts, captured)[0]["verdict"]["text"].startswith("node-a 응답 없음")
    assert TM.analyze([call], [*pts, POD_A], captured)[0]["verdict"]["text"] == "node-a → api-a 구간 유실"


def test_verdict_ignores_node_off_the_path():
    """성공한 호출도 지나지 않은 노드는 경로 밖 — 그쪽 구간 유실이라고 하지 않는다."""
    node_c = TM.Point(role="hop", name="node-c", host="10.0.2.13")
    ok = {"ts": 1700000001.0, "sport": 40001, "rc": 0, "message": "ok", "outcome": "ok"}
    lost = {"ts": 1700000002.3, "sport": 40002, "rc": 1, "message": "timed out", "outcome": "no_response"}
    syn = TM.parse_packets("1700000002.31 IP 10.0.1.5.40002 > 10.0.0.10.443: Flags [S], seq 1, length 0\n")
    captured = {"client": syn, "node-c": []}
    assert TM.analyze([ok, lost], [SRC, node_c], captured)[1]["verdict"]["text"].startswith("client 이후 유실")
    assert TM.analyze([lost], [SRC, node_c], captured)[0]["verdict"]["text"] == "client → node-c 구간 유실"


class _Channel:
    """PID 를 찍고, kill 을 받을 때까지 도는 tcpdump."""
    closed = False

    def __init__(self):
        self.err, self.killed = [b"PEP_PID=77\n"], False

    def exec_command(self, _cmd): ...
    def recv_ready(self): return False
    def recv_stderr_ready(self): return bool(self.err)
    def recv_stderr(self, _n): return self.err.pop()
    def exit_status_ready(self): return self.killed


@pytest.mark.parametrize("when", ["before_connect", "before_pid"])
def test_stop_while_connecting_is_remembered(monkeypatch, when):
    ch, kills, ended = _Channel(), [], []
    cap = TM.Capture(point=HOP, on_end=ended.append)

    def _open_session():
        if when == "before_pid":
            cap.stop()
        return ch

    def _kill(_client, _host, cmd, timeout=10):
        kills.append(cmd)
        ch.killed = True

    client = SimpleNamespace(get_transport=lambda: SimpleNamespace(open_session=_open_session))
    monkeypatch.setattr(TM, "connect_client", lambda *a: client)
    monkeypatch.setattr(TM, "_exec_short", _kill)
    if when == "before_connect":
        cap.stop()
    cap.open(SimpleNamespace(username="root", host="h", port=22), TM.Options(), "tcp", 5)
    assert cap.ended.wait(3) and cap.error is None
    assert kills == ([] if when == "before_connect" else ["sudo -n kill -INT 77"])
    time.sleep(0.05)
    assert ended == [cap]


def test_snat_point_matched_by_time_window():
    call = {"ts": 1700000002.3, "sport": 40002, "rc": 0, "message": "ok", "outcome": "ok"}
    snat = TM.parse_packets(
        "1700000002.40 IP 10.0.2.11.51000 > 10.244.1.7.8443: Flags [S], seq 1, length 0\n"
        "1700000002.41 IP 10.244.1.7.8443 > 10.0.2.11.51000: Flags [S.], seq 2, ack 2, length 0\n"
        "1700000009.00 IP 10.0.2.11.52000 > 10.244.1.7.8443: Flags [S], seq 1, length 0\n")
    pk, by_time = TM.match_packets(call, POD_A, snat, [call])
    assert by_time and len(pk) == 2


def test_neighbour_call_is_not_borrowed_by_time_window():
    """출발 포트가 보존되는 지점에 이 호출이 없으면 빈 칸 — 시각이 겹치는 옆 호출의 패킷을 묶지 않는다."""
    calls = [{"ts": 1700000002.3, "sport": 40002}, {"ts": 1700000004.0, "sport": 40003}]
    pk = TM.parse_packets("1700000004.10 IP 10.0.1.5.40003 > 10.244.1.7.8443: Flags [S], seq 1, length 0\n")
    assert TM.match_packets(calls[0], POD_A, pk, calls) == ([], False)
    assert len(TM.match_packets(calls[1], POD_A, pk, calls)[0]) == 1
    snat = TM.parse_packets("1700000004.10 IP 10.0.2.11.51000 > 10.244.1.7.8443: Flags [S], seq 1, length 0\n")
    assert TM.match_packets(calls[0], POD_A, snat, calls) == ([], False)


# ── API (노드 접속 없는 경로만 — 미리보기·프리셋) ─────────────────────────────

SPEC = {
    "points": [
        {"role": "src", "name": "client", "host": "10.0.1.5", "ip": "10.0.1.5"},
        {"role": "hop", "name": "lb", "host": "10.0.1.10", "ip": "10.0.9.9", "port": 443},
    ],
    "test": {"method": "nc", "sender": "client", "target": "10.0.9.9 443", "count": 3, "gap": 1, "sport": 40000},
    "options": {"proto": "tcp", "extra_filter": "", "duration": 40, "packets": 2000, "snaplen": 128},
}


@pytest.fixture
def api():
    import uuid

    from app.database import SessionLocal
    from app.main import app
    from app.models.user import User
    from tests.dc_inventory_helpers import client_as

    db = SessionLocal()
    users = {}
    for role in ("operator", "viewer"):
        u = User(username=f"tcpdump-{role}-{uuid.uuid4().hex[:8]}", hashed_password="x", role=role)
        db.add(u)
        db.commit()
        db.refresh(u)
        users[role] = u
    yield lambda role: client_as(users[role])
    app.dependency_overrides.clear()
    for u in users.values():
        db.delete(u)
    db.commit()
    db.close()


def test_api_plan_previews_commands_and_rejects_bad_input(api):
    op = api("operator")
    r = op.post("/api/v1/tcpdump/multi/plan", json=SPEC)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["filter"] == "tcp and (port 443)"
    assert [c["kind"] for c in body["commands"]] == ["capture", "capture", "test"]

    bad = {**SPEC, "test": {**SPEC["test"], "target": "10.0.9.9"}}
    r = op.post("/api/v1/tcpdump/multi/plan", json=bad)
    assert r.status_code == 422 and "nc 대상" in r.json()["detail"]

    assert api("viewer").post("/api/v1/tcpdump/multi/plan", json=SPEC).status_code == 403


def test_api_presets_roundtrip_without_credentials(api):
    import uuid

    cid = str(uuid.uuid4())
    url = f"/api/v1/tcpdump/presets?cluster_id={cid}"
    preset = {"id": "p1", "name": "API 443", "spec": {**SPEC, "password": "secret"}}
    assert api("viewer").put(url, json={"presets": [preset]}).status_code == 403
    r = api("operator").put(url, json={"presets": [preset]})
    assert r.status_code == 200, r.text
    got = api("viewer").get(url).json()["presets"]
    assert got[0]["name"] == "API 443"
    assert "password" not in got[0]["spec"]
