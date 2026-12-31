"""노드 인스펙터 SSH 묶음 스크립트 — 켜진 SSH 검사의 명령을 노드당 bash 스크립트 하나로 묶는다.

- 노드마다 접속 1번, 실행 1번(시간 차 측정용 ``date`` 1번 별도). 검사마다 따로 접속하지 않는다.
- 검사 명령은 검사 정의 행(``node_inspect_checks.command``)이 들고 있다(UI-First — 화면에서 고친다).
- 인스펙터는 **조회 전용**이다. 묶기 전에 모든 명령을 ``validate_command`` 로 검사해 쓰기·변경 명령
  (파일 쓰기 리다이렉트, rm, systemctl start/stop/restart, sysctl -w, kubeadm …)이 든 검사는 실행하지 않는다.
  같은 검사기를 검사 정의 저장 API 도 쓴다. 운영자 실수를 막는 장치이지 보안 경계는 아니다(조작한 문자열까지
  막지는 못한다) — 노드 셸 권한은 이미 SSH 자격증명을 가진 사람에게 있다.
- 구간 출력은 ``@@<토큰> SECTION <check_id>@@`` … ``@@<토큰> RC <n>@@`` 로 나눈다. 토큰은 실행마다 새로 만들어
  명령 출력이 우연히 표식과 겹치지 않게 한다.

자리표시자(검사 params 에서 채움, 각 값은 셸 인용): ``{peers}`` 대상 노드 이름 · ``{paths}`` 경로 목록 ·
``{packages}`` 명령 이름 목록 · ``{domains}`` 도메인 목록. 그 밖의 중괄호(``awk '{print $1}'``, ``${v:-x}``)는 건드리지 않는다.
"""
from __future__ import annotations

import re
import secrets
import shlex
from typing import Any, Iterable, Optional

SECTION_TIMEOUT_DEFAULT = 30
PARAM_PLACEHOLDERS = ("paths", "packages", "domains")
PLACEHOLDERS = ("peers", *PARAM_PLACEHOLDERS)
_PLACEHOLDER = re.compile(r"\{(" + "|".join(PLACEHOLDERS) + r")\}")

# 명령 위치(줄 처음·; & | ( ` $( 뒤·공백 뒤)에 오는 단어로만 본다 — ``/var/lib/form`` 같은 경로 안 글자는 안 걸린다.
_W = r"(?:^|[\s;&|(`])"
_E = r"(?=$|[\s;&|)`])"
FORBIDDEN: list[tuple[str, re.Pattern[str]]] = [
    ("파일 삭제(rm)", re.compile(_W + r"(?:rm|rmdir|unlink|shred|truncate)" + _E)),
    ("파일 변경(mv·cp·dd·tee·install·ln)", re.compile(_W + r"(?:mv|cp|dd|tee|install|ln)" + _E)),
    ("권한·소유 변경", re.compile(_W + r"(?:chmod|chown|chgrp|chattr|setfacl)" + _E)),
    ("제자리 편집(sed -i)", re.compile(_W + r"sed\s+(?:[^|;&]*\s)?-[a-zA-Z]*i")),
    ("서비스 상태 변경(systemctl)", re.compile(
        _W + r"systemctl\s+(?:--[\w-]+\s+)*(?:start|stop|restart|reload|try-restart|reload-or-restart|enable|disable|"
             r"mask|unmask|kill|daemon-reload|daemon-reexec|isolate|set-property|edit|revert|reset-failed)" + _E)),
    ("서비스 상태 변경(service)", re.compile(_W + r"service\s+\S+\s+(?:start|stop|restart|reload)" + _E)),
    ("커널 파라미터 변경(sysctl -w·-p)", re.compile(
        _W + r"sysctl\s+(?:[^|;&]*\s)?(?:-[a-zA-Z]*[wp][a-zA-Z]*|--write|--load|--system)" + _E + r"|"
        + _W + r"sysctl\s+[\w.-]+=")),
    ("kubeadm", re.compile(_W + r"kubeadm" + _E)),
    ("kubectl 변경", re.compile(
        _W + r"kubectl\s+(?:[^|;&]*\s)?(?:apply|create|delete|patch|replace|edit|scale|drain|cordon|uncordon|"
             r"label|annotate|taint|set|rollout|cp|exec)" + _E)),
    ("전원·재부팅", re.compile(_W + r"(?:reboot|shutdown|poweroff|halt|init|telinit)" + _E)),
    ("프로세스 종료", re.compile(_W + r"(?:kill|pkill|killall)" + _E)),
    ("스왑·마운트 변경", re.compile(_W + r"(?:swapoff|mkswap|mount|umount|mkfs(?:\.\w+)?|fdisk|parted|wipefs)" + _E
                                     + r"|" + _W + r"swapon(?!\s+(?:--show|-s|--summary|--noheadings))" + _E)),
    ("방화벽·네트워크 변경", re.compile(
        _W + r"(?:iptables|ip6tables|nft)\s+(?:[^|;&]*\s)?(?:-[AIDRFXPNZE]|--append|--insert|--delete|--flush|add|delete|flush|"
             r"insert|replace|-t\s+\S+\s+-[AIDRFXPNZE])" + _E + r"|"
        + _W + r"ip\s+(?:-\S+\s+)*(?:link|addr|address|route|rule|neigh)\s+(?:add|del|delete|set|change|replace|flush)" + _E
        + r"|" + _W + r"(?:firewall-cmd|ufw)\s+(?!--state|--list|status)")),
    ("패키지 설치·삭제", re.compile(
        _W + r"(?:yum|dnf|apt|apt-get|zypper|apk|pip3?|snap)\s+(?:[^|;&]*\s)?(?:install|remove|erase|purge|upgrade|update|"
             r"downgrade|reinstall|autoremove)" + _E + r"|"
        + _W + r"(?:rpm\s+(?:[^|;&]*\s)?-[a-zA-Z]*[eiUF]|dpkg\s+(?:[^|;&]*\s)?(?:-[a-zA-Z]*[irP]|--install|--remove|--purge))" + _E)),
    ("계정 변경", re.compile(_W + r"(?:useradd|userdel|usermod|groupadd|groupdel|groupmod|passwd|chpasswd|visudo)" + _E)),
    ("예약 작업 변경(crontab)", re.compile(_W + r"crontab\s+(?:-[a-zA-Z]*[erl]|\S+)" + _E)),
    ("다운로드(curl·wget)", re.compile(_W + r"(?:curl|wget)" + _E)),
    ("셸 우회(eval·source)", re.compile(_W + r"(?:eval|source|exec)" + _E)),
]
# 리다이렉트 — /dev/null 과 fd 복제(2>&1)만 허용. ``>``·``>>`` 로 파일에 쓰는 것은 막는다.
_REDIRECT = re.compile(r"(?<![<>=!-])(\d*)(>>?|&>>?)(?!=)\s*(&?[^\s;&|)]*)")
_REDIRECT_OK = {"/dev/null", "&1", "&2", "&-"}


def validate_command(cmd: Optional[str]) -> list[str]:
    """금지 사유 목록 — 비어 있으면 실행해도 되는 조회 명령. 쓰기·변경 명령이면 사유를 돌려준다."""
    if not cmd or not cmd.strip():
        return []
    reasons: list[str] = []
    for label, pat in FORBIDDEN:
        if pat.search(cmd):
            reasons.append(label)
    for m in _REDIRECT.finditer(cmd):
        target = m.group(3)
        if target not in _REDIRECT_OK:
            reasons.append(f"파일 쓰기 리다이렉트({m.group(2)} {target or '…'})")
            break
    return reasons


def quote_list(values: Iterable[Any]) -> str:
    return " ".join(shlex.quote(str(v)) for v in values if str(v).strip())


def fill_placeholders(cmd: str, values: dict[str, list[str]]) -> str:
    """알려진 자리표시자만 셸 인용한 목록으로 바꾼다(값이 없으면 빈 문자열)."""
    return _PLACEHOLDER.sub(lambda m: quote_list(values.get(m.group(1)) or []), cmd)


def placeholder_values(check: dict[str, Any], peers: list[str]) -> dict[str, list[str]]:
    params = check.get("params") or {}

    def as_list(v: Any) -> list[str]:
        if isinstance(v, str):
            return [p.strip() for p in v.replace("\n", ",").split(",") if p.strip()]
        return [str(p).strip() for p in v or [] if str(p).strip()]

    return {"peers": list(peers), **{k: as_list(params.get(k)) for k in PARAM_PLACEHOLDERS}}


def new_token() -> str:
    return "PEP" + secrets.token_hex(4)


def build(checks: list[dict[str, Any]], peers: list[str], *, token: str,
          section_timeout: int = SECTION_TIMEOUT_DEFAULT) -> tuple[str, list[dict[str, Any]], dict[str, str]]:
    """(스크립트, 묶은 구간 [{check_id, command}], 막힌 검사 {check_id: 사유}).

    명령이 없는 SSH 검사(예: 시간 차 — 수집기가 직접 잰다)는 구간을 만들지 않는다.
    """
    lines = [
        "#!/bin/bash",
        "# PEP K8S 인스펙터 노드 검사 — 조회 전용 묶음 스크립트",
        "export LC_ALL=C LANG=C",
        "PEP_T=''",
        f"if command -v timeout >/dev/null 2>&1; then PEP_T='timeout {int(section_timeout)}'; fi",
    ]
    sections: list[dict[str, Any]] = []
    blocked: dict[str, str] = {}
    for c in checks:
        raw = (c.get("command") or "").strip()
        if not raw:
            continue
        why = validate_command(raw)
        if why:
            blocked[c["check_id"]] = "조회 전용이 아닌 명령이라 실행하지 않음: " + ", ".join(why)
            continue
        cmd = fill_placeholders(raw, placeholder_values(c, peers))
        sections.append({"check_id": c["check_id"], "command": cmd})
        lines += [
            f"echo '@@{token} SECTION {c['check_id']}@@'",
            f"$PEP_T bash -c {shlex.quote(cmd)} 2>&1 </dev/null",
            f"echo \"@@{token} RC $?@@\"",
        ]
    return "\n".join(lines) + "\n", sections, blocked


_SECTION_RE_CACHE: dict[str, re.Pattern[str]] = {}


def split_output(text: str, token: str) -> dict[str, dict[str, Any]]:
    """스크립트 출력 → ``{check_id: {"out": 출력, "rc": 종료 코드|None}}``. 끝 표식이 없는 구간은 rc None(잘림)."""
    pat = _SECTION_RE_CACHE.get(token)
    if pat is None:
        pat = re.compile(r"^@@" + re.escape(token) + r" (SECTION (\S+)|RC (\d+))@@\s*$")
        _SECTION_RE_CACHE.clear()
        _SECTION_RE_CACHE[token] = pat
    out: dict[str, dict[str, Any]] = {}
    cur: Optional[str] = None
    buf: list[str] = []
    for line in (text or "").splitlines():
        m = pat.match(line)
        if not m:
            if cur is not None:
                buf.append(line)
            continue
        if m.group(2):
            if cur is not None:
                out[cur] = {"out": "\n".join(buf).strip(), "rc": None}
            cur, buf = m.group(2), []
        elif cur is not None:
            out[cur] = {"out": "\n".join(buf).strip(), "rc": int(m.group(3))}
            cur, buf = None, []
    if cur is not None:
        out[cur] = {"out": "\n".join(buf).strip(), "rc": None}
    return out
