"""테스트 종류, 강도별 기본값, 지표, 합격 기준 기본 템플릿.

값이 없는 템플릿(``None``)은 공식 기준이 없는 것 — 수치와 이전 대비만 보이고, 운영자가 화면에서 채운다.
"""
from __future__ import annotations

from typing import Any

LEVELS = ("light", "standard", "heavy")

KINDS: dict[str, dict[str, Any]] = {
    "etcd_disk": {"title": "etcd 디스크", "what": "etcd 가 쓰기를 제때 끝내는지", "tool": "fio", "target": "control_plane"},
    "storage": {"title": "스토리지", "what": "PVC 의 읽기·쓰기 속도", "tool": "fio", "target": "storage_class"},
    "network": {"title": "네트워크", "what": "노드 사이 대역폭", "tool": "iperf3", "target": "nodes"},
    "etcd_perf": {"title": "etcd 부하", "what": "etcd 가 부하를 견디는지", "tool": "etcdctl", "target": "control_plane"},
    "storage_check": {"title": "스토리지 진단", "what": "PVC 생성과 스냅샷 복원", "tool": "kubestr", "target": "storage_class"},
    "cluster_load": {"title": "클러스터 부하", "what": "파드가 한꺼번에 떠도 버티는지", "tool": "kube-burner", "target": "cluster"},
}

# 강도별 값 — 구축 테스트 설정에서 고친다. (키, 화면 이름)
PARAM_LABELS = {
    "etcd_disk": {"size_mb": "쓰는 양(MB)", "block_bytes": "블록(byte)"},
    "storage": {"pvc_gb": "PVC(GiB)", "size_gb": "테스트 파일(GiB)", "runtime_s": "패턴당 시간(초)", "iodepth": "동시 I/O"},
    "network": {"seconds": "쌍당 시간(초)", "parallel": "동시 연결", "max_nodes": "최대 노드", "service": "Service 경유(1/0)"},
    "etcd_perf": {"load": "부하(s·m·l·xl)"},
    "storage_check": {"pvc_gb": "PVC(GiB)"},
    "cluster_load": {"pods": "파드", "per_namespace": "네임스페이스당 파드", "qps": "초당 요청", "wait_min": "Ready 대기(분)"},
}


def params_text(kind: str, params: dict[str, Any], sep: str = " · ") -> str:
    # JSONB 는 키 순서를 바꾼다 — 화면 이름을 정한 순서로 쓴다
    return sep.join(f"{label} {params[k]}" for k, label in PARAM_LABELS[kind].items())


# 자원을 스스로 만드는 도구 — 테스트마다 전용 네임스페이스와 임시 권한을 준다
OWN_NAMESPACE = ("storage_check", "cluster_load")
# 글로만 출력하는 도구 — 직접 지정 지표를 JSON 경로가 아니라 정규식으로 읽는다
TEXT_OUTPUT = ("etcd_perf", "storage_check", "cluster_load")
LEVEL_DEFAULTS: dict[str, dict[str, dict[str, Any]]] = {
    "etcd_disk": {"light": {"size_mb": 22, "block_bytes": 2300}, "standard": {"size_mb": 100, "block_bytes": 2300}, "heavy": {"size_mb": 500, "block_bytes": 2300}},
    "storage": {"light": {"pvc_gb": 2, "size_gb": 1, "runtime_s": 15, "iodepth": 16}, "standard": {"pvc_gb": 10, "size_gb": 8, "runtime_s": 60, "iodepth": 32},
                "heavy": {"pvc_gb": 40, "size_gb": 32, "runtime_s": 180, "iodepth": 64}},
    "network": {"light": {"seconds": 10, "parallel": 1, "max_nodes": 3, "service": 0}, "standard": {"seconds": 30, "parallel": 4, "max_nodes": 5, "service": 1},
                "heavy": {"seconds": 60, "parallel": 8, "max_nodes": 10, "service": 1}},
    "etcd_perf": {"light": {"load": "s"}, "standard": {"load": "m"}, "heavy": {"load": "l"}},
    # kubestr 의 fio 는 2GB 파일 4개를 쓴다
    "storage_check": {"light": {"pvc_gb": 10}, "standard": {"pvc_gb": 20}, "heavy": {"pvc_gb": 100}},
    "cluster_load": {"light": {"pods": 30, "per_namespace": 30, "qps": 5, "wait_min": 5}, "standard": {"pods": 200, "per_namespace": 50, "qps": 20, "wait_min": 10},
                     "heavy": {"pods": 1000, "per_namespace": 100, "qps": 50, "wait_min": 20}},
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
    "storage_check": {"provisioner_found": ("provisioner 확인(1=예)", ""), "pvc_ok": ("PVC 생성·쓰기(1=성공)", ""),
                      "kubestr_read_iops": ("읽기 IOPS", ""), "kubestr_write_iops": ("쓰기 IOPS", ""), "snapshot_ok": ("스냅샷 복원(1=성공)", "")},
    "cluster_load": {"pod_ready_p99_s": ("파드 Ready p99", "s"), "failed_pods": ("실패한 파드", "개"), "api_mutating_p99_s": ("API 쓰기 p99", "s"),
                     "api_get_p99_s": ("API 단건 조회 p99", "s"), "api_list_p99_s": ("API 목록 조회 p99", "s")},
}

# 공식 기준은 K8S 버전과 무관하다 — Kubernetes SLO 는 버전을 나누지 않고, etcdctl 3.5 와 3.6 의 판정값도 같다(2026-12-30 확인).
# 버전마다 다른 사내 기준은 화면에서 적용 범위(k8s_min·k8s_max)를 정해 더한다.
# (출처, 링크)
_ETCD = ("etcd 문서", "https://etcd.io/docs/v3.5/op-guide/hardware/")
_ETCDCTL = ("etcdctl 판정값", "https://github.com/etcd-io/etcd/blob/v3.5.21/etcdctl/ctlv3/command/check.go")
_SLO = ("Kubernetes SLO", "https://github.com/kubernetes/community/blob/master/sig-scalability/slos/slos.md")
_KUBESTR = ("kubestr", "https://github.com/kastenhq/kubestr")
_BURNER = ("kube-burner", "https://kube-burner.github.io/kube-burner/latest/")
_USER = ("공식 기준 없음", "")


def _t(kind: str, metric: str, op: str, value: float | None, source: tuple[str, str], note: str = "환경에 맞는 값을 넣으세요", *, key: str | None = None,
       label: str | None = None, enabled: bool = True) -> dict[str, Any]:
    name, unit = METRICS[kind][metric]
    return {"template_key": key or f"{kind}.{metric}", "kind": kind, "metric": metric, "label": label or name, "op": op, "value": value,
            "unit": unit, "source": source[0], "source_url": source[1], "note": note, "enabled": enabled}


TEMPLATES: list[dict[str, Any]] = [
    _t("etcd_disk", "fdatasync_p99_ms", "<=", 10, _ETCD, "WAL fsync p99 가 이보다 느리면 리더 선출이 흔들립니다"),
    _t("etcd_disk", "fdatasync_iops", ">=", 50, _ETCD, "순차 쓰기 최소값", label="fdatasync IOPS (최소)"),
    _t("etcd_disk", "fdatasync_iops", ">=", 500, _ETCD, "부하가 큰 클러스터의 권고값", key="etcd_disk.fdatasync_iops_heavy", label="fdatasync IOPS (고부하)", enabled=False),
    *[_t("storage", f"{k}_{m}", op, None, _USER) for k, *_ in FIO_PATTERNS for m, op in (("mbps" if k.startswith("seq") else "iops", ">="), ("p99_ms", "<="))],
    _t("network", "gbps", ">=", None, _USER, "NIC 속도를 기준으로 넣으세요"),
    _t("network", "retransmits", "<=", None, _USER),
    _t("etcd_perf", "tool_pass", "==", 1, _ETCDCTL, "아래 항목과 처리량을 모두 넘으면 PASS"),
    _t("etcd_perf", "slowest_s", "<=", 0.5, _ETCDCTL, "이보다 크면 etcdctl 이 FAIL 로 봅니다"),
    _t("etcd_perf", "stddev_s", "<=", 0.1, _ETCDCTL, "이보다 크면 etcdctl 이 FAIL 로 봅니다"),
    _t("etcd_perf", "writes_per_s", ">=", None, _USER, "etcdctl 은 부하 목표의 90% 를 넘으면 통과로 봅니다"),
    _t("storage_check", "provisioner_found", "==", 1, _KUBESTR, "StorageClass 와 provisioner 를 찾았는지"),
    _t("storage_check", "pvc_ok", "==", 1, _KUBESTR, "PVC 를 만들어 파드에 붙이고 fio 로 읽고 썼는지"),
    _t("storage_check", "kubestr_read_iops", ">=", None, _USER),
    _t("storage_check", "kubestr_write_iops", ">=", None, _USER),
    _t("storage_check", "snapshot_ok", "==", 1, _KUBESTR, "스냅샷을 떠서 새 PVC 로 되살렸는지. 스냅샷을 쓰는 스토리지면 켜세요", enabled=False),
    _t("cluster_load", "pod_ready_p99_s", "<=", 5, _SLO, "이미지 pull 을 뺀 파드 시작 시간"),
    _t("cluster_load", "failed_pods", "==", 0, _BURNER, "대기 시간 안에 Ready 가 되지 않은 파드"),
    _t("cluster_load", "api_mutating_p99_s", "<=", 1, _SLO, "변경 요청(POST·PUT·PATCH·DELETE)"),
    _t("cluster_load", "api_get_p99_s", "<=", 1, _SLO, "객체 1개 조회"),
    _t("cluster_load", "api_list_p99_s", "<=", 30, _SLO, "네임스페이스·클러스터 범위 목록 조회"),
]
