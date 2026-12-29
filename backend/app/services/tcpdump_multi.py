"""TCPDUMP — 여러 지점(출발지·경유지·백엔드 파드) 동시 캡처 + 테스트 호출 + 구간 판정.

여기는 명령 만들기·출력 해석·판정과 지점 하나의 캡처(``Capture``)만 둔다. 실행 흐름은 대상 노드 추천이
``tcpdump_probe``, 창을 띄운 실제 캡처가 ``tcpdump_session`` 이다.

- 패킷은 출발 포트(sport)로 호출에 묶는다. 경유지 SNAT 로 포트가 바뀐 지점(이 실행의 출발 포트가 하나도 안 보이는
  지점)만 호출 시각 창(다음 호출 전, 최대 +5.5초) 안의 SYN 중 그 지점 포트로 가는 것을 묶는다(``by_time``).
- 파드 지점은 파드가 뜬 노드에서 ``ip route get <파드 IP>`` 의 ``dev``(veth)로 캡처한다.
- 자격증명은 요청에만 있다 — 이 모듈은 저장하지 않는다. 노드에 나가는 명령은 전부 ``command_trace.record``.
"""
from __future__ import annotations

import re
import shlex
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from typing import Any, Callable

from app.services import command_trace
from app.services.ssh_runner import SSHTarget, connect_client

_IFACE_RE = re.compile(r"^[A-Za-z0-9_.:@-]{1,40}$")
# 호스트명·IPv4 — IPv6 는 아직 지원하지 않는다(설계 §3.6).
_HOST_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$")
_URL_RE = re.compile(r"^https?://([^/:\s]+)(?::(\d{1,5}))?(/[^\s'\"`$;|&<>]*)?$")
_NC_RE = re.compile(r"^(\S+?)(?::|\s+)(\d+)$")
# tcpdump 필터 추가 칸 — 셸 메타문자는 받지 않는다(shlex 로 감싸지만 이중 방어).
_FILTER_BAD = re.compile(r"[;`$|&<>\\\n]")

ROLE_ORDER = {"src": 0, "hop": 1, "pod": 2}
ROLE_LABEL = {"src": "출발지", "hop": "경유지", "pod": "백엔드"}
READY_TIMEOUT_SEC = 5.0
STOP_GRACE_SEC = 2.0
CALL_WINDOW_SEC = 5.5


class TcpdumpMultiError(ValueError):
    """입력이 잘못됐다 — 라우터가 422 로 바꾼다."""


# ── 입력 정규화 ───────────────────────────────────────────────────────────────

@dataclass
class Point:
    role: str            # src | hop | pod
    name: str            # 화면 표시 이름
    host: str            # SSH 로 붙을 노드(파드면 파드가 뜬 노드)
    ip: str = ""         # 이 지점 주소(노드 IP · VIP · 파드 IP)
    port: int | None = None  # 이 지점에서 받는 포트(VIP 포트 · 파드 포트)
    iface: str = "any"
    pod_ip: str = ""     # role=pod 일 때 veth 결정용
    backend: bool = False  # 백엔드 파드가 뜬 노드 — 호출마다 그중 하나만 지나간다


@dataclass
class TestSpec:
    method: str          # curl | nc | custom
    sender: str          # 보내는 곳 지점 이름
    target: str          # curl: URL, nc: "host:port" 또는 "host port", custom: 명령
    count: int = 5
    gap: float = 1.0
    sport: int = 40000


@dataclass
class Options:
    proto: str = "tcp"   # tcp | udp | any
    extra_filter: str = ""
    duration: int = 40
    packets: int = 2000
    snaplen: int = 128


def validate_host(value: str, what: str) -> str:
    v = (value or "").strip()
    if not _HOST_RE.match(v):
        raise TcpdumpMultiError(f"{what} 주소 형식이 올바르지 않습니다: {value!r}")
    return v


def min_duration(test: TestSpec) -> int:
    """호출이 다 끝날 때까지 캡처가 살아 있어야 하는 최소 시간 — 호출당 최대 5초 + 간격."""
    return int(test.count * (5 + test.gap) + 2 + 0.999)


def parse_target(test: TestSpec) -> tuple[str, int | None]:
    """테스트 대상 → (host, port). custom 은 ("", None)."""
    if test.method == "curl":
        m = _URL_RE.match(test.target.strip())
        if not m:
            raise TcpdumpMultiError("curl 대상은 http(s)://주소[:포트][/경로] 형식이어야 합니다.")
        host = validate_host(m.group(1), "받는 곳")
        port = int(m.group(2)) if m.group(2) else (443 if test.target.startswith("https") else 80)
        return host, port
    if test.method == "nc":
        m = _NC_RE.match(test.target.strip())
        if not m:
            raise TcpdumpMultiError("nc 대상은 '주소:포트' 형식이어야 합니다 (예: 10.0.0.10:443).")
        port = int(m.group(2))
        if not 1 <= port <= 65535:
            raise TcpdumpMultiError(f"포트 범위가 아닙니다: {port}")
        return validate_host(m.group(1), "받는 곳"), port
    if test.method == "custom":
        if not test.target.strip():
            raise TcpdumpMultiError("직접 입력 명령이 비어 있습니다.")
        return "", None
    raise TcpdumpMultiError(f"알 수 없는 호출 방식: {test.method}")


# ── 명령 만들기 ───────────────────────────────────────────────────────────────

def build_filter(opts: Options, ports: list[int]) -> str:
    extra = (opts.extra_filter or "").strip()
    if extra and _FILTER_BAD.search(extra):
        raise TcpdumpMultiError("필터 추가에 쓸 수 없는 문자가 있습니다 (; ` $ | & < > \\).")
    parts: list[str] = []
    if opts.proto in ("tcp", "udp"):
        parts.append(opts.proto)
    uniq = sorted({p for p in ports if p})
    if uniq:
        parts.append("(" + " or ".join(f"port {p}" for p in uniq) + ")")
    if extra:
        parts.append(f"({extra})")
    return " and ".join(parts)


def build_capture_command(iface: str, opts: Options, bpf: str, *, preview: bool = False) -> str:
    """PID 를 stderr 로 먼저 찍고 exec — 나중에 ``kill -INT <pid>`` 로 멈춘다(sudo 가 신호를 tcpdump 로 넘긴다).

    ``preview`` 는 실행 전 명령 미리보기용 — 파드 veth 처럼 실행 때 정해지는 이름(``<veth>``)을 그대로 둔다.
    """
    if not preview and not _IFACE_RE.match(iface):
        raise TcpdumpMultiError(f"인터페이스 이름이 올바르지 않습니다: {iface!r}")
    if not 1 <= opts.duration <= 300:
        raise TcpdumpMultiError("캡처 시간은 1~300초입니다.")
    if not 1 <= opts.packets <= 20000:
        raise TcpdumpMultiError("패킷 수는 1~20000 입니다.")
    if not 64 <= opts.snaplen <= 65535:
        raise TcpdumpMultiError("저장 길이는 64~65535 입니다.")
    inner = (f"exec sudo -n timeout {opts.duration} tcpdump -i {iface} -n -tt -l "
             f"-c {opts.packets} -s {opts.snaplen}")
    if bpf:
        inner += " " + shlex.quote(bpf)
    return with_pid(inner)


def with_pid(inner: str) -> str:
    return "sh -c " + shlex.quote("echo PEP_PID=$$ >&2; " + inner)


def build_test_command(test: TestSpec, sports: list[int] | None = None) -> str:
    """호출마다 출발 포트를 고정하고 한 줄씩 ``시작시각 출발포트 rc 메시지`` 를 찍는 루프.

    ``sports`` 를 주면 연속 구간 대신 그 포트만 쓴다(드롭 추적이 실패한 호출을 같은 경로로 다시 보낼 때)."""
    if not 1 <= test.count <= 50:
        raise TcpdumpMultiError("호출 횟수는 1~50 입니다.")
    if not 0 <= test.gap <= 30:
        raise TcpdumpMultiError("간격은 0~30초입니다.")
    if not 1024 <= test.sport <= 65535 - test.count:
        raise TcpdumpMultiError("출발 포트는 1024 이상이어야 하고 횟수만큼 여유가 있어야 합니다.")
    host, port = parse_target(test)
    if test.method == "curl":
        call = (f"r=$(curl -sS -o /dev/null -w '%{{http_code}}' --local-port $p --connect-timeout 5 -m 5 "
                f"{shlex.quote(test.target.strip())} 2>&1)")
    elif test.method == "nc":
        call = f"r=$(nc -vz -w5 -p $p {shlex.quote(host)} {port} 2>&1)"
    else:
        call = "r=$( { " + test.target.strip().replace("{sport}", "$p") + " ; } 2>&1)"
    ports = " ".join(map(str, sports)) if sports else f"$(seq {test.sport} {test.sport + test.count - 1})"
    gap = f"{test.gap:g}"
    return (f"for p in {ports}; do t=$(date +%s.%3N); {call}; rc=$?; "
            f'echo "$t $p $rc $(echo $r)"; sleep {gap}; done')


# ── 출력 해석 ─────────────────────────────────────────────────────────────────

_PKT_RE = re.compile(
    r"^(?P<ts>\d+\.\d+)\s+(?:(?P<dev>\S+)\s+(?P<dir>In|Out|M|P|B)\s+)?IP6?\s+"
    r"(?P<src>\S+)\s+>\s+(?P<dst>[^\s:]+):\s*(?P<rest>.*)$"
)
_FLAGS_RE = re.compile(r"Flags \[([^\]]+)\]")


def _split_addr(addr: str) -> tuple[str, int | None]:
    head, _, tail = addr.rpartition(".")
    if head and tail.isdigit():
        return head, int(tail)
    return addr, None


def parse_packets(text: str) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for line in (text or "").splitlines():
        m = _PKT_RE.match(line.strip())
        if not m:
            continue
        sip, sport = _split_addr(m.group("src"))
        dip, dport = _split_addr(m.group("dst"))
        fm = _FLAGS_RE.search(m.group("rest"))
        out.append({
            "ts": float(m.group("ts")), "dev": m.group("dev"), "dir": m.group("dir"),
            "src": sip, "sport": sport, "dst": dip, "dport": dport,
            "flags": fm.group(1) if fm else "", "line": line.strip(),
        })
    return out


def classify_call(method: str, rc: int, msg: str) -> str:
    low = msg.lower()
    if method == "curl":
        code = msg[:3]
        if rc == 0 and code.isdigit():
            return "ok" if int(code) < 400 else "http_error"
        if rc == 7 and "refused" in low:
            return "rst"
        if rc == 28:
            return "no_response"
        return "test_error"
    if rc == 0:
        return "ok"
    if "refused" in low:
        return "rst"
    if "timed out" in low or "timeout" in low:
        return "no_response"
    return "test_error"


def parse_test_output(method: str, text: str) -> list[dict[str, Any]]:
    calls: list[dict[str, Any]] = []
    for line in (text or "").splitlines():
        parts = line.strip().split(" ", 3)
        if len(parts) < 3:
            continue
        try:
            ts, sport, rc = float(parts[0]), int(parts[1]), int(parts[2])
        except ValueError:
            continue
        msg = parts[3] if len(parts) > 3 else ""
        calls.append({"ts": ts, "sport": sport, "rc": rc, "message": msg[:300],
                      "outcome": classify_call(method, rc, msg)})
    return calls


# ── 대조·판정 ─────────────────────────────────────────────────────────────────

def _flag_kind(flags: str) -> str:
    if "R" in flags:
        return "RST"
    if "S" in flags and "." in flags:
        return "SYN·ACK"
    if "S" in flags:
        return "SYN"
    return "ACK"


def cell_text(pkts: list[dict[str, Any]]) -> str:
    if not pkts:
        return "—"
    counts: dict[str, int] = {}
    for p in pkts:
        k = _flag_kind(p["flags"])
        counts[k] = counts.get(k, 0) + 1
    order = ["SYN", "SYN·ACK", "ACK", "RST"]
    return " · ".join(f"{k} ×{counts[k]:,}" if counts[k] > 1 else k for k in order if k in counts)


def match_packets(call: dict[str, Any], pt: Point, pkts: list[dict[str, Any]],
                  calls: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], bool]:
    sp = call["sport"]
    hit = [p for p in pkts if sp in (p["sport"], p["dport"])]
    if hit or not pt.port:
        return hit, False
    sports = {c["sport"] for c in calls}
    if any(p["sport"] in sports or p["dport"] in sports for p in pkts):
        return [], False  # 출발 포트가 보존되는 지점 — 이 호출은 여기 오지 않았다(옆 호출 패킷을 끌어오지 않는다)
    t0 = call["ts"]
    end = min([t0 + CALL_WINDOW_SEC, *(c["ts"] for c in calls if c["ts"] > t0)])
    syns = [p for p in pkts if t0 - 0.5 <= p["ts"] <= end
            and p["dport"] == pt.port and "S" in p["flags"] and "." not in p["flags"]]
    if not syns:
        return [], False
    peer_ports = {p["sport"] for p in syns}
    hit = [p for p in pkts if t0 - 0.5 <= p["ts"] <= t0 + CALL_WINDOW_SEC
           and (p["sport"] in peer_ports or p["dport"] in peer_ports)]
    return hit, True


def _kinds(pkts: list[dict[str, Any]]) -> set[str]:
    return {_flag_kind(p["flags"]) for p in pkts}


def _drop_parallel_backends(path: list[Point], pods: list[Point], target_pod: Point | None,
                            seen: dict[str, list[dict[str, Any]]]) -> list[Point]:
    """백엔드 노드는 직렬 경유지가 아니라 호출마다 하나만 지난다 — 이 호출이 향한 하나만 경로에 남긴다."""
    pod_hosts = {p.host for p in pods}
    backs = [p for p in path if p.role == "hop" and (p.backend or p.host in pod_hosts)]
    if len(backs) < 2:
        return path
    keep = (next((p for p in backs if target_pod and p.host == target_pod.host), None)
            or next((p for p in backs if seen.get(p.name)), backs[0]))
    return [p for p in path if p not in backs or p is keep]


def verdict(call: dict[str, Any], points: list[Point], seen: dict[str, list[dict[str, Any]]]) -> dict[str, Any]:
    """호출 1건의 판정 — ``level``: ok | warn | error, ``text``: 화면 한 줄."""
    outcome = call["outcome"]
    if outcome == "ok":
        return {"level": "ok", "text": "정상"}
    if outcome == "test_error":
        return {"level": "warn", "text": f"테스트 오류 — {call['message'][:120] or '사유 없음'}"}
    if outcome == "http_error":
        return {"level": "warn", "text": f"HTTP {call['message'][:3]} — 연결은 됐고 응답이 오류"}

    path = [p for p in points if p.role != "pod"]
    pods = [p for p in points if p.role == "pod"]
    # 경유지가 DNAT 한 목적지 IP 로 이 호출이 향한 파드를 고른다. 못 고르면 SYN 을 본 파드, 그래도 없으면 첫 파드.
    target_pod: Point | None = None
    hop_dst = {pk["dst"] for p in path if p.role == "hop" for pk in seen.get(p.name, [])}
    for p in pods:
        if p.pod_ip and p.pod_ip in hop_dst:
            target_pod = p
            break
    if target_pod is None:
        target_pod = next((p for p in pods if seen.get(p.name)), pods[0] if pods else None)
    if target_pod is not None:
        path.append(target_pod)
    path = _drop_parallel_backends(path, pods, target_pod, seen)

    if outcome == "rst":
        rst_at = [p.name for p in path if "RST" in _kinds(seen.get(p.name, []))]
        where = rst_at[-1] if rst_at else "상대"
        return {"level": "warn", "text": f"RST — {where} 에서 거부(도달은 함, 유실 아님)"}

    # no_response — SYN 이 어디까지 갔고 SYN·ACK 가 어디까지 돌아왔나.
    syn_seen = [p for p in path if "SYN" in _kinds(seen.get(p.name, []))]
    if not syn_seen:
        return {"level": "error", "text": "출발지에서 SYN 이 보이지 않음 — 보내는 곳 설정 확인"}
    last = syn_seen[-1]
    idx = path.index(last)
    if path == [last] and last.role == "src":
        return {"level": "error", "text": f"{last.name} 이후 유실 — 지나는 노드를 대상에 추가하세요"}
    if idx < len(path) - 1:
        return {"level": "error", "text": f"{last.name} → {path[idx + 1].name} 구간 유실"}
    if "SYN·ACK" not in _kinds(seen.get(last.name, [])):
        return {"level": "error", "text": f"{last.name} 응답 없음 — SYN 은 도착, SYN·ACK 없음"}
    back = [p for p in path if "SYN·ACK" in _kinds(seen.get(p.name, []))]
    first_back = back[0] if back else last
    return {"level": "error", "text": f"응답 돌아오는 길 유실 — {first_back.name} 이전 구간"}


def analyze(calls: list[dict[str, Any]], points: list[Point],
            captured: dict[str, list[dict[str, Any]]]) -> list[dict[str, Any]]:
    matched = [{pt.name: match_packets(c, pt, captured.get(pt.name, []), calls) for pt in points} for c in calls]
    # 성공한 호출이 있는데 어느 호출도 지나지 않은 노드는 경로 밖이다(백엔드 노드·파드는 고장 난 쪽일 수 있어 남긴다).
    pod_hosts = {p.host for p in points if p.role == "pod"}
    on_path = [p for p in points if p.role != "hop" or p.backend or p.host in pod_hosts
               or any(m[p.name][0] for m in matched) or all(c["outcome"] != "ok" for c in calls)]
    rows: list[dict[str, Any]] = []
    for c, m in zip(calls, matched):
        cells: list[dict[str, Any]] = []
        for pt in points:
            pk, by_time = m[pt.name]
            cells.append({"point": pt.name, "text": cell_text(pk), "by_time": by_time,
                          "lines": [p["line"] for p in pk[:40]]})
        rows.append({**c, "cells": cells, "verdict": verdict(c, on_path, {k: v[0] for k, v in m.items()})})
    return rows


# ── 지점 하나의 캡처 ──────────────────────────────────────────────────────────

FLUSH_SEC = 0.2


@dataclass
class Capture:
    """지점 하나의 원격 tcpdump. ``open`` 뒤 읽기 스레드가 줄을 쌓고 ``on_lines``·``on_end`` 로 알린다."""
    point: Point
    on_lines: Callable[["Capture", list[str]], None] | None = None
    on_end: Callable[["Capture"], None] | None = None
    command: str = ""
    client: Any = None
    channel: Any = None
    lines: list[str] = field(default_factory=list)
    err: str = ""
    pid: int | None = None
    ready: threading.Event = field(default_factory=threading.Event)
    ended: threading.Event = field(default_factory=threading.Event)
    error: str | None = None
    cancelled: bool = False
    custom: str = ""                    # 완성된 명령 — 있으면 필터·옵션으로 만들지 않는다
    ready_text: str = "listening on"    # stderr 에 이 글자가 나오면 수신 대기

    def open(self, tgt: SSHTarget, opts: Options, bpf: str, connect_timeout: int) -> None:
        """접속·실행 실패는 던지지 않고 ``error`` 에 남긴다(지점별 격리)."""
        try:
            self.client = connect_client(tgt, connect_timeout)
            iface = self.point.iface
            if self.point.role == "pod":
                iface = resolve_pod_iface(self.client, tgt.host, self.point.pod_ip)
            self.command = self.custom or build_capture_command(iface, opts, bpf)
            if self.cancelled:
                self._end()
                return
            command_trace.record("ssh", f"{tgt.username}@{tgt.host}:{tgt.port}", self.command)
            self.channel = self.client.get_transport().open_session()
            self.channel.exec_command(self.command)
            threading.Thread(target=self._read_loop, name=f"tcpdump-{self.point.name}", daemon=True).start()
        except Exception as e:  # noqa: BLE001 — 지점별 격리
            self.error = str(e)[:200] or type(e).__name__
            self.ready.set()
            self.ended.set()

    def _read_loop(self) -> None:
        buf = b""
        pending: list[str] = []
        flushed = time.monotonic()
        ch = self.channel
        while True:
            got = False
            if ch.recv_ready():
                *full, buf = (buf + ch.recv(65536)).split(b"\n")
                pending += [b.decode("utf-8", "replace") for b in full if b]
                got = True
            if ch.recv_stderr_ready():
                self.err += ch.recv_stderr(65536).decode("utf-8", "replace")
                got = True
                if self.pid is None:
                    m = re.search(r"PEP_PID=(\d+)", self.err)
                    if m:
                        self.pid = int(m.group(1))
                        if self.cancelled:  # PID 를 알기 전에 종료를 눌렀다
                            self._interrupt()
                if self.ready_text in self.err:
                    self.ready.set()
            if pending and time.monotonic() - flushed >= FLUSH_SEC:
                self._flush(pending)
                pending, flushed = [], time.monotonic()
            if not got:
                if ch.closed or (ch.exit_status_ready() and not ch.recv_ready() and not ch.recv_stderr_ready()):
                    break
                time.sleep(0.05)
        if buf:
            pending.append(buf.decode("utf-8", "replace"))
        if pending:
            self._flush(pending)
        if self.ready_text not in self.err and not self.cancelled:
            self.error = (re.sub(r"PEP_PID=\d+", "", self.err).strip()[:200]
                          or "tcpdump 가 수신 대기 상태가 되지 않았습니다")
        self._end()

    def _end(self) -> None:
        self.ready.set()
        self.ended.set()
        if self.on_end:
            self.on_end(self)

    def _flush(self, lines: list[str]) -> None:
        self.lines.extend(lines)
        if self.on_lines:
            self.on_lines(self, lines)

    def wait_listening(self, timeout: float) -> bool:
        self.ready.wait(max(0.0, timeout))
        if self.error is None and not self.ready.is_set():
            self.error = "tcpdump 가 수신 대기 상태가 되지 않았습니다"
        return self.error is None

    def stop(self) -> None:
        """tcpdump 를 멈춘다. SSH 접속은 남긴다(``close`` 가 끊는다). 접속 중이면 시작되는 대로 멈춘다."""
        self.cancelled = True
        if self.pid is None or self.ended.is_set():
            return
        if self._interrupt():
            self.ended.wait(3)

    def _interrupt(self) -> bool:
        try:
            _exec_short(self.client, self.point.host, f"sudo -n kill -INT {self.pid}", timeout=5)
        except Exception:  # noqa: BLE001 — 중지 실패는 원격 timeout 이 끝낸다
            return False
        return True

    def close(self) -> None:
        self.stop()
        if self.client is not None:
            self.client.close()


def open_captures(caps: list[Capture], target_for: Callable[[str], SSHTarget], opts: Options, bpf: str,
                  connect_timeout: int) -> list[Capture]:
    """동시에 띄우고 전부 수신 대기가 될 때까지 기다린다 → 수신 대기가 된 캡처."""
    with ThreadPoolExecutor(max_workers=min(32, len(caps))) as pool:
        list(pool.map(lambda c: c.open(target_for(c.point.host), opts, bpf, connect_timeout), caps))
    deadline = time.monotonic() + READY_TIMEOUT_SEC
    return [c for c in caps if c.wait_listening(deadline - time.monotonic())]


def close_captures(caps: list[Capture]) -> None:
    if caps:
        with ThreadPoolExecutor(max_workers=min(32, len(caps))) as pool:
            list(pool.map(lambda c: c.close(), caps))


def _exec_short(client: Any, host: str, cmd: str, timeout: int = 10) -> tuple[int, str, str]:
    command_trace.record("ssh", host, cmd)
    _in, out, err = client.exec_command(cmd, timeout=timeout)
    o = out.read().decode("utf-8", "replace")
    e = err.read().decode("utf-8", "replace")
    return out.channel.recv_exit_status(), o, e


def resolve_pod_iface(client: Any, host: str, pod_ip: str) -> str:
    validate_host(pod_ip, "파드 IP")
    rc, out, err = _exec_short(client, host, f"ip route get {pod_ip}")
    m = re.search(r"\bdev\s+(\S+)", out)
    if rc != 0 or not m:
        raise TcpdumpMultiError(f"{host}: 파드 {pod_ip} 의 veth 를 찾지 못했습니다 ({(err or out).strip()[:120]})")
    return m.group(1)


def plan(points: list[Point], test: TestSpec, opts: Options) -> dict[str, Any]:
    """실행하지 않고 나갈 명령만 만든다 — 화면 「명령」 시트·실행 전 검증용."""
    if not points:
        raise TcpdumpMultiError("지점을 하나 이상 추가하세요.")
    names = [p.name for p in points]
    if len(set(names)) != len(names):
        raise TcpdumpMultiError("지점 이름이 겹칩니다.")
    if test.sender not in names:
        raise TcpdumpMultiError(f"보내는 곳 '{test.sender}' 이(가) 지점 목록에 없습니다.")
    if opts.duration < min_duration(test):
        raise TcpdumpMultiError(f"캡처 시간이 짧습니다 — 호출 {test.count:,}회에 최소 {min_duration(test):,}초가 필요합니다.")
    _host, tport = parse_target(test)
    bpf = build_filter(opts, [tport or 0, *[p.port or 0 for p in points]])
    sender = next(p for p in points if p.name == test.sender)
    cmds = []
    for p in points:
        if p.role == "pod":
            cmd = build_capture_command("<veth>", opts, bpf, preview=True)
            note = f"<veth> = ip route get {p.pod_ip} 의 dev"
        else:
            cmd, note = build_capture_command(p.iface, opts, bpf), ""
        cmds.append({"point": p.name, "host": p.host, "kind": "capture", "command": cmd, "note": note})
    cmds.append({"point": sender.name, "host": sender.host, "kind": "test",
                 "command": build_test_command(test), "note": ""})
    return {"filter": bpf, "commands": cmds}
