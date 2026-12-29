"""노드 인스펙터 SSH 수집 — 노드당 접속 1번, 시간 차 측정 1번 + 묶음 스크립트 실행 1번.

- 자격증명은 요청에만 있다(``SshCreds``) — 실행 행(options·로그·사실)·감사에 남기지 않는다.
- 노드·클러스터에 보내는 명령은 ``command_trace.record`` 로 남긴다(관리자만 실행 로그에서 본다).
  묶음 스크립트의 구간 명령은 실행마다 한 번(``노드 N대``), 노드마다는 접속 대상과 감싸는 명령만 남긴다
  — 노드 수 × 구간 수만큼 같은 줄이 쌓이지 않게.
- 스레드 풀은 ``ContextThreadPoolExecutor`` — 명령 기록 sink(contextvar)가 작업 스레드까지 따라간다.
- 실패는 예외로 올리지 않고 노드별 사유로 돌려준다(fail-safe). 판정은 ``evaluate.py``.
"""
from __future__ import annotations

import logging
import shlex
import time
from concurrent.futures import as_completed
from dataclasses import dataclass, field
from typing import Any, Callable, Optional

from app.services import command_trace, ssh_session
from app.services.command_trace import ContextThreadPoolExecutor
from app.services.node_inspector import script as S
from app.services.node_inspector import ssh_parse as P
from app.services.run_control import RunWatch

_log = logging.getLogger(__name__)

CLOCK_EXTRACT = "clock_offset"
MAX_OUTPUT_CHARS = 400_000
HEREDOC = "PEP_INSPECT"
_SUDO_NEEDS_PW = ("a password is required", "a terminal is required", "no tty present", "password is required")


@dataclass
class SshCreds:
    """요청 한 번 동안만 쓰는 접속 정보. ``__repr__`` 에 비밀값이 나오지 않게 한다."""
    username: str
    port: int = 22
    password: Optional[str] = field(default=None, repr=False)
    private_key: Optional[str] = field(default=None, repr=False)
    use_sudo: bool = True

    def target(self, host: str, name: str):
        from app.services.ssh_runner import SSHTarget

        return SSHTarget(host=host, port=self.port, username=self.username, password=self.password or None,
                         private_key=self.private_key or None, name=name)


def ssh_checks(defs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [d for d in defs if "ssh" in (d.get("sources") or [])]


def address_of(fact: dict[str, Any], node: str, how: str) -> Optional[str]:
    """접속 주소 — 설정 ``ssh_address``: internal_ip(K8S InternalIP, 없으면 에이전트 host_ip) | name(노드 이름)."""
    if how == "name":
        return node
    api = fact.get("api") or {}
    agent = fact.get("agent") or {}
    # 노드 추가 전 호스트는 K8S·에이전트 사실이 없고 1단계에서 확인한 주소(``address``)만 있다.
    return api.get("internal_ip") or agent.get("host_ip") or fact.get("address") or None


def wrapper(creds: SshCreds) -> str:
    """스크립트는 표준 입력으로 보낸다(명령 줄 길이·프로세스 목록 노출 없음)."""
    if not creds.use_sudo or creds.username == "root":
        return "bash -s"
    return "sudo -n bash -s"


def sudo_password_command(script_text: str) -> str:
    """sudo 가 비밀번호를 요구할 때 — 표준 입력은 비밀번호 한 줄만 쓰고 스크립트는 인자로 넘긴다.
    sudo 가 비밀번호를 읽지 않더라도 그 줄이 셸 명령으로 실행되지 않게(구간은 모두 ``</dev/null``)."""
    return "sudo -S -p '' bash -c " + shlex.quote(script_text)


def _exec(client, command: str, stdin_text: str, timeout: int) -> tuple[int, str, str]:
    stdin, stdout, stderr = client.exec_command(command, timeout=timeout, get_pty=False)
    if stdin_text:
        stdin.write(stdin_text)
    stdin.channel.shutdown_write()
    from app.services.ssh_runner import _read_tail

    out = _read_tail(stdout, MAX_OUTPUT_CHARS)
    err = _read_tail(stderr, 4000)
    rc = stdout.channel.recv_exit_status()
    return rc, out, err


def collect_node(node: str, host: str, creds: SshCreds, script_text: str, *, connect_timeout: int,
                 exec_timeout: int, want_clock: bool, watch: Optional[RunWatch] = None) -> dict[str, Any]:
    """노드 1대 — {node, ok, error, clock, output, stderr, rc, sudo}. 스레드에서 부른다."""
    import paramiko

    from app.services.ssh_runner import connect_client

    if watch:
        watch.check()

    where = f"{creds.username}@{host}:{creds.port}"
    res: dict[str, Any] = {"node": node, "host": host, "ok": False, "error": None, "clock": None,
                           "output": "", "stderr": "", "rc": None, "sudo": None}
    client = None
    try:
        client = connect_client(creds.target(host, node), connect_timeout)
        if watch:
            watch.attach(client)
        if want_clock:
            command_trace.record("ssh", where, "date +%s%N")
            t0 = time.time()
            rc, out, _err = _exec(client, "date +%s%N", "", min(exec_timeout, 15))
            t1 = time.time()
            try:
                res["clock"] = P.clock_sample(out, t0, t1) if rc == 0 else None
            except P.ParseError as e:
                res["clock_error"] = str(e)
        if script_text:
            cmd = wrapper(creds)
            command_trace.record("ssh", where, f"{cmd} <<'{HEREDOC}'  # 묶음 스크립트(구간 명령은 위 목록)")
            rc, out, err = _exec(client, cmd, script_text, exec_timeout)
            low = err.lower()
            if rc != 0 and cmd.startswith("sudo") and any(k in low for k in _SUDO_NEEDS_PW):
                if creds.password:
                    cmd = sudo_password_command(script_text)
                    command_trace.record("ssh", where, "sudo -S -p '' bash -c '<묶음 스크립트>'  # sudo 비밀번호는 표준 입력(기록 안 함)")
                    rc, out, err = _exec(client, cmd, ssh_session.reveal(creds.password, creds.username, host) + "\n", exec_timeout)
                else:
                    res["error"] = "sudo 에 비밀번호가 필요합니다 — 비밀번호로 접속하거나 sudo 를 끄세요"
                    return res
            res.update({"output": out, "stderr": err, "rc": rc, "sudo": cmd.startswith("sudo")})
        res["ok"] = True
    except paramiko.AuthenticationException as e:
        res["error"] = f"인증 실패: {str(e)[:120]}"
    except (paramiko.SSHException, OSError, TimeoutError) as e:
        msg = str(e)
        res["error"] = ("시간 초과" if "timed out" in msg.lower() or "timeout" in msg.lower() else "연결 실패") + f": {msg[:120]}"
    except Exception as e:  # noqa: BLE001
        res["error"] = f"SSH 수집 오류: {str(e)[:160]}"
    finally:
        if client is not None:
            try:
                client.close()
            except Exception:  # noqa: BLE001
                pass
    return res


def node_facts(res: dict[str, Any], sections: list[dict[str, Any]], defs_by_id: dict[str, dict[str, Any]],
               token: str) -> tuple[dict[str, Any], dict[str, str]]:
    """노드 1대 결과 → (ssh 사실 {check_id: 값}, 검사별 수집 실패 {check_id: 사유})."""
    values: dict[str, Any] = {}
    errors: dict[str, str] = {}
    parts = S.split_output(res.get("output") or "", token)
    for sec in sections:
        cid = sec["check_id"]
        d = defs_by_id[cid]
        got = parts.get(cid)
        if got is None:
            hint = (res.get("stderr") or "").strip().splitlines()[:1]
            errors[cid] = "출력 없음" + (f" — {hint[0][:160]}" if hint else "")
            continue
        if got["rc"] is None:
            errors[cid] = "출력이 끝나지 않음 (시간 초과·잘림)"
            continue
        if got["rc"] == 124:
            errors[cid] = "구간 시간 초과"
            continue
        if got["rc"] == 127:
            errors[cid] = "명령을 찾을 수 없음 — " + (got["out"].splitlines()[-1][:160] if got["out"] else "")
            continue
        try:
            values[cid] = P.parse(d.get("extract"), got["out"], d.get("params") or {})
        except P.ParseError as e:
            errors[cid] = f"출력 해석 실패: {e}"
    return values, errors


def collect(nodes: dict[str, str], defs: list[dict[str, Any]], creds: SshCreds, cfg: dict[str, Any], *,
            peers: "list[str] | dict[str, list[str]]", log: Callable[[str, str], None],
            on_node: Optional[Callable[[str, dict[str, Any]], None]] = None,
            keep_raw: bool = False, watch: Optional[RunWatch] = None) -> dict[str, dict[str, Any]]:
    """``nodes`` = {노드: 접속 주소}. 반환 {노드: {"ssh": {...}, "ssh_errors": {...}} | {"error": 사유}}.
    ``keep_raw`` 면 구간별 원래 출력(앞 4000자)도 ``raw`` 에 싣는다 — 검사 관리의 시험 실행용(저장하지 않음).
    ``peers`` 가 노드별 목록(쌍 검사 표본 ``cross.pair_sample``)이면 ``{peers}`` 만 다른 스크립트를 노드마다 만든다."""
    checks = ssh_checks(defs)
    defs_by_id = {d["check_id"]: d for d in checks}
    token = S.new_token()
    section_timeout = int(cfg.get("ssh_section_timeout") or 30)
    per_node = isinstance(peers, dict) and any("{peers}" in (d.get("command") or "") for d in checks)
    first_peers = (peers.get(next(iter(nodes), ""), []) if isinstance(peers, dict) else list(peers))
    script_text, sections, blocked = S.build(checks, first_peers, token=token, section_timeout=section_timeout)
    scripts: dict[str, str] = {}
    if per_node:
        for n in nodes:
            scripts[n] = S.build(checks, peers.get(n, []), token=token, section_timeout=section_timeout)[0]
    clock_defs = [d for d in checks if d.get("extract") == CLOCK_EXTRACT]
    for cid, why in blocked.items():
        log("error", f"{cid}: {why}")
    if not sections and not clock_defs:
        log("warn", "실행할 SSH 검사 명령이 없습니다")
    # 구간 명령은 실행마다 한 번 — 모든 노드에 같은 스크립트가 나간다.
    for sec in sections:
        note = ""
        if per_node and "{peers}" in (defs_by_id[sec["check_id"]].get("command") or ""):
            note = "  # 이웃 노드 목록은 노드마다 다름(쌍 검사 표본) — 첫 노드 기준"
        command_trace.record("ssh", f"노드 {len(nodes):,}대 · {sec['check_id']}", sec["command"] + note)
    out: dict[str, dict[str, Any]] = {}
    workers = max(1, min(int(cfg.get("ssh_parallel") or 10), len(nodes) or 1))
    samples: dict[str, dict[str, float]] = {}
    clock_err: dict[str, str] = {}
    with ContextThreadPoolExecutor(max_workers=workers) as pool:
        futs = {pool.submit(collect_node, n, host, creds, (scripts.get(n) or script_text) if sections else "",
                            connect_timeout=int(cfg.get("ssh_connect_timeout") or 8),
                            exec_timeout=int(cfg.get("ssh_exec_timeout") or 90),
                            want_clock=bool(clock_defs), watch=watch): n for n, host in nodes.items()}
        for fut in as_completed(futs):
            n = futs[fut]
            try:
                res = fut.result()
            except Exception as e:  # noqa: BLE001
                res = {"node": n, "ok": False, "error": f"SSH 수집 오류: {str(e)[:160]}"}
            if watch:
                watch.check()  # 중지로 끊긴 접속을 SSH 실패로 남기지 않는다
            if not res.get("ok"):
                out[n] = {"error": res.get("error") or "SSH 수집 실패"}
            else:
                values, errors = node_facts(res, sections, defs_by_id, token)
                for cid, why in blocked.items():
                    errors[cid] = why
                out[n] = {"ssh": values, "ssh_errors": errors, "sudo": res.get("sudo")}
                if keep_raw:
                    parts = S.split_output(res.get("output") or "", token)
                    out[n]["raw"] = {cid: {"out": (p.get("out") or "")[:4000], "rc": p.get("rc")} for cid, p in parts.items()}
                    if res.get("stderr"):
                        out[n]["stderr"] = res["stderr"][:2000]
                if res.get("clock"):
                    samples[n] = res["clock"]
                elif clock_defs:
                    clock_err[n] = res.get("clock_error") or "시간을 읽지 못함"
            if on_node:
                on_node(n, out[n])
    for d in clock_defs:
        vals, errs = P.clock_facts(samples, d.get("params") or {})
        for n, v in vals.items():
            out[n].setdefault("ssh", {})[d["check_id"]] = v
        for n, why in {**clock_err, **errs}.items():
            if "ssh_errors" in out.get(n, {}):
                out[n]["ssh_errors"][d["check_id"]] = why
    return out
