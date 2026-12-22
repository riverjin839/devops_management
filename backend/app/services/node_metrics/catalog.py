"""기본 메트릭 — Cloudera Manager 호스트 메트릭과 같은 이름·단위, 그리고 K8S 노드 장애에서 자주 보는 값.

첫 실행 때 DB 에 넣고 이후 화면에서 고친다. 여기 값은 「기본값으로」 되돌릴 때만 다시 쓴다.
"""
from __future__ import annotations

from typing import Any

AREAS = {
    "cpu": "CPU·부하",
    "memory": "메모리·스왑",
    "filesystem": "파일시스템",
    "system": "시스템",
    "agent": "에이전트",
    "report": "보고 전송",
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
    {"key": "uptime", "name": "가동 시간", "command": "cat /proc/uptime", "description": "부팅 뒤 지난 초, 유휴 시간 합"},
    {"key": "clock", "name": "시각", "command": "pep-agent clock",
     "description": "보고를 주고받은 시각으로 PEP 서버와의 차이를 잽니다. 노드의 NTP 도구를 부르지 않습니다."},
    {"key": "dns", "name": "이름 해석", "command": "getent hosts {node}",
     "description": "클러스터 DNS 를 거쳐 노드 이름을 해석합니다. 사내 DNS 가 노드 이름을 모르면 늘 찾는 이름으로 바꾸세요."},
    {"key": "agent_self", "name": "에이전트", "command": "pep-agent self", "description": "에이전트 프로세스와 보고 기록"},
]


def _f(name: str, line: str, word: int, sep: str = "") -> dict[str, Any]:
    return {"name": name, "line": line, "word": word, "sep": sep}


_CPU = {n: _f(n, "cpu ", i + 2) for i, n in enumerate(
    ("user", "nice", "system", "idle", "iowait", "irq", "softirq", "steal", "guest", "guest_nice"))}
_FS = {n: _f(n, f"{n} ", 2) for n in ("block_size", "blocks", "blocks_free", "blocks_available", "inodes", "inodes_free")}


def _m(key: str, name: str, area: str, source: str, fields: list[dict[str, Any]], formula: str, unit: str = "",
       description: str = "", **extra: Any) -> dict[str, Any]:
    return {"key": key, "name": name, "area": area, "source_key": source, "fields": fields, "formula": formula, "unit": unit,
            "description": description, "direction": "gte", "warn": None, "crit": None, "in_table": False, "enabled": True, **extra}


def _cpu_time(key: str, name: str, field: str, description: str) -> dict[str, Any]:
    return _m(key, name, "cpu", "cpu_stat", [_CPU[field]], f"rate({field}) / 100", "코어", description + " 1초에 쓴 CPU 초(코어 수와 같은 단위).")


def _mem(key: str, name: str, field: str, description: str = "", area: str = "memory") -> dict[str, Any]:
    return _m(key, name, area, "meminfo", [_f("kb", f"{field}:", 2)], "kb * 1024", "bytes", description)


def _kernel(key: str, name: str, area: str, param: str, unit: str, description: str = "", word: int = 3) -> dict[str, Any]:
    return _m(key, name, area, "kernel", [_f("value", f"{param} ", word)], "value", unit, description)


def _agent(key: str, name: str, area: str, field: str, formula: str, unit: str, description: str = "") -> dict[str, Any]:
    return _m(key, name, area, "agent_self", [_f("value", f"{field} ", 2)], formula, unit, description)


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
]

METRIC_DEFAULTS = {m["key"]: {**m, "seq": (i + 1) * 10} for i, m in enumerate(METRICS)}
SOURCE_DEFAULTS = {s["key"]: s for s in SOURCES}
