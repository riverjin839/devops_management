"""드롭 추적 실행 1회 — 두 번 다시 보낸다.

1차: 노드 전부에서 tcpdump, Cilium 에이전트에서 monitor 를 켜고 실패한 호출을 같은 출발 포트로 다시 보낸다 → SYN 이 온 노드.
2차: 그 노드에만 pwru 를 켜고 한 번 더 보낸다 → 버린 커널 함수·이유. 앞뒤 nstat 차이·rp_filter·CT 를 붙여 판정한다.

노드·단계 하나의 실패는 ``NodeTrace.errors`` 에 남기고 계속한다. 중지·예외에도 tcpdump·pwru·파드는 끝에서 거둔다.
"""
from __future__ import annotations

import logging
import re
import shlex
import time
from concurrent.futures import Future, wait
from dataclasses import dataclass, field, replace
from typing import Any, Callable, Optional

from app.services import tcpdump_multi as TM
from app.services import tcpdump_probe as TP
from app.services.command_trace import ContextThreadPoolExecutor
from app.services.drop_trace import parse as P
from app.services.drop_trace import settings as S
from app.services.drop_trace.kernel import READY_TEXT, PwruPod, pod_manifest
from app.services.inspector.cilium import Cilium
from app.services.kubectl_exec import safe_pod_exec
from app.services.run_control import RunWatch
from app.services.ssh_runner import SSHTarget, _exec_ssh

logger = logging.getLogger(__name__)

MAX_SPORTS = 3
GAP_SEC = 0.5
WARMUP_SEC = 2.0
SETTLE_SEC = 1.0
SSH_READY_SEC = 30
_IFACE_RE = re.compile(r"^[A-Za-z0-9_.:-]{1,40}$")
_SRC_RE = re.compile(r"\bsrc (\d+(?:\.\d+){3})")

Step = Callable[[str, str, str], None]


def fire_test(test: TM.TestSpec, sports: list[int]) -> TM.TestSpec:
    return replace(test, sport=sports[0], count=len(sports), gap=GAP_SEC)


def fire_sec(test: TM.TestSpec) -> int:
    return TM.min_duration(test)


def route_command(host: str) -> str:
    """도착지 IP 와 이 호출이 쓰는 출발지 IP — ``도착지`` 줄 다음에 ``ip route get``."""
    return (f"d=$(getent ahostsv4 {shlex.quote(host)} | awk 'NR==1{{print $1}}'); "
            'echo "$d"; ip -4 route get "$d"')


@dataclass
class TraceNode:
    name: str
    host: str
    k8s: bool
    iface: str = "any"
    sender: bool = False


def pick(captured: list[tuple[str, str, str]], nodes: list[TP.Node], sender: TP.Node, target: TP.Target,
         limit: int) -> list[TraceNode]:
    """지켜볼 노드 — 보내는 노드, 캡처에서 고른 노드(이름·host·인터페이스), 나머지 K8S 노드 순."""
    by_host = {n.ip: n.name for n in nodes}
    out = [TraceNode(by_host.get(sender.ip, sender.name), sender.ip, sender.ip in by_host, sender=True)]
    used = {sender.ip}
    rest = [(n.name, n.ip, "any") for n in TP.pick_nodes(nodes, sender.ip, target, len(nodes))]
    for name, host, iface in [*captured, *rest]:
        if host in used or len(out) > limit:
            continue
        used.add(host)
        out.append(TraceNode(by_host.get(host, name), host, host in by_host, iface))
    return out


@dataclass
class Trace:
    run_id: str
    cluster: Any
    api: Any
    nodes: list[TraceNode]
    total_nodes: int                  # 보내는 노드를 뺀 K8S 노드 수
    test: TM.TestSpec
    sports: list[int]
    target: TP.Target
    cfg: dict[str, Any]
    target_for: Callable[[str], SSHTarget]
    step: Step
    push: Callable[[dict[str, Any]], None]     # 지금까지의 매트릭스
    on_pods: Callable[[Optional[str]], None]   # 추적 파드 네임스페이스 기록(지우면 None)
    watch: RunWatch
    connect_timeout: int = 8
    commands: list[dict[str, str]] = field(default_factory=list)
    client_ip: str = ""
    target_ip: str = ""

    def __post_init__(self) -> None:
        self.test = fire_test(self.test, self.sports)
        self.traces = {n.name: P.NodeTrace(n.name, n.host, n.k8s, n.sender) for n in self.nodes}
        self.sender = next(n for n in self.nodes if n.sender)
        self.calls: list[dict[str, Any]] = []
        self.pool = ContextThreadPoolExecutor(max_workers=min(64, len(self.nodes) * 2 + 2))
        self.cilium = Cilium(self, {"namespace": self.cfg["cilium_namespace"], "daemonset": self.cfg["cilium_daemonset"]})

    # ── 공통 ────────────────────────────────────────────────────────────────

    def _note(self, node: TraceNode, command: str, kind: str = "capture") -> None:
        row = {"point": node.name, "host": node.host, "kind": kind, "command": command, "note": ""}
        if row not in self.commands:
            self.commands.append(row)

    def _join(self, futs: list[Future]) -> None:
        """끝날 때까지 기다리되 중지 요청을 바로 받는다."""
        left = set(futs)
        while left:
            self.watch.check()
            _done, left = wait(left, timeout=0.5)
        for f in futs:
            f.result()

    def _each(self, fn: Callable[[TraceNode], None], nodes: list[TraceNode]) -> None:
        self._join([self.pool.submit(fn, n) for n in nodes])

    def snapshot(self) -> dict[str, Any]:
        lost = {c["sport"] for c in self.calls if c["outcome"] == "no_response"}
        rows = [{"name": t.name, "host": t.host, "arrived": t.arrived, "iface": t.iface,
                 "cells": P.cells(t, len(self.sports), lost), "raw": dict(t.raw), "errors": dict(t.errors)}
                for t in self.traces.values() if not t.sender or t.k8s]
        return {"nodes": rows, "calls": self.calls, "commands": list(self.commands)}

    def _fire(self) -> list[dict[str, Any]]:
        cmd = TM.build_test_command(self.test, self.sports)
        self._note(self.sender, cmd, "test")
        res = _exec_ssh(self.target_for(self.sender.host), cmd, self.connect_timeout, fire_sec(self.test) + 10,
                        max_stdout_chars=20000, cancel_token=self.watch)
        self.watch.check()
        calls = TM.parse_test_output(self.test.method, res.stdout)
        if not calls:
            raise TM.TcpdumpMultiError(f"테스트 호출 출력이 없습니다 — {res.error or res.stderr.strip()[:200] or res.status}")
        time.sleep(SETTLE_SEC)
        return calls

    # ── 1차: 도착 노드 · Cilium ──────────────────────────────────────────────

    def _resolve_route(self) -> None:
        cmd = route_command(self.target.host)
        self._note(self.sender, cmd)
        res = _exec_ssh(self.target_for(self.sender.host), cmd, self.connect_timeout, 15, cancel_token=self.watch)
        self.watch.check()
        first, _, rest = res.stdout.strip().partition("\n")
        m = _SRC_RE.search(rest)
        if not m or not TP._is_ip(first):
            raise TM.TcpdumpMultiError(
                f"{self.sender.name} 에서 {self.target.host} 로 가는 경로를 찾지 못했습니다 — "
                f"{res.error or res.stderr.strip()[:200] or res.stdout.strip()[:200] or '출력 없음'}")
        self.target_ip, self.client_ip = first, m.group(1)

    def _capture(self, node: TraceNode) -> TM.Capture:
        cmd = S.render(self.cfg["tcpdump_cmd"], client_ip=self.client_ip, ports=self.target.ports, iface=node.iface)
        self._note(node, f"sudo -n timeout {self.cfg['max_sec']} {cmd}")
        return TM.Capture(point=TM.Point(role="hop", name=node.name, host=node.host),
                          custom=TM.with_pid(f"exec sudo -n timeout {self.cfg['max_sec']} {cmd}"))

    def _nstat(self, cap: TM.Capture) -> dict[str, int]:
        rc, out, err = TM._exec_short(cap.client, cap.point.host, self.cfg["nstat_cmd"])
        if rc != 0:
            raise TM.TcpdumpMultiError((err or out).strip()[:200] or f"exit {rc}")
        return P.read_nstat(out)

    def _agents(self) -> dict[str, dict[str, Any]]:
        """노드 이름 → Cilium 에이전트 파드. DaemonSet 이 없으면 빈 dict(Cilium 이 아닌 클러스터)."""
        try:
            if self.cilium.daemonset() is None:
                return {}
            return {p["spec"].get("nodeName"): p for p in self.cilium.agent_pods()}
        except Exception as e:  # noqa: BLE001 — Cilium 없이도 나머지로 판정한다
            for t in self.traces.values():
                t.errors["cilium"] = f"Cilium 파드 조회 실패 — {str(e)[:200]}"
            return {}

    def _agent_exec(self, node: TraceNode, pod: dict[str, Any], command: str, timeout: int) -> str:
        from kubernetes import client as k8s

        self._note(node, command)
        # 1.14 이하는 바이너리 이름이 cilium 이다
        script = "c=$(command -v cilium-dbg || command -v cilium); " + re.sub(r"\bcilium(-dbg)? (?=monitor|bpf)", "$c ", command)
        # 접속마다 새 클라이언트 — 공유하면 다른 GET 이 websocket 으로 나간다(inspector/cilium.py 와 같은 이유)
        v1 = k8s.CoreV1Api(k8s.ApiClient(self.api.configuration))
        text, failed = safe_pod_exec(v1, self.cfg["cilium_namespace"], pod["metadata"]["name"], ["sh", "-c", script],
                                     container="cilium-agent", timeout=timeout)
        if failed:
            raise TM.TcpdumpMultiError(failed["reason"])
        return text or ""

    def _monitor(self, node: TraceNode, pod: dict[str, Any]) -> None:
        t = self.traces[node.name]
        sec = int(WARMUP_SEC + fire_sec(self.test) + SETTLE_SEC) + 1
        try:
            text = self._agent_exec(node, pod, f"timeout {sec} {self.cfg['cilium_cmd']}", sec + 15)
            t.cilium, lines = P.read_cilium(text, set(self.sports))
            t.raw["cilium"] = P.clip(lines)
        except Exception as e:  # noqa: BLE001 — 노드별 격리
            t.errors["cilium"] = str(e)[:300]

    def _arrive(self, caps: list[TM.Capture], agents: dict[str, dict[str, Any]]) -> dict[str, dict[str, int]]:
        self.step("arrive", f"도착 노드 0/{len(self.nodes):,}", "running")
        opts = TM.Options(duration=self.cfg["max_sec"])
        ready = TM.open_captures(caps, self.target_for, opts, "", self.connect_timeout)
        for c in caps:
            if c.error:
                self.traces[c.point.name].errors["tcpdump"] = c.error
        if not ready:
            raise TM.TcpdumpMultiError(f"어느 노드에서도 tcpdump 를 시작하지 못했습니다 — {caps[0].point.name}: {caps[0].error}")
        self.watch.check()
        before: dict[str, dict[str, int]] = {}

        def count(cap: TM.Capture) -> None:
            try:
                before[cap.point.name] = self._nstat(cap)
            except Exception as e:  # noqa: BLE001
                self.traces[cap.point.name].errors["nstat"] = str(e)[:300]

        self._join([self.pool.submit(count, c) for c in ready])
        by_name = {n.name: n for n in self.nodes}
        monitors = [self.pool.submit(self._monitor, by_name[name], pod) for name, pod in agents.items() if name in by_name]
        for n in self.nodes:
            if n.name not in agents:
                self.traces[n.name].cilium = []
        time.sleep(WARMUP_SEC)
        self.calls = self._fire()
        self._join([self.pool.submit(c.stop) for c in ready])
        for c in ready:
            P.read_tcpdump(self.traces[c.point.name], TM.parse_packets("\n".join(c.lines)), set(self.sports),
                           by_name[c.point.name].iface)
        arrived = sum(1 for t in self.traces.values() if t.arrived and not t.sender)
        self.step("arrive", f"도착 노드 {arrived:,}", "done")
        self.push(self.snapshot())
        self.step("cilium", "Cilium", "running")
        self._join(monitors)
        errors = [t for t in self.traces.values() if "cilium" in t.errors]
        self.step("cilium", "Cilium", "failed" if errors and len(errors) == len(monitors) else "done")
        self.push(self.snapshot())
        return before

    # ── 2차: 커널 ───────────────────────────────────────────────────────────

    def _ssh_tracer(self, node: TraceNode) -> TM.Capture:
        cmd = shlex.join(S.render_pwru(self.cfg["pwru_cmd"], client_ip=self.client_ip, ports=self.target.ports))
        self._note(node, f"sudo -n timeout {self.cfg['max_sec']} {cmd}")
        cap = TM.Capture(point=TM.Point(role="hop", name=node.name, host=node.host), ready_text=READY_TEXT,
                         custom=TM.with_pid(f"exec sudo -n timeout {self.cfg['max_sec']} {cmd}"))
        cap.open(self.target_for(node.host), TM.Options(), "", self.connect_timeout)
        cap.wait_listening(SSH_READY_SEC)
        if cap.error and cap.err.strip():
            cap.error = cap.err.strip().splitlines()[-1][:300]  # 앞줄은 경고, 사유는 마지막 줄이다
        return cap

    def _pod_tracer(self, node: TraceNode, index: int) -> PwruPod:
        _path, *args = S.render_pwru(self.cfg["pwru_cmd"], client_ip=self.client_ip, ports=self.target.ports)
        self._note(node, shlex.join(["pwru", *args]))
        return PwruPod(self.api, pod_manifest(
            f"pep-drop-trace-{self.run_id[:8]}-{index}", self.run_id, node.name, self.cfg["pod_namespace"],
            self.cfg["pwru_image"], ["pwru", *args], self.cfg["max_sec"]))

    def _kernel(self, targets: list[TraceNode]) -> None:
        source = self.cfg["kernel_source"]
        pods: dict[str, PwruPod] = {}
        ssh: dict[str, TM.Capture] = {}
        use_pod = [n for n in targets if n.k8s and source in ("auto", "pod")]
        for i, n in enumerate(use_pod):
            pods[n.name] = self._pod_tracer(n, i)
        if pods:
            self.on_pods(self.cfg["pod_namespace"])

        def start(node: TraceNode) -> None:
            error = None
            pod = pods.get(node.name)
            if pod:
                error = pod.start(self.cfg["max_sec"] - fire_sec(self.test), self.watch.check)
                if error is None:
                    return
            elif source == "pod":
                error = "K8S 노드가 아니라 추적 파드를 띄울 수 없음"
            if source == "pod":
                self.traces[node.name].errors["pwru"] = error or ""
                return
            cap = ssh[node.name] = self._ssh_tracer(node)
            if cap.error:
                self.traces[node.name].errors["pwru"] = " · ".join(e for e in (error, f"SSH pwru: {cap.error}") if e)

        started: list[Future] = []
        try:
            started = [self.pool.submit(start, n) for n in targets]
            self._join(started)
            live = [n for n in targets if "pwru" not in self.traces[n.name].errors]
            if not live:
                return
            self._fire()

            def collect(node: TraceNode) -> None:
                t = self.traces[node.name]
                try:
                    if node.name in ssh:
                        ssh[node.name].stop()
                        lines = ssh[node.name].lines
                    else:
                        lines = pods[node.name].logs().splitlines()
                    P.read_pwru(t, lines, set(self.sports))
                except Exception as e:  # noqa: BLE001
                    t.errors["pwru"] = str(e)[:300]
            self._each(collect, live)
        finally:
            wait(started)  # 중지해도 뜨는 중이던 파드까지 지운다
            TM.close_captures(list(ssh.values()))
            if pods and all(list(self.pool.map(lambda p: p.delete(), pods.values()))):
                self.on_pods(None)

    # ── 값 ──────────────────────────────────────────────────────────────────

    def _state(self, cap: TM.Capture, before: dict[str, dict[str, int]], agents: dict[str, dict[str, Any]]) -> None:
        t = self.traces[cap.point.name]
        node = next(n for n in self.nodes if n.name == t.name)
        if t.name in before:
            self._note(node, self.cfg["nstat_cmd"])
            try:
                old, new = before[t.name], self._nstat(cap)
                t.counters = {k: max(0, v - old.get(k, 0)) for k, v in new.items()}
                t.raw["nstat"] = "\n".join(f"{k}  {old.get(k, 0):,} → {v:,}  (+{t.counters[k]:,})" for k, v in new.items())
            except Exception as e:  # noqa: BLE001
                t.errors["nstat"] = str(e)[:300]
        devs = ["all", *([t.iface] if _IFACE_RE.match(t.iface) and t.iface not in ("any", "..") else [])]
        cmd = "grep -H . " + " ".join(f"/proc/sys/net/ipv4/conf/{d}/rp_filter" for d in devs)
        self._note(node, cmd)
        try:
            _rc, out, err = TM._exec_short(cap.client, cap.point.host, cmd)
            got = {m[1]: int(m[2]) for m in re.finditer(r"/conf/([^/]+)/rp_filter:(\d+)", out)}
            if "all" not in got:
                raise TM.TcpdumpMultiError((err or out).strip()[:200] or "출력 없음")
            t.rp_filter = (got["all"], got.get(t.iface))
            t.raw["rp_filter"] = out.strip()
        except Exception as e:  # noqa: BLE001
            t.errors["rp_filter"] = str(e)[:300]
        if t.arrived and t.name in agents:
            try:
                out = self._agent_exec(node, agents[t.name], f"cilium-dbg bpf ct list global | grep -F '{self.client_ip}:' | head -200", 30)
                rows = [ln for ln in out.splitlines() if any(f"{self.client_ip}:{p} " in ln for p in self.sports)]
                t.ct, t.raw["ct"] = len(rows), P.clip(rows)
            except Exception as e:  # noqa: BLE001
                t.errors["ct"] = str(e)[:300]
        elif t.name not in agents:
            t.ct = 0

    # ── 실행 ────────────────────────────────────────────────────────────────

    def run(self) -> dict[str, Any]:
        """→ {result, verdict}. 중지되면 ``RunCancelled``."""
        caps: list[TM.Capture] = []
        try:
            self._resolve_route()
            self.push(self.snapshot())
            caps = [self._capture(n) for n in self.nodes]
            agents = self._agents()
            before = self._arrive(caps, agents)
            lost = any(c["outcome"] == "no_response" for c in self.calls)
            kernel_on = self.cfg["kernel_source"] != "off"
            targets = [n for n in self.nodes if not n.sender or n.k8s]
            if self.cfg["kernel_nodes"] == "arrived":
                targets = [n for n in targets if self.traces[n.name].arrived]
            if kernel_on and lost and targets:
                self.step("kernel", f"커널 {len(targets):,}", "running")
                self._kernel(targets)
                ok = sum(1 for n in targets if "pwru" not in self.traces[n.name].errors)
                self.step("kernel", f"커널 {ok:,}/{len(targets):,}", "done" if ok else "failed")
            else:
                self.step("kernel", "커널", "done")
            for t in self.traces.values():
                if t.drops is None and "pwru" not in t.errors:
                    t.drops = []
            self.push(self.snapshot())
            self.step("counter", "카운터", "running")
            self._join([self.pool.submit(self._state, c, before, agents) for c in caps if c.client is not None])
            self.step("counter", "카운터", "done")
            self.step("verdict", "판정", "running")
            watched = [n for n in self.nodes if n.k8s and not n.sender]
            verdict = P.verdict(list(self.traces.values()), self.calls, watched=len(watched), total_nodes=self.total_nodes,
                                xdp=self._xdp(), kernel_on=kernel_on)
            self.step("verdict", "판정", "done")
            for t in self.traces.values():  # 접속 실패로 끝내 못 모은 칸이 「수집 중」으로 남지 않게
                for stage in ("nstat", "rp_filter", "ct"):
                    if "tcpdump" in t.errors:
                        t.errors.setdefault(stage, t.errors["tcpdump"])
            return {"result": self.snapshot(), "verdict": verdict}
        finally:
            TM.close_captures(caps)
            self.pool.shutdown(wait=False)

    def _xdp(self) -> bool:
        try:
            return self.cilium.config().get("bpf-lb-acceleration", "disabled") not in ("", "disabled")
        except Exception as e:  # noqa: BLE001 — 판정 문구만 달라진다
            logger.warning("cilium-config 조회 실패: %s", e)
            return False
