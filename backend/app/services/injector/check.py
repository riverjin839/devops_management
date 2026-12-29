"""EXECUTOR 「기능 확인」 — 접속·권한만 조회한다. 클러스터와 노드를 바꾸지 않는다."""
from __future__ import annotations

import shutil
import time
from typing import Any, Callable, Optional

from kubernetes import client as k8s

from app.models.cluster import Cluster
from app.services import command_trace
from app.services.injector.settings import allowed_namespaces
from app.services.k8s_client_pool import get_api_client
from app.services.node_inspector.ssh_collect import SshCreds, collect_node


def _row(rows: list[dict[str, Any]], target: str, label: str, probe: Callable[[], tuple[bool, str]]) -> bool:
    t0 = time.monotonic()
    try:
        ok, value = probe()
    except Exception as e:  # noqa: BLE001
        ok, value = False, str(getattr(e, "reason", None) or e)[:200]
    rows.append({"target": target, "label": label, "ok": ok, "value": value, "ms": int((time.monotonic() - t0) * 1000)})
    return ok


def _can(cluster: Cluster, namespace: str, verb: str, group: str, resource: str, sub: str = "") -> tuple[bool, str]:
    review = k8s.V1SelfSubjectAccessReview(spec=k8s.V1SelfSubjectAccessReviewSpec(
        resource_attributes=k8s.V1ResourceAttributes(namespace=namespace, verb=verb, group=group, resource=resource,
                                                     subresource=sub)))
    res = k8s.AuthorizationV1Api(get_api_client(cluster)).create_self_subject_access_review(review, _request_timeout=15)
    return (True, "정상") if res.status.allowed else (False, f"권한 없음 — {verb} {resource}{'/' + sub if sub else ''} 거부")


def run_check(cluster: Cluster, executor: str, cfg: dict[str, Any], node: Optional[dict[str, Any]],
              creds: Optional[SshCreds]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    if executor in ("bash", "ansible"):
        if executor == "ansible":
            for name in (cfg["binary"], "sshpass"):
                _row(rows, "PEP", name, lambda n=name: (True, "정상") if shutil.which(n) else (False, "없음"))
        if node is None or creds is None:
            _row(rows, "-", "SSH 접속", lambda: (False, "노드와 SSH 접속 정보를 넣으세요"))
            return rows
        host = node["name"] if cfg.get("address") == "name" else (node.get("ip") or node["name"])

        def ssh(script: str) -> tuple[bool, str]:
            command_trace.record("ssh", f"{creds.username}@{host}:{creds.port}", script)
            res = collect_node(node["name"], host, creds, script + "\n", connect_timeout=cfg.get("connect_timeout", 8),
                               exec_timeout=20, want_clock=False)
            if not res["ok"]:
                return False, res["error"] or "SSH 실패"
            lines = (res["output"] or res["stderr"]).strip().splitlines()
            return res["rc"] == 0, (lines[-1][:200] if lines else ("정상" if res["rc"] == 0 else "없음"))

        if _row(rows, node["name"], "SSH 접속", lambda: ssh("true")):
            for tool in ("etcdctl", "kubeadm"):
                _row(rows, node["name"], tool, lambda t=tool: ssh(f"command -v {t}"))
    elif executor == "pod_exec":
        namespaces = allowed_namespaces(cfg)
        if not namespaces:
            _row(rows, "-", "허용 네임스페이스", lambda: (False, "비어 있음"))
        for ns in namespaces:
            _row(rows, ns, "pods/exec 권한", lambda n=ns: _can(cluster, n, "create", "", "pods", "exec"))
    else:
        _row(rows, "api-server", "readyz", lambda: (True, str(get_api_client(cluster).call_api(
            "/readyz", "GET", response_type="str", auth_settings=["BearerToken"], _return_http_data_only=True,
            _request_timeout=10))[:100]))
        for kind in ("daemonsets", "deployments", "statefulsets"):
            _row(rows, "kube-system", f"{kind} patch 권한", lambda k=kind: _can(cluster, "kube-system", "patch", "apps", k))
    return rows
