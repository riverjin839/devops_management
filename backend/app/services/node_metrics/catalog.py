"""기본 메트릭 — Cloudera Manager 호스트 메트릭과 같은 이름·단위, 그리고 K8S 노드 장애에서 자주 보는 값.

첫 실행 때 DB 에 넣고 이후 화면에서 고친다. 여기 값은 「기본값으로」 되돌릴 때만 다시 쓴다.
"""
from __future__ import annotations

from typing import Any

AREAS = {
    "cpu": "CPU·부하",
    "memory": "메모리·스왑",
    "filesystem": "파일시스템",
    "disk": "디스크 입출력",
    "network": "네트워크",
    "tcp": "TCP 연결",
    "system": "시스템",
    "pod": "파드",
    "etcd": "etcd",
    "agent": "에이전트",
    "report": "보고 전송",
    "health": "상태·알림",
    "custom": "사용자",
}

SOURCES: list[dict[str, Any]] = [
    {"key": "cpu_stat", "name": "CPU 시간", "command": "grep -e '^cpu ' /proc/stat",
     "description": "부팅 뒤 CPU 가 상태별로 쓴 시간(1/100초 누적). 순서: user nice system idle iowait irq softirq steal guest guest_nice"},
    {"key": "cores", "name": "코어 수", "command": "nproc", "description": ""},
    {"key": "loadavg", "name": "평균 부하", "command": "cat /proc/loadavg",
     "description": "1·5·15분 평균 부하, 실행 중/전체 프로세스(스레드), 마지막 PID"},
    {"key": "meminfo", "name": "메모리", "command": "cat /proc/meminfo", "description": "단위 kB"},
    {"key": "vmstat", "name": "스왑·OOM", "command": "grep -e '^pswpout ' -e '^oom_kill ' /proc/vmstat",
     "description": "부팅 뒤 누적. pswpout 은 스왑으로 내보낸 페이지 수, oom_kill 은 메모리 부족으로 종료한 프로세스 수"},
    {"key": "kernel", "name": "커널 값",
     "command": "sysctl vm.dirty_ratio vm.overcommit_ratio fs.file-nr fs.file-max kernel.random.entropy_avail "
                "net.netfilter.nf_conntrack_count net.netfilter.nf_conntrack_max",
     "description": "conntrack 모듈이 없는 노드는 그 줄이 빠집니다."},
    {"key": "filesystem", "name": "파일시스템", "command": "stat -f / /var/lib/kubelet",
     "description": "경로를 더하면 에이전트 설치 매니페스트에 읽기 전용 연결이 추가됩니다 — 매니페스트를 다시 적용해야 읽습니다."},
    {"key": "block_stat", "name": "디스크 입출력",
     "command": "cat /sys/block/sd*/stat /sys/block/vd*/stat /sys/block/xvd*/stat /sys/block/nvme*/stat",
     "description": "디스크마다 부팅 뒤 누적. 순서: 읽기(횟수 병합 섹터 ms) 쓰기(횟수 병합 섹터 ms) 처리 중 바쁜ms 대기ms — 섹터는 512바이트. "
                    "LVM·멀티패스는 /sys/block/dm-*/stat, Ceph RBD 는 /sys/block/rbd*/stat 를 더하세요."},
    {"key": "net_dev", "name": "NIC 통계",
     "command": "grep -e '^ *eth' -e '^ *en' -e '^ *em' -e '^ *ib' -e '^ *bond' /proc/net/dev",
     "description": "NIC 마다 부팅 뒤 누적. 수신: bytes packets errs drop fifo frame compressed multicast, 송신: bytes packets errs drop fifo colls "
                    "carrier compressed. 파드 쪽 NIC(lxc·veth·cali)는 많아서 뺐습니다. 이름이 다른 NIC 는 조건을 더하세요."},
    {"key": "nic_speed", "name": "링크 속도",
     "command": "cat /sys/class/net/eth*/speed /sys/class/net/en*/speed /sys/class/net/em*/speed /sys/class/net/ib*/speed /sys/class/net/bond*/speed",
     "description": "Mb/s. 링크가 끊긴 NIC 는 커널이 읽기를 거절하고, 속도를 모르는 가상 NIC 는 -1 입니다."},
    {"key": "bonding", "name": "본딩", "command": "cat /proc/net/bonding/*", "description": "본딩이 없는 노드에는 파일이 없습니다."},
    {"key": "tcp_states", "name": "TCP 상태", "command": "pep-agent tcp",
     "description": "노드 네트워크의 소켓만 셉니다. 자기 네트워크를 쓰는 파드 안의 연결은 들어가지 않습니다."},
    {"key": "tcp_snmp", "name": "TCP 통계", "command": "grep -e '^Tcp: 1 ' /proc/net/snmp",
     "description": "값 줄만 읽습니다(첫 값은 늘 1). 11번째 받은 세그먼트, 12번째 보낸 세그먼트, 13번째 재전송 — 부팅 뒤 누적. 노드 네트워크만."},
    {"key": "uptime", "name": "가동 시간", "command": "cat /proc/uptime", "description": "부팅 뒤 지난 초, 유휴 시간 합"},
    {"key": "clock", "name": "시각", "command": "pep-agent clock",
     "description": "보고를 주고받은 시각으로 PEP 서버와의 차이를 잽니다. 노드의 NTP 도구를 부르지 않습니다."},
    {"key": "dns", "name": "이름 해석", "command": "getent hosts {node}",
     "description": "클러스터 DNS 를 거쳐 노드 이름을 해석합니다. 사내 DNS 가 노드 이름을 모르면 늘 찾는 이름으로 바꾸세요."},
    {"key": "agent_self", "name": "에이전트", "command": "pep-agent self", "description": "에이전트 프로세스와 보고 기록"},
    {"key": "pods", "name": "파드 상태", "command": "pep-agent pods status",
     "description": "API 서버에서 이 노드의 파드를 읽어 셉니다. 끝난(Succeeded) 파드는 빼고, restarted·oom_killed 는 최근 1시간입니다."},
    {"key": "pods_unready", "name": "준비 안 된 파드", "command": "pep-agent pods unready",
     "description": "순서: 이름, 준비가 풀린 뒤 지난 분, 까닭. 오래된 순 50개까지. 모두 준비되면 비어 있습니다."},
    {"key": "pods_restarts", "name": "파드 재시작", "command": "pep-agent pods restarts",
     "description": "최근 1시간 안에 다시 시작한 파드. 순서: 이름, 누적 횟수, 지난 분, 끝난 까닭(OOMKilled 등). 횟수 순 50개까지."},
    {"key": "pods_cpu", "name": "파드 CPU", "command": "pep-agent pods cpu", "description": "kubelet 이 잰 값. 많이 쓰는 순 10개. 순서: 이름, 코어."},
    {"key": "pods_memory", "name": "파드 메모리", "command": "pep-agent pods memory",
     "description": "kubelet 이 잰 값(되돌려받을 수 있는 캐시 제외). 많이 쓰는 순 10개. 순서: 이름, bytes."},
    {"key": "pods_memory_limit", "name": "컨테이너 메모리 한도", "command": "pep-agent pods memory-limit",
     "description": "한도에 가까운 순 20개. 순서: 이름, 사용 bytes, 한도 bytes. 한도가 없는 컨테이너는 빠집니다."},
    {"key": "pods_volumes", "name": "PVC", "command": "pep-agent pods volumes",
     "description": "가득 찬 순 20개. 순서: 이름, 사용·남은·전체 bytes, 쓴 inode, 전체 inode. 블록 모드 볼륨은 나오지 않습니다."},
    {"key": "etcd", "name": "etcd",
     "command": "curl -s http://127.0.0.1:2381/metrics | grep " + " ".join(f"-e '^{p}'" for p in (
         "etcd_server_has_leader ", "etcd_server_is_leader ", "etcd_server_leader_changes_seen_total ", "etcd_server_proposals_",
         "etcd_server_slow_apply_total ", "etcd_server_heartbeat_send_failures_total ", "etcd_server_quota_backend_bytes ",
         "etcd_mvcc_db_total_size_in", "etcd_debugging_mvcc_keys_total ", "etcd_disk_wal_fsync_duration_seconds_",
         "etcd_disk_backend_commit_duration_seconds_", "process_resident_memory_bytes ", "process_open_fds ", "process_max_fds ")),
     "description": "etcd 가 이 노드에서 여는 메트릭 주소. kubeadm 기본값(--listen-metrics-urls)이고, 주소가 다르면 포트를 바꾸거나 127.0.0.1 대신 "
                    "{host_ip} 를 적으세요. 응답한 적이 없는 노드는 etcd 가 없는 것으로 보고 비웁니다."},
    {"key": "health", "name": "상태 판정", "command": "pep health 24h",
     "description": "PEP 서버가 판정 기록에서 읽는 값입니다. 시간을 바꾸면 집계 구간이 바뀝니다. 유지보수 중이면 disabled 로 셉니다."},
]


def _f(name: str, line: str, word: int, sep: str = "") -> dict[str, Any]:
    return {"name": name, "line": line, "word": word, "sep": sep}


_CPU = {n: _f(n, "cpu ", i + 2) for i, n in enumerate(
    ("user", "nice", "system", "idle", "iowait", "irq", "softirq", "steal", "guest", "guest_nice"))}
_DISK = {n: _f(n, "", w) for n, w in (("reads", 1), ("read_sectors", 3), ("read_ms", 4), ("writes", 5), ("write_sectors", 7), ("write_ms", 8),
                                     ("busy_ms", 10), ("queue_ms", 11))}
_FS = {n: _f(n, f"{n} ", 2) for n in ("block_size", "blocks", "blocks_free", "blocks_available", "inodes", "inodes_free")}


def _m(key: str, name: str, area: str, source: str, fields: list[dict[str, Any]], formula: str, unit: str = "",
       description: str = "", **extra: Any) -> dict[str, Any]:
    return {"key": key, "name": name, "area": area, "source_key": source, "fields": fields, "formula": formula, "unit": unit,
            "description": description, "per_line": None, "direction": "gte", "warn": None, "crit": None, "alert": True, "in_table": False, "enabled": True, **extra}


def _cpu_time(key: str, name: str, field: str, description: str) -> dict[str, Any]:
    return _m(key, name, "cpu", "cpu_stat", [_CPU[field]], f"rate({field}) / 100", "코어", description + " 1초에 쓴 CPU 초(코어 수와 같은 단위).")


def _mem(key: str, name: str, field: str, description: str = "", area: str = "memory") -> dict[str, Any]:
    return _m(key, name, area, "meminfo", [_f("kb", f"{field}:", 2)], "kb * 1024", "bytes", description)


def _kernel(key: str, name: str, area: str, param: str, unit: str, description: str = "", word: int = 3) -> dict[str, Any]:
    return _m(key, name, area, "kernel", [_f("value", f"{param} ", word)], "value", unit, description)


def _agent(key: str, name: str, area: str, field: str, formula: str, unit: str, description: str = "") -> dict[str, Any]:
    return _m(key, name, area, "agent_self", [_f("value", f"{field} ", 2)], formula, unit, description)


def _disk(key: str, name: str, fields: tuple[str, ...], formula: str, unit: str, description: str = "", **extra: Any) -> dict[str, Any]:
    return _m(key, name, "disk", "block_stat", [_DISK[n] for n in fields], formula, unit, description, **extra)


def _nic(key: str, name: str, word: int, unit: str, description: str = "", **extra: Any) -> dict[str, Any]:
    return _m(key, name, "network", "net_dev", [_f("total", "", word)], "rate(total)", unit, description, per_line=1, **extra)


def _tcp(key: str, name: str, state: str, description: str = "") -> dict[str, Any]:
    return _m(f"tcp_connection_count_{key}", name, "tcp", "tcp_states", [_f("sockets", f"{state} ", 2)], "sockets", "개", description)


def _health(key: str, name: str, field: str, description: str = "") -> dict[str, Any]:
    return _m(key, name, "health", "health", [_f("seconds", f"{field}_seconds ", 2), _f("observed", "observed_seconds ", 2)],
              "100 * seconds / observed", "%", description)


def _count(key: str, name: str, field: str, description: str) -> dict[str, Any]:
    return _m(key, name, "health", "health", [_f("value", f"{field} ", 2)], "value", "건", description)


def _pods(key: str, name: str, field: str, description: str = "", **extra: Any) -> dict[str, Any]:
    return _m(key, name, "pod", "pods", [_f("value", f"{field} ", 2)], "value", "개", description, **extra)


def _pod_rows(key: str, name: str, source: str, fields: list[dict[str, Any]], formula: str, unit: str, description: str = "", **extra: Any) -> dict[str, Any]:
    return _m(key, name, "pod", source, fields, formula, unit, description, per_line=1, **extra)


def _etcd(key: str, name: str, fields: dict[str, str], formula: str, unit: str = "", description: str = "", **extra: Any) -> dict[str, Any]:
    return _m(f"etcd_{key}", name, "etcd", "etcd", [_f(n, f"{line} ", 2) for n, line in fields.items()], formula, unit, description, **extra)


def _etcd_disk(key: str, name: str, metric: str, bucket: str, limit_ms: int, what: str) -> list[dict[str, Any]]:
    """평균과, 기준보다 오래 걸린 비율 — 비율이 1% 를 넘는 것이 곧 p99 가 기준을 넘는 것이다."""
    base = f"etcd_disk_{metric}_duration_seconds"
    return [
        _etcd(f"{key}_time", f"{name} 시간", {"total": f"{base}_sum", "times": f"{base}_count"},
              "1000 * delta(total) / max(delta(times), 1)", "ms", f"{what} 1번에 걸린 평균 시간."),
        _etcd(f"{key}_slow_percent", f"{name} 지연", {"fast": f'{base}_bucket{{le="{bucket}"}}', "times": f"{base}_count"},
              "100 * (delta(times) - delta(fast)) / max(delta(times), 1)", "%",
              f"{what}에 {limit_ms:,}ms 넘게 걸린 비율. 1% 를 넘으면 디스크가 etcd 를 따라가지 못한다.", warn=1, crit=10),
    ]


METRICS: list[dict[str, Any]] = [
    # ── CPU·부하 ──
    _m("cpu_percent", "CPU", "cpu", "cpu_stat", [_CPU[n] for n in ("user", "nice", "system", "idle", "iowait", "irq", "softirq", "steal")],
       "100 * (1 - rate(idle + iowait) / rate(user + nice + system + idle + iowait + irq + softirq + steal))", "%",
       "직전 보고 뒤 평균 사용률.", warn=85, crit=95, in_table=True),
    _cpu_time("cpu_user_rate", "CPU 사용자", "user", "응용 프로그램이 쓴 시간."),
    _cpu_time("cpu_system_rate", "CPU 커널", "system", "커널이 쓴 시간."),
    _cpu_time("cpu_iowait_rate", "CPU 입출력 대기", "iowait", "디스크 응답을 기다린 시간."),
    _cpu_time("cpu_idle_rate", "CPU 유휴", "idle", "쉰 시간."),
    _cpu_time("cpu_nice_rate", "CPU 낮은 우선순위", "nice", "우선순위를 낮춘 프로그램이 쓴 시간."),
    _cpu_time("cpu_irq_rate", "CPU 하드웨어 인터럽트", "irq", "하드웨어 인터럽트 처리 시간."),
    _cpu_time("cpu_soft_irq_rate", "CPU 소프트웨어 인터럽트", "softirq", "소프트웨어 인터럽트 처리 시간. 네트워크가 바쁘면 늘어난다."),
    _cpu_time("cpu_steal_rate", "CPU 빼앗김", "steal", "가상화 호스트가 다른 가상 머신에 쓴 시간."),
    _cpu_time("cpu_guest_rate", "CPU 가상 머신", "guest", "이 노드 위 가상 머신이 쓴 시간."),
    _cpu_time("cpu_guest_nice_rate", "CPU 가상 머신 낮은 우선순위", "guest_nice", "우선순위를 낮춘 가상 머신이 쓴 시간."),
    _m("cores", "코어", "cpu", "cores", [_f("cores", "", 1)], "cores", "개"),
    _m("load_1", "부하 1분", "cpu", "loadavg", [_f("load", "", 1)], "load", "", "실행 중이거나 기다리는 프로세스 수의 1분 평균."),
    _m("load_5", "부하 5분", "cpu", "loadavg", [_f("load", "", 2)], "load"),
    _m("load_15", "부하 15분", "cpu", "loadavg", [_f("load", "", 3)], "load"),
    # ── 메모리·스왑 ──
    _m("memory_used_percent", "메모리", "memory", "meminfo", [_f("total", "MemTotal:", 2), _f("available", "MemAvailable:", 2)],
       "100 * (1 - available / total)", "%", "바로 쓸 수 있는 메모리를 뺀 비율. CM 에는 없는 값이다.", warn=85, crit=95, in_table=True),
    _mem("physical_memory_total", "메모리 전체", "MemTotal"),
    _m("physical_memory_used", "메모리 사용", "memory", "meminfo",
       [_f("total", "MemTotal:", 2), _f("free", "MemFree:", 2), _f("buffers", "Buffers:", 2), _f("cached", "Cached:", 2)],
       "(total - free - buffers - cached) * 1024", "bytes", "버퍼와 캐시를 뺀 사용량."),
    _mem("physical_memory_memfree", "메모리 비어 있음", "MemFree"),
    _mem("physical_memory_buffers", "메모리 버퍼", "Buffers"),
    _mem("physical_memory_cached", "메모리 캐시", "Cached", "파일을 읽어 둔 페이지 캐시."),
    _mem("physical_memory_dirty", "메모리 기록 대기", "Dirty", "디스크에 아직 쓰지 않은 양."),
    _mem("physical_memory_writeback", "메모리 기록 중", "Writeback"),
    _mem("physical_memory_mapped", "메모리 파일 매핑", "Mapped"),
    _mem("physical_memory_commit_limit", "메모리 할당 한도", "CommitLimit"),
    _kernel("physical_memory_dirty_ratio", "기록 대기 허용", "memory", "vm.dirty_ratio", "%", "이 비율을 넘으면 프로그램이 직접 디스크에 쓴다."),
    _kernel("overcommit_ratio", "초과 할당", "memory", "vm.overcommit_ratio", "%"),
    _mem("swap_total", "스왑 전체", "SwapTotal"),
    _mem("swap_free", "스왑 남음", "SwapFree"),
    _m("swap_used", "스왑 사용", "memory", "meminfo", [_f("total", "SwapTotal:", 2), _f("free", "SwapFree:", 2)],
       "(total - free) * 1024", "bytes"),
    _m("swap_out_rate", "스왑 내보냄", "memory", "vmstat", [_f("pages", "pswpout ", 2)], "rate(pages)", "페이지/초",
       "메모리가 모자라 스왑으로 내보낸 속도."),
    _m("oom_kills", "OOM 종료", "memory", "vmstat", [_f("kills", "oom_kill ", 2)], "delta(kills)", "건",
       "직전 보고 뒤 메모리 부족으로 종료된 프로세스. CM 에는 없는 값이다.", warn=1),
    # ── 파일시스템 ──
    _m("capacity_used_percent", "디스크", "filesystem", "filesystem", [_FS["blocks"], _FS["blocks_free"], _FS["blocks_available"]],
       "100 * (blocks - blocks_free) / (blocks - blocks_free + blocks_available)", "%",
       "df 와 같은 사용률(관리자 예약분 제외). CM 에는 없는 값이다.", warn=80, crit=90, in_table=True),
    _m("capacity", "용량", "filesystem", "filesystem", [_FS["blocks"], _FS["block_size"]], "blocks * block_size", "bytes"),
    _m("capacity_used", "사용량", "filesystem", "filesystem", [_FS["blocks"], _FS["blocks_free"], _FS["block_size"]],
       "(blocks - blocks_free) * block_size", "bytes"),
    _m("capacity_free", "남은 용량", "filesystem", "filesystem", [_FS["blocks_available"], _FS["block_size"]],
       "blocks_available * block_size", "bytes", "일반 프로그램이 쓸 수 있는 양."),
    _m("inode_used_percent", "inode", "filesystem", "filesystem", [_FS["inodes"], _FS["inodes_free"]],
       "100 * (inodes - inodes_free) / max(inodes, 1)", "%", "파일 개수 한도 사용률. CM 에는 없는 값이다.", warn=80, crit=90),
    _m("filesystem_read_only", "읽기 전용", "filesystem", "filesystem", [_f("read_only", "read_only ", 2)], "read_only", "",
       "1 이면 읽기 전용. 디스크 오류가 나면 커널이 쓰기를 막고 이렇게 바꾼다. CM 에는 없는 값이다.", crit=1),
    # ── 디스크 입출력 ──
    _disk("utilization", "디스크 바쁨", ("busy_ms",), "min(rate(busy_ms) / 10, 100)", "%",
          "요청을 처리하고 있던 시간의 비율. NVMe 처럼 여러 요청을 함께 처리하는 디스크는 100% 여도 여유가 있을 수 있다."),
    _disk("await_time", "디스크 응답", ("reads", "read_ms", "writes", "write_ms"),
          "delta(read_ms + write_ms) / max(delta(reads + writes), 1)", "ms", "요청 1건이 대기부터 끝날 때까지 걸린 평균 시간. 요청이 없으면 0.",
          warn=100, crit=500),
    _disk("await_read_time", "읽기 응답", ("reads", "read_ms"), "delta(read_ms) / max(delta(reads), 1)", "ms"),
    _disk("await_write_time", "쓰기 응답", ("writes", "write_ms"), "delta(write_ms) / max(delta(writes), 1)", "ms"),
    _disk("average_queue_length", "디스크 대기열", ("queue_ms",), "rate(queue_ms) / 1000", "건", "처리 중이거나 기다리는 요청 수의 평균."),
    _disk("average_request_size", "요청 크기", ("reads", "read_sectors", "writes", "write_sectors"),
          "512 * delta(read_sectors + write_sectors) / max(delta(reads + writes), 1)", "bytes", "요청 1건의 평균 크기."),
    _disk("read_bytes_rate", "읽기 속도", ("read_sectors",), "rate(read_sectors) * 512", "bytes/초"),
    _disk("write_bytes_rate", "쓰기 속도", ("write_sectors",), "rate(write_sectors) * 512", "bytes/초"),
    _disk("read_ios_rate", "읽기 횟수", ("reads",), "rate(reads)", "회/초"),
    _disk("write_ios_rate", "쓰기 횟수", ("writes",), "rate(writes)", "회/초"),
    # ── 네트워크 ──
    _nic("bytes_receive_rate", "수신 속도", 2, "bytes/초"),
    _nic("bytes_transmit_rate", "송신 속도", 10, "bytes/초"),
    _nic("packets_receive_rate", "수신 패킷", 3, "개/초"),
    _nic("packets_transmit_rate", "송신 패킷", 11, "개/초"),
    _nic("errs_receive_rate", "수신 오류", 4, "건/초", "깨진 패킷. 케이블·모듈·포트를 의심한다.", warn=1),
    _nic("errs_transmit_rate", "송신 오류", 12, "건/초", warn=1),
    _nic("drop_receive_rate", "수신 드롭", 5, "건/초", "커널이 버린 패킷. 쓰지 않는 프로토콜의 패킷도 들어간다.", warn=10),
    _nic("drop_transmit_rate", "송신 드롭", 13, "건/초", warn=10),
    _nic("frame_receive_rate", "프레임 오류", 7, "건/초", "길이·정렬이 맞지 않는 프레임.", warn=1),
    _nic("colls_transmit_rate", "충돌", 15, "건/초", "반이중 링크에서만 생긴다. 0 이 아니면 속도·duplex 협상을 확인한다."),
    _m("speed", "링크 속도", "network", "nic_speed", [_f("speed", "", 1)], "speed", "Mb/s"),
    _m("bond_links_down", "본딩 끊긴 회선", "network", "bonding",
       [_f("links", "Slave Interface:", 0), _f("up", "MII Status: up", 0)], "min(links, links + 1 - up)", "개",
       "본딩에 묶인 회선 중 끊긴 수. 정상 줄 수에는 본딩 자신도 들어 있어 1 을 더해 맞춘다. CM 에는 없는 값이다.", warn=1),
    # ── TCP 연결 ──
    _tcp("established", "연결됨", "established"),
    _tcp("listen", "대기", "listening", "연결을 기다리는 포트."),
    _tcp("time_wait", "종료 후 대기", "time-wait", "이쪽이 먼저 끊은 연결. 짧은 연결이 많으면 늘어난다."),
    _tcp("close_wait", "종료 미정리", "close-wait", "상대가 끊었는데 이 노드의 프로그램이 닫지 않은 연결. 계속 늘면 프로그램 문제다."),
    _tcp("syn_recv", "연결 요청 받음", "syn-recv", "아직 맺지 않은 연결. 갑자기 늘면 과부하나 SYN 공격을 의심한다."),
    _tcp("syn_sent", "연결 요청 보냄", "syn-sent", "상대 응답을 기다리는 연결. 쌓이면 상대나 방화벽을 확인한다."),
    _tcp("fin_wait1", "종료 1단계", "fin-wait-1"),
    _tcp("fin_wait2", "종료 2단계", "fin-wait-2"),
    _tcp("last_ack", "마지막 확인 대기", "last-ack"),
    _tcp("closing", "동시 종료 중", "closing"),
    _tcp("close", "닫힘", "closed"),
    _m("tcp_retransmit_percent", "재전송", "tcp", "tcp_snmp", [_f("sent", "Tcp: 1 ", 12), _f("retransmitted", "Tcp: 1 ", 13)],
       "100 * delta(retransmitted) / max(delta(sent), 1)", "%", "보낸 세그먼트 중 다시 보낸 비율. 높으면 경로에서 패킷이 사라지고 있다. CM 에는 없는 값이다.",
       warn=2, crit=5),
    # ── 시스템 ──
    _kernel("fd_open", "열린 파일", "system", "fs.file-nr", "개", "노드 전체에서 열려 있는 파일."),
    _kernel("fd_max", "열린 파일 상한", "system", "fs.file-max", "개"),
    _m("clock_offset", "시각 오차", "system", "clock", [_f("offset", "server_offset_ms ", 2)], "abs(offset)", "ms",
       "PEP 서버 시각과의 차이. 노드끼리 어긋난 정도를 같은 기준으로 본다.", warn=500, crit=2000),
    _m("dns_name_resolution_duration", "이름 해석", "system", "dns", [_f("millis", "millis ", 2)], "millis", "ms", "", warn=1000),
    _m("uptime", "가동 시간", "system", "uptime", [_f("seconds", "", 1)], "seconds", "초"),
    _kernel("available_entropy", "난수 여유", "system", "kernel.random.entropy_avail", "bit"),
    _m("conntrack_used_percent", "연결 추적", "system", "kernel",
       [_f("count", "net.netfilter.nf_conntrack_count ", 3), _f("limit", "net.netfilter.nf_conntrack_max ", 3)],
       "100 * count / limit", "%", "가득 차면 새 연결이 버려진다. CM 에는 없는 값이다.", warn=80, crit=90),
    _m("process_count", "프로세스", "system", "loadavg", [_f("total", "", 5, "/")], "total", "개", "스레드 포함. CM 에는 없는 값이다."),
    # ── 에이전트 ──
    _agent("agent_hb_latency_millis", "보고 지연", "agent", "last_latency_ms", "value", "ms", "서버 처리 시간을 뺀 왕복 시간."),
    _agent("agent_cpu_user_rate", "에이전트 CPU 사용자", "agent", "cpu_user_seconds", "rate(value)", "코어"),
    _agent("agent_cpu_system_rate", "에이전트 CPU 커널", "agent", "cpu_system_seconds", "rate(value)", "코어"),
    _agent("agent_physical_memory_used", "에이전트 메모리", "agent", "memory_bytes", "value", "bytes"),
    _agent("agent_virtual_memory_used", "에이전트 가상 메모리", "agent", "virtual_memory_bytes", "value", "bytes"),
    _agent("agent_fd_open", "에이전트 열린 파일", "agent", "fd_open", "value", "개"),
    _agent("agent_fd_max", "에이전트 열린 파일 상한", "agent", "fd_max", "value", "개"),
    # ── 보고 전송 ──
    _agent("hmon_message_bytes_sent_rate", "보낸 양", "report", "sent_bytes", "rate(value)", "bytes/초"),
    _agent("hmon_message_transmit_duration", "전송 시간", "report", "last_send_ms", "value", "ms", "마지막 보고 1건에 걸린 시간."),
    _agent("hmon_message_transmit_failed_rate", "전송 실패", "report", "sent_failed", "rate(value)", "건/초"),
    _agent("hmon_message_transmit_succeeded_rate", "전송 성공", "report", "sent_ok", "rate(value)", "건/초"),
    # ── 상태·알림 ──
    _health("health_good_rate", "정상 비율", "good", "명령에 적은 시간 동안 정상이었던 비율."),
    _health("health_concerning_rate", "경고 비율", "concerning"),
    _health("health_bad_rate", "위험 비율", "bad"),
    _health("health_unknown_rate", "미확인 비율", "unknown", "보고를 받지 못했거나 PEP 판정이 멈춘 시간."),
    _health("health_disabled_rate", "유지보수 비율", "disabled", "유지보수 창이 열려 있던 시간."),
    _count("alerts_rate", "알림", "alerts", "보낸 노드 알림 수."),
    _count("events_critical_rate", "위험 발생", "events_critical", "위험 문제가 생기거나 위험으로 심해진 횟수."),
    _count("events_important_rate", "경고 발생", "events_warning", "경고 문제가 생긴 횟수."),
    _count("events_informational_rate", "복구", "events_info", "문제가 풀리거나 누그러진 횟수."),
    # ── 파드 ── (CM 에는 없다)
    _pods("pods_total", "파드", "total", "끝난 파드를 뺀 수."),
    _pods("pods_running", "실행 중", "running"),
    _pods("pods_unready", "준비 안 됨", "unready", "끝났거나 지우는 중인 파드는 세지 않는다."),
    _pods("pods_pending", "시작 대기", "pending", "이 노드에 배치됐지만 아직 시작하지 못한 파드. 배치할 노드를 못 찾은 파드는 들어가지 않는다."),
    _pods("pods_failed", "실패", "failed", "축출(Evicted)된 파드도 들어간다."),
    _pods("pods_terminating", "종료 중", "terminating", "계속 남아 있으면 노드나 finalizer 를 확인한다."),
    _pods("pods_crashloop", "반복 종료", "crashloop", "CrashLoopBackOff 로 기다리는 파드."),
    _pods("pods_image_pull", "이미지 받기 실패", "image_pull"),
    _pods("pods_restarted", "재시작한 파드", "restarted", "최근 1시간."),
    _pods("pods_oom_killed", "OOM 종료 파드", "oom_killed", "최근 1시간 안에 메모리 한도를 넘어 다시 시작한 파드. 이름은 「누적 재시작」의 원문에 있다.", warn=1),
    _pod_rows("pod_unready_minutes", "준비 안 된 시간", "pods_unready", [_f("minutes", "", 2)], "minutes", "분", "파드마다. 모두 준비되면 비어 있다.", warn=15),
    _pod_rows("pod_restarts", "누적 재시작", "pods_restarts", [_f("restarts", "", 2)], "restarts", "회",
              "최근 1시간 안에 다시 시작한 파드의 누적 횟수.", warn=5),
    _pod_rows("pod_cpu", "파드 CPU", "pods_cpu", [_f("cores", "", 2)], "cores", "코어", "많이 쓰는 10개."),
    _pod_rows("pod_memory", "파드 메모리", "pods_memory", [_f("used", "", 2)], "used", "bytes", "많이 쓰는 10개."),
    _pod_rows("container_memory_limit_percent", "메모리 한도 사용", "pods_memory_limit", [_f("used", "", 2), _f("limit", "", 3)],
              "100 * used / limit", "%", "한도에 가까운 컨테이너 20개. 늘 한도 가까이 쓰는 프로그램이 있어 알림은 꺼 두었다.", warn=90, alert=False),
    _pod_rows("pvc_used_percent", "PVC", "pods_volumes", [_f("used", "", 2), _f("available", "", 3)], "100 * used / max(used + available, 1)", "%",
              "가득 찬 순 20개. 여러 노드가 함께 쓰는 볼륨은 노드마다 나온다.", warn=85, crit=95),
    _pod_rows("pvc_inode_used_percent", "PVC inode", "pods_volumes", [_f("used", "", 5), _f("total", "", 6)], "100 * used / max(total, 1)", "%", "", warn=85, crit=95),
    # ── etcd ── (CM 에는 없다)
    _etcd("up", "응답", {"up": "up"}, "up", "", "1 이면 응답. 응답하던 노드가 끊기면 0 이다.", direction="lte", crit=0),
    _etcd("has_leader", "리더 있음", {"leader": "etcd_server_has_leader"}, "leader", "", "0 이면 이 멤버가 리더를 모른다 — 쓰기가 멈춘다.", direction="lte", crit=0),
    _etcd("is_leader", "이 노드가 리더", {"leader": "etcd_server_is_leader"}, "leader"),
    _etcd("leader_changes", "리더 바뀜", {"changes": "etcd_server_leader_changes_seen_total"}, "delta(changes)", "회",
          "직전 보고 뒤. 자주 바뀌면 디스크나 네트워크가 느린 것이다."),
    _etcd("heartbeat_failures", "하트비트 지연", {"failures": "etcd_server_heartbeat_send_failures_total"}, "delta(failures)", "회",
          "직전 보고 뒤 제때 보내지 못한 하트비트. 디스크가 느릴 때 는다."),
    _etcd("proposals_pending", "대기 중인 쓰기", {"pending": "etcd_server_proposals_pending"}, "pending", "건"),
    _etcd("proposals_failed", "실패한 쓰기", {"failed": "etcd_server_proposals_failed_total"}, "delta(failed)", "건", "직전 보고 뒤."),
    _etcd("proposals_behind", "반영 밀림", {"committed": "etcd_server_proposals_committed_total", "applied": "etcd_server_proposals_applied_total"},
          "max(committed - applied, 0)", "건", "확정됐지만 아직 반영하지 못한 쓰기. 5000 을 넘으면 etcd 가 요청을 거절한다.", warn=1000, crit=4000),
    _etcd("slow_apply", "느린 반영", {"slow": "etcd_server_slow_apply_total"}, "delta(slow)", "건", "직전 보고 뒤 100ms 넘게 걸린 반영."),
    *_etcd_disk("wal_fsync", "WAL 기록", "wal_fsync", "0.016", 16, "쓰기를 디스크에 확정하기"),
    *_etcd_disk("backend_commit", "DB 저장", "backend_commit", "0.032", 32, "변경을 DB 파일에 저장하기"),
    _etcd("db_used_percent", "DB 한도 사용", {"size": "etcd_mvcc_db_total_size_in_bytes", "quota": "etcd_server_quota_backend_bytes"}, "100 * size / quota", "%",
          "100% 가 되면 etcd 가 쓰기를 막는다(NOSPACE).", warn=80, crit=90),
    _etcd("db_size", "DB 크기", {"size": "etcd_mvcc_db_total_size_in_bytes"}, "size", "bytes"),
    _etcd("db_fragmented_percent", "DB 빈 공간",
          {"size": "etcd_mvcc_db_total_size_in_bytes", "used": "etcd_mvcc_db_total_size_in_use_in_bytes"}, "100 * (size - used) / size", "%",
          "조각 모음(defrag)으로 돌려받을 수 있는 비율."),
    _etcd("keys", "키", {"keys": "etcd_debugging_mvcc_keys_total"}, "keys", "개"),
    _etcd("memory", "메모리", {"bytes": "process_resident_memory_bytes"}, "bytes", "bytes"),
    _etcd("fd_used_percent", "열린 파일", {"open": "process_open_fds", "limit": "process_max_fds"}, "100 * open / limit", "%", "", warn=80, crit=90),
]

METRIC_DEFAULTS = {m["key"]: {**m, "seq": (i + 1) * 10} for i, m in enumerate(METRICS)}
SOURCE_DEFAULTS = {s["key"]: s for s in SOURCES}
