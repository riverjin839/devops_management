"""TCPDUMP 캡처 세션 — 지점마다 창 하나로 패킷을 흘리고, 테스트 호출·판정·개별/일괄 종료·묶음 명령을 다룬다.

WebSocket 하나가 세션 하나다(``routers/tcpdump_session.py``). uvicorn 워커가 여럿이라 종료·명령 요청이 같은
프로세스에 닿아야 해서 REST 가 아니라 같은 소켓으로 받는다. 캡처는 판정이 끝나도 계속 돌고, 사용자가 종료하거나
캡처 시간이 다 되면 멈춘다. 소켓이 끊기면 ``close`` 가 남은 tcpdump 를 전부 멈춘다.

이벤트(``emit``, 여러 스레드에서 부른다): ``step`` · ``state``(지점 상태) · ``lines`` · ``exec``·``exec_end`` ·
``result``(판정) · ``error``.
"""
from __future__ import annotations

import socket
import threading
import time
from typing import Any, Callable

from app.services import command_trace
from app.services import tcpdump_multi as TM
from app.services.ssh_runner import SSHTarget, _exec_ssh

Emit = Callable[[dict[str, Any]], None]
MAX_EXEC_CHARS = 200_000
STOPPED = "종료됨"


class _CancelToken:
    """테스트 호출용 SSH 접속을 다른 스레드에서 끊는다(전체 종료)."""

    def __init__(self) -> None:
        self.client: Any = None
        self.cancelled = False

    def attach(self, client: Any) -> None:
        self.client = client
        if self.cancelled:
            client.close()

    def cancel(self) -> None:
        self.cancelled = True
        if self.client is not None:
            self.client.close()


class CaptureSession:
    def __init__(self, points: list[TM.Point], test: TM.TestSpec, opts: TM.Options,
                 target_for: Callable[[str], SSHTarget], emit: Emit, connect_timeout: int = 8) -> None:
        self.points, self.test, self.opts = points, test, opts
        self.target_for, self.emit, self.connect_timeout = target_for, emit, connect_timeout
        self.planned = TM.plan(points, test, opts)
        self.caps = [TM.Capture(point=p, on_lines=self._on_lines, on_end=self._on_end) for p in points]
        self._calls = _CancelToken()
        self._exec_channels: dict[str, set[Any]] = {p.name: set() for p in points}
        self._stops = {p.name: 0 for p in points}  # 채널을 열기 전에 눌린 종료도 그 명령에 적용한다
        self._lock = threading.Lock()

    # ── 알림 ──
    def _step(self, name: str, label: str, status: str) -> None:
        self.emit({"type": "step", "name": name, "label": label, "status": status})

    def _state(self, c: TM.Capture, state: str) -> None:
        self.emit({"type": "state", "point": c.point.name, "state": state, "error": c.error, "command": c.command})

    def _on_lines(self, c: TM.Capture, lines: list[str]) -> None:
        self.emit({"type": "lines", "point": c.point.name, "lines": lines, "packets": len(c.lines)})

    def _on_end(self, c: TM.Capture) -> None:
        self._state(c, "failed" if c.error else "stopped")

    # ── 실행 ──
    def run(self) -> dict[str, Any] | None:
        """캡처 시작 → 테스트 호출 → 판정. 전체 종료로 끊겼으면 None. 캡처는 돌아온 뒤에도 계속된다."""
        total = len(self.caps)
        self._step("capture", f"캡처 시작 0/{total:,}", "running")
        ready = TM.open_captures(self.caps, self.target_for, self.opts, self.planned["filter"], self.connect_timeout)
        for c in self.caps:
            self._state(c, "running" if c in ready else "failed")
            if c in ready and c.ended.is_set():  # 접속하는 동안 종료를 눌렀거나 바로 끝났다
                self._state(c, "stopped")
        self._step("capture", f"캡처 시작 {len(ready):,}/{total:,}", "done" if len(ready) == total else "failed")
        if not ready:
            raise TM.TcpdumpMultiError("어느 지점에서도 캡처가 시작되지 않았습니다 — "
                                       + "; ".join(f"{c.point.name}: {c.error}" for c in self.caps))
        if self._calls.cancelled:  # 접속하는 동안 전체 종료를 눌렀다
            self.stop()
            return None

        test = self.test
        self._step("calls", f"테스트 호출 {test.count:,}회", "running")
        sender = next(p for p in self.points if p.name == test.sender)
        res = _exec_ssh(self.target_for(sender.host), TM.build_test_command(test), self.connect_timeout,
                        TM.min_duration(test) + 10, max_stdout_chars=20000, cancel_token=self._calls)
        if self._calls.cancelled:
            self._step("calls", "테스트 호출 중지", "failed")
            return None
        calls = TM.parse_test_output(test.method, res.stdout)
        if not calls:
            self._step("calls", "테스트 호출 실패", "failed")
            raise TM.TcpdumpMultiError(
                f"테스트 호출 출력이 없습니다 — {res.error or res.stderr.strip()[:200] or res.status}")
        self._step("calls", f"테스트 호출 {len(calls):,}/{test.count:,}", "done")

        self._step("analyze", "판정", "running")
        time.sleep(TM.STOP_GRACE_SEC)
        captured = {c.point.name: TM.parse_packets("\n".join(c.lines)) for c in self.caps}
        rows = TM.analyze(calls, self.points, captured)
        self._step("analyze", "판정", "done")
        return {
            "filter": self.planned["filter"],
            "points": [{"name": c.point.name, "role": c.point.role, "host": c.point.host, "command": c.command,
                        "packets": len(captured[c.point.name]), "error": c.error} for c in self.caps],
            "test_command": TM.build_test_command(test),
            "calls": rows,
        }

    # ── 종료 ──
    def stop(self, names: list[str] | None = None) -> None:
        """``names`` 만, 없으면 전부(진행 중인 테스트 호출 포함) 멈춘다."""
        if names is None:
            self._calls.cancel()
        picked = [c for c in self.caps if names is None or c.point.name in names]
        for c in picked:
            with self._lock:
                self._stops[c.point.name] += 1
                channels = list(self._exec_channels[c.point.name])
            for ch in channels:
                ch.close()  # PTY 라 원격 명령도 SIGHUP 으로 끝난다
        threads = [threading.Thread(target=c.stop, daemon=True) for c in picked]
        for t in threads:
            t.start()
        for t in threads:
            t.join(10)

    def close(self) -> None:
        TM.close_captures(self.caps)

    # ── 묶음 명령 ──
    def exec(self, names: list[str], command: str) -> None:
        """고른 창의 노드마다 같은 명령을 돌리고 출력을 그 창에 흘린다. 끝날 때까지 막는다."""
        threads = [threading.Thread(target=self._exec_one, args=(c, command), daemon=True)
                   for c in self.caps if c.point.name in names]
        for t in threads:
            t.start()
        for t in threads:
            t.join()

    def _exec_one(self, c: TM.Capture, command: str) -> None:
        name = c.point.name
        stops = self._stops[name]
        self.emit({"type": "exec", "point": name, "command": command})
        ch = None
        code: int | None = None
        error: str | None = None
        try:
            if c.client is None:
                raise TM.TcpdumpMultiError(c.error or "노드에 접속돼 있지 않습니다")
            command_trace.record("ssh", c.point.host, command)
            ch = c.client.get_transport().open_session()
            ch.get_pty(width=400)  # 창이 닫히면 원격 명령도 끝나게
            ch.settimeout(0.3)
            with self._lock:
                self._exec_channels[name].add(ch)
                if self._stops[name] != stops:
                    raise TM.TcpdumpMultiError(STOPPED)
            ch.exec_command(command)
            code, error = self._pump(name, ch)
        except Exception as e:  # noqa: BLE001 — 창별 격리
            error = str(e)[:200] or type(e).__name__
        finally:
            if ch is not None:
                with self._lock:
                    self._exec_channels[name].discard(ch)
                ch.close()
        self.emit({"type": "exec_end", "point": name, "exit_code": code, "error": error})

    def _pump(self, name: str, ch: Any) -> tuple[int | None, str | None]:
        deadline = time.monotonic() + self.opts.duration
        buf, size = b"", 0
        while time.monotonic() < deadline:
            try:
                data = ch.recv(65536)
            except socket.timeout:
                data = None
            if data == b"":
                if buf:
                    self._exec_lines(name, [buf])
                # 출력 끝(EOF)이 종료 코드보다 먼저 올 수 있다. 우리가 닫은 채널은 코드가 -1 이다.
                if not ch.closed:
                    ch.status_event.wait(2)
                return (ch.exit_status, None) if ch.exit_status >= 0 else (None, STOPPED)
            if data:
                size += len(data)
                *full, buf = (buf + data).split(b"\n")
                if full:
                    self._exec_lines(name, full)
                if size > MAX_EXEC_CHARS:
                    return None, f"출력이 {MAX_EXEC_CHARS // 1000:,}KB 를 넘어 멈춤"
        return None, f"{self.opts.duration:,}초 안에 끝나지 않아 멈춤"

    def _exec_lines(self, name: str, raw: list[bytes]) -> None:
        self.emit({"type": "lines", "point": name, "lines": [b.decode("utf-8", "replace").rstrip("\r") for b in raw]})
