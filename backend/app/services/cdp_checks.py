"""Cloudera Data Services 1.5.4(ECS) 호스트 요구사항 검사 — 정의 한 벌을 K8S 인스펙터의 두 엔진이 나눠 쓴다.

- 그룹 「CDP」(``inspector/catalog.py``): 등록된 노드에서 계속 맞아야 하는 검사(``install_only`` 가 아닌 것).
- 「노드 추가 전」 마법사(``node_inspector/seed.py``): 전부. 「CDP 검사」를 켰을 때만 돈다.

요구값의 근거(원문 URL)는 ``docs/02-design/cdp-ds-hosts/cdp-ds-hosts-architecture.md`` §9.
"""
from __future__ import annotations

from typing import Any, NamedTuple, Optional

GROUP = "cdp"
_DOCKER = ["/docker"]
_MEM = "awk '/^MemTotal/ {printf \"%d\\n\", $2/1048576}' /proc/meminfo"
_FREE = "df -Pk {paths} 2>/dev/null | awk 'NR==2 {printf \"%d\\n\", $4/1048576}'"
# NVIDIA 장치(PCI 03xx)가 없는 노드는 「GPU 없음」으로 통과한다 — GPU 노드 이름을 따로 정하지 않아도 되게.
_GPU = ("g=; for d in /sys/bus/pci/devices/*; do case \"$(cat \"$d/vendor\" 2>/dev/null) $(cat \"$d/class\" 2>/dev/null)\" in "
        "\"0x10de 0x03\"*) g=1;; esac; done; if [ -z \"$g\" ]; then echo 'GPU 없음'; elif %s; then echo 정상; else echo '%s'; fi")
_GPU_OK = "^(GPU 없음|정상)$"


class CdpCheck(NamedTuple):
    key: str
    title: str
    command: str
    extract: str                      # node_inspector.ssh_parse 파서
    op: str                           # node_inspector 연산자
    expected: Optional[str]
    msg_fail: str
    hint: str
    area: str = "linux"
    severity: str = "fail"
    params: dict[str, Any] = {}
    remediation: Optional[str] = None
    install_only: bool = False        # 설치된 노드에서는 항상 어긋난다 — 마법사에서만
    enabled: bool = True              # 현장 값(대상 노드·도메인)을 넣어야 맞는 검사는 꺼 둔다


CHECKS: list[CdpCheck] = [
    CdpCheck("cdp.cpu_cores", "CPU 코어 16 이상", "nproc", "first_line", "gte", "16",
             "CPU 코어가 {expected}개보다 적은 노드가 있습니다.", "가상 코어 기준(CPUInspection).", area="hw"),
    CdpCheck("cdp.cpu_cores_cml", "CPU 코어 32 이상 (Cloudera AI)", "nproc", "first_line", "gte", "32",
             "CPU 코어가 {expected}개보다 적은 Cloudera AI 노드가 있습니다.",
             "대상 노드에 Cloudera AI 노드 이름을 넣고 켠다.", area="hw", enabled=False),
    CdpCheck("cdp.mem_gib", "메모리 32GB 이상", _MEM, "first_line", "gte", "30",
             "메모리가 {expected}GiB 보다 적은 노드가 있습니다.",
             "OS 가 보는 양은 장착 용량보다 적어 32GB 장비 기준을 30GiB 로 둔다.", area="hw"),
    CdpCheck("cdp.mem_gib_worker", "메모리 128GB 이상 (Data Warehouse · Cloudera AI)", _MEM, "first_line", "gte", "120",
             "메모리가 {expected}GiB 보다 적은 워커가 있습니다.",
             "대상 노드에 Data Warehouse·Cloudera AI 노드 이름을 넣고 켠다. OS 가 보는 양이라 128GB 장비 기준을 120GiB 로 둔다.",
             area="hw", enabled=False),
    CdpCheck("cdp.varlib_free", "/var/lib 여유 300GiB 이상", _FREE, "first_line", "gte", "300",
             "/var/lib 여유가 {expected}GiB 보다 적은 노드가 있습니다.", "설치 시점 기준(StorageInspection).",
             area="hw", params={"paths": ["/var/lib"]}, install_only=True),
    CdpCheck("cdp.docker_free", "docker 경로 여유 300GiB 이상", _FREE, "first_line", "gte", "300",
             "docker 경로가 없거나 여유가 {expected}GiB 보다 적은 노드가 있습니다.",
             "설치 전에 경로를 만들어 둬야 한다. 다른 경로를 쓰면 paths 를 바꾼다(StorageInspection).",
             area="hw", params={"paths": _DOCKER}, install_only=True),
    CdpCheck("cdp.longhorn_link", "Longhorn 경로에 심볼릭 링크 없음",
             "p=/var/lib/longhorn; while [ \"$p\" != / ]; do [ -L \"$p\" ] && echo \"$p\"; p=$(dirname \"$p\"); done",
             "words", "empty", None, "/var/lib/longhorn 이나 상위 경로가 심볼릭 링크인 노드가 있습니다.",
             "상위 경로까지 본다(StorageInspection)."),
    CdpCheck("cdp.leftover", "rancher · docker 경로가 비어 있음",
             "find {paths} -mindepth 1 -maxdepth 1 2>/dev/null | head -5", "words", "empty", None,
             "이전 설치 파일이 남은 노드가 있습니다.", "경로는 있어도 되지만 안이 비어 있어야 한다(EcsCleanUpHostInspection).",
             params={"paths": ["/var/lib/rancher", *_DOCKER]}, install_only=True),
    CdpCheck("cdp.os_release", "지원 OS 버전",
             "(. /etc/os-release; k=; [ \"$ID\" = ol ] && case \"$(uname -r)\" in *uek*) k=' uek';; *) k=' rhck';; esac; "
             "echo \"$ID $VERSION_ID$k\")", "first_line", "regex",
             r"^(rhel (8\.([789]|10)|9\.[1-4])|ol (8\.[789]|9\.[123]) rhck)$",
             "지원 목록에 없는 OS 를 쓰는 노드가 있습니다.",
             "RHEL 8.7–8.10 · 9.1–9.4, Oracle Linux 8.7–8.9 · 9.1–9.3(RHCK 커널)."),
    CdpCheck("cdp.python38", "Python 3.8 설치", "command -v python3.8", "first_line", "nonempty", None,
             "Python 3.8 이 없는 노드가 있습니다.", "없으면 Cloudera Manager 에이전트가 뜨지 않는다."),
    CdpCheck("cdp.java", "Java 설치", "command -v java", "first_line", "nonempty", None,
             "Java 가 없는 노드가 있습니다.", "모든 ECS 호스트에 같은 버전이 있어야 한다(VersionInspection). 버전 비교는 하지 않는다."),
    CdpCheck("cdp.nfs_utils", "nfs-utils 설치", "rpm -q --qf '%{NAME}\\n' nfs-utils", "first_line", "eq", "nfs-utils",
             "nfs-utils 가 없는 노드가 있습니다.", "Cloudera AI 가 longhorn-nfs 를 마운트할 때 쓴다.",
             remediation="dnf install -y nfs-utils"),
    CdpCheck("cdp.iptables_clear", "iptables 규칙 없음",
             "if ! command -v iptables >/dev/null 2>&1; then echo 0; elif r=$(iptables -S 2>&1); then printf '%s\\n' \"$r\" | "
             "grep -vcE '^-P (INPUT|FORWARD|OUTPUT) ACCEPT$'; else echo \"읽지 못함: $r\"; fi", "first_line", "eq", "0",
             "iptables 규칙이 남았거나 읽지 못한 노드가 있습니다.",
             "iptables 가 없으면 설치 중에 들어가므로 통과(IPTablesInspection). root 권한으로 읽는다.", install_only=True),
    CdpCheck("cdp.nm_cloud_setup", "nm-cloud-setup 꺼짐",
             "systemctl is-enabled nm-cloud-setup.service nm-cloud-setup.timer 2>/dev/null | grep -c '^enabled'",
             "first_line", "eq", "0", "nm-cloud-setup 이 켜진 노드가 있습니다.", "끈 뒤 재부팅해야 한다.",
             remediation="systemctl disable nm-cloud-setup.service nm-cloud-setup.timer"),
    CdpCheck("cdp.nameservers", "nameserver 3개 미만", "grep -c '^nameserver' /etc/resolv.conf", "first_line", "lte", "2",
             "nameserver 가 {expected}개보다 많은 노드가 있습니다.", "EcsHostDnsInspection."),
    CdpCheck("cdp.myhostname", "nsswitch hosts 에 myhostname",
             "awk '/^hosts:/ {print (/myhostname/ ? \"yes\" : \"no\")}' /etc/nsswitch.conf", "first_line", "eq", "yes",
             "/etc/nsswitch.conf 의 hosts 에 myhostname 이 없는 노드가 있습니다.",
             "vault.localhost.localdomain 을 푸는 데 필요하다(EcsHostDnsInspection)."),
    CdpCheck("cdp.wildcard_dns", "앱 도메인 와일드카드 해석",
             "for d in {domains}; do getent hosts \"pep-check.$d\" | awk 'NR==1 {print $1}'; done",
             "first_line", "nonempty", None, "앱 도메인을 풀지 못하는 노드가 있습니다.",
             "apps.ecs.example.com 을 실제 앱 도메인으로 바꾸고 켠다.", params={"domains": ["apps.ecs.example.com"]}, enabled=False),
    # awk 에 > 를 쓰면 조회 전용 검사기가 파일 쓰기로 본다.
    CdpCheck("cdp.ports_free", "80 · 443 포트 비어 있음",
             "r=$(ss -Hltn '( sport = :80 or sport = :443 )' 2>&1) || r=ss-실패; printf '%s\\n' \"$r\" | "
             "awk 'NF == 1 {print $1} NF != 0 && NF != 1 {print $4}'", "words", "empty", None,
             "80 · 443 포트를 이미 쓰는 노드가 있습니다.", "인그레스가 쓴다(PortsInspection).", install_only=True),
    CdpCheck("cdp.docker_subnet", "172.17.0.0/16 대역 미사용",
             "ip -4 route show root 172.17.0.0/16 | grep -v ' docker0 ' | awk '{print $1}'", "words", "empty", None,
             "docker 기본 대역으로 가는 경로가 있는 노드가 있습니다.",
             "172.17.0.0/16 안의 경로만 찾는다. 172.16.0.0/12 처럼 더 넓은 경로는 잡지 못한다.", severity="warn"),
    CdpCheck("cdp.gpu_driver", "GPU 드라이버 동작",
             _GPU % ("nvidia-smi -L 2>/dev/null | grep -q '^GPU '", "드라이버 응답 없음"), "first_line", "regex", _GPU_OK,
             "nvidia-smi 가 동작하지 않는 GPU 노드가 있습니다.", "NVIDIA 장치가 없는 노드는 통과.", area="hw"),
    CdpCheck("cdp.gpu_toolkit", "nvidia-container-toolkit 설치",
             _GPU % ("command -v nvidia-ctk >/dev/null 2>&1", "toolkit 없음"), "first_line", "regex", _GPU_OK,
             "nvidia-container-toolkit 이 없는 GPU 노드가 있습니다.", "NVIDIA 장치가 없는 노드는 통과.",
             remediation="dnf install -y nvidia-container-toolkit"),
]


def node_checks() -> list[dict[str, Any]]:
    """「노드 추가 전」 마법사용 — ``node_inspector.seed.DEFAULT_CHECKS`` 형식."""
    return [{
        "check_id": c.key, "group": GROUP, "scope": "local", "sources": ["ssh"], "fact": f"ssh.{c.key}",
        "command": c.command, "extract": c.extract, "op": c.op, "expected": c.expected, "params": c.params,
        "severity": c.severity, "modes": ["prejoin"], "enabled": c.enabled, "title": c.title if c.enabled else f"{c.title} — {c.hint}",
        "msg_pass": c.title, "msg_fail": c.msg_fail,
        "remediation": {"commands": [c.remediation]} if c.remediation else {},
    } for c in CHECKS]
