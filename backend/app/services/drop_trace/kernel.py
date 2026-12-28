"""pwru 임시 특권 파드 — 노드를 지정해 띄우고 끝나면 지운다. 남은 파드는 beat ``drop-trace-cleanup`` 이 라벨로 지운다.

상시 에이전트(``pep-bpf-agent``)는 고정 맵 읽기만 약속하므로 kprobe 를 거는 추적은 요청 때만 뜨는 파드로 둔다.
"""
from __future__ import annotations

import json
import logging
import time
from datetime import datetime, timedelta
from typing import Any, Callable

from kubernetes import client as k8s
from sqlalchemy.orm import Session

from app.services import command_trace, run_control
from app.services.k8s_client_pool import get_api_client

logger = logging.getLogger(__name__)

RUN_LABEL = "pep.drop-trace/run"
READY_TEXT = "Listening for events"
LOG_BYTES = 2_000_000
_TIMEOUT = (5, 15)
_WAITING_FAILED = {"ErrImagePull", "ImagePullBackOff", "InvalidImageName", "CreateContainerConfigError",
                   "CreateContainerError", "RunContainerError"}


def pod_manifest(name: str, run_id: str, node: str, namespace: str, image: str, command: list[str],
                 max_sec: int) -> dict[str, Any]:
    return {
        "apiVersion": "v1", "kind": "Pod",
        "metadata": {"name": name, "namespace": namespace,
                     "labels": {"app.kubernetes.io/managed-by": "pep", RUN_LABEL: run_id}},
        "spec": {
            "nodeName": node, "hostNetwork": True, "hostPID": True, "restartPolicy": "Never",
            "activeDeadlineSeconds": max_sec, "terminationGracePeriodSeconds": 0,
            "automountServiceAccountToken": False, "tolerations": [{"operator": "Exists"}],
            "containers": [{
                "name": "pwru", "image": image, "command": command, "securityContext": {"privileged": True},
                "volumeMounts": [{"name": "debugfs", "mountPath": "/sys/kernel/debug"}],
            }],
            "volumes": [{"name": "debugfs", "hostPath": {"path": "/sys/kernel/debug", "type": "Directory"}}],
        },
    }


def _reason(e: Exception) -> str:
    if isinstance(e, k8s.ApiException):
        try:
            detail = json.loads(e.body)["message"]
        except (TypeError, ValueError, KeyError):
            detail = e.reason
        return f"K8S API {e.status} {str(detail)[:200]}"
    return str(e)[:200]


class PwruPod:
    def __init__(self, api_client: Any, manifest: dict[str, Any]) -> None:
        self.v1 = k8s.CoreV1Api(api_client)
        self.manifest = manifest
        self.name, self.ns = manifest["metadata"]["name"], manifest["metadata"]["namespace"]
        self.created = False

    def start(self, timeout: float, check: Callable[[], None]) -> str | None:
        """띄우고 추적이 시작될 때까지 기다린다 → 실패 사유. 서버가 만들기를 거부하면 ``created`` 가 False 로 남는다."""
        node = self.manifest["spec"]["nodeName"]
        command_trace.record("k8s", node, ["create", "pod", f"{self.ns}/{self.name}", "--",
                                           *self.manifest["spec"]["containers"][0]["command"]])
        try:
            self.v1.create_namespaced_pod(self.ns, self.manifest, _request_timeout=_TIMEOUT)
        except Exception as e:  # noqa: BLE001 — 노드별 격리
            self.created = not isinstance(e, k8s.ApiException)  # 응답을 못 받았으면 떴을 수도 있다
            return f"추적 파드 생성 실패 — {_reason(e)}"
        self.created = True
        end = time.monotonic() + timeout
        state = "Pending"
        while time.monotonic() < end:
            check()
            try:
                pod = self.v1.read_namespaced_pod(self.name, self.ns, _request_timeout=_TIMEOUT)
                state = pod.status.phase or state
                for c in pod.status.container_statuses or []:
                    w = c.state.waiting if c.state else None
                    if w and w.reason in _WAITING_FAILED:
                        return f"추적 파드 {w.reason} — {(w.message or '')[:160]}"
                if state in ("Running", "Failed", "Succeeded"):
                    text = self.logs()
                    if READY_TEXT in text:
                        return None
                    if state != "Running":
                        return f"pwru 시작 실패 — {(text.strip().splitlines() or [pod.status.reason or state])[-1][:200]}"
            except k8s.ApiException as e:
                return f"추적 파드 조회 실패 — {_reason(e)}"
            time.sleep(1)
        return f"추적 파드가 {int(timeout):,}초 안에 시작되지 않음({state})"

    def logs(self) -> str:
        return self.v1.read_namespaced_pod_log(self.name, self.ns, limit_bytes=LOG_BYTES, _request_timeout=_TIMEOUT) or ""

    def delete(self) -> bool:
        if not self.created:
            return True
        try:
            self.v1.delete_namespaced_pod(self.name, self.ns, grace_period_seconds=0, _request_timeout=_TIMEOUT)
        except k8s.ApiException as e:
            if e.status != 404:
                logger.warning("drop-trace 파드 삭제 실패 %s/%s: %s", self.ns, self.name, _reason(e))
                return False
        except Exception as e:  # noqa: BLE001 — 남은 파드는 beat 가 지운다
            logger.warning("drop-trace 파드 삭제 실패 %s/%s: %s", self.ns, self.name, _reason(e))
            return False
        return True


def cleanup(db: Session) -> dict[str, int]:
    """파드를 남기고 끝난 실행(서버 재시작·삭제 실패)의 파드를 라벨로 지운다."""
    from app.models.cluster import Cluster
    from app.models.drop_trace import DropTraceRun

    rows = db.query(DropTraceRun).filter(
        DropTraceRun.pod_namespace.isnot(None),
        DropTraceRun.started_at > datetime.utcnow() - timedelta(days=7)).all()
    cleaned = failed = 0
    for row in rows:
        run_control.close_stale(db, DropTraceRun, row.cluster_id)
        db.commit()
        if row.status == "running":
            continue
        try:
            cluster = db.query(Cluster).filter(Cluster.id == row.cluster_id).one()
            k8s.CoreV1Api(get_api_client(cluster)).delete_collection_namespaced_pod(
                row.pod_namespace, label_selector=f"{RUN_LABEL}={row.id}", grace_period_seconds=0, _request_timeout=_TIMEOUT)
            row.pod_namespace = None
            db.commit()
            cleaned += 1
        except Exception as e:  # noqa: BLE001 — 클러스터별 격리, 다음 주기에 다시
            db.rollback()
            failed += 1
            logger.warning("drop-trace 정리 실패 run=%s: %s", row.id, _reason(e))
    return {"cleaned": cleaned, "failed": failed}
