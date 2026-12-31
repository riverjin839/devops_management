"""테스트 파드·PVC·Service — 만들고, 기다리고, 출력을 읽고, 지운다. 이 테스트가 만든 것은 모두 라벨로 찾는다."""
from __future__ import annotations

import json
import time
from typing import Any, Callable, Optional

from kubernetes import client as k8s
from kubernetes.client.rest import ApiException

from app.services.load_test import LoadTestError

LABEL = "pep.io/bench-run"
OWN = "pep.io/bench-own"
CONTROL_PLANE = "node-role.kubernetes.io/control-plane"
_PULL = ("ErrImagePull", "ImagePullBackOff", "InvalidImageName", "CreateContainerError", "CreateContainerConfigError", "RunContainerError")
POLL_SECONDS = 2


def reason(e: Exception) -> str:
    if isinstance(e, ApiException):
        try:
            return str(json.loads(e.body or "{}").get("message") or e.reason)[:300]
        except ValueError:
            return str(e.reason)[:300]
    return str(e)[:300]


def version(client: Any) -> str:
    return k8s.VersionApi(client).get_code().git_version


def nodes(client: Any) -> list[dict[str, Any]]:
    out = []
    for n in k8s.CoreV1Api(client).list_node().items:
        ready = any(c.type == "Ready" and c.status == "True" for c in n.status.conditions or [])
        out.append({"name": n.metadata.name, "control_plane": CONTROL_PLANE in (n.metadata.labels or {}), "ready": ready})
    return sorted(out, key=lambda n: (not n["control_plane"], n["name"]))


def storage_classes(client: Any) -> list[dict[str, Any]]:
    key = "storageclass.kubernetes.io/is-default-class"
    rows = [{"name": s.metadata.name, "provisioner": s.provisioner, "default": (s.metadata.annotations or {}).get(key) == "true"}
            for s in k8s.StorageV1Api(client).list_storage_class().items]
    return sorted(rows, key=lambda s: (not s["default"], s["name"]))


def etcd_layout(client: Any) -> str:
    pods = k8s.CoreV1Api(client).list_namespaced_pod("kube-system", label_selector="component=etcd", limit=1).items
    return "kubeadm" if pods else "kubespray"


def snapshot_class(client: Any, storage_class: str) -> Optional[str]:
    """StorageClass 와 같은 드라이버의 VolumeSnapshotClass. 스냅샷 CRD 가 없으면 None."""
    try:
        driver = k8s.StorageV1Api(client).read_storage_class(storage_class).provisioner
        items = k8s.CustomObjectsApi(client).list_cluster_custom_object("snapshot.storage.k8s.io", "v1", "volumesnapshotclasses")["items"]
    except ApiException as e:
        if e.status == 404:
            return None
        raise
    return next((i["metadata"]["name"] for i in items if i.get("driver") == driver), None)


def free_pods(client: Any) -> int:
    """더 띄울 수 있는 파드 수 — 쓸 수 있는 노드의 자리에서 지금 파드 수를 뺀다."""
    core = k8s.CoreV1Api(client)
    room = sum(int(n.status.allocatable.get("pods", 0)) for n in core.list_node().items
               if not n.spec.unschedulable and not any(t.effect in ("NoSchedule", "NoExecute") for t in n.spec.taints or [])
               and any(c.type == "Ready" and c.status == "True" for c in n.status.conditions or []))
    page = core.list_pod_for_all_namespaces(limit=1)          # 전부 받지 않고 남은 수만 읽는다
    return room - len(page.items) - (page.metadata.remaining_item_count or 0)


def metrics(client: Any) -> str:
    r = client.call_api("/metrics", "GET", auth_settings=["BearerToken"], _preload_content=False, _return_http_data_only=True, _request_timeout=60)
    return r.data.decode("utf-8", "replace")


def load_pods(client: Any, run_id: str) -> tuple[int, int]:
    """(만든 부하 파드, Ready 파드)."""
    items = [p for p in k8s.CoreV1Api(client).list_pod_for_all_namespaces(label_selector=f"{LABEL}={run_id}").items if p.metadata.name.startswith("load-")]
    return len(items), sum(any(c.type == "Ready" and c.status == "True" for c in p.status.conditions or []) for p in items)


_READ = ["get", "list", "watch"]
_RULES: dict[str, list[dict[str, Any]]] = {
    "storage_check": [
        {"apiGroups": [""], "resources": ["namespaces", "nodes", "persistentvolumes", "events"], "verbs": _READ},
        {"apiGroups": [""], "resources": ["pods", "pods/exec", "pods/log", "persistentvolumeclaims", "configmaps"], "verbs": [*_READ, "create", "delete"]},
        {"apiGroups": ["storage.k8s.io"], "resources": ["storageclasses", "volumeattachments", "csidrivers", "csinodes"], "verbs": _READ},
        {"apiGroups": ["snapshot.storage.k8s.io"], "resources": ["volumesnapshotclasses", "volumesnapshotcontents"], "verbs": _READ},
        {"apiGroups": ["snapshot.storage.k8s.io"], "resources": ["volumesnapshots"], "verbs": [*_READ, "create", "delete"]}],
    "cluster_load": [
        {"apiGroups": [""], "resources": ["nodes", "events"], "verbs": _READ},
        {"apiGroups": [""], "resources": ["namespaces", "pods"], "verbs": [*_READ, "create"]}],
}


def own_namespace(client: Any, cfg: dict[str, Any], ns: str, run_id: str, kind: str, files: dict[str, str]) -> None:
    """이 테스트만 쓰는 네임스페이스와 임시 권한. 네임스페이스를 지우면 도구가 만든 것도 함께 사라진다."""
    core, rbac, labels = k8s.CoreV1Api(client), k8s.RbacAuthorizationV1Api(client), {LABEL: run_id}
    core.create_namespace({"metadata": {"name": ns, "labels": {**labels, OWN: "true", "pod-security.kubernetes.io/enforce": "privileged"}}})
    pull = []
    if cfg["image_pull_secret"]:
        src = core.read_namespaced_secret(cfg["image_pull_secret"], cfg["namespace"])
        core.create_namespaced_secret(ns, {"metadata": {"name": src.metadata.name}, "type": src.type, "data": src.data})
        pull = [{"name": src.metadata.name}]
        # 도구가 띄우는 파드는 default 계정을 쓴다
        for _ in range(10):
            try:
                core.patch_namespaced_service_account("default", ns, {"imagePullSecrets": pull})
                break
            except ApiException as e:
                if e.status != 404:
                    raise
                time.sleep(1)
    core.create_namespaced_service_account(ns, {"metadata": {"name": "bench"}})
    rbac.create_cluster_role({"metadata": {"name": ns, "labels": labels}, "rules": _RULES[kind]})
    rbac.create_cluster_role_binding({"metadata": {"name": ns, "labels": labels}, "roleRef": {"apiGroup": "rbac.authorization.k8s.io", "kind": "ClusterRole", "name": ns},
                                      "subjects": [{"kind": "ServiceAccount", "name": "bench", "namespace": ns}]})
    if files:
        core.create_namespaced_config_map(ns, {"metadata": {"name": "bench"}, "data": files})


def ensure_namespace(client: Any, ns: str) -> None:
    # 호스트 디렉터리와 호스트 네트워크를 쓰는 테스트가 있어 PSA 를 privileged 로 둔다
    body = {"metadata": {"name": ns, "labels": {"app.kubernetes.io/managed-by": "pep", "pod-security.kubernetes.io/enforce": "privileged"}}}
    try:
        k8s.CoreV1Api(client).create_namespace(body)
    except ApiException as e:
        if e.status != 409:
            raise


def pod(cfg: dict[str, Any], name: str, run_id: str, image: str, command: list[str], *, node: str = "", pvc: str = "", host_dir: str = "", certs: str = "",
        host_network: bool = False, extra_labels: Optional[dict[str, str]] = None, account: str = "", config_dir: str = "") -> dict[str, Any]:
    volumes, mounts = [], []
    if pvc:
        volumes.append({"name": "data", "persistentVolumeClaim": {"claimName": pvc}})
        mounts.append({"name": "data", "mountPath": "/data"})
    if host_dir:
        volumes.append({"name": "data", "hostPath": {"path": host_dir, "type": "DirectoryOrCreate"}})
        mounts.append({"name": "data", "mountPath": "/data"})
    if certs:
        volumes.append({"name": "certs", "hostPath": {"path": certs, "type": "Directory"}})
        mounts.append({"name": "certs", "mountPath": "/etcd-certs", "readOnly": True})
    if config_dir:
        volumes.append({"name": "config", "configMap": {"name": "bench"}})
        mounts.append({"name": "config", "mountPath": config_dir, "readOnly": True})
    spec: dict[str, Any] = {
        "restartPolicy": "Never", "automountServiceAccountToken": bool(account), "enableServiceLinks": False, "terminationGracePeriodSeconds": 5, "hostNetwork": host_network,
        "imagePullSecrets": [{"name": cfg["image_pull_secret"]}] if cfg["image_pull_secret"] else [],
        "containers": [{"name": "bench", "image": image, "command": command, "volumeMounts": mounts, "securityContext": {"runAsUser": 0, "allowPrivilegeEscalation": False}}],
        "volumes": volumes,
    }
    if account:
        spec["serviceAccountName"] = account
    if node:
        spec |= {"nodeName": node, "tolerations": [{"operator": "Exists"}]}
    return {"metadata": {"name": name, "labels": {LABEL: run_id, **(extra_labels or {})}}, "spec": spec}


def _warning(core: Any, ns: str, name: str) -> str:
    """파드가 왜 안 뜨는지 — 마지막 경고 이벤트."""
    try:
        items = core.list_namespaced_event(ns, field_selector=f"involvedObject.name={name},type=Warning").items
    except Exception:  # noqa: BLE001 — 사유를 덧붙이는 용도라 못 읽으면 뺀다
        return ""
    return items[-1].message[:300] if items else ""


def wait(client: Any, ns: str, name: str, until: tuple[str, ...], deadline: float, tick: Callable[[], None], start_seconds: float) -> Any:
    """파드가 ``until`` 상태가 될 때까지 기다린다. 뜰 수 없는 사유면 바로 끝낸다. ``tick`` 은 중지 요청을 예외로 알린다."""
    core, misses, start_by = k8s.CoreV1Api(client), 0, time.monotonic() + start_seconds
    while True:
        tick()
        try:
            p = core.read_namespaced_pod(name, ns)
            misses = 0
        except Exception as e:  # noqa: BLE001 — API 서버가 잠깐 안 받는 것으로 긴 테스트를 버리지 않는다
            misses += 1
            if misses > 5 or (isinstance(e, ApiException) and e.status in (401, 403, 404)):
                raise
            time.sleep(POLL_SECONDS)
            continue
        if p.status.phase in until:
            return p
        if p.status.phase in ("Succeeded", "Failed"):
            raise LoadTestError(502, f"테스트 파드가 먼저 끝났습니다 — {tail(client, ns, name) or p.status.message or p.status.phase}")
        for c in p.status.container_statuses or []:
            w = c.state.waiting if c.state else None
            if w and w.reason in _PULL:
                raise LoadTestError(502, f"테스트 파드를 띄울 수 없음 — {w.reason}: {(w.message or '')[:240]}")
        now = time.monotonic()
        if p.status.phase == "Pending" and now > start_by:
            why = next((c.message for c in p.status.conditions or [] if c.type == "PodScheduled" and c.status == "False"), None)
            raise LoadTestError(504, f"테스트 파드가 {round(start_seconds / 60)}분 안에 뜨지 않음 — {why or _warning(core, ns, name) or '사유 없음'}"[:400])
        if now > deadline:
            raise LoadTestError(504, "단계 시간 초과 — 설정의 단계 제한 시간을 늘리거나 강도를 낮추세요")
        time.sleep(POLL_SECONDS)


def log(client: Any, ns: str, name: str) -> str:
    # 기본 응답 처리는 JSON 출력을 dict 로 바꿔 버린다
    r = k8s.CoreV1Api(client).read_namespaced_pod_log(name, ns, _preload_content=False)
    return r.data.decode("utf-8", "replace")


def tail(client: Any, ns: str, name: str) -> str:
    try:
        lines = [ln for ln in log(client, ns, name).splitlines() if ln.strip()]
    except Exception:  # noqa: BLE001 — 사유를 덧붙이는 용도라 못 읽으면 뺀다
        return ""
    return " / ".join(lines[-3:])[:300]


def delete_pod(client: Any, ns: str, name: str) -> None:
    """지우고 컨테이너가 끝날 때까지 기다린다 — 유예 0(강제)은 프로세스가 도는데도 파드만 먼저 사라진다."""
    core = k8s.CoreV1Api(client)
    try:
        core.delete_namespaced_pod(name, ns, grace_period_seconds=1)
        end = time.monotonic() + 60
        while time.monotonic() < end:
            core.read_namespaced_pod(name, ns)
            time.sleep(1)
    except ApiException as e:
        if e.status != 404:
            raise


def clean(client: Any, ns: str, run_id: str) -> list[str]:
    """이 테스트가 만든 것을 모두 지운다 → 지우지 못한 자원 이름."""
    core, sel, left = k8s.CoreV1Api(client), f"{LABEL}={run_id}", []
    kinds = (("pod", core.list_namespaced_pod, core.delete_namespaced_pod), ("service", core.list_namespaced_service, core.delete_namespaced_service),
             ("pvc", core.list_namespaced_persistent_volume_claim, core.delete_namespaced_persistent_volume_claim))
    volumes = []
    for kind, ls, rm in kinds:
        try:
            items = ls(ns, label_selector=sel).items
        except Exception as e:  # noqa: BLE001
            left.append(f"{kind} 목록 — {reason(e)}")
            continue
        for it in items:
            if kind == "pvc" and it.spec.volume_name:
                volumes.append(it.spec.volume_name)
            try:
                rm(it.metadata.name, ns, **({"grace_period_seconds": 1} if kind == "pod" else {}))
            except ApiException as e:
                if e.status != 404:
                    left.append(f"{kind}/{it.metadata.name} — {reason(e)}")
    for name in volumes:
        try:
            pv = core.read_persistent_volume(name)
            if pv.spec.persistent_volume_reclaim_policy != "Delete":
                left.append(f"pv/{name} — reclaimPolicy {pv.spec.persistent_volume_reclaim_policy}")
        except Exception:  # noqa: BLE001 — 이미 지워졌거나 PV 읽기 권한이 없다
            continue
    return left


def clean_own(client: Any, run_id: str, seconds: float, beat: Callable[[], None]) -> list[str]:
    """전용 네임스페이스와 임시 권한을 지우고 사라질 때까지 기다린다 → 남은 것."""
    core, rbac, sel, left = k8s.CoreV1Api(client), k8s.RbacAuthorizationV1Api(client), f"{LABEL}={run_id}", []

    def remaining() -> list[Any]:
        return core.list_namespace(label_selector=sel).items

    try:
        # 도구가 돌고 있으면 지우는 동안에도 네임스페이스를 새로 만든다 — 먼저 멈춘다
        for ns in (n.metadata.name for n in remaining() if OWN in (n.metadata.labels or {})):
            for p in core.list_namespaced_pod(ns, label_selector=sel).items:
                delete_pod(client, ns, p.metadata.name)
        for ls, rm in ((rbac.list_cluster_role_binding, rbac.delete_cluster_role_binding), (rbac.list_cluster_role, rbac.delete_cluster_role)):
            for it in ls(label_selector=sel).items:
                rm(it.metadata.name)
        own = [n.metadata.name for n in remaining()]
        for name in own:
            core.delete_namespace(name)
        end = time.monotonic() + seconds
        while (items := remaining()) and time.monotonic() < end:
            beat()
            time.sleep(POLL_SECONDS)
        left += [f"namespace/{n.metadata.name} — 지우는 중" for n in items]
        left += [f"pv/{v.metadata.name} — reclaimPolicy {v.spec.persistent_volume_reclaim_policy}" for v in core.list_persistent_volume().items
                 if v.spec.claim_ref and v.spec.claim_ref.namespace in own and v.spec.persistent_volume_reclaim_policy != "Delete"]
    except Exception as e:  # noqa: BLE001 — 남은 것을 사람이 지울 수 있게 이름을 남긴다
        left.append(f"라벨 {sel} 자원 — {reason(e)}")
    return left
