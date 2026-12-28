"""인스펙터 카탈로그 — 영역·실행기·기본 그룹(DAY0~3)·기본 점검 항목 시드·로드.

기본 항목·그룹은 부팅 시 **없는 key 만** 넣는다. 넣은 key 는 AppSetting ``inspector.seeded`` 에 기록해 관리자가
지운 항목을 되살리지 않는다. 라이프사이클 판정기(``services/lifecycle/probes.py``)와 등록 점검
(``checks.py`` — 인증서·etcd·PVC·OOM …)은 Python 실행기의 내장 판정기로 옮겨 온다(기준 값은 항목 ``spec.params``).
"""
from __future__ import annotations

from types import SimpleNamespace
from typing import Any, NamedTuple, Optional

from sqlalchemy.orm import Session

from app.services import cdp_checks as CDP
from app.services import cluster_defs as CD
from app.services.inspector.cluster_build import VARS as BUILD_VARS
from app.services.node_inspector.script import fill_placeholders

AREAS = {"linux": "LINUX OS", "k8s": "K8S", "hw": "OS HW", "core": "코어 서비스", "ops": "운영 체계"}
EXECUTOR_LABEL = {"bash": "Bash", "ansible": "Ansible", "python": "Python", "k8s_api": "K8S API"}
TARGETS = ("node", "cluster")
SEVERITIES = ("fail", "warn")
STATUSES = ("pass", "warn", "fail", "error", "na")
SEEDED_KEY = "inspector.seeded"
# 기본 그룹 설명의 옛 문구 — 운영자가 고치지 않은 행만 새 문구로 바꾼다.
_OLD_HINTS = {"day3": "고도화 — 튜닝·자동화"}

# 클러스터마다 다르게 둘 수 있는 값
ITEM_FIELDS = ("title", "area", "executor", "spec", "target", "node_glob", "parse", "parse_arg", "op", "expected", "severity", "hint",
               "remediation", "enabled", "sort_order")
GROUP_FIELDS = ("name", "hint", "sort_order")
STAGE_GROUPS = ("day0", "day1", "day2", "day3")
DEFAULT_GROUPS: list[dict[str, Any]] = [
    {"key": "day0", "name": "DAY0", "stage": "day0", "hint": "설계 — 대역·문서·권한·HW 기준"},
    {"key": "day1", "name": "DAY1", "stage": "day1", "hint": "구축 — OS 설정·컴포넌트 기동·구성 적용"},
    {"key": "day2", "name": "DAY2", "stage": "day2", "hint": "운영 — 정기 상태·드리프트"},
    {"key": "day3", "name": "DAY3", "stage": "day3", "hint": "운영 작업 — 데일리 점검·클러스터 변경 작업 전후"},
    {"key": "prejoin", "name": "노드 추가 전", "stage": None, "hint": "새 노드를 붙이기 전 OS·HW 확인"},
    {"key": "regular", "name": "정기 점검", "stage": None, "hint": "운영 중 주기적으로 보는 항목"},
    {"key": "cilium", "name": "Cilium", "stage": None, "hint": "CNI — 에이전트·노드 간 연결·IP·정책"},
    {"key": "build_install", "name": "구축 · 설치 전", "stage": None, "hint": "신규 구축과 노드 추가 — 구성(Git)과 새 서버. swap·IP 포워딩·SELinux 는 설치가 맞추므로 넣지 않는다"},
    {"key": "build_upgrade", "name": "구축 · 업그레이드 전", "stage": None, "hint": "버전 순서, 비울 수 없는 파드, 남는 자원, 없어지는 API"},
    {"key": "build_remove", "name": "구축 · 노드 삭제 전", "stage": None, "hint": "대상 노드가 MR 과 같은지, 함께 사라지는 파드와 볼륨"},
    {"key": "build_conform", "name": "구성 대조", "stage": None, "hint": "Git 에 적은 구성과 실제 클러스터의 차이"},
    {"key": "build_after", "name": "구축 · 작업 후", "stage": None, "hint": "작업이 끝난 뒤 노드·컴포넌트·구성 대조"},
    {"key": CDP.GROUP, "name": "CDP", "stage": None, "hint": "Cloudera Data Services 1.5.4 호스트 요구사항"},
]


def _bash(key: str, title: str, area: str, command: str, parse: str, op: str, expected: Optional[str],
          groups: list[str], hint: str, *, severity: str = "fail", arg: Optional[str] = None,
          remediation: Optional[str] = None) -> dict[str, Any]:
    return {"key": key, "title": title, "area": area, "executor": "bash", "spec": {"command": command},
            "target": "node", "parse": parse, "parse_arg": arg, "op": op, "expected": expected,
            "severity": severity, "groups": groups, "hint": hint, "remediation": remediation}


def _api(key: str, title: str, area: str, path: str, parse: str, arg: Optional[str], op: str,
         expected: Optional[str], groups: list[str], hint: str, *, severity: str = "fail",
         name_path: Optional[str] = None) -> dict[str, Any]:
    spec: dict[str, Any] = {"path": path}
    if name_path:
        spec["name_path"] = name_path
    return {"key": key, "title": title, "area": area, "executor": "k8s_api", "spec": spec, "target": "cluster",
            "parse": parse, "parse_arg": arg, "op": op, "expected": expected, "severity": severity,
            "groups": groups, "hint": hint}


def _ansible(key: str, title: str, area: str, tasks: str, parse: str, arg: Optional[str], op: str,
             expected: Optional[str], groups: list[str], hint: str, *, severity: str = "fail") -> dict[str, Any]:
    return {"key": key, "title": title, "area": area, "executor": "ansible", "spec": {"tasks": tasks},
            "target": "node", "parse": parse, "parse_arg": arg, "op": op, "expected": expected,
            "severity": severity, "groups": groups, "hint": hint}


_NODES = "/api/v1/nodes"
_NODE_NAMES = "items[*].metadata.name"

DEFAULT_ITEMS: list[dict[str, Any]] = [
    # ── LINUX OS (Bash · 노드) ──
    _bash("os.swap_off", "swap 꺼짐", "linux", "tail -n +2 /proc/swaps | wc -l", "first_number", "eq", "0",
          ["day1", "prejoin", "regular"], "켜진 swap 장치 수가 0 이면 통과 — kubelet 기본 요구 사항.",
          remediation="swapoff -a && sed -i '/ swap / s/^/#/' /etc/fstab"),
    _bash("os.swappiness", "vm.swappiness", "linux", "cat /proc/sys/vm/swappiness", "first_number", "le", "10",
          ["day1", "prejoin"], "swap 을 쓰더라도 메모리 회수 때 swap 을 피하도록 낮게 둔다.", severity="warn",
          remediation="sysctl -w vm.swappiness=1"),
    _bash("os.thp", "THP never·madvise", "linux", "cat /sys/kernel/mm/transparent_hugepage/enabled", "bracket",
          "in", "never,madvise", ["day2", "regular"], "Transparent Huge Pages 가 always 면 지연이 튄다.",
          severity="warn", remediation="echo never > /sys/kernel/mm/transparent_hugepage/enabled"),
    _bash("os.time_sync", "시간 동기", "linux",
          "timedatectl show -p NTPSynchronized --value 2>/dev/null || echo unknown", "first_line", "eq", "yes",
          ["day1", "prejoin", "regular"], "NTP(chrony) 동기 상태 — 인증서·etcd 가 시간 차에 민감하다.",
          remediation="systemctl enable --now chronyd"),
    _bash("os.timezone", "시간대 일치", "linux",
          "timedatectl show -p Timezone --value 2>/dev/null || cat /etc/timezone", "first_line", "same", None,
          ["day1", "prejoin"], "모든 노드 시간대가 같으면 통과(로그 시각 비교용).", severity="warn"),
    _bash("os.nofile", "열린 파일 한도", "linux", "ulimit -n", "first_number", "ge", "65536",
          ["day1", "prejoin"], "로그인 셸 nofile 한도.", severity="warn"),
    _bash("os.ip_forward", "IP 포워딩", "linux", "cat /proc/sys/net/ipv4/ip_forward", "first_number", "eq", "1",
          ["day1", "prejoin"], "Pod 트래픽 라우팅에 필요.", remediation="sysctl -w net.ipv4.ip_forward=1"),
    _bash("os.dns", "호스트 이름 해석", "linux", "getent hosts \"$(hostname)\" | awk '{print $1}' | head -1",
          "first_line", "not_empty", None, ["day1", "prejoin"], "자기 호스트 이름이 IP 로 풀리면 통과."),
    _bash("os.disk_root", "루트 디스크 사용률", "linux", "df -P / | awk 'NR==2{print $5}'", "first_number", "le",
          "85", ["day2", "regular"], "/ 사용률(%) 기준 이하면 통과."),
    _bash("os.disk_varlib", "/var/lib 디스크 사용률", "linux", "df -P /var/lib | awk 'NR==2{print $5}'",
          "first_number", "le", "85", ["day2", "regular"], "컨테이너 이미지·etcd 가 쓰는 /var/lib 사용률(%)."),
    _bash("tune.somaxconn", "net.core.somaxconn", "linux", "cat /proc/sys/net/core/somaxconn", "first_number",
          "ge", "4096", ["day3"], "연결 대기열 — 트래픽이 많은 노드 튜닝 기준.", severity="warn",
          remediation="sysctl -w net.core.somaxconn=4096"),
    _bash("tune.max_map_count", "vm.max_map_count", "linux", "cat /proc/sys/vm/max_map_count", "first_number",
          "ge", "262144", ["day3"], "검색·DB 워크로드가 요구하는 메모리 맵 수.", severity="warn",
          remediation="sysctl -w vm.max_map_count=262144"),
    # ── OS HW (Bash · 노드) ──
    _bash("hw.cpu", "CPU 코어 수", "hw", "nproc", "first_number", "ge", "4", ["day0", "prejoin"],
          "설계 최소 코어 수 이상이면 통과."),
    _bash("hw.mem", "메모리(GiB)", "hw", "awk '/MemTotal/{printf \"%d\", $2/1048576}' /proc/meminfo",
          "first_number", "ge", "8", ["day0", "prejoin"], "설계 최소 메모리 이상이면 통과."),
    _bash("hw.disk_io_error", "디스크 I/O 오류", "hw",
          "if log=$(dmesg 2>/dev/null); then printf '%s\\n' \"$log\" | grep -ciE 'I/O error|medium error'; "
          "else echo 'dmesg 를 읽지 못함 — root 권한 필요'; fi", "first_number", "eq", "0",
          ["day2", "regular"], "커널 로그의 디스크 I/O 오류 줄 수. 커널 로그를 읽을 권한이 없으면 수집 실패로 남는다.",
          severity="warn"),
    # ── 백업 확인 — 백업하는 노드에서만 뜻이 있어 그룹에 넣지 않는다(K8S 인젝터 사후 확인이 대상 노드에 돌린다) ──
    _bash("backup.etcd_fresh", "etcd 백업 신선도", "core",
          "find /var/backups/etcd -name 'etcd-*.db' -mmin -1440 -size +10k 2>/dev/null | wc -l", "first_number",
          "ge", "1", [], "24시간 안에 만든 10KiB 초과 스냅샷이 있으면 통과. 경로는 백업 작업의 backup_dir 과 맞춘다."),
    # ── Ansible · 노드 ──
    _ansible("os.kernel_same", "커널 버전 일치", "linux",
             "- name: kernel\n  ansible.builtin.command: uname -r\n  changed_when: false\n",
             "first_line", None, "same", None, ["day1", "prejoin", "regular"],
             "모든 노드 커널 버전이 같으면 통과.", severity="warn"),
    _ansible("os.selinux", "SELinux 꺼짐", "linux",
             "- name: selinux facts\n  ansible.builtin.setup:\n    gather_subset: ['!all', '!min', 'selinux']\n",
             "json_path", "ansible_facts.ansible_selinux.status", "in", "disabled", ["day1", "prejoin"],
             "SELinux 상태 — 운영 정책상 disabled 가 기준.", severity="warn"),
    # ── K8S API · 클러스터 ──
    _api("k8s.readyz", "API 서버 readyz", "k8s", "/readyz", "first_line", None, "eq", "ok",
         ["day1", "day2", "regular"], "API 서버 준비 상태 응답이 ok 면 통과."),
    _api("k8s.nodes_ready", "노드 Ready", "k8s", _NODES, "json_path",
         "items[*].status.conditions[?(@.type=='Ready')].status", "eq", "True", ["day1", "day2", "regular"],
         "모든 노드 Ready 조건이 True 면 통과.", name_path=_NODE_NAMES),
    _api("k8s.kubelet_same", "kubelet 버전 일치", "k8s", _NODES, "json_path",
         "items[*].status.nodeInfo.kubeletVersion", "same", None, ["day1", "day2"],
         "모든 노드 kubelet 버전이 같으면 통과.", severity="warn", name_path=_NODE_NAMES),
    _api("k8s.runtime_same", "런타임 버전 일치", "k8s", _NODES, "json_path",
         "items[*].status.nodeInfo.containerRuntimeVersion", "same", None, ["day1", "day2"],
         "모든 노드 컨테이너 런타임 버전이 같으면 통과.", severity="warn", name_path=_NODE_NAMES),
    _api("k8s.pending_pods", "Pending Pod", "k8s", "/api/v1/pods?fieldSelector=status.phase%3DPending",
         "count", "items", "eq", "0", ["day2", "regular"], "스케줄되지 못한 Pod 가 없으면 통과.", severity="warn"),
    # ── 코어 서비스 (K8S API) ──
    # phase 는 CrashLoopBackOff 여도 Running 이다 — 컨테이너까지 보는 Ready 조건으로 판정한다.
    _api("core.kube_system", "kube-system Pod 정상", "core",
         "/api/v1/namespaces/kube-system/pods?fieldSelector=status.phase%21%3DSucceeded", "json_path",
         "items[*].status.conditions[?(@.type=='Ready')].status", "eq", "True", ["day1", "day2", "regular"],
         "kube-system Pod 의 Ready 조건이 모두 True 면 통과. 끝난 Job Pod 는 빼고 본다.", name_path=_NODE_NAMES),
    _api("core.coredns", "CoreDNS 준비", "core", "/apis/apps/v1/namespaces/kube-system/deployments/coredns",
         "json_path", "status.readyReplicas", "ge", "2", ["day1", "day2"], "CoreDNS 준비 복제본 수."),
    _api("core.metrics_server", "metrics-server 준비", "core",
         "/apis/apps/v1/namespaces/kube-system/deployments/metrics-server", "json_path", "status.readyReplicas",
         "ge", "1", ["day1", "day2"], "kubectl top·HPA 가 쓰는 metrics-server 준비 복제본 수.", severity="warn"),
]

# 판정이 틀렸던 옛 기본값 — 이미 설치된 곳에서 이 값 그대로인 항목만 지금 기본값으로 한 번 바꾼다(고친 항목은 둔다).
_REPLACED: dict[str, dict[str, Any]] = {
    "hw.disk_io_error": {
        "spec": {"command": "dmesg 2>/dev/null | grep -ciE 'I/O error|medium error' || true"},
        "parse": "first_number", "parse_arg": None, "op": "eq", "expected": "0"},
    "core.kube_system": {
        "spec": {"path": "/api/v1/namespaces/kube-system/pods", "name_path": _NODE_NAMES},
        "parse": "json_path", "parse_arg": "items[*].status.phase", "op": "in", "expected": "Running,Succeeded"},
}

# 라이프사이클 판정기 → Python 내장 판정기 항목. (lifecycle key, 영역) — 판정 내용·기준 값은 lifecycle 카탈로그에서.
_LIFECYCLE_BUILTINS: dict[str, str] = {
    "ipam": "ops", "rbac": "k8s", "runbook": "ops",
    "prejoin": "linux", "svccfg": "core", "rbac_apply": "k8s", "cicd": "core", "app": "ops", "opscheck": "ops",
    "schedule": "ops", "drift": "core",
    "eff": "ops", "ai": "ops", "daily": "ops",
    "n.spec": "hw", "n.ip": "hw", "n.dc": "hw",
}


def _cilium(key: str, title: str, probe: str, hint: str, *, severity: str = "fail", area: str = "core",
            remediation: Optional[str] = None, **params: Any) -> dict[str, Any]:
    return {"key": "cilium." + key, "title": title, "area": area, "executor": "python",
            "spec": {"builtin": "cilium." + probe, "params": {"namespace": "kube-system", "daemonset": "cilium", **params}},
            "target": "cluster", "parse": "text", "parse_arg": None, "op": "not_empty", "expected": None,
            "severity": severity, "groups": CILIUM_GROUPS, "hint": hint, "remediation": remediation}


CILIUM_GROUPS = ["day3", "cilium"]

# Cilium 운영 점검 — 매일·변경 작업 전후에 돌린다. Cilium 이 없는 클러스터는 「해당 없음」(Bash 3개는 통과).
CILIUM_ITEMS: list[dict[str, Any]] = [
    # ── 구성 요소 ──
    _cilium("agent", "Cilium 에이전트 준비", "workload", "에이전트 DaemonSet 이 모든 노드에서 준비되고 최신 리비전이면 통과.",
            kind="DaemonSet", name="cilium", remediation="kubectl -n kube-system describe pod -l k8s-app=cilium"),
    _cilium("operator", "Cilium 오퍼레이터 준비", "workload", "IP 대역 할당·CRD 정리를 맡는 cilium-operator 준비 복제본 수.",
            kind="Deployment", name="cilium-operator"),
    _cilium("envoy", "Cilium Envoy 준비", "workload", "L7 정책·Ingress·Gateway 를 처리하는 Envoy DaemonSet. 따로 배포하지 않았으면 해당 없음.",
            kind="DaemonSet", name="cilium-envoy", optional=True),
    _cilium("hubble_relay", "Hubble Relay 준비", "workload", "클러스터 전체 흐름 조회용 Relay. 배포하지 않았으면 해당 없음.",
            severity="warn", kind="Deployment", name="hubble-relay", optional=True),
    _cilium("restarts", "Cilium 파드 최근 재시작", "restarts", "기준 시간 안에 재시작한 컨테이너와 이유(OOMKilled 등).",
            severity="warn", hours=24, label_selector="app.kubernetes.io/part-of=cilium",
            remediation="kubectl -n kube-system logs <파드> -c <컨테이너> --previous"),
    _cilium("version", "Cilium 버전 일치", "version", "모든 에이전트와 오퍼레이터의 이미지 버전이 같으면 통과 — 끝나지 않은 업그레이드를 찾는다.",
            severity="warn", operator="cilium-operator"),
    _cilium("config_applied", "cilium-config 반영", "config_applied",
            "cilium-config 를 바꾼 뒤 재시작하지 않은 에이전트를 찾는다. 설정은 에이전트가 시작할 때만 읽는다.",
            severity="warn", remediation="kubectl -n kube-system rollout restart ds/cilium"),
    _cilium("kube_proxy", "kube-proxy 대체 설정", "kube_proxy", "kube-proxy-replacement 설정과 kube-proxy DaemonSet 유무가 서로 맞는지 본다.",
            severity="warn", kube_proxy="kube-proxy"),
    # ── 에이전트 내부 ──
    _cilium("agent_status", "에이전트 내부 상태", "agent_status",
            "cilium-dbg status — 에이전트·K8S 연결·런타임·kvstore·Hubble 상태와 멈춘 내부 점검.", timeout=20, parallel=8,
            remediation="kubectl -n kube-system exec ds/cilium -- cilium-dbg status --verbose"),
    _cilium("controllers", "에이전트 컨트롤러 실패", "controllers",
            "cilium-dbg status 의 컨트롤러 중 연속 실패 횟수가 기준 이상인 것 — 정책·엔드포인트 동기화가 밀리는 신호.",
            severity="warn", consecutive_failures=3),
    _cilium("connectivity", "노드 간 연결", "connectivity",
            "cilium-health status — 에이전트끼리 주고받는 상태 확인. HTTP 실패는 실패, ICMP 만 실패는 경고."),
    _cilium("bpf_maps", "BPF 맵 사용률", "bpf_maps",
            "cilium-dbg metrics list 의 bpf_map_pressure — 맵이 차면 새 연결·정책이 들어가지 않는다.", warn_pct=70, fail_pct=90,
            remediation="cilium-config 의 bpf-*-max 값(또는 bpf-map-dynamic-size-ratio)을 올리고 에이전트를 롤링 재시작"),
    _cilium("drops", "패킷 드롭 비율", "drops",
            "에이전트 시작 뒤 누적 드롭 ÷ (드롭 + 전달). 정책 차단처럼 정상인 이유는 ignore_reasons 로 뺀다.",
            severity="warn", warn_pct=1, fail_pct=5, ignore_reasons="Policy denied,Unsupported L3 protocol",
            remediation="kubectl -n kube-system exec <cilium 파드> -- cilium-dbg monitor --type drop"),
    _cilium("bgp", "BGP 세션", "bgp", "cilium-dbg bgp peers — 모든 피어 세션이 established 면 통과. BGP 를 안 쓰면 해당 없음."),
    # ── 노드·IP·정책 ──
    _cilium("node_network", "노드 네트워크 준비", "node_network", "NetworkUnavailable 조건이나 agent-not-ready taint 가 남은 노드를 찾는다."),
    _cilium("nodes", "CiliumNode 등록", "nodes", "K8S 노드마다 CiliumNode 가 있고, 제거한 노드의 CiliumNode 가 남지 않았으면 통과."),
    _cilium("ipam", "노드별 파드 IP 사용률", "ipam", "노드에 할당된 파드 대역 중 쓰는 비율과 오퍼레이터의 대역 할당 오류.",
            warn_pct=80, fail_pct=90),
    _cilium("endpoints", "엔드포인트 상태", "endpoints", "CiliumEndpoint 가 준비(또는 갱신 중) 상태가 아니면 그 파드의 통신·정책이 불완전하다.",
            severity="warn", ok_states="ready,regenerating,waiting-to-regenerate"),
    _cilium("unmanaged", "Cilium 이 관리하지 않는 파드", "unmanaged",
            "CiliumEndpoint 가 없는 파드 — Cilium 설치 전에 떠서 네트워크 정책이 적용되지 않는다. 재시작하면 관리된다.",
            severity="warn", grace_minutes=5),
    _cilium("policies", "네트워크 정책 유효성", "policies", "Cilium 이 잘못됐다고 표시한(적용되지 않는) CiliumNetworkPolicy·Clusterwide 정책."),
    # ── 노드 OS ──
    _bash("cilium.rp_filter", "파드 인터페이스 rp_filter", "linux",
          "a=$(cat /proc/sys/net/ipv4/conf/all/rp_filter); for f in /proc/sys/net/ipv4/conf/lxc*/rp_filter; do "
          "v=$(cat \"$f\" 2>/dev/null || echo 0); [ \"$a\" -gt \"$v\" ] && v=$a; [ \"$v\" = 1 ] && echo \"$f\"; done | wc -l",
          "first_number", "eq", "0", CILIUM_GROUPS,
          "역방향 경로 검사(엄격, 1)가 켜진 파드 인터페이스 수 — systemd 가 값을 되돌리면 파드 통신이 끊긴다.",
          remediation="/etc/sysctl.d/99-zzz-override_cilium.conf 에 net.ipv4.conf.lxc*.rp_filter = 0 을 두고 systemctl restart systemd-sysctl"),
    _bash("cilium.bpffs", "BPF 파일시스템", "linux", "stat -f -c %T /sys/fs/bpf", "first_line", "eq", "bpf_fs", CILIUM_GROUPS,
          "/sys/fs/bpf 가 BPF 파일시스템이어야 에이전트를 재시작해도 연결 정보가 유지된다."),
    _bash("cilium.cni_conf", "CNI 설정 우선순위", "linux",
          "ls /etc/cni/net.d 2>/dev/null | grep -E '\\.(conf|conflist|json)$' | sort | awk '/cilium/{print NR-1; f=1; exit} END{if(!f) print 0}'",
          "first_number", "eq", "0", CILIUM_GROUPS,
          "Cilium 보다 이름이 앞선 CNI 설정 파일 수 — 런타임은 첫 파일을 쓰므로 새 파드가 다른 CNI 로 붙는다. Multus 를 쓰면 기준값을 올린다.",
          severity="warn"),
]


def _built(key: str, title: str, hint: str, groups: list[str], *, severity: str = "fail", remediation: Optional[str] = None,
           area: str = "k8s", **params: Any) -> dict[str, Any]:
    return {"key": "build." + key, "title": title, "area": area, "executor": "python", "spec": {"builtin": "build." + key, "params": params},
            "target": "cluster", "parse": "text", "parse_arg": None, "op": "not_empty", "expected": None,
            "severity": severity, "groups": groups, "hint": hint, "remediation": remediation}


_PRE, _UP, _DEL = "build_install", "build_upgrade", "build_remove"

# K8S 구축 — 구축 화면이 그룹째 돌린다. Kubespray 가 설치 중에 맞추는 값(swap·ip_forward·SELinux)은 설치 전에 보지 않는다.
BUILD_ITEMS: list[dict[str, Any]] = [
    _built("approved", "MR 승인", "이 커밋을 넣은(노드 삭제는 넣을) MR 의 승인 수가 구축 설정의 값 이상. 만든 사람과 요청한 사람은 세지 않는다.", [_PRE, _UP, _DEL]),
    _built("hosts", "호스트와 주소", "컨트롤 플레인 있음, etcd 홀수, 호스트·IP 중복, 다른 클러스터의 노드.", [_PRE, _UP]),
    _built("networks", "네트워크 대역", "파드·서비스·노드 대역이 서로 겹치지 않으면 통과.", [_PRE]),
    _built("version", "버전", "kube_version 이 Kubespray 버전이 설치할 수 있는 범위에 있고 마이너를 한 단계만 올리면 통과.", [_PRE, _UP]),
    _built("secrets", "평문 비밀값", "Git 에 평문 비밀값이나 설치할 때 생긴 credentials/·artifacts/ 가 있으면 실패.", [_PRE, _UP, _DEL], allow="",
           remediation="ansible-vault encrypt_string '<값>' --name '<변수>'"),
    _built("target", "대상 노드", "노드 추가·삭제 — 고른 노드가 워커이고 Git·MR·실제 클러스터와 맞으면 통과.", [_PRE, _DEL]),
    _built("api_empty", "기존 K8S 없음", "신규 구축 — 컨트롤 플레인 주소의 API 포트가 응답하지 않으면 통과.", [_PRE]),
    _built("conform", "구성 대조", "노드·역할·etcd·버전·대역·CNI·런타임이 Git 과 같으면 통과. 서버에서 직접 고친 값을 찾는다.",
           [_PRE, _UP, _DEL, "build_conform", "build_after"], variables=",".join(BUILD_VARS), extra=""),
    _built("nodes_ready", "노드 준비", "모든 노드가 Ready. 노드 추가 뒤에는 새 노드가 있고, 삭제 뒤에는 그 노드가 없어야 통과.", [_PRE, _UP, _DEL, "build_after"]),
    _built("maintenance", "유지보수 창", "클러스터 유지보수 창이 걸려 있으면 통과.", [_UP],
           remediation="운영 → 노드 화면에서 유지보수 시작(범위: 클러스터 전체)"),
    _built("pdb", "비울 수 없는 파드", "PodDisruptionBudget 여유가 0 이라 노드를 비울 때 멈추는 파드.", [_UP, _DEL]),
    _built("unmanaged", "컨트롤러 없는 파드", "노드를 비우면 사라지고 다시 만들어지지 않는 파드.", [_UP, _DEL], severity="warn"),
    _built("local_volumes", "로컬 볼륨", "대상 노드에만 있는 local·hostPath 볼륨. 노드를 삭제하면 쓸 수 없다.", [_DEL]),
    _built("capacity", "남는 자원", "노드 1대를 비운 뒤 남은 워커의 CPU·메모리 요청 합계.", [_UP, _DEL], max_pct=90),
    _built("removed_api", "없어지는 API", "올릴 버전에서 없어지는 API 를 쓰는 리소스와 Helm 릴리스.", [_UP]),
    _bash("build.sudo", "sudo", "linux", "id -u", "first_number", "eq", "0", [_PRE, _UP], "접속한 사용자가 비밀번호를 다시 묻지 않고 root 로 실행할 수 있으면 통과."),
    _bash("build.python", "Python 3", "linux", "for p in python3 /usr/libexec/platform-python; do command -v $p && break; done || echo", "first_line",
          "not_empty", None, [_PRE], "Ansible 이 서버에서 쓰는 Python."),
    _bash("build.cert", "인증서 남은 날", "linux",
          "for f in /etc/kubernetes/ssl/*.crt /etc/kubernetes/pki/*.crt /etc/ssl/etcd/ssl/*.pem; do e=$(openssl x509 -enddate -noout -in \"$f\" 2>/dev/null) "
          "&& date -d \"${e#*=}\" +%s; done | sort -n | head -1 | awk -v n=$(date +%s) '{printf \"%d\", ($1-n)/86400}'",
          "first_number", "ge", "7", [_UP], "서버마다 K8S·etcd 인증서 중 가장 먼저 끝나는 것. 업그레이드가 갱신하지만 이미 끝났으면 업그레이드할 수 없다.",
          remediation="kubeadm certs renew all"),
    _bash("build.leftover", "이전 설치 흔적", "linux", "ls -d /etc/kubernetes/admin.conf /etc/kubernetes/kubelet.conf /var/lib/etcd/member 2>/dev/null | wc -l",
          "first_number", "eq", "0", [_PRE], "이전 K8S 설정이나 etcd 데이터가 남아 있으면 실패.",
          remediation="서버를 새로 설치하거나 kubeadm reset 후 /etc/kubernetes, /var/lib/etcd 를 정리"),
    _bash("build.ports", "K8S 포트", "linux",
          "ss -Hltn 2>/dev/null | awk '{n=split($4,a,\":\"); print a[n]}' | grep -cxE '6443|2379|2380|10250|10257|10259' || true",
          "first_number", "eq", "0", [_PRE], "6443·2379·2380·10250·10257·10259 를 이미 쓰는 프로그램 수."),
    _bash("build.disk_free", "/var/lib 여유(GiB)", "linux", "df -Pk /var/lib | awk 'NR==2{printf \"%d\", $4/1048576}'", "first_number", "ge", "20",
          [_PRE, _UP], "이미지와 etcd 데이터가 들어가는 곳의 빈 공간."),
    _bash("build.cgroup", "cgroup v2", "linux", "stat -fc %T /sys/fs/cgroup", "first_line", "eq", "cgroup2fs", [_PRE, _UP],
          "K8S 1.35 부터 cgroup v1 서버에는 설치되지 않는다. 1.34 이하면 경고로 두고 진행해도 된다.", severity="warn",
          remediation="커널 옵션 systemd.unified_cgroup_hierarchy=1 을 넣고 재부팅(RHEL 9 이상은 기본값)"),
]
# 이미 있던 기본 항목 중 구축 그룹에 함께 넣는 것
BUILD_SHARED: dict[str, list[str]] = {
    "os.time_sync": [_PRE, _UP], "os.disk_varlib": [_PRE, _UP], "hw.mem": [_PRE], "hw.cpu": [_PRE], "hw.disk_io_error": [_PRE],
    "k8s.readyz": [_UP, "build_after"], "k8s.kubelet_same": ["build_after"], "k8s.pending_pods": ["build_after"],
    "core.kube_system": ["build_after"], "core.coredns": ["build_after"],
}


def lifecycle_items() -> list[dict[str, Any]]:
    from app.services.lifecycle.catalog import DEFAULT_CHECKS

    out = []
    for c in DEFAULT_CHECKS:
        area = _LIFECYCLE_BUILTINS.get(c["key"])
        if area is None or not c.get("probe"):
            continue
        out.append({
            "key": "pep." + c["key"].replace("n.", "node_"), "title": c["title"], "area": area,
            "executor": "python", "spec": {"builtin": c["probe"], "params": dict(c.get("params") or {})},
            "target": "cluster" if c["target"] == "cluster" else "node",
            "parse": "text", "parse_arg": None, "op": "not_empty", "expected": None,
            "severity": "fail" if c.get("required", True) else "warn",
            "groups": [c["stage"]], "hint": c["hint"],
        })
    return out


# 같은 뜻의 이름이 두 엔진에서 다르다 — 노드 인스펙터 → 인스펙터 항목.
_CDP_PARSE = {"words": "text"}
_CDP_OP = {"gte": "ge", "lte": "le", "nonempty": "not_empty"}


def cdp_items() -> list[dict[str, Any]]:
    return [{**_bash(c.key, c.title, c.area, fill_placeholders(c.command, c.params), _CDP_PARSE.get(c.extract, c.extract),
                     _CDP_OP.get(c.op, c.op), c.expected, [CDP.GROUP], c.hint, severity=c.severity, remediation=c.remediation),
             "enabled": c.enabled}
            for c in CDP.CHECKS if not c.install_only]


def all_default_items() -> list[dict[str, Any]]:
    from app.services.inspector.checks import default_items

    out = DEFAULT_ITEMS + lifecycle_items() + default_items() + CILIUM_ITEMS + BUILD_ITEMS + cdp_items()
    return [{**it, "groups": [*it["groups"], *BUILD_SHARED[it["key"]]]} if it["key"] in BUILD_SHARED else it for it in out]


def _seeded(db: Session) -> tuple[Any, set[str]]:
    from app.models.app_setting import AppSetting

    row = db.query(AppSetting).filter(AppSetting.key == SEEDED_KEY).first()
    return row, set(row.value or []) if row and isinstance(row.value, list) else set()


def _replace_old_defaults(db: Session, seeded: set[str]) -> None:
    from app.models.inspector import InspectorItem

    current = {s["key"]: s for s in DEFAULT_ITEMS}
    for key, old in _REPLACED.items():
        mark = "replaced:" + key
        if mark in seeded:
            continue
        seeded.add(mark)
        it = db.query(InspectorItem).filter(InspectorItem.key == key).first()
        if it is not None and all(getattr(it, f) == v for f, v in old.items()):
            for f in (*old, "hint"):
                setattr(it, f, current[key][f])


def seed_defaults(db: Session) -> int:
    """없는 기본 그룹·항목만 넣는다(지운 기본 항목은 되살리지 않음)."""
    from app.models.app_setting import AppSetting
    from app.models.inspector import InspectorGroup, InspectorItem

    row, seeded = _seeded(db)
    have_groups = {k for (k,) in db.query(InspectorGroup.key).all()}
    for i, g in enumerate(DEFAULT_GROUPS):
        gk = "group:" + g["key"]
        if g["key"] not in have_groups and gk not in seeded:
            db.add(InspectorGroup(**g, builtin=True, sort_order=(i + 1) * 10))
        elif gk in seeded and g["key"] in _OLD_HINTS:
            db.query(InspectorGroup).filter(InspectorGroup.key == g["key"], InspectorGroup.hint == _OLD_HINTS[g["key"]]) \
                .update({"hint": g["hint"]}, synchronize_session=False)
        seeded.add(gk)
    have = {k for (k,) in db.query(InspectorItem.key).all()}
    added = 0
    for i, spec in enumerate(all_default_items()):
        if spec["key"] not in have and spec["key"] not in seeded:
            db.add(InspectorItem(**{"enabled": True, **spec}, origin="builtin", sort_order=(i + 1) * 10))
            added += 1
        seeded.add(spec["key"])
    if "shared:build" not in seeded:
        seeded.add("shared:build")
        for it in db.query(InspectorItem).filter(InspectorItem.key.in_(BUILD_SHARED)):
            it.groups = list(dict.fromkeys([*(it.groups or []), *BUILD_SHARED[it.key]]))
    _replace_old_defaults(db, seeded)
    if row:
        row.value = sorted(seeded)
    else:
        db.add(AppSetting(key=SEEDED_KEY, value=sorted(seeded)))
    db.commit()
    return added


def ensure_seeded(db: Session) -> None:
    """시드 전 DB(테스트 등)면 시드부터."""
    from app.models.inspector import InspectorGroup

    if db.query(InspectorGroup.key).first() is None:
        seed_defaults(db)


def load_items(db: Session, *, include_disabled: bool = True) -> list[Any]:
    from app.models.inspector import InspectorItem

    ensure_seeded(db)
    q = db.query(InspectorItem)
    if not include_disabled:
        q = q.filter(InspectorItem.enabled.is_(True))
    return sorted(q.all(), key=lambda it: (it.sort_order, it.key))


def applies_to(it: Any, cluster_id: Any) -> bool:
    """대상 클러스터를 정해 둔 항목은 그 클러스터에서만 돈다."""
    return not it.cluster_ids or str(cluster_id) in it.cluster_ids


class ClusterView(NamedTuple):
    items: list[Any]
    groups: list[Any]


def cluster_views(db: Session, cluster_ids: list[Any]) -> dict[Any, ClusterView]:
    """클러스터가 실제로 쓰는 항목·그룹 — 공통 정의에 클러스터별 차이(D-321)를 합친 값."""
    common, groups = load_items(db), load_groups(db)
    over = CD.rows(db, cluster_ids, ("item", "group"))
    return {cid: _view(cid, common, groups, over[cid]) for cid in cluster_ids}


def cluster_view(db: Session, cluster_id: Any) -> ClusterView:
    return cluster_views(db, [cluster_id])[cluster_id]


def _view(cluster_id: Any, common: list[Any], groups: list[Any], over: CD.Rows) -> ClusterView:
    items = CD.apply({it.key: item_values(it, cluster_id) for it in common if applies_to(it, cluster_id)}, over["item"])
    merged = CD.apply({g.key: {**{f: getattr(g, f) for f in GROUP_FIELDS}, "key": g.key, "stage": g.stage, "builtin": g.builtin}
                       for g in groups}, over["group"])
    off = {g.key for g in groups} - merged.keys()
    for it in items.values():
        it["groups"] = [g for g in it.get("groups", []) if g not in off and it["key"] not in merged.get(g, {}).get("remove", [])]
        it["groups"] += [g for g, v in merged.items() if it["key"] in v.get("add", []) and g not in it["groups"]]
        it.setdefault("origin", "custom")
        it["cluster_ids"] = []
    by_order = lambda v: (v["sort_order"], v["key"])  # noqa: E731
    return ClusterView([SimpleNamespace(**i) for i in sorted(items.values(), key=by_order)],
                       [SimpleNamespace(**{"stage": None, **g}) for g in sorted(merged.values(), key=by_order)])


def item_values(it: Any, cluster_id: Any) -> dict[str, Any]:
    """공통 항목의 값. 판정기의 클러스터별 기준(``cluster_params``)은 이 클러스터 값으로 푼다."""
    spec = {k: v for k, v in (it.spec or {}).items() if k != "cluster_params"}
    own = next((c.get("params") for c in (it.spec or {}).get("cluster_params") or [] if str(c.get("cluster_id")) == str(cluster_id)), None)
    if own:
        spec["params"] = {**(spec.get("params") or {}), **own}
    return {**{f: getattr(it, f) for f in ITEM_FIELDS}, "key": it.key, "spec": spec, "groups": list(it.groups or []),
            "origin": it.origin, "updated_by": it.updated_by, "updated_at": it.updated_at}


def load_groups(db: Session) -> list[Any]:
    from app.models.inspector import InspectorGroup

    ensure_seeded(db)
    return db.query(InspectorGroup).order_by(InspectorGroup.sort_order, InspectorGroup.key).all()


def item_out(it: Any, *, is_admin: bool = True) -> dict[str, Any]:
    from app.services.inspector.evaluate import condition_text

    spec = dict(it.spec or {})
    return {
        "key": it.key, "title": it.title, "area": it.area, "executor": it.executor, "spec": spec,
        "command": command_text(it.executor, spec), "target": it.target, "node_glob": it.node_glob,
        "parse": it.parse, "parse_arg": it.parse_arg, "op": it.op, "expected": it.expected,
        "condition": "판정기 결과" if is_builtin(it) else condition_text(it.parse, it.parse_arg, it.op, it.expected),
        "severity": it.severity, "groups": list(it.groups or []), "hint": it.hint, "remediation": it.remediation,
        "cluster_ids": list(it.cluster_ids or []), "enabled": bool(it.enabled), "origin": it.origin, "sort_order": it.sort_order, "updated_by": it.updated_by,
        "updated_at": it.updated_at.isoformat() if it.updated_at else None, "scope": getattr(it, "scope", "common"),
    }


def is_builtin(it: Any) -> bool:
    return it.executor == "python" and bool((it.spec or {}).get("builtin"))


def command_text(executor: str, spec: dict[str, Any]) -> str:
    """목록에 보이는 한 줄 명령."""
    if executor == "bash":
        return str(spec.get("command") or "")
    if executor == "ansible":
        mods = [ln.strip().lstrip("- ") for ln in str(spec.get("tasks") or "").splitlines()
                if ln.strip().lstrip("- ").startswith("ansible.")]
        return " · ".join(mods)[:300]
    if executor == "python":
        if spec.get("builtin"):
            return f"내장 {spec['builtin']}"
        return "사용자 코드 check(ctx)"
    return f"GET {spec.get('path') or ''}"


def group_out(g: Any, items: list[Any]) -> dict[str, Any]:
    keys = [it.key for it in items if g.key in (it.groups or [])]
    return {"key": g.key, "name": g.name, "hint": g.hint, "stage": g.stage, "builtin": bool(g.builtin),
            "sort_order": g.sort_order, "item_keys": keys, "scope": getattr(g, "scope", "common")}
