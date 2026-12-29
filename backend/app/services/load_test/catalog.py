"""시험 종류, 강도별 기본값, 지표, 합격 기준 기본 템플릿.

값이 없는 템플릿(``None``)은 공식 기준이 없는 것 — 수치와 이전 대비만 보이고, 운영자가 화면에서 채운다.
"""
from __future__ import annotations

from typing import Any

LEVELS = ("light", "standard", "heavy")

KINDS: dict[str, dict[str, Any]] = {
    "etcd_disk": {"title": "etcd 디스크", "tool": "fio", "runnable": True, "target": "control_plane"},
    "storage": {"title": "스토리지", "tool": "fio", "runnable": True, "target": "storage_class"},
    "network": {"title": "네트워크", "tool": "iperf3", "runnable": True, "target": "nodes"},
    "etcd_perf": {"title": "etcd 부하", "tool": "etcdctl", "runnable": True, "target": "control_plane"},
    "storage_check": {"title": "스토리지 진단", "tool": "kubestr", "runnable": False, "target": "storage_class"},
    "cluster_load": {"title": "클러스터 부하", "tool": "kube-burner", "runnable": False, "target": "nodes"},
}

# 강도별 값 — 구축 시험 설정에서 고친다. (키, 화면 이름)
PARAM_LABELS = {
    "etcd_disk": {"size_mb": "쓰는 양(MB)", "block_bytes": "블록(byte)"},
    "storage": {"pvc_gb": "PVC(GiB)", "size_gb": "시험 파일(GiB)", "runtime_s": "패턴당 시간(초)", "iodepth": "동시 I/O"},
    "network": {"seconds": "쌍당 시간(초)", "parallel": "동시 연결", "max_nodes": "최대 노드", "service": "Service 경유(1/0)"},
    "etcd_perf": {"load": "부하(s·m·l·xl)"},
}
LEVEL_DEFAULTS: dict[str, dict[str, dict[str, Any]]] = {
    "etcd_disk": {"light": {"size_mb": 22, "block_bytes": 2300}, "standard": {"size_mb": 100, "block_bytes": 2300}, "heavy": {"size_mb": 500, "block_bytes": 2300}},
    "storage": {"light": {"pvc_gb": 2, "size_gb": 1, "runtime_s": 15, "iodepth": 16}, "standard": {"pvc_gb": 10, "size_gb": 8, "runtime_s": 60, "iodepth": 32},
                "heavy": {"pvc_gb": 40, "size_gb": 32, "runtime_s": 180, "iodepth": 64}},
    "network": {"light": {"seconds": 10, "parallel": 1, "max_nodes": 3, "service": 0}, "standard": {"seconds": 30, "parallel": 4, "max_nodes": 5, "service": 1},
                "heavy": {"seconds": 60, "parallel": 8, "max_nodes": 10, "service": 1}},
    "etcd_perf": {"light": {"load": "s"}, "standard": {"load": "m"}, "heavy": {"load": "l"}},
}

# (step, rw, bs, 화면 이름)
FIO_PATTERNS = (("randread", "randread", "4k", "랜덤 읽기 4k"), ("randwrite", "randwrite", "4k", "랜덤 쓰기 4k"),
                ("seqread", "read", "1m", "순차 읽기 1M"), ("seqwrite", "write", "1m", "순차 쓰기 1M"))

# metric → (화면 이름, 단위)
METRICS: dict[str, dict[str, tuple[str, str]]] = {
    "etcd_disk": {"fdatasync_p99_ms": ("fdatasync p99", "ms"), "fdatasync_iops": ("fdatasync IOPS", "")},
    "storage": {**{f"{k}_{m}": (f"{label} {name}", unit) for k, _rw, _bs, label in FIO_PATTERNS
                   for m, name, unit in (("iops", "IOPS", ""), ("mbps", "처리량", "MB/s"), ("p99_ms", "p99 지연", "ms"))}},
    "network": {"gbps": ("대역폭", "Gbps"), "retransmits": ("재전송", "회")},
    "etcd_perf": {"writes_per_s": ("쓰기 처리량", "writes/s"), "slowest_s": ("가장 느린 요청", "s"), "stddev_s": ("지연 편차", "s"), "tool_pass": ("etcdctl 판정(1=PASS)", "")},
    "storage_check": {"provisioner_found": ("provisioner 확인(1=예)", ""), "pvc_ok": ("PVC 생성(1=성공)", ""), "snapshot_supported": ("스냅샷 지원(1=예)", "")},
    "cluster_load": {"pod_ready_p99_s": ("파드 Ready p99", "s"), "failed_pods": ("실패한 파드", "개"), "api_mutating_p99_s": ("API 쓰기 p99", "s"),
                     "api_get_p99_s": ("API 단건 조회 p99", "s"), "api_list_p99_s": ("API 목록 조회 p99", "s")},
}

_ETCD_DOC = "etcd 문서 Hardware recommendations"
_ETCDCTL = "etcdctl check perf 의 판정값"
_SLO = "Kubernetes SLI/SLO"
_USER = "공식 기준 없음 — 환경에 맞춰 입력"


def _t(kind: str, metric: str, op: str, value: float | None, note: str, *, key: str | None = None, label: str | None = None, enabled: bool = True) -> dict[str, Any]:
    name, unit = METRICS[kind][metric]
    return {"template_key": key or f"{kind}.{metric}", "kind": kind, "metric": metric, "label": label or name, "op": op, "value": value,
            "unit": unit, "note": note, "enabled": enabled}


TEMPLATES: list[dict[str, Any]] = [
    _t("etcd_disk", "fdatasync_p99_ms", "<=", 10, f"{_ETCD_DOC} — WAL fsync p99 10ms 미만"),
    _t("etcd_disk", "fdatasync_iops", ">=", 50, f"{_ETCD_DOC} — 최소 50 순차 IOPS", label="fdatasync IOPS (최소)"),
    _t("etcd_disk", "fdatasync_iops", ">=", 500, f"{_ETCD_DOC} — 부하가 큰 클러스터는 500", key="etcd_disk.fdatasync_iops_heavy", label="fdatasync IOPS (고부하)", enabled=False),
    *[_t("storage", f"{k}_{m}", op, None, _USER) for k, *_ in FIO_PATTERNS for m, op in (("mbps" if k.startswith("seq") else "iops", ">="), ("p99_ms", "<="))],
    _t("network", "gbps", ">=", None, f"{_USER}(NIC 속도 기준)"),
    _t("network", "retransmits", "<=", None, _USER),
    _t("etcd_perf", "tool_pass", "==", 1, _ETCDCTL),
    _t("etcd_perf", "slowest_s", "<=", 0.5, _ETCDCTL),
    _t("etcd_perf", "stddev_s", "<=", 0.1, _ETCDCTL),
    _t("etcd_perf", "writes_per_s", ">=", None, "etcdctl 은 부하 목표의 90% 를 넘어야 PASS"),
    _t("storage_check", "provisioner_found", "==", 1, "kubestr 진단 항목"),
    _t("storage_check", "pvc_ok", "==", 1, "kubestr 진단 항목"),
    _t("storage_check", "snapshot_supported", "==", 1, "kubestr CSI 스냅샷 확인", enabled=False),
    _t("cluster_load", "pod_ready_p99_s", "<=", 5, f"{_SLO} — 파드 시작 p99 5초(이미지 pull 제외)"),
    _t("cluster_load", "failed_pods", "==", 0, "kube-burner 작업 결과"),
    _t("cluster_load", "api_mutating_p99_s", "<=", 1, f"{_SLO} — 변경 요청 1초"),
    _t("cluster_load", "api_get_p99_s", "<=", 1, f"{_SLO} — 단건 조회 1초"),
    _t("cluster_load", "api_list_p99_s", "<=", 30, f"{_SLO} — 클러스터 범위 목록 30초"),
]
