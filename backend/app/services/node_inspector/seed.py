"""기본 검사 정의 — 부팅 시 **없는 check_id 만** 공통 행으로 넣는다.

운영자가 화면에서 고친 행·끈 행은 건드리지 않는다(UI-First). 지운 기본 검사는 되살리지 않도록
``app_settings`` 의 ``node_inspector.seeded`` 에 넣은 id 를 기록한다.

출처: K8S API nodeInfo · 노드 파라미터 에이전트 보고 · SSH 묶음 수집(이름 해석·시간·스왑·THP·nofile·디스크·
필수 명령·잔여물 — 접속 정보를 넣고 실행할 때만, 명령은 ``command`` 열).
"""
from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from app.services import cdp_checks

SEEDED_KEY = "node_inspector.seeded"

ALL_MODES = ["regular", "prejoin", "preupgrade"]

DEFAULT_CHECKS: list[dict[str, Any]] = [
    # ── 버전 일관성 ──
    {"check_id": "ver.kubelet", "group": "version", "scope": "cross", "sources": ["api"], "fact": "api.kubelet",
     "op": "majority", "params": {"skew_minor": 3}, "severity": "warn",
     "title": "kubelet 버전이 같은 역할 노드끼리 같고, 컨트롤 플레인과의 차이가 허용 범위 안이다",
     "msg_pass": "kubelet 버전이 그룹마다 일치함 ({majority})",
     "msg_fail": "kubelet 버전이 그룹 다수({majority})와 다릅니다.",
     "remediation": {"inline": "", "commands": ["kubectl get nodes -o wide"]}},
    {"check_id": "ver.runtime", "group": "version", "scope": "cross", "sources": ["api"], "fact": "api.runtime",
     "op": "majority", "severity": "warn",
     "title": "컨테이너 런타임 버전이 같은 역할 노드끼리 같다",
     "msg_pass": "모든 노드가 같은 컨테이너 런타임 버전을 씀 ({majority})",
     "msg_fail": "컨테이너 런타임 버전이 그룹 다수({majority})와 다릅니다.",
     "remediation": {}},
    {"check_id": "ver.kube_proxy", "group": "version", "scope": "cross", "sources": ["api"], "fact": "api.kube_proxy",
     "op": "majority", "params": {"empty_skip": True, "skip_msg": "kube-proxy 버전 보고가 없음 (kube-proxy 대체 사용 시 정상)"},
     "severity": "warn",
     "title": "kube-proxy 버전이 같은 역할 노드끼리 같다",
     "msg_pass": "kube-proxy 버전이 일치함 ({majority})",
     "msg_fail": "kube-proxy 버전이 그룹 다수({majority})와 다릅니다.",
     "remediation": {}},
    {"check_id": "ver.agent", "group": "version", "scope": "cross", "sources": ["agent"], "fact": "agent.version",
     "op": "majority", "params": {"missing": "flag"}, "severity": "warn",
     "title": "PEP 노드 에이전트가 모든 노드에 같은 버전으로 떠 있다",
     "msg_pass": "PEP 노드 에이전트가 모든 노드에서 같은 버전으로 보고함 ({majority})",
     "msg_fail": "PEP 노드 에이전트 버전이 다르거나 보고가 없습니다. 설치·동작 상태를 확인하세요.",
     "remediation": {"commands": ["kubectl -n k8s-monitor-agent get pods -o wide"]}},
    # ── 커널·OS ──
    {"check_id": "os.kernel_consistent", "group": "os", "scope": "cross", "sources": ["api"], "fact": "api.kernel",
     "op": "majority", "severity": "warn",
     "title": "커널 버전이 같은 역할 노드끼리 같다",
     "msg_pass": "커널 버전이 그룹마다 일치함 ({majority})",
     "msg_fail": "커널 버전이 그룹 다수({majority})와 다릅니다.",
     "remediation": {"commands": ["uname -r"]}},
    {"check_id": "os.release_consistent", "group": "os", "scope": "cross", "sources": ["api"], "fact": "api.os_image",
     "op": "majority", "severity": "warn",
     "title": "OS 이미지가 같은 역할 노드끼리 같다",
     "msg_pass": "OS 이미지가 그룹마다 일치함 ({majority})",
     "msg_fail": "OS 이미지가 그룹 다수({majority})와 다릅니다.",
     "remediation": {"commands": ["cat /etc/os-release"]}},
    {"check_id": "os.kernel_bad", "group": "os", "scope": "local", "sources": ["api"], "fact": "api.kernel",
     "op": "glob_deny", "expected": "", "severity": "warn",
     "title": "알려진 문제 커널을 쓰는 노드가 없다",
     "msg_pass": "알려진 문제 커널을 쓰는 노드 없음",
     "msg_fail": "알려진 문제 커널을 쓰는 노드가 있습니다. 커널을 올리세요.",
     "remediation": {}},
    {"check_id": "os.ip_forward", "group": "os", "scope": "local", "origin": "sysctl_rule", "sources": ["agent"],
     "fact": "sysctl:net.ipv4.ip_forward", "op": "eq", "expected": "1", "severity": "fail",
     "title": "net.ipv4.ip_forward 가 1 이다 (파드 간 라우팅 전제)",
     "msg_pass": "모든 노드에서 net.ipv4.ip_forward = 1",
     "msg_fail": "net.ipv4.ip_forward 가 꺼져 있습니다. 파드 트래픽이 끊길 수 있습니다.",
     "remediation": {"inline": "sysctl -w net.ipv4.ip_forward=1",
                     "commands": ["sysctl -w net.ipv4.ip_forward=1"],
                     "persist": ["echo 'net.ipv4.ip_forward = 1' > /etc/sysctl.d/90-pep.conf"]}},
    {"check_id": "os.swappiness", "group": "os", "scope": "local", "origin": "sysctl_rule", "sources": ["agent"],
     "fact": "sysctl:vm.swappiness", "op": "lte", "expected": "10", "severity": "warn",
     "title": "vm.swappiness 가 상한 이하다",
     "msg_pass": "vm.swappiness 가 상한({expected}) 이하",
     "msg_fail": "vm.swappiness 가 상한({expected})보다 큽니다. 런타임과 영구 설정을 함께 바꾸세요.",
     "remediation": {"inline": "sysctl -w vm.swappiness=1",
                     "commands": ["sysctl -w vm.swappiness=1"],
                     "persist": ["echo 'vm.swappiness = 1' > /etc/sysctl.d/90-pep.conf"]}},
    # ── SSH 묶음 수집(접속 정보를 넣고 실행할 때만) ──
    # 명령은 화면에서 고칠 수 있다(UI-First). 조회 전용 — 쓰기·변경 명령은 script.validate_command 가 막는다.
    # 비교에 ``>`` 를 쓰면 파일 쓰기 리다이렉트로 보고 막으므로 awk 비교는 ``<``·``==`` 로 쓴다.
    {"check_id": "name.self_fqdn", "group": "name", "scope": "local", "sources": ["ssh"], "fact": "ssh.name.self_fqdn",
     "command": "f=$(hostname -f 2>/dev/null || hostname); ip=$(getent ahosts \"$f\" | awk 'NR==1 {print $1}'); echo \"$f $ip\"",
     "extract": "self_fqdn", "op": "nonempty", "severity": "fail", "modes": ["regular", "prejoin", "preupgrade"],
     "title": "노드가 자기 FQDN 을 IP 로 풀 수 있다",
     "msg_pass": "모든 노드가 자기 FQDN 을 IP 로 풂",
     "msg_fail": "자기 FQDN 을 IP 로 풀지 못하는 노드가 있습니다. DNS 또는 /etc/hosts 를 확인하세요.",
     "remediation": {"commands": ["hostname -f", "getent ahosts $(hostname -f)"]}},
    {"check_id": "name.reverse", "group": "name", "scope": "local", "sources": ["ssh"], "fact": "ssh.name.reverse",
     "command": "f=$(hostname -f 2>/dev/null || hostname); ip=$(getent ahostsv4 \"$f\" | awk 'NR==1 {print $1}'); r=''; "
                "[ -n \"$ip\" ] && r=$(getent hosts \"$ip\" | awk '{print $2; exit}'); echo \"$f ${ip:--} ${r:--}\"",
     "extract": "reverse", "op": "eq", "expected": "yes", "severity": "warn",
     "title": "노드 IP 를 거꾸로 풀면 자기 이름이 나온다",
     "msg_pass": "모든 노드의 역방향 조회가 자기 이름과 일치함",
     "msg_fail": "역방향 조회 결과가 자기 이름과 다른 노드가 있습니다. PTR 레코드 또는 /etc/hosts 를 확인하세요.",
     "remediation": {"commands": ["getent hosts $(hostname -I | awk '{print $1}')"]}},
    {"check_id": "name.localhost", "group": "name", "scope": "local", "sources": ["ssh"], "fact": "ssh.name.localhost",
     "command": "getent ahostsv4 localhost | awk '{print $1}' | sort -u",
     "extract": "words", "op": "regex", "expected": r"(^| )127\.0\.0\.1( |$)", "severity": "warn",
     "title": "localhost 가 127.0.0.1 로 풀린다",
     "msg_pass": "모든 노드에서 localhost = 127.0.0.1",
     "msg_fail": "localhost 가 127.0.0.1 로 풀리지 않는 노드가 있습니다. /etc/hosts 를 확인하세요.",
     "remediation": {"commands": ["grep -n localhost /etc/hosts"]}},
    {"check_id": "name.etc_hosts", "group": "name", "scope": "local", "sources": ["ssh"], "fact": "ssh.name.etc_hosts",
     "command": "h=$(hostname); f=$(hostname -f 2>/dev/null); echo \"names $h $f\"; "
                "echo \"ips $(ip -o addr show 2>/dev/null | awk '{split($4, a, \"/\"); print a[1]}' | tr '\\n' ' ')\"; "
                "awk -v h=\"$h\" -v f=\"$f\" '$1 !~ /^#/ {for (i = 2; i <= NF; i++) if ($i == h || $i == f) print \"entry\", $1}' /etc/hosts",
     "extract": "etc_hosts", "op": "eq", "expected": "ok", "severity": "warn",
     "title": "/etc/hosts 의 자기 이름 항목이 노드 IP 를 가리킨다 (루프백 아님)",
     "msg_pass": "모든 노드의 /etc/hosts 자기 항목이 올바름",
     "msg_fail": "/etc/hosts 에서 자기 이름이 루프백(127.0.1.1 등)이나 다른 IP 를 가리키는 노드가 있습니다.",
     "remediation": {"commands": ["grep -n \"$(hostname)\" /etc/hosts"]}},
    {"check_id": "name.peer_resolve", "group": "name", "scope": "local", "sources": ["ssh"], "fact": "ssh.name.peer_resolve",
     "command": "T=''; command -v timeout >/dev/null 2>&1 && T='timeout 3'; for p in {peers}; do s=$(date +%s%N); "
                "r=$($T getent ahosts \"$p\" | awk 'NR==1 {print $1}'); e=$(date +%s%N); "
                "echo \"$p ${r:--} $(( (e - s) / 1000000 ))\"; done",
     "extract": "peer_resolve", "op": "eq", "expected": "ok", "params": {"slow_ms": 2000}, "severity": "fail",
     "title": "다른 노드 이름을 모두 빠르게 풀 수 있다",
     "msg_pass": "모든 노드가 다른 노드 이름을 풂",
     "msg_fail": "다른 노드 이름을 풀지 못하거나 느리게 푸는 노드가 있습니다. DNS 서버·search 도메인을 확인하세요.",
     "remediation": {"commands": ["cat /etc/resolv.conf"]}},
    {"check_id": "time.sync_service", "group": "time", "scope": "local", "sources": ["ssh"], "fact": "ssh.time.sync_service",
     "command": "v=$(timedatectl show -p NTPSynchronized --value 2>/dev/null); [ -z \"$v\" ] && "
                "v=$(chronyc -n tracking 2>/dev/null | awk -F': *' '/^Leap status/ {print ($2 == \"Normal\") ? \"yes\" : \"no\"}'); "
                "echo \"${v:-unknown}\"",
     "extract": "first_line", "op": "eq", "expected": "yes", "severity": "fail",
     "title": "시간 동기화(NTP)가 동기화된 상태다",
     "msg_pass": "모든 노드가 시간 동기화됨",
     "msg_fail": "시간 동기화가 되지 않은 노드가 있습니다. chronyd·systemd-timesyncd 를 확인하세요.",
     "remediation": {"commands": ["timedatectl", "chronyc sources"], "persist": ["systemctl enable --now chronyd"]}},
    {"check_id": "time.offset", "group": "time", "scope": "local", "sources": ["ssh"], "fact": "ssh.time.offset",
     "extract": "clock_offset", "op": "lte", "expected": "500",
     "params": {"reference": "median", "max_uncertainty_ms": 1000}, "severity": "fail",
     "title": "노드 시계 차이가 허용 범위(ms) 안이다",
     "msg_pass": "모든 노드의 시계 차이가 {expected}ms 이하",
     "msg_fail": "시계 차이가 {expected}ms 를 넘는 노드가 있습니다. 시간 동기화를 확인하세요.",
     "remediation": {"commands": ["chronyc tracking"]}},
    {"check_id": "time.timezone", "group": "time", "scope": "cross", "sources": ["ssh"], "fact": "ssh.time.timezone",
     "command": "timedatectl show -p Timezone --value 2>/dev/null || date +%Z",
     "extract": "first_line", "op": "majority", "severity": "warn",
     "title": "시간대가 같은 역할 노드끼리 같다",
     "msg_pass": "시간대가 그룹마다 일치함 ({majority})",
     "msg_fail": "시간대가 그룹 다수({majority})와 다른 노드가 있습니다.",
     "remediation": {"commands": ["timedatectl"]}},
    {"check_id": "os.swap_off", "group": "os", "scope": "local", "sources": ["ssh"], "fact": "ssh.os.swap_off",
     "command": "tail -n +2 /proc/swaps | awk '{print $1}'",
     "extract": "words", "op": "empty", "severity": "fail",
     "title": "스왑이 꺼져 있다 (kubelet 전제)",
     "msg_pass": "모든 노드에서 스왑 꺼짐",
     "msg_fail": "스왑이 켜진 노드가 있습니다. kubelet 이 동작하지 않거나 성능이 떨어질 수 있습니다.",
     "remediation": {"inline": "swapoff -a", "commands": ["swapoff -a"],
                     "persist": ["sed -i '/\\sswap\\s/ s/^/#/' /etc/fstab"]}},
    {"check_id": "os.thp", "group": "os", "scope": "local", "sources": ["ssh"], "fact": "ssh.os.thp",
     "command": "cat /sys/kernel/mm/transparent_hugepage/enabled",
     "extract": "bracket", "op": "in", "expected": "never|madvise", "severity": "warn",
     "title": "투명 대형 페이지(THP)가 never 또는 madvise 다",
     "msg_pass": "모든 노드에서 THP = {values}",
     "msg_fail": "THP 가 always 인 노드가 있습니다. 데이터베이스·JVM 워크로드에서 지연이 생길 수 있습니다.",
     "remediation": {"commands": ["echo never > /sys/kernel/mm/transparent_hugepage/enabled"],
                     "persist": ["grubby --update-kernel=ALL --args=transparent_hugepage=never"]}},
    {"check_id": "os.ulimit_nofile", "group": "os", "scope": "local", "sources": ["ssh"], "fact": "ssh.os.ulimit_nofile",
     "command": "v=$(systemctl show containerd -p LimitNOFILE --value 2>/dev/null); "
                "if [ -n \"$v\" ]; then echo \"containerd $v\"; else echo \"shell $(ulimit -Hn)\"; fi",
     "extract": "nofile", "op": "gte", "expected": "1048576", "severity": "warn",
     "title": "열 수 있는 파일 수(nofile) 상한이 충분하다",
     "msg_pass": "모든 노드의 nofile 상한이 {expected} 이상",
     "msg_fail": "nofile 상한이 {expected} 보다 작은 노드가 있습니다.",
     "remediation": {"persist": ["mkdir -p /etc/systemd/system/containerd.service.d && "
                                 "printf '[Service]\\nLimitNOFILE=1048576\\n' > /etc/systemd/system/containerd.service.d/limits.conf"]}},
    {"check_id": "disk.free", "group": "disk", "scope": "local", "sources": ["ssh"], "fact": "ssh.disk.free",
     "command": "for p in {paths}; do [ -e \"$p\" ] && df -P \"$p\" 2>/dev/null | awk -v p=\"$p\" 'NR==2 {print p, $5, $6}'; done",
     "extract": "df_free", "op": "gte", "expected": "15",
     "params": {"paths": ["/", "/var/lib/containerd", "/var/lib/kubelet", "/var/lib/etcd"],
                "fail_op": "lte", "fail_expected": "5"},
     "severity": "warn",
     "title": "주요 경로의 디스크 여유가 충분하다 (%)",
     "msg_pass": "모든 노드의 주요 경로 여유가 {expected}% 이상",
     "msg_fail": "디스크 여유가 부족한 노드가 있습니다.",
     "remediation": {"commands": ["df -h / /var/lib/containerd /var/lib/kubelet", "crictl rmi --prune"]}},
    {"check_id": "disk.inode", "group": "disk", "scope": "local", "sources": ["ssh"], "fact": "ssh.disk.inode",
     "command": "for p in {paths}; do [ -e \"$p\" ] && df -P -i \"$p\" 2>/dev/null | awk -v p=\"$p\" 'NR==2 {print p, $5, $6}'; done",
     "extract": "df_free", "op": "gte", "expected": "10",
     "params": {"paths": ["/", "/var/lib/containerd", "/var/lib/kubelet"]},
     "severity": "warn",
     "title": "주요 경로의 inode 여유가 충분하다 (%)",
     "msg_pass": "모든 노드의 주요 경로 inode 여유가 {expected}% 이상",
     "msg_fail": "inode 여유가 부족한 노드가 있습니다.",
     "remediation": {"commands": ["df -i / /var/lib/containerd"]}},
    {"check_id": "pkg.required", "group": "pkg", "scope": "local", "sources": ["ssh"], "fact": "ssh.pkg.required",
     "command": "for b in {packages}; do command -v \"$b\" >/dev/null 2>&1 || echo \"$b\"; done",
     "extract": "words", "op": "empty", "params": {"packages": ["iptables", "conntrack", "socat"]}, "severity": "fail",
     "title": "필수 명령(iptables·conntrack·socat 등)이 설치돼 있다",
     "msg_pass": "모든 노드에 필수 명령이 있음",
     "msg_fail": "필수 명령이 없는 노드가 있습니다. 해당 패키지를 설치하세요.",
     "remediation": {"commands": ["dnf install -y conntrack-tools socat"]}},
    {"check_id": "residue.prejoin", "group": "pkg", "scope": "local", "sources": ["ssh"], "fact": "ssh.residue.prejoin",
     "command": "for p in {paths}; do [ -e \"$p\" ] && echo \"$p\"; done",
     "extract": "words", "op": "empty", "modes": ["prejoin"],
     "params": {"paths": ["/etc/kubernetes/kubelet.conf", "/etc/kubernetes/manifests/kube-apiserver.yaml",
                          "/var/lib/kubelet/pki", "/var/lib/etcd/member"]},
     "severity": "fail",
     "title": "이전 클러스터 잔여물이 없다 (노드 추가 전)",
     "msg_pass": "이전 클러스터 잔여물 없음",
     "msg_fail": "이전 클러스터 잔여물이 남은 노드가 있습니다. 노드를 초기화한 뒤 추가하세요.",
     "remediation": {"commands": ["kubeadm reset -f"]}},
]


DEFAULT_CHECKS += cdp_checks.node_checks()


def _row_kwargs(spec: dict[str, Any], order: int) -> dict[str, Any]:
    return {
        "check_id": spec["check_id"], "cluster_id": None, "origin": spec.get("origin", "builtin"),
        "group": spec["group"], "scope": spec["scope"], "sources": list(spec.get("sources") or []),
        "fact": spec["fact"], "command": spec.get("command"), "extract": spec.get("extract"),
        "op": spec["op"], "expected": spec.get("expected"), "params": dict(spec.get("params") or {}),
        "severity": spec["severity"], "node_glob": spec.get("node_glob"), "modes": list(spec.get("modes") or ALL_MODES),
        "enabled": spec.get("enabled", True), "title": spec["title"], "msg_pass": spec["msg_pass"], "msg_fail": spec["msg_fail"],
        "remediation": dict(spec.get("remediation") or {}), "sort_order": order, "updated_by": "system",
    }


def default_spec(check_id: str) -> dict[str, Any] | None:
    for i, spec in enumerate(DEFAULT_CHECKS):
        if spec["check_id"] == check_id:
            return _row_kwargs(spec, (i + 1) * 10)
    return None


def seed_default_checks(db: Session) -> int:
    """없는 기본 검사만 넣는다. 한 번 넣은 id 는 기록해 두어, 운영자가 지운 검사를 되살리지 않는다."""
    from app.models.app_setting import AppSetting
    from app.models.node_inspector import NodeInspectCheck

    row = db.query(AppSetting).filter(AppSetting.key == SEEDED_KEY).first()
    seeded = set(row.value or []) if row and isinstance(row.value, list) else set()
    existing = {c for (c,) in db.query(NodeInspectCheck.check_id).filter(NodeInspectCheck.cluster_id.is_(None)).all()}
    added = 0
    for i, spec in enumerate(DEFAULT_CHECKS):
        cid = spec["check_id"]
        if cid in existing or cid in seeded:
            seeded.add(cid)
            continue
        db.add(NodeInspectCheck(**_row_kwargs(spec, (i + 1) * 10)))
        seeded.add(cid)
        added += 1
    if row:
        row.value = sorted(seeded)
    else:
        db.add(AppSetting(key=SEEDED_KEY, value=sorted(seeded)))
    db.commit()
    return added
