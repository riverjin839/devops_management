"""실행기 4종 — Bash(SSH) · Ansible · Python · K8S API. 모두 **조회 전용**이고 fail-safe 다.

각 실행기는 항목 묶음을 받아 ``{item_key: [관찰]}`` 을 돌려준다. 관찰 = ``{name, raw, rc}`` 또는 ``{name, error}``
(노드 대상은 노드마다 1개, 클러스터 대상은 1개). Python 내장 판정기는 판정까지 끝낸 결과(``verdict``)를 돌려준다.
판정(``evaluate.judge``)은 서비스가 한다.

- Bash    : 노드마다 SSH 접속 1번 — 항목 명령을 묶음 스크립트 하나로(``node_inspector/script.py`` 재사용, 쓰기 명령 차단).
- Ansible : 임시 인벤토리(노드 InternalIP)·플레이북으로 ``ansible-playbook`` 1번. 읽기 모듈만 허용, 마지막 작업의
            결과를 표식 줄(base64 JSON)로 받아 노드별로 나눈다. 실행 파일·sshpass 가 없으면 사유와 함께 오류.
- Python  : 내장 판정기(라이프사이클 판정기 레지스트리) 또는 사용자 코드 ``check(ctx)`` 를 PEP 워커의 격리
            하위 프로세스(``python3 -I``)에서 시간 제한과 함께 실행(가져오기 허용 목록 — 실수 방지 장치).
- K8S API : GET 만. Secret 경로는 막는다. 응답 JSON 을 그대로 관찰값으로.

SSH 자격증명은 요청에만 있고 저장하지 않는다. 노드·클러스터로 나가는 명령은 ``command_trace.record`` 로 남긴다.
"""
from __future__ import annotations

import ast
import base64
import json
import os
import re
import shutil
import subprocess
import tempfile
from concurrent.futures import as_completed
from fnmatch import fnmatch
from types import SimpleNamespace
from typing import Any, Callable, Optional

import yaml
from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.services import command_trace, ssh_session
from app.services.playbook_executor import _run_streaming
from app.services.run_control import RunWatch

Log = Callable[[str, str], None]
Obs = dict[str, Any]
Emit = Callable[[dict[str, Any]], None]


class RunCtx:
    """실행 1회 문맥 — DB·클러스터·로그·실행기 설정·SSH 접속 정보(요청에만) + K8S 노드 목록 캐시.

    ``emit`` 은 진행 이벤트(여러 스레드에서 부른다), ``finish(항목, 관찰)`` 은 항목 하나가 끝났을 때 — 둘 다 없어도 된다.
    """

    def __init__(self, db: Session, cluster: Cluster, cfg: dict[str, dict[str, Any]], log: Log,
                 creds: Any = None, watch: Optional[RunWatch] = None, options: Optional[dict[str, Any]] = None,
                 emit: Emit = lambda _ev: None, finish: Callable[[Any, Any], None] = lambda _it, _got: None) -> None:
        self.db = db
        self.cluster = cluster
        self.cfg = cfg
        self.log = log
        self.creds = creds
        self.watch = watch
        self.options = options or {}   # 구축 화면이 시작한 실행의 작업·대상 노드
        self.emit = emit
        self.finish = finish
        self._nodes: Optional[tuple[dict[str, dict], Optional[str]]] = None

    def begin(self, it: Any) -> None:
        """항목 하나를 시작한다 — 중지 요청이 왔으면 여기서 멈춘다."""
        self.check_cancel()
        self.emit({"type": "item", "key": it.key, "status": "running"})

    def check_cancel(self) -> None:
        if self.watch:
            self.watch.check()

    def nodes(self) -> tuple[dict[str, dict], Optional[str]]:
        """{노드: K8S 사실} — 첫 호출 때만 조회한다."""
        if self._nodes is None and self.options.get("build_run"):
            from app.services.inspector.cluster_build import inventory_nodes

            self._nodes = inventory_nodes(self)
        if self._nodes is None:
            from app.services.node_inspector.collect import fetch_api_nodes

            api, err = fetch_api_nodes(self.cluster, "all")
            self._nodes = (api or {}, err)
            self.log("info", f"대상 노드 {len(api or {}):,}대" if api else (err or "노드 없음"))
        return self._nodes


def targets(nodes: dict[str, dict], glob: Optional[str]) -> list[str]:
    pats = [p.strip() for p in (glob or "").replace("\n", ",").split(",") if p.strip()]
    names = sorted(nodes)
    return [n for n in names if any(fnmatch(n, p) for p in pats)] if pats else names


def _no_nodes(items: list[Any], why: str) -> dict[str, list[Obs]]:
    return {it.key: [{"name": "-", "error": why}] for it in items}


def _each(ctx: RunCtx, items: list[Any], one: Callable[[Any], Any]) -> dict[str, Any]:
    """항목을 하나씩 돌리며 끝날 때마다 알린다."""
    out: dict[str, Any] = {}
    for it in items:
        ctx.begin(it)
        out[it.key] = one(it)
        ctx.finish(it, out[it.key])
    return out


# ── Bash(SSH) ─────────────────────────────────────────────────────────────────

def run_bash(ctx: RunCtx, items: list[Any]) -> dict[str, list[Obs]]:
    from app.services.node_inspector import script as S
    from app.services.node_inspector.ssh_collect import collect_node

    cfg = ctx.cfg["bash"]
    if ctx.creds is None:
        return _no_nodes(items, "SSH 접속 정보 없음 — 실행할 때 사용자·비밀번호(또는 키)를 넣으세요")
    nodes, err = ctx.nodes()
    if not nodes:
        return _no_nodes(items, err or "대상 노드 없음")
    token = S.new_token()
    blocked: dict[str, str] = {}
    per_node: dict[str, list[Any]] = {}
    for it in items:
        why = S.validate_command(it.spec.get("command"))
        if why:
            blocked[it.key] = "조회 전용이 아닌 명령이라 실행하지 않음: " + ", ".join(why)
            continue
        for n in targets(nodes, it.node_glob):
            per_node.setdefault(n, []).append(it)
    out: dict[str, list[Obs]] = {k: [{"name": "-", "error": v}] for k, v in blocked.items()}
    for k, v in blocked.items():
        ctx.log("error", f"{k}: {v}")
    if not per_node:
        return out
    for it in items:
        if it.key not in blocked:
            ctx.begin(it)
            command_trace.record("ssh", f"노드 · {it.key}", it.spec.get("command") or "")

    def progress(node: str, status: str) -> None:
        ctx.emit({"type": "node", "name": node, "status": status, "total": len(per_node), "commands": len(per_node[node])})

    def one(node: str) -> tuple[str, dict[str, Any], list[Any]]:
        its = per_node[node]
        progress(node, "running")
        text, _secs, _blk = S.build([{"check_id": it.key, "command": it.spec.get("command")} for it in its], [],
                                    token=token, section_timeout=cfg["section_timeout"])
        host = node if cfg["address"] == "name" else (nodes[node].get("internal_ip") or node)
        return node, collect_node(node, host, ctx.creds, text, connect_timeout=cfg["connect_timeout"],
                                  exec_timeout=cfg["exec_timeout"], want_clock=False, watch=ctx.watch), its

    with command_trace.ContextThreadPoolExecutor(max_workers=max(1, min(cfg["parallel"], len(per_node)))) as pool:
        futs = [pool.submit(one, n) for n in per_node]
        for fut in as_completed(futs):
            node, res, its = fut.result()
            ctx.check_cancel()  # 중지로 끊긴 접속을 SSH 실패로 남기지 않는다
            progress(node, "done" if res.get("ok") else "failed")
            if not res.get("ok"):
                ctx.log("warn", f"{node}: {res.get('error')}")
                for it in its:
                    out.setdefault(it.key, []).append({"name": node, "error": res.get("error") or "SSH 실패"})
                continue
            parts = S.split_output(res.get("output") or "", token)
            for it in its:
                p = parts.get(it.key)
                if p is None:
                    out.setdefault(it.key, []).append({"name": node, "error": "출력 없음(스크립트 중단)"})
                else:
                    out.setdefault(it.key, []).append({"name": node, "raw": p.get("out") or "", "rc": p.get("rc")})
            ctx.log("info", f"{node}: 항목 {len(its):,}개 수집")
    return out


# ── Ansible ───────────────────────────────────────────────────────────────────

ANSIBLE_MODULES = {
    "command", "shell", "setup", "stat", "slurp", "package_facts", "service_facts", "getent", "find",
    "debug", "set_fact", "assert", "fail", "wait_for_connection", "ping", "uri",
}
_TASK_KEYWORDS = {
    "name", "register", "changed_when", "failed_when", "ignore_errors", "when", "vars", "args", "tags",
    "become", "become_user", "check_mode", "no_log", "loop", "with_items", "loop_control", "until", "retries",
    "delay", "environment", "timeout",
}
_FORBIDDEN_TASK_KEYS = {"delegate_to", "local_action", "include_tasks", "import_tasks", "include_role",
                        "import_role", "block", "rescue", "always", "notify", "run_once"}


def _module_of(task: dict[str, Any]) -> Optional[str]:
    mods = [k for k in task if k not in _TASK_KEYWORDS]
    return mods[0] if len(mods) == 1 else None


def validate_ansible(tasks_yaml: Optional[str]) -> tuple[list[dict[str, Any]], list[str]]:
    """(작업 목록, 금지 사유). 읽기 모듈만 — command/shell 은 Bash 와 같은 쓰기 명령 검사를 거친다."""
    from app.services.node_inspector.script import validate_command

    try:
        tasks = yaml.safe_load(tasks_yaml or "")
    except yaml.YAMLError as e:
        mark = getattr(e, "problem_mark", None)
        return [], [f"YAML 오류{f' {mark.line + 1}행' if mark else ''}: {getattr(e, 'problem', None) or e}"]
    if isinstance(tasks, dict) and isinstance(tasks.get("tasks"), list):
        tasks = tasks["tasks"]
    if isinstance(tasks, list) and tasks and isinstance(tasks[0], dict) and "hosts" in tasks[0]:
        tasks = tasks[0].get("tasks") or []
    if not isinstance(tasks, list) or not tasks or not all(isinstance(t, dict) for t in tasks):
        return [], ["작업(task) 목록이 아님 — `- name: …` 형식의 목록이어야 합니다"]
    errs: list[str] = []
    for i, t in enumerate(tasks, 1):
        bad = _FORBIDDEN_TASK_KEYS & set(t)
        if bad:
            errs.append(f"{i}번 작업: 허용 안 됨 {', '.join(sorted(bad))}")
            continue
        mod = _module_of(t)
        if mod is None:
            errs.append(f"{i}번 작업: 모듈을 하나만 지정")
            continue
        short = mod.split(".")[-1]
        if not (mod == short or mod.startswith("ansible.builtin.")) or short not in ANSIBLE_MODULES:
            errs.append(f"{i}번 작업: 읽기 전용 모듈이 아님 {mod}")
            continue
        if short == "uri" and str((t[mod] or {}).get("method", "GET")).upper() != "GET":
            errs.append(f"{i}번 작업: uri 는 GET 만")
        if short in ("command", "shell"):
            arg = t[mod]
            cmd = arg.get("cmd") or arg.get("argv") if isinstance(arg, dict) else arg
            cmd = " ".join(cmd) if isinstance(cmd, list) else str(cmd or "")
            why = validate_command(cmd)
            if why:
                errs.append(f"{i}번 작업: 조회 전용이 아닌 명령 — {', '.join(why)}")
    return tasks, errs


def _ansible_play(tasks: list[dict[str, Any]], token: str, become: bool) -> str:
    tasks = [dict(t) for t in tasks]
    tasks[-1]["register"] = "pep_out"
    tasks[-1].setdefault("ignore_errors", True)
    tasks.append({"name": "pep result", "ansible.builtin.debug": {
        "msg": "@@" + token + " {{ inventory_hostname }} {{ pep_out | to_json | b64encode }}@@"}})
    return yaml.safe_dump([{"hosts": "all", "gather_facts": False, "become": become, "tasks": tasks}],
                          allow_unicode=True, sort_keys=False)


def _ansible_obs(name: str, payload: dict[str, Any]) -> Obs:
    if payload.get("unreachable"):
        return {"name": name, "error": f"접속 실패: {str(payload.get('msg') or '')[:160]}"}
    if "stdout" in payload:
        return {"name": name, "raw": payload.get("stdout") or "", "rc": payload.get("rc")}
    if payload.get("failed") and payload.get("msg"):
        return {"name": name, "error": f"작업 실패: {str(payload['msg'])[:200]}"}
    return {"name": name, "raw": payload, "rc": payload.get("rc", 0)}


def run_ansible(ctx: RunCtx, items: list[Any]) -> dict[str, list[Obs]]:
    from app.services.node_inspector.script import new_token

    cfg = ctx.cfg["ansible"]
    binary = shutil.which(cfg["binary"])
    if binary is None:
        return _no_nodes(items, f"{cfg['binary']} 실행 파일 없음 — 실행기 탭에서 경로 확인")
    if ctx.creds is None:
        return _no_nodes(items, "SSH 접속 정보 없음 — 실행할 때 사용자·비밀번호(또는 키)를 넣으세요")
    if ctx.creds.password and not ctx.creds.private_key and shutil.which("sshpass") is None:
        return _no_nodes(items, "비밀번호 접속에 필요한 sshpass 가 워커에 없음 — 키로 접속하세요")
    nodes, err = ctx.nodes()
    if not nodes:
        return _no_nodes(items, err or "대상 노드 없음")

    def one(it: Any) -> list[Obs]:
        tasks, errs = validate_ansible(it.spec.get("tasks"))
        if errs:
            ctx.log("error", f"{it.key}: {'; '.join(errs)[:300]}")
            return [{"name": "-", "error": "; ".join(errs)[:300]}]
        hosts = targets(nodes, it.node_glob)
        return ansible_once(ctx, cfg, binary, it, tasks, {h: nodes[h] for h in hosts}, new_token()) if hosts else []

    return _each(ctx, items, one)


def ansible_once(ctx: RunCtx, cfg: dict[str, Any], binary: str, it: Any, tasks: list[dict[str, Any]],
                  hosts: dict[str, dict], token: str) -> list[Obs]:
    creds = ctx.creds
    with tempfile.TemporaryDirectory(prefix="pep-insp-") as tmp:
        inv: dict[str, Any] = {"all": {"hosts": {}, "vars": {
            "ansible_user": creds.username, "ansible_port": creds.port,
            "ansible_ssh_common_args": "-o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null"}}}
        for h, fact in hosts.items():
            inv["all"]["hosts"][h] = {"ansible_host": fact.get("internal_ip") or h}
        secret_vars: dict[str, Any] = {}
        if creds.private_key:
            key_path = os.path.join(tmp, "id")
            with open(key_path, "w") as f:
                f.write(creds.private_key.strip() + "\n")
            os.chmod(key_path, 0o600)
            inv["all"]["vars"]["ansible_ssh_private_key_file"] = key_path
        if creds.password:
            try:
                password = ssh_session.reveal(creds.password, creds.username, None)
            except ssh_session.SessionCredentialError as e:
                return [{"name": h, "error": str(e)} for h in hosts]
            secret_vars = {"ansible_password": password, "ansible_become_password": password}
        paths = {"inv": os.path.join(tmp, "inv.yml"), "play": os.path.join(tmp, "play.yml"),
                 "vars": os.path.join(tmp, "vars.json")}
        become = bool(creds.use_sudo and creds.username != "root")
        for key, body in (("inv", yaml.safe_dump(inv)), ("play", _ansible_play(tasks, token, become)),
                          ("vars", json.dumps(secret_vars))):
            with open(paths[key], "w") as f:
                f.write(body)
        os.chmod(paths["vars"], 0o600)
        cmd = [binary, "-i", paths["inv"], paths["play"], "-e", "@" + paths["vars"], "-f", str(cfg["forks"])]
        command_trace.record("ansible", f"노드 {len(hosts):,}대 · {it.key}",
                             [f"ansible-playbook -i <노드 {len(hosts):,}대> play.yml  # 작업:"]
                             + [f"  {_module_of(t)}: {json.dumps(t.get(_module_of(t)), ensure_ascii=False)[:200]}"
                                for t in tasks])
        env = {**os.environ, "ANSIBLE_STDOUT_CALLBACK": "default", "ANSIBLE_HOST_KEY_CHECKING": "False",
               "ANSIBLE_NOCOLOR": "1", "ANSIBLE_RETRY_FILES_ENABLED": "False", "ANSIBLE_LOCAL_TEMP": tmp}
        try:
            proc, outcome = _run_streaming(cmd, env, cfg["timeout"], None, lambda: bool(ctx.watch and ctx.watch.cancelled), cwd=tmp)
        except OSError as e:
            return [{"name": h, "error": f"ansible 실행 실패: {str(e)[:160]}"} for h in hosts]
        ctx.check_cancel()
        if outcome == "timeout":
            return [{"name": h, "error": f"ansible 시간 초과({cfg['timeout']}초)"} for h in hosts]
    marker = re.compile(r"@@" + re.escape(token) + r" (\S+) ([A-Za-z0-9+/=]+)@@")
    got: dict[str, Obs] = {}
    for m in marker.finditer(proc.stdout or ""):
        try:
            payload = json.loads(base64.b64decode(m.group(2)).decode("utf-8", "replace"))
        except (ValueError, TypeError):
            continue
        got[m.group(1)] = _ansible_obs(m.group(1), payload if isinstance(payload, dict) else {"stdout": str(payload)})
    obs = []
    tail = (proc.stdout or proc.stderr or "").strip().splitlines()[-1:] or [""]
    for h in hosts:
        if h in got:
            obs.append(got[h])
        else:
            unreachable = re.search(re.escape(h) + r".*UNREACHABLE!.*?\"msg\": \"([^\"]*)", proc.stdout or "", re.S)
            why = f"접속 실패: {unreachable.group(1)[:160]}" if unreachable else f"결과 없음 (rc {proc.returncode}) {tail[0][:160]}"
            obs.append({"name": h, "error": why})
    return obs


# ── Python ────────────────────────────────────────────────────────────────────

PY_IMPORTS = {"json", "re", "math", "statistics", "datetime", "ipaddress", "collections", "itertools",
              "functools", "string", "time", "decimal", "fractions"}
_PY_FORBIDDEN_NAMES = {"open", "exec", "eval", "compile", "__import__", "input", "breakpoint", "globals",
                       "locals", "vars", "getattr", "setattr", "delattr"}

_PY_RUNNER = r"""
import json, sys
ctx = json.loads(sys.stdin.read())
ns = {}
exec(compile(ctx.pop("__source__"), "<inspector>", "exec"), ns)
fn = ns.get("check")
if fn is None:
    raise SystemExit("check(ctx) 함수가 없음")
res = fn(ctx)
sys.stdout.write("\n@@PEP_RESULT@@" + json.dumps(res, ensure_ascii=False, default=str))
"""


def validate_python(source: Optional[str]) -> list[str]:
    """금지 사유 — 가져오기 허용 목록·위험 이름. 실수 방지 장치이지 보안 경계가 아니다(편집은 관리자만)."""
    if not source or not source.strip():
        return ["코드가 비어 있음"]
    try:
        tree = ast.parse(source)
    except SyntaxError as e:
        return [f"문법 오류 {e.lineno}행: {e.msg}"]
    errs: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            mods = [a.name.split(".")[0] for a in node.names]
        elif isinstance(node, ast.ImportFrom):
            mods = [(node.module or "").split(".")[0]]
        else:
            mods = []
        for m in mods:
            if m not in PY_IMPORTS:
                errs.append(f"{node.lineno}행: 허용 안 된 import {m}")
        if isinstance(node, ast.Name) and node.id in _PY_FORBIDDEN_NAMES:
            errs.append(f"{node.lineno}행: 사용 금지 {node.id}")
        if isinstance(node, ast.Attribute) and node.attr.startswith("__"):
            errs.append(f"{node.lineno}행: 사용 금지 {node.attr}")
    if not any(isinstance(n, ast.FunctionDef) and n.name == "check" for n in tree.body):
        errs.append("check(ctx) 함수가 없음")
    return list(dict.fromkeys(errs))


def run_python(ctx: RunCtx, items: list[Any]) -> dict[str, Any]:
    """{key: {"verdict": {...}}} (내장) | {key: [관찰]} (사용자 코드)."""
    from app.services.lifecycle import probes as P

    cfg = ctx.cfg["python"]
    pctx = P.Ctx(ctx.db, ctx.cluster, ctx.log, ctx.options)

    def one(it: Any) -> Any:
        spec = it.spec or {}
        if spec.get("builtin"):
            # 이 클러스터만 다른 기준 값은 공통 값 위에 덮는다.
            own = next((c.get("params") or {} for c in spec.get("cluster_params") or []
                        if str(c.get("cluster_id")) == str(ctx.cluster.id)), {})
            check = SimpleNamespace(probe=spec["builtin"], params={**(spec.get("params") or {}), **own}, node_mode=None)
            r = P.run_probe(pctx, check)
            status = {"pending": "error"}.get(r["status"], r["status"])
            nodes = [{"name": n.get("name", "-"), "value": str(n.get("value") or "")[:200],
                      "status": status} for n in r.get("nodes") or []]
            return {"verdict": {"status": status, "value": r["evidence"], "nodes": nodes}}
        errs = validate_python(spec.get("source"))
        if errs:
            return [{"name": ctx.cluster.name, "error": "; ".join(errs)[:300]}]
        nodes, _err = ctx.nodes() if it.target == "node" else ({}, None)
        payload = {"__source__": spec["source"], "cluster": ctx.cluster.name, "params": spec.get("params") or {},
                   "nodes": [{"name": n, **f} for n, f in nodes.items()] if nodes else []}
        return [_python_once(ctx, cfg, it, payload)]

    return _each(ctx, items, one)


def _python_once(ctx: RunCtx, cfg: dict[str, Any], it: Any, payload: dict[str, Any]) -> Obs:
    interp = shutil.which(cfg["interpreter"])
    name = ctx.cluster.name
    if interp is None:
        return {"name": name, "error": f"{cfg['interpreter']} 실행 파일 없음"}
    command_trace.record("python", f"PEP 워커 · {it.key}", f"{cfg['interpreter']} -I -c <runner>  # check(ctx) 실행")
    try:
        with subprocess.Popen([interp, "-I", "-c", _PY_RUNNER], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                              text=True, env={"PATH": os.environ.get("PATH", ""), "LANG": "C.UTF-8"}) as proc:
            if ctx.watch:
                ctx.watch.attach(proc)
            try:
                stdout, stderr = proc.communicate(json.dumps(payload, default=str), timeout=cfg["timeout"])
            except subprocess.TimeoutExpired:
                proc.kill()
                return {"name": name, "error": f"시간 초과({cfg['timeout']}초)"}
    except OSError as e:
        return {"name": name, "error": f"실행 실패: {str(e)[:160]}"}
    ctx.check_cancel()
    head, sep, tail = stdout.rpartition("@@PEP_RESULT@@")
    if proc.returncode != 0 or not sep:
        last = (stderr or stdout).strip().splitlines()[-1:] or [f"rc {proc.returncode}"]
        return {"name": name, "error": last[0][:300]}
    try:
        value = json.loads(tail)
    except ValueError:
        value = tail
    if isinstance(value, (dict, list)):
        return {"name": name, "raw": value, "rc": 0}
    return {"name": name, "raw": "" if value is None else str(value), "rc": 0}


# ── K8S API ───────────────────────────────────────────────────────────────────

_SECRET_PATH = re.compile(r"(^|/)secrets(/|\?|$)|/serviceaccounts/[^/]+/token|/tokenreviews|/proxy(/|$)", re.I)


def validate_k8s_path(path: Optional[str]) -> list[str]:
    p = (path or "").strip()
    if not p.startswith("/"):
        return ["경로는 / 로 시작해야 합니다 (예: /api/v1/nodes)"]
    if _SECRET_PATH.search(p):
        return ["Secret·토큰·proxy 경로는 조회하지 않습니다"]
    if any(c in p for c in " \n\t"):
        return ["경로에 공백이 있음"]
    return []


def run_k8s_api(ctx: RunCtx, items: list[Any]) -> dict[str, list[Obs]]:
    cfg = ctx.cfg["k8s_api"]
    name = ctx.cluster.name
    try:
        from app.routers import k8s_resources as KR

        api = KR._api_client(ctx.cluster)
    except Exception as e:  # noqa: BLE001
        why = str(getattr(e, "detail", None) or e)[:200]
        return _no_nodes(items, f"K8S 접속 실패: {why}")
    cache: dict[str, Obs] = {}

    def one(it: Any) -> list[Obs]:
        path = str((it.spec or {}).get("path") or "").strip()
        errs = validate_k8s_path(path)
        if errs:
            return [{"name": name, "error": errs[0]}]
        if path not in cache:
            cache[path] = _k8s_get(api, name, path, cfg["timeout"])
        return [{**cache[path], "name_path": (it.spec or {}).get("name_path")}]

    return _each(ctx, items, one)


class K8sGetError(Exception):
    def __init__(self, status: Optional[int], message: str) -> None:
        super().__init__(message)
        self.status = status


def k8s_fetch(api: Any, name: str, path: str, timeout: int) -> Any:
    """GET 1번 — JSON 이면 해석한 값, 아니면 문자열. 실패는 K8sGetError."""
    resource, _, query = path.partition("?")
    params = [tuple(kv.split("=", 1)) if "=" in kv else (kv, "") for kv in query.split("&") if kv]
    command_trace.record("k8s-api", name, f"GET {path}")
    try:
        from urllib.parse import unquote

        resp = api.call_api(resource, "GET", query_params=[(k, unquote(v)) for k, v in params],
                            auth_settings=["BearerToken"], _preload_content=False, _return_http_data_only=True,
                            _request_timeout=timeout)
        body = resp.data.decode("utf-8", "replace") if isinstance(resp.data, bytes) else str(resp.data)
    except Exception as e:  # noqa: BLE001
        status = getattr(e, "status", None)
        reason = getattr(e, "reason", None) or str(e)
        raise K8sGetError(status, f"GET {resource} 실패{f' {status}' if status else ''}: {str(reason)[:200]}") from e
    try:
        return json.loads(body)
    except ValueError:
        return body


def _k8s_get(api: Any, name: str, path: str, timeout: int) -> Obs:
    try:
        return {"name": name, "raw": k8s_fetch(api, name, path, timeout), "rc": 0}
    except K8sGetError as e:
        return {"name": name, "error": str(e)}


RUNNERS: dict[str, Callable[[RunCtx, list[Any]], dict[str, Any]]] = {
    "bash": run_bash, "ansible": run_ansible, "python": run_python, "k8s_api": run_k8s_api,
}


def validate_spec(executor: str, spec: dict[str, Any]) -> list[str]:
    """저장 전 검사 — 화면 편집기·파일 가져오기·API 가 같은 검사를 쓴다."""
    from app.services.node_inspector.script import validate_command

    if executor == "bash":
        cmd = str(spec.get("command") or "")
        if not cmd.strip():
            return ["명령이 비어 있음"]
        return [f"조회 전용이 아닌 명령: {w}" for w in validate_command(cmd)]
    if executor == "ansible":
        return validate_ansible(spec.get("tasks"))[1]
    if executor == "python":
        if spec.get("builtin"):
            from app.services.lifecycle.probes import PROBES

            return [] if spec["builtin"] in PROBES else [f"알 수 없는 내장 판정기 {spec['builtin']}"]
        return validate_python(spec.get("source"))
    if executor == "k8s_api":
        return validate_k8s_path(spec.get("path"))
    return [f"알 수 없는 실행기 {executor}"]
