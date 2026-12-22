"""읽기 명령 한 줄 → 에이전트가 할 일.

에이전트 이미지에는 셸이 없고, 노드에서 임의 명령이 실행되면 안 된다. 그래서 운영자는 익숙한 명령 모양으로 적되
조회 명령 몇 가지만 받아 구조화된 읽기 대상으로 바꿔 보낸다. 경로 허용 범위는 에이전트도 같은 기준으로 다시 검사한다
(``agent-rs/src/metrics.rs`` ``check_path``).
"""
from __future__ import annotations

import hashlib
import json
import re
import shlex
from dataclasses import dataclass, field
from functools import cached_property, lru_cache

from app.services.node_param_watch.rules import valid_param_name

MAX_TARGETS = 32
COMMAND_MAX = 2000
HEALTH_HOURS_MAX = 2160  # 판정 기록 보관 기간(90일)
SERVER_KIND = "health"   # 에이전트가 아니라 PEP 서버가 읽는다

HELP = [
    {"command": "cat /proc/meminfo", "label": "파일 읽기 — /proc·/sys 안. 경로에 * 를 쓰면 파일마다 값이 하나씩 나옵니다."},
    {"command": "grep -e '^cpu ' -e '^ctxt' /proc/stat", "label": "파일에서 이 문자열로 시작하는 줄만 읽기. '^ *eth' 처럼 적으면 줄 앞 공백을 건너뜁니다."},
    {"command": "sysctl vm.dirty_ratio fs.file-nr", "label": "커널 값 읽기"},
    {"command": "stat -f / /var/lib/kubelet", "label": "파일시스템 용량·inode·읽기 전용 여부 — 경로마다 값이 하나씩 나옵니다."},
    {"command": "getent hosts {node}", "label": "이름 해석 시간. {node} 는 노드 이름으로 바뀝니다."},
    {"command": "nproc", "label": "논리 코어 수"},
    {"command": "pep-agent clock", "label": "PEP 서버와의 시각 차이·커널 시각 동기화 상태 (에이전트 내장)"},
    {"command": "pep-agent tcp", "label": "TCP 연결 상태별 개수 — ss 와 같은 커널 조회, 노드 네트워크만 (에이전트 내장)"},
    {"command": "pep-agent self", "label": "에이전트 자신의 CPU·메모리·보고 기록 (에이전트 내장)"},
    {"command": "pep health 24h", "label": "이 노드의 최근 상태별 시간과 문제·알림 수 — 노드가 아니라 PEP 서버가 판정 기록에서 읽습니다. 1h~2160h."},
]

_DENY_PREFIX = ("/proc/kmsg", "/proc/kcore", "/proc/key", "/proc/sysrq-trigger", "/sys/kernel/debug", "/sys/kernel/tracing")
_PROCESS_FILES = {"stat", "statm", "status", "limits", "mounts", "io", "schedstat"}
_PATH_RE = re.compile(r"^/[A-Za-z0-9_.:@+,*?\[\]/-]*$")
_HOST_RE = re.compile(r"^(\{node\}|[A-Za-z0-9])[A-Za-z0-9_.{}-]{0,252}$")


class CommandError(ValueError):
    """명령을 받을 수 없다 — 메시지를 그대로 화면에 보인다."""


@dataclass(frozen=True)
class Read:
    kind: str
    targets: list[str] = field(default_factory=list)
    lines: list[str] = field(default_factory=list)

    @cached_property
    def rev(self) -> str:
        body = json.dumps([self.kind, self.targets, self.lines], ensure_ascii=False)
        return hashlib.sha256(body.encode()).hexdigest()[:12]

    def as_agent(self, key: str) -> dict:
        return {"key": key, "rev": self.rev, "kind": self.kind, "targets": self.targets, "lines": self.lines}


def _check_file(path: str) -> None:
    if not _PATH_RE.match(path) or ".." in path.split("/") or not path.startswith(("/proc/", "/sys/")):
        raise CommandError(f"{path} — /proc·/sys 안의 파일만 읽을 수 있습니다")
    if path.startswith(_DENY_PREFIX):
        raise CommandError(f"{path} — 읽지 않는 경로입니다")
    if path.startswith("/proc/"):
        first, _, rest = path[len("/proc/"):].partition("/")
        if first in ("self", "thread-self") or first[:1].isdigit() or first[:1] in ("*", "?", "["):
            if not (rest.startswith("net/") or rest in _PROCESS_FILES):
                raise CommandError(f"{path} — 프로세스 경로는 통계 파일({', '.join(sorted(_PROCESS_FILES))})만 읽을 수 있습니다")


def _targets(args: list[str], what: str) -> list[str]:
    if not args:
        raise CommandError(f"{what}이(가) 없습니다")
    if len(args) > MAX_TARGETS:
        raise CommandError(f"{what}은(는) {MAX_TARGETS}개까지 적을 수 있습니다")
    bad = next((a for a in args if a.startswith("-")), None)
    if bad:
        raise CommandError(f"쓸 수 없는 옵션입니다: {bad}")
    return list(dict.fromkeys(args))


@lru_cache(maxsize=256)
def parse(command: str) -> Read:
    text = (command or "").strip()
    if not text:
        raise CommandError("명령을 입력하세요")
    if len(text) > COMMAND_MAX or "\n" in text:
        raise CommandError(f"명령은 한 줄, {COMMAND_MAX}자까지입니다")
    try:
        words = shlex.split(text)
    except ValueError as exc:
        raise CommandError("따옴표가 닫히지 않았습니다") from exc
    name, args = words[0], words[1:]

    if name == "cat":
        paths = _targets(args, "파일 경로")
        for p in paths:
            _check_file(p)
        return Read("file", paths)
    if name == "grep":
        return _parse_grep(args)
    if name == "sysctl":
        keys = _targets(args, "커널 키")
        for k in keys:
            if not valid_param_name(k):
                raise CommandError(f"{k} — 커널 키가 아닙니다 (예: vm.swappiness)")
        return Read("sysctl", keys)
    if name == "stat":
        if args[:1] != ["-f"]:
            raise CommandError("stat 은 stat -f <경로> 만 쓸 수 있습니다")
        mounts = _targets(args[1:], "마운트 경로")
        for m in mounts:
            if not _PATH_RE.match(m) or ".." in m.split("/") or re.search(r"[*?\[]", m):
                raise CommandError(f"{m} — 마운트 경로는 / 로 시작하는 정확한 경로여야 합니다")
        return Read("statfs", mounts)
    if name == "getent":
        if args[:1] not in (["hosts"], ["ahosts"]):
            raise CommandError("getent 는 getent hosts <이름> 만 쓸 수 있습니다")
        hosts = _targets(args[1:], "이름")
        for h in hosts:
            if not _HOST_RE.match(h):
                raise CommandError(f"{h} — 호스트 이름이 아닙니다")
        return Read("dns", hosts)
    if name == "nproc" and not args:
        return Read("nproc")
    if name == "pep-agent" and args in (["clock"], ["tcp"], ["self"]):
        return Read(args[0])
    if name == "pep":
        hours = re.fullmatch(r"([1-9]\d{0,3})h", args[1]) if len(args) == 2 and args[0] == "health" else None
        if not hours or int(hours[1]) > HEALTH_HOURS_MAX:
            raise CommandError(f"pep 은 pep health <시간>h 만 쓸 수 있습니다 (1h~{HEALTH_HOURS_MAX}h)")
        return Read(SERVER_KIND, [hours[1]])
    raise CommandError(f"쓸 수 없는 명령입니다: {name} — cat · grep · sysctl · stat -f · getent hosts · nproc · pep-agent · pep health 만 됩니다")


def _parse_grep(args: list[str]) -> Read:
    patterns: list[str] = []
    rest: list[str] = []
    it = iter(args)
    for a in it:
        if a == "-e":
            patterns.append(next(it, ""))
        else:
            rest.append(a)
    if not patterns and rest:
        patterns.append(rest.pop(0))
    for p in patterns:
        if not re.fullmatch(r"\^( \*)?[^*+?\\|$\[\]{}^]+", p):
            raise CommandError(f"grep 조건은 '^문자열' 또는 '^ *문자열' 모양이어야 합니다: {p or '(없음)'}")
    paths = _targets(rest, "파일 경로")
    for path in paths:
        _check_file(path)
    return Read("file", paths, [p[1:] for p in patterns])


def instance_name(read: Read, target: str) -> str:
    """값이 여러 개로 나뉠 때의 이름 — 마운트 경로, 또는 ``*`` 자리에 들어간 부분."""
    if read.kind == "statfs":
        return target
    if read.kind == "file":
        for pattern in read.targets:
            if not re.search(r"[*?\[]", pattern):
                continue
            pp, tp = pattern.split("/"), target.split("/")
            if len(pp) == len(tp) and all(a == b or re.search(r"[*?\[]", a) for a, b in zip(pp, tp)):
                return "/".join(b for a, b in zip(pp, tp) if re.search(r"[*?\[]", a))
    if len(read.targets) > 1 and read.kind in ("file", "dns"):
        return target
    return ""


def extract_command(command: str, read: Read, line: str, word: int, sep: str, per_line: int | None = None) -> str | None:
    """노드 셸에서 같은 값을 확인하는 명령. 같은 출력을 내는 명령이 없는 읽기는 None."""
    if read.kind == "tcp" and line.strip():
        return f"ss -Htan state {line.strip()} | wc -l"
    if read.kind not in ("file", "sysctl", "nproc"):
        return None
    esc = line.replace("\\", "\\\\").replace('"', '\\"').replace("'", "'\\''")
    cond = f'index($0,"{esc}")==1' if line else "NR==1"
    sep_opt = f" -F'[ \\t{re.escape(sep)}]+'" if sep else ""
    if per_line:
        return f"{command} | awk{sep_opt} '{{print ${per_line}, ${word}}}'"
    if word == 0:
        return f"{command} | awk '{cond if line else ''}{{n++}} END{{print n+0}}'"
    return f"{command} | awk{sep_opt} '{cond}{{print ${word}; exit}}'"
