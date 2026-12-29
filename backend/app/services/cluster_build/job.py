"""설치 Job — Kubespray 이미지로 K8S Job 1개를 띄우고, 지우고, 상태를 읽는다.

Job 에는 K8S 토큰과 PEP 비밀값을 넣지 않는다. SSH 접속 정보와 보고 토큰은 Job 에 딸린 Secret 에만 있고,
작업이 끝나면 PEP 가 지운다. PEP 가 죽어 있어도 Job 보관 시간이 지나면 함께 지워진다.
"""
from __future__ import annotations

import base64
import json
from pathlib import Path
from typing import Any, Optional

from kubernetes import client as k8s
from kubernetes.client.rest import ApiException

from app.models.cluster import Cluster
from app.services import command_trace
from app.services.cluster_build import BuildError
from app.services.cluster_build.settings import node_selector
from app.services.k8s_client_pool import K8sClientError, get_api_client, get_incluster_api_client

PLUGIN = Path(__file__).with_name("pep_build.py")
TTL_SECONDS = 3600
LABEL = "pep.io/build-run"
_WORK = "/work/config"
_SMALL = {"requests": {"cpu": "10m", "memory": "16Mi"}, "limits": {"memory": "64Mi"}}


def api_client(db: Any, runner: dict[str, Any]) -> Any:
    """``runner`` 는 구축 설정의 실행 클러스터이거나 작업에 적어 둔 것(둘 다 ``cluster_id``)."""
    try:
        if runner["cluster_id"]:
            cluster = db.get(Cluster, runner["cluster_id"])
            if cluster is None:
                raise BuildError(422, "실행 클러스터가 PEP 에 없습니다 — 다시 고르세요")
            return get_api_client(cluster)
        return get_incluster_api_client()
    except K8sClientError as e:
        raise BuildError(502, f"실행 클러스터에 접속할 수 없음 — {str(e)[:200]}") from e


def _reason(e: ApiException) -> str:
    try:
        return str(json.loads(e.body or "{}").get("message") or e.reason)[:300]
    except ValueError:
        return str(e.reason)[:300]


def cluster_uid(client: Any) -> Optional[str]:
    """같은 클러스터인지 비교할 값 — kube-system 네임스페이스의 UID."""
    try:
        return k8s.CoreV1Api(client).read_namespace("kube-system").metadata.uid
    except Exception:  # noqa: BLE001 — 읽지 못하면 비교하지 않는다
        return None


def node_ips(client: Any) -> set[str]:
    try:
        nodes = k8s.CoreV1Api(client).list_node().items
    except Exception:  # noqa: BLE001 — 읽지 못하면 비교하지 않는다
        return set()
    return {a.address for n in nodes for a in n.status.addresses or [] if a.type in ("InternalIP", "ExternalIP")}


def denied(client: Any, ns: str) -> Optional[str]:
    """설치 Job 에 필요한 권한 중 없는 것."""
    for verb, group, resource in (("create", "batch", "jobs"), ("delete", "batch", "jobs"), ("create", "", "secrets"), ("list", "", "pods")):
        ask = k8s.V1SelfSubjectAccessReview(spec=k8s.V1SelfSubjectAccessReviewSpec(
            resource_attributes=k8s.V1ResourceAttributes(namespace=ns, verb=verb, group=group, resource=resource)))
        try:
            if not k8s.AuthorizationV1Api(client).create_self_subject_access_review(ask).status.allowed:
                return f"{ns} 에서 {resource} {verb} 권한 없음"
        except Exception as e:  # noqa: BLE001
            return f"접속할 수 없음 — {_reason(e) if isinstance(e, ApiException) else str(e)[:200]}"
    return None


def commands(kind: str, params: dict[str, Any], inventory: str, extra_vars: Optional[str], *, user: str, port: int,
             password: bool, key: bool, vault: bool) -> list[list[str]]:
    base = ["-i", f"{_WORK}/{inventory}", "-b", "-u", user]
    if key:
        base += ["--private-key", "/in/ssh/id"]
    if password:
        base += ["--become-password-file", "/in/ssh/password"] + ([] if key else ["--connection-password-file", "/in/ssh/password"])
    if vault:
        base += ["--vault-password-file", "/in/ssh/vault"]
    if port != 22:
        base += ["-e", f"ansible_port={port}"]
    if extra_vars:
        base += ["-e", f"@{_WORK}/{extra_vars}"]

    def play(book: str, *more: str, **extra: Any) -> list[str]:
        # key=value 로 주면 모두 문자열이 되고, 새 Ansible 은 문자열 "true" 를 조건으로 받지 않는다
        return ["ansible-playbook", *base, *more, *(["-e", json.dumps(extra)] if extra else []), book]

    if kind == "install":
        return [play("cluster.yml", kubeconfig_localhost=True, artifacts_dir="/work/artifacts")]
    if kind == "add_node":
        # --limit 로 줄이면 다른 노드의 정보가 없어 먼저 모은다
        return [play("playbooks/facts.yml"), play("scale.yml", "--limit", ",".join(params["nodes"]))]
    if kind == "upgrade":
        return [play("upgrade-cluster.yml", serial=params["serial"])]
    if kind == "remove_node":
        off = {"reset_nodes": False, "allow_ungraceful_removal": True} if params.get("ungraceful") else {}
        return [play("remove-node.yml", node=params["nodes"][0], skip_confirmation=True, **off)]
    raise BuildError(422, f"모르는 작업: {kind}")


def _reporter(runner: dict[str, Any]) -> dict[str, Any]:
    return {"name": "reporter", "image": runner["reporter_image"], "args": ["install", "/pep/reporter"], "volumeMounts": [{"name": "pep", "mountPath": "/pep"}],
            "resources": _SMALL, "securityContext": {"runAsUser": 0, "allowPrivilegeEscalation": False}}


def probe_manifests(runner: dict[str, Any], *, name: str, image: str, plan: dict[str, Any], token: str, deadline: int) -> tuple[dict[str, Any], dict[str, Any]]:
    """접속만 해 보고 끝나는 Job. ``image`` 를 실제로 받아 그 안에서 보고기를 돌린다."""
    b64 = lambda v: base64.b64encode(v.encode()).decode()  # noqa: E731
    meta = {"name": name, "namespace": runner["namespace"], "labels": {"app.kubernetes.io/name": "pep-build-probe"}}
    secret = {"apiVersion": "v1", "kind": "Secret", "metadata": meta, "type": "Opaque", "data": {"plan.json": b64(json.dumps(plan)), "token": b64(token)}}
    pod = {"restartPolicy": "Never", "automountServiceAccountToken": False, "enableServiceLinks": False, "terminationGracePeriodSeconds": 5,
           "nodeSelector": node_selector(runner["node_selector"]), "imagePullSecrets": [{"name": runner["image_pull_secret"]}] if runner["image_pull_secret"] else [],
           "initContainers": [_reporter(runner)],
           "containers": [{"name": "probe", "image": image, "command": ["/pep/reporter", "probe", "/in/plan/plan.json"], "resources": _SMALL,
                           "terminationMessagePolicy": "FallbackToLogsOnError",
                           "securityContext": {"runAsUser": 0, "allowPrivilegeEscalation": False},
                           "volumeMounts": [{"name": "pep", "mountPath": "/pep", "readOnly": True}, {"name": "plan", "mountPath": "/in/plan", "readOnly": True}]}],
           "volumes": [{"name": "pep", "emptyDir": {}}, {"name": "plan", "secret": {"secretName": name, "defaultMode": 0o400}}]}
    return secret, {"apiVersion": "batch/v1", "kind": "Job", "metadata": meta,
                    "spec": {"backoffLimit": 0, "activeDeadlineSeconds": deadline, "ttlSecondsAfterFinished": 600, "template": {"metadata": {"labels": meta["labels"]}, "spec": pod}}}


def manifests(cfg: dict[str, Any], *, forks: int, name: str, run_id: str, image: str, plan: dict[str, Any], archive: bytes, token: str, ssh_key: Optional[str],
              ssh_password: Optional[str], vault_password: Optional[str]) -> tuple[dict[str, Any], dict[str, Any]]:
    b64 = lambda v: base64.b64encode(v if isinstance(v, bytes) else v.encode()).decode()  # noqa: E731
    labels = {"app.kubernetes.io/name": "pep-build", LABEL: run_id}
    data = {"plan.json": b64(json.dumps(plan)), "config.tgz": b64(archive), "pep_build.py": b64(PLUGIN.read_bytes()), "token": b64(token)}
    ssh = {}
    if ssh_key:
        ssh["id"] = b64(ssh_key.strip() + "\n")
    if ssh_password:
        ssh["password"] = b64(ssh_password)
    if vault_password:
        ssh["vault"] = b64(vault_password)
    secret = {"apiVersion": "v1", "kind": "Secret", "metadata": {"name": name, "namespace": cfg["namespace"], "labels": labels},
              "type": "Opaque", "data": {**data, **{f"ssh-{k}": v for k, v in ssh.items()}}}
    env = {"ANSIBLE_CALLBACK_PLUGINS": "/in/plan", "ANSIBLE_CALLBACKS_ENABLED": "pep_build", "ANSIBLE_FORCE_COLOR": "0", "ANSIBLE_NOCOLOR": "1",
           "ANSIBLE_DISPLAY_SKIPPED_HOSTS": "0", "PYTHONUNBUFFERED": "1", "PYTHONDONTWRITEBYTECODE": "1", "HOME": "/work",
           "ANSIBLE_FORKS": str(forks)}
    pod = {
        "restartPolicy": "Never", "automountServiceAccountToken": False, "enableServiceLinks": False, "terminationGracePeriodSeconds": 20,
        "nodeSelector": node_selector(cfg["node_selector"]),
        "imagePullSecrets": [{"name": cfg["image_pull_secret"]}] if cfg["image_pull_secret"] else [],
        "initContainers": [_reporter(cfg)],
        "containers": [{
            "name": "kubespray", "image": image, "workingDir": "/kubespray", "command": ["/pep/reporter", "run", "/in/plan/plan.json"],
            "env": [{"name": k, "value": v} for k, v in env.items()],
            "resources": {"requests": {"cpu": cfg["cpu_request"], "memory": cfg["memory_request"]}, "limits": {"memory": cfg["memory_limit"]}},
            "securityContext": {"allowPrivilegeEscalation": False},
            "volumeMounts": [{"name": "pep", "mountPath": "/pep", "readOnly": True}, {"name": "plan", "mountPath": "/in/plan", "readOnly": True},
                             {"name": "ssh", "mountPath": "/in/ssh", "readOnly": True}, {"name": "work", "mountPath": "/work"}]}],
        "volumes": [{"name": "pep", "emptyDir": {}}, {"name": "work", "emptyDir": {}},
                    {"name": "plan", "secret": {"secretName": name, "defaultMode": 0o400, "items": [{"key": k, "path": k} for k in data]}},
                    {"name": "ssh", "secret": {"secretName": name, "defaultMode": 0o400, "items": [{"key": f"ssh-{k}", "path": k} for k in ssh]}}],
    }
    job = {"apiVersion": "batch/v1", "kind": "Job", "metadata": {"name": name, "namespace": cfg["namespace"], "labels": labels},
           "spec": {"backoffLimit": 0, "activeDeadlineSeconds": cfg["timeout_min"] * 60, "ttlSecondsAfterFinished": TTL_SECONDS,
                    "template": {"metadata": {"labels": labels, "annotations": {"cluster-autoscaler.kubernetes.io/safe-to-evict": "false"}}, "spec": pod}}}
    return secret, job


def start(client: Any, secret: dict[str, Any], job: dict[str, Any]) -> None:
    """Job 을 멈춘 채 만들고 Secret 을 딸려 둔 뒤 시작한다 — 접속 정보가 Job 없이 남지 않는다."""
    ns, name = job["metadata"]["namespace"], job["metadata"]["name"]
    command_trace.record("k8s", ns, f"create job/{name}")
    batch, core = k8s.BatchV1Api(client), k8s.CoreV1Api(client)
    try:
        made = batch.create_namespaced_job(ns, {**job, "spec": {**job["spec"], "suspend": True}})
    except ApiException as e:
        raise BuildError(502, f"설치 Job 을 만들 수 없음 — {_reason(e)}") from e
    except Exception as e:  # noqa: BLE001
        raise BuildError(502, f"실행 클러스터에 접속할 수 없음 — {str(e)[:200]}") from e
    owner = {"apiVersion": "batch/v1", "kind": "Job", "name": name, "uid": made.metadata.uid}
    try:
        core.create_namespaced_secret(ns, {**secret, "metadata": {**secret["metadata"], "ownerReferences": [owner]}})
        batch.patch_namespaced_job(name, ns, {"spec": {"suspend": False}})
    except Exception as e:  # noqa: BLE001
        delete(client, ns, name)
        raise BuildError(502, f"설치 Job 을 시작할 수 없음 — {_reason(e) if isinstance(e, ApiException) else str(e)[:200]}") from e


def delete(client: Any, ns: str, name: str) -> None:
    command_trace.record("k8s", ns, f"delete job/{name}")
    try:
        k8s.BatchV1Api(client).delete_namespaced_job(name, ns, propagation_policy="Background")
    except ApiException as e:
        if e.status != 404:
            raise BuildError(502, f"설치 Job 을 지울 수 없음 — {_reason(e)}") from e


def delete_secret(client: Any, ns: str, name: str) -> None:
    try:
        k8s.CoreV1Api(client).delete_namespaced_secret(name, ns)
    except ApiException as e:
        if e.status != 404:
            raise


def state(client: Any, ns: str, name: str) -> tuple[str, str]:
    """(gone | waiting | running | succeeded | failed, 사유)."""
    try:
        job = k8s.BatchV1Api(client).read_namespaced_job(name, ns)
    except ApiException as e:
        if e.status == 404:
            return "gone", "설치 Job 이 없어졌습니다"
        raise
    for c in job.status.conditions or []:
        if c.status == "True" and c.type == "Complete":
            return "succeeded", ""
        if c.status == "True" and c.type == "Failed":
            return "failed", _pod_reason(client, ns, name)[1] or c.message or c.reason or ""
    return _pod_reason(client, ns, name)


def _pod_reason(client: Any, ns: str, name: str) -> tuple[str, str]:
    pods = k8s.CoreV1Api(client).list_namespaced_pod(ns, label_selector=f"job-name={name}").items
    if not pods:
        return "waiting", "컨테이너를 만드는 중"
    st = pods[-1].status
    for c in [*(st.init_container_statuses or []), *(st.container_statuses or [])]:
        s = c.state
        if s and s.waiting and s.waiting.reason not in (None, "PodInitializing", "ContainerCreating"):
            return "waiting", f"{c.name}: {s.waiting.reason} — {(s.waiting.message or '')[:300]}"
        if s and s.terminated and s.terminated.exit_code:
            return "waiting", f"{c.name}: {s.terminated.reason or '종료'}({s.terminated.exit_code}) {(s.terminated.message or '')[:300]}".strip()
    for c in st.conditions or []:
        if c.type == "PodScheduled" and c.status == "False":
            return "waiting", f"띄울 노드 없음 — {(c.message or '')[:300]}"
    return ("running", "") if st.phase == "Running" else ("waiting", "")
