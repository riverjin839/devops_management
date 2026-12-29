"""실행기 — 대상 1개에 작업을 보내고 ``(성공, 결과 한 줄)`` 을 돌려준다. 예외는 호출자가 실패로 받는다."""
from __future__ import annotations

import time
from datetime import datetime, timezone
from types import SimpleNamespace
from typing import Any

from kubernetes import client as k8s
from kubernetes.stream import stream as k8s_stream

from app.services import command_trace
from app.services.injector import catalog as CAT
from app.services.inspector import executors as IEX
from app.services.k8s_client_pool import get_api_client
from app.services.node_inspector.script import new_token
from app.services.node_inspector.ssh_collect import SshCreds, collect_node
from app.services.run_control import RunWatch

Outcome = tuple[bool, str]


def script_of(command: str, limit: int) -> str:
    """노드에서 ``limit`` 초가 지나면 명령을 끝낸다. 중간 명령이 실패하면 멈춘다.

    함수로 감싸 표준 입력(스크립트 자체)을 명령이 읽어 가지 않게 한다.
    """
    tag = f"PEP_JOB_{new_token()}"
    return (f"timeout -k 10 {int(limit)} bash -s <<'{tag}'\n"
            f"set -eo pipefail\npep_job() {{\n{command}\n}}\npep_job </dev/null\n{tag}\n")


def _last_line(*texts: str) -> str:
    for text in texts:
        lines = (text or "").strip().splitlines()
        if lines:
            return lines[-1][:300]
    return ""


def _exit_text(rc: Any, *texts: str) -> str:
    detail = _last_line(*texts)
    return f"종료 코드 {rc}" + (f" — {detail}" if detail else "")


def run_bash(job: Any, node: dict[str, Any], creds: SshCreds, cfg: dict[str, Any], watch: RunWatch) -> Outcome:
    command = CAT.render(job.spec["command"], job.params or [])
    host = node["name"] if cfg["address"] == "name" else (node.get("ip") or node["name"])
    command_trace.record("ssh", f"{creds.username}@{host}:{creds.port}", command)
    t0 = time.monotonic()
    # 접속 쪽 제한(무응답 시간)은 노드의 timeout 보다 늦게 걸리게 여유를 둔다.
    res = collect_node(node["name"], host, creds, script_of(command, job.timeout), connect_timeout=cfg["connect_timeout"],
                       exec_timeout=job.timeout + 20, want_clock=False, watch=watch)
    over = time.monotonic() - t0 >= job.timeout
    if res["ok"] and (res["rc"] == 124 or (res["rc"] == 137 and over)):
        return False, f"시간 초과({job.timeout:,}초) — 노드의 명령을 끝냄"
    if not res["ok"]:
        if over:
            return False, f"시간 초과({job.timeout:,}초) — 노드에서 명령이 계속 돌고 있을 수 있음"
        return False, res["error"] or "SSH 실패"
    if res["rc"] != 0:
        return False, _exit_text(res["rc"], res["stderr"], res["output"])
    return True, _last_line(res["output"]) or "완료"


def run_ansible(job: Any, node: dict[str, Any], creds: SshCreds, cfg: dict[str, Any], ctx: IEX.RunCtx) -> Outcome:
    import shutil

    binary = shutil.which(cfg["binary"])
    if binary is None:
        return False, f"{cfg['binary']} 실행 파일 없음"
    if creds.password and not creds.private_key and shutil.which("sshpass") is None:
        return False, "비밀번호 접속에 필요한 sshpass 가 없음 — 키로 접속하세요"
    tasks, errs = CAT.ansible_tasks(CAT.render(job.spec["tasks"], job.params or []))
    if errs:
        return False, errs[0]
    item = SimpleNamespace(key=f"injector:{job.name}")
    obs = IEX.ansible_once(ctx, {"forks": 1, "timeout": job.timeout}, binary, item, tasks,
                           {node["name"]: {"internal_ip": node.get("ip")}}, new_token())[0]
    if obs.get("error"):
        return False, obs["error"]
    text = obs.get("raw") if isinstance(obs.get("raw"), str) else ""
    if obs.get("rc") not in (0, None):
        return False, _exit_text(obs["rc"], text)
    return True, _last_line(text) or "완료"


def list_pods(cluster: Any, namespace: str, selector: str) -> list[str]:
    api = k8s.CoreV1Api(get_api_client(cluster))
    pods = api.list_namespaced_pod(namespace, label_selector=selector, _request_timeout=20)
    return sorted(p.metadata.name for p in pods.items if p.status.phase == "Running")


def run_pod_exec(job: Any, cluster: Any, pod: str, watch: RunWatch) -> Outcome:
    spec = job.spec
    namespace, container = spec["namespace"], spec.get("container") or ""
    command = CAT.render(spec["command"], job.params or [])
    command_trace.record("pod-exec", f"{namespace}/{pod}" + (f" -c {container}" if container else ""), command)
    api = k8s.CoreV1Api(get_api_client(cluster))
    kwargs: dict[str, Any] = {"command": ["/bin/sh", "-c", f"set -e\n(set -o pipefail) 2>/dev/null && set -o pipefail\n{command}"], "stderr": True, "stdin": False,
                              "stdout": True, "tty": False, "_preload_content": False, "_request_timeout": job.timeout}
    if container:
        kwargs["container"] = container
    ws = k8s_stream(api.connect_get_namespaced_pod_exec, pod, namespace, **kwargs)
    out, err = "", ""
    deadline = time.monotonic() + job.timeout
    try:
        while ws.is_open():
            watch.check()
            if time.monotonic() > deadline:
                return False, f"시간 초과({job.timeout:,}초)"
            ws.update(timeout=1)
            if ws.peek_stdout():
                out = (out + ws.read_stdout())[-4000:]
            if ws.peek_stderr():
                err = (err + ws.read_stderr())[-4000:]
        rc = ws.returncode
    finally:
        ws.close()
    if rc != 0:
        return False, _exit_text(rc, err, out)
    return True, _last_line(out) or "완료"


def _workload_api(cluster: Any, kind: str) -> tuple[Any, Any]:
    api = k8s.AppsV1Api(get_api_client(cluster))
    plural = {"daemonset": "daemon_set", "deployment": "deployment", "statefulset": "stateful_set"}[kind]
    return getattr(api, f"patch_namespaced_{plural}"), getattr(api, f"read_namespaced_{plural}")


def _rolled_out(kind: str, obj: Any) -> bool:
    st = obj.status
    if (st.observed_generation or 0) < (obj.metadata.generation or 0):
        return False
    if kind == "daemonset":
        want = st.desired_number_scheduled or 0
        return (st.updated_number_scheduled or 0) >= want and (st.number_available or 0) >= want
    want = obj.spec.replicas or 0
    return (st.updated_replicas or 0) >= want and (st.ready_replicas or 0) >= want and (st.replicas or 0) <= want


def run_k8s_api(job: Any, cluster: Any, watch: RunWatch) -> Outcome:
    """롤링 재시작 — server dry-run 이 통과해야 보내고, 롤아웃이 끝날 때까지 기다린다."""
    spec = job.spec
    kind, namespace, name = spec["kind"], spec["namespace"], spec["name"]
    patch, read = _workload_api(cluster, kind)
    body = {"spec": {"template": {"metadata": {"annotations": {
        "kubectl.kubernetes.io/restartedAt": datetime.now(timezone.utc).isoformat()}}}}}
    command_trace.record("k8s-api", cluster.name, f"PATCH {kind} {namespace}/{name} (rollout restart, dry-run 먼저)")
    patch(name, namespace, body, dry_run="All", _request_timeout=30)
    patch(name, namespace, body, _request_timeout=30)
    deadline = time.monotonic() + job.timeout
    while time.monotonic() < deadline:
        watch.check()
        if _rolled_out(kind, read(name, namespace, _request_timeout=30)):
            return True, "롤아웃 완료"
        time.sleep(3)
    return False, f"롤아웃이 {job.timeout:,}초 안에 끝나지 않음"
