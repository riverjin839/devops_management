"""작업 정의 — 입력 검사, 명령의 ``{이름}`` 채우기, 새 작업의 시작 틀."""
from __future__ import annotations

import re
import shlex
from typing import Any

import yaml

from app.services.injector.settings import EXECUTOR_LABEL, NODE_EXECUTORS

RISKS = ("low", "caution", "danger")
ROLES = ("control-plane", "worker")
WORKLOAD_KINDS = ("daemonset", "deployment", "statefulset")
# ``${VAR}`` 는 셸 변수라 건드리지 않는다.
_PLACEHOLDER = re.compile(r"(?<!\$)\{([a-z][a-z0-9_]*)\}")
_SECRET_PARAM = re.compile(r"password|passwd|secret|token", re.I)


def render(command: str, params: list[dict[str, str]]) -> str:
    """``{이름}`` 을 셸 인용한 값으로 바꾼다. 기준 값에 없는 이름은 그대로 둔다(awk ``{print}`` 등)."""
    values = {p["name"]: p["value"] for p in params}
    return _PLACEHOLDER.sub(lambda m: shlex.quote(values[m[1]]) if m[1] in values else m[0], command)


def ansible_tasks(text: str) -> tuple[list[dict[str, Any]], list[str]]:
    try:
        tasks = yaml.safe_load(text or "")
    except yaml.YAMLError as e:
        return [], [f"작업 YAML 오류: {str(e)[:200]}"]
    if not isinstance(tasks, list) or not tasks or not all(isinstance(t, dict) for t in tasks):
        return [], ["작업은 비어 있지 않은 YAML 목록이어야 합니다."]
    return tasks, []


def validate(job: dict[str, Any], items: dict[str, str]) -> list[str]:
    """``items`` = 인스펙터 항목 {key: executor}."""
    ex, spec = job["executor"], job.get("spec") or {}
    if ex not in EXECUTOR_LABEL:
        return [f"알 수 없는 EXECUTOR: {ex}"]
    errs: list[str] = []
    if ex in ("bash", "pod_exec") and not str(spec.get("command") or "").strip():
        errs.append("명령이 비어 있음")
    if ex == "ansible":
        errs += ansible_tasks(spec.get("tasks") or "")[1]
    if ex == "pod_exec" and not (spec.get("namespace") and spec.get("selector")):
        errs.append("네임스페이스와 라벨 셀렉터가 필요합니다.")
    if ex == "k8s_api" and not (spec.get("kind") in WORKLOAD_KINDS and spec.get("namespace") and spec.get("name")):
        errs.append("워크로드 종류·네임스페이스·이름이 필요합니다.")
    if job.get("risk") not in RISKS:
        errs.append("위험 수준은 low|caution|danger 입니다.")
    if ex in NODE_EXECUTORS:
        mode = job.get("target_mode")
        if mode not in ("all", "role", "pick"):
            errs.append("대상 범위는 all|role|pick 입니다.")
        elif mode == "role" and job.get("target_role") not in ROLES:
            errs.append("대상 역할을 고르세요.")
        elif mode == "pick" and not job.get("target_nodes"):
            errs.append("대상 노드를 하나 이상 고르세요.")
    names = [p["name"] for p in job.get("params") or []]
    if len(names) != len(set(names)):
        errs.append("기준 값 이름이 겹칩니다.")
    bad = [k for k in names if _SECRET_PARAM.search(k)]
    if bad:
        errs.append(f"기준 값에 자격증명을 넣지 않습니다: {', '.join(bad)}")
    checks = [*(job.get("pre_checks") or []), *(job.get("post_checks") or [])]
    unknown = [k for k in checks if k not in items]
    if unknown:
        errs.append(f"없는 인스펙터 항목: {', '.join(unknown)}")
    # 파드 exec·K8S API 작업은 SSH 접속 정보를 받지 않는다 — SSH 점검을 붙이면 항상 실패한다.
    ssh = [k for k in checks if items.get(k) in NODE_EXECUTORS]
    if ex not in NODE_EXECUTORS and ssh:
        errs.append(f"SSH 점검은 Bash·Ansible 작업에만 붙일 수 있습니다: {', '.join(ssh)}")
    return errs


def _t(key: str, name: str, executor: str, spec: dict[str, Any], **extra: Any) -> dict[str, Any]:
    return {"key": key, "name": name, "executor": executor, "spec": spec, "params": [], "target_mode": "all",
            "target_role": None, "parallel": 1, "stop_on_fail": True, "timeout": 600, "risk": "caution",
            "pre_checks": [], "post_checks": [], **extra}


_ETCD_DIR = "/var/backups/etcd"


def _p(**values: str) -> list[dict[str, str]]:
    return [{"name": k, "value": v} for k, v in values.items()]

TEMPLATES: list[dict[str, Any]] = [
    # 저장이 실패하면 set -e 로 멈춰 오래된 스냅샷을 지우지 않는다.
    _t("etcd_snapshot", "etcd 스냅샷", "bash", {"command": (
        "umask 077\n"
        "mkdir -p {backup_dir}\n"
        "f={backup_dir}/etcd-$(date +%Y%m%d-%H%M%S).db\n"
        "ETCDCTL_API=3 etcdctl --endpoints={endpoint} --cacert={cacert} --cert={cert} --key={key} snapshot save \"$f\"\n"
        "find {backup_dir} -name 'etcd-*.db' -mtime +{keep_days} -delete")},
       params=_p(backup_dir=_ETCD_DIR, keep_days="7", endpoint="https://127.0.0.1:2379",
                 cacert="/etc/kubernetes/pki/etcd/ca.crt", cert="/etc/kubernetes/pki/etcd/server.crt",
                 key="/etc/kubernetes/pki/etcd/server.key"),
       target_mode="role", target_role="control-plane", risk="low",
       pre_checks=["os.disk_varlib"], post_checks=["backup.etcd_fresh"]),
    _t("snapshot_copy", "스냅샷 외부 복사", "bash", {"command": (
        "f=$(ls -1t {backup_dir}/etcd-*.db | head -1)\n"
        "mountpoint -q {mount_point} || { echo 마운트되어 있지 않음: {mount_point} >&2; exit 1; }\n"
        "mkdir -p {mount_point}/$(hostname)\n"
        "cp \"$f\" {mount_point}/$(hostname)/")},
       params=_p(backup_dir=_ETCD_DIR, mount_point="/mnt/backup"),
       target_mode="role", target_role="control-plane", risk="low"),
    _t("kubelet_restart", "kubelet 재시작", "bash",
       {"command": "systemctl restart kubelet\nsleep 15\nsystemctl is-active kubelet"},
       post_checks=["k8s.nodes_ready"]),
    _t("cert_renew", "인증서 갱신", "bash", {"command": "kubeadm certs renew all\nkubeadm certs check-expiration\n"
        "echo 컨트롤 플레인 static pod 를 다시 띄워야 새 인증서가 적용됩니다"},
       target_mode="role", target_role="control-plane", risk="danger"),
    _t("cilium_restart", "Cilium 재시작", "k8s_api",
       {"kind": "daemonset", "namespace": "kube-system", "name": "cilium"}, post_checks=["cilium.agent"]),
    _t("pg_dump", "PostgreSQL 덤프", "pod_exec",
       {"namespace": "database", "selector": "app=postgres", "container": "",
        "command": "pg_dumpall -U {db_user} > {dump_dir}/dump-$(date +%Y%m%d-%H%M%S).sql"},
       params=_p(db_user="postgres", dump_dir="/var/lib/postgresql/data"), risk="low"),
]
