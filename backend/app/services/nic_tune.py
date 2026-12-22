"""NIC 튜닝 창 — 노드 1대의 인터페이스 1개를 운영자가 명령 한 줄씩 쳐서 튜닝한다(K8S MANAGER ▸ NIC ▸ 튜닝).

명령은 그대로 SSH 로 실행하되 먼저 성격을 가른다(``classify``). 조회로 **확실한** 것만 바로 실행하고, 링크를 건드리는 명령과
정체를 모르는 명령은 전부 확인을 거친다. 이중화가 없는 인터페이스는 자동 원복 타이머가 걸려 있어야 하고 이름을 다시 입력해야 한다.
단계 판정은 화면이 출력을 해석하지 않도록 ``read_state`` 가 따로 읽은 값으로 한다.
타이머 유닛은 인터페이스마다 따로다 — 다른 인터페이스(또는 서비스 구성 NIC 적용)의 타이머를 이 인터페이스의 보호로 착각하지 않게.
"""
from __future__ import annotations

import re
import shlex
from dataclasses import dataclass
from typing import Any, Optional

from app.services.service_config import apply_nic as AN

LEVEL_READ, LEVEL_CHANGE, LEVEL_LINK, LEVEL_DANGER, LEVEL_STOP = "read", "change", "link", "danger", "stop"
NM_PROPS = ("ethtool.ring-rx", "ethtool.ring-tx", "ethtool.channels-combined")

_META = re.compile(r"[;&`$<>(){}\\\n]")
_ETHTOOL_READ = {"-g", "-l", "-k", "-i", "-S", "-c", "-a", "-T", "-m", "-x", "-n", "-P",
                 "--show-ring", "--show-channels", "--show-features", "--show-offload", "--driver", "--statistics",
                 "--show-coalesce", "--show-pause", "--show-permaddr"}
_PLAIN_READ = {"cat", "ls", "grep", "head", "tail", "wc", "uname", "uptime", "lspci", "whoami", "id"}
_PIPE_READ = {"grep", "head", "tail", "wc"}
_IP_OBJECTS = {"link", "addr", "address", "a", "l", "route", "r", "neigh", "n", "rule"}
_SYSTEMCTL_READ = {"status", "is-active", "is-enabled", "show", "list-timers", "list-units", "cat"}
_DANGER = re.compile(
    r"\bip\b.*\b(set|add|del|delete|flush|replace|change)\b|\b(ifdown|ifup|ifconfig|ifenslave|networkctl|netplan|reboot|shutdown|"
    r"poweroff|halt|modprobe|rmmod|teamdctl|ovs-vsctl)\b|\bnmcli\b.*\b(up|down|reapply|connect|disconnect|delete|off|reload)\b|"
    r"\bsystemctl\b.*\b(network|NetworkManager|systemd-networkd|openvswitch)|/sys/class/net/|/bonding/")


def rollback_unit(iface: str) -> str:
    return f"{AN.ROLLBACK_UNIT}-{iface}"


@dataclass(frozen=True)
class Risk:
    level: str
    iface: Optional[str] = None


def _is_read(tokens: list[str], ethtool: str) -> bool:
    if not tokens:
        return False
    cmd, args = tokens[0], tokens[1:]
    if cmd in ("ethtool", ethtool):
        return len(args) == 1 and not args[0].startswith("-") or len(args) == 2 and args[0] in _ETHTOOL_READ
    if cmd in _PLAIN_READ:
        return True
    if cmd == "ip":
        rest = [a for a in args if not a.startswith("-")]
        return "-b" not in args and "-batch" not in args and bool(rest) and rest[0] in _IP_OBJECTS and (
            len(rest) == 1 or rest[1] in ("show", "list", "ls"))
    if cmd == "systemctl":
        return bool(args) and args[0] in _SYSTEMCTL_READ
    if cmd == "nmcli":
        return any(tuple(p) in {(o, "show") for o in ("connection", "con", "c", "device", "dev", "d")}
                   | {(o, "status") for o in ("device", "dev", "d", "general")} for p in zip(args, args[1:])
                   ) and not {"modify", "delete", "up", "down"} & set(args)
    return False


def is_arm_command(command: str, ethtool: str, iface: str) -> bool:
    """화면 힌트와 똑같은 형태의 원복 타이머만 확인 없이 실행한다 — 안에 다른 명령을 끼워 넣으면 해당하지 않는다."""
    e, n = re.escape(ethtool), re.escape(iface)
    one = rf"(?:{e} -G {n}(?: rx \d+)?(?: tx \d+)?|{e} -L {n} combined \d+)"
    return bool(re.fullmatch(
        rf"systemd-run --collect --unit={re.escape(rollback_unit(iface))} --on-active=\d{{2,4}}s /bin/sh -c '{one}(?:; {one})*'", command.strip()))


def classify(command: str, ethtool: str, iface: str) -> Risk:
    cmd = re.sub(r"^sudo\s+(-n\s+)?", "", command.strip())
    if is_arm_command(cmd, ethtool, iface):
        return Risk(LEVEL_READ)
    if re.fullmatch(rf"systemctl\s+stop\s+{re.escape(rollback_unit(iface))}(\.timer)?", cmd):
        return Risk(LEVEL_STOP)
    single = not _META.search(cmd)
    if single:
        try:
            parts = [shlex.split(p) for p in cmd.split("|")]
        except ValueError:
            parts = []
        if parts and _is_read(parts[0], ethtool) and all(p and p[0] in _PIPE_READ for p in parts[1:]):
            return Risk(LEVEL_READ)
        if len(parts) == 1 and len(parts[0]) >= 3 and parts[0][0] in ("ethtool", ethtool):
            return Risk(LEVEL_LINK, parts[0][2])
    if _DANGER.search(cmd) or re.search(r"\bethtool\s", cmd) or f"{ethtool} " in cmd:
        return Risk(LEVEL_DANGER)
    return Risk(LEVEL_CHANGE)


def redundancy(ifaces: list[dict[str, Any]], name: str) -> tuple[Optional[str], bool, str]:
    """(본딩 이름, 이중화 여부, 아니면 그 이유)."""
    for b in ifaces:
        bond = b.get("bond") or {}
        if b.get("kind") == "bond" and name in (bond.get("slaves") or []):
            ok, why = AN.bond_redundant(bond)
            return b["name"], ok, why
    return None, False, "본딩 하위가 아님"


def confirmation(risk: Risk, state: dict[str, Any], ifaces: list[dict[str, Any]], iface: str) -> dict[str, Any]:
    """실행 전 팝업 내용. ``blocked`` 가 있으면 확인해도 실행하지 않는다."""
    target = risk.iface or iface
    _, ok, why = redundancy(ifaces, target)
    protected = state["rollback_active"] and target == iface
    typed = risk.level == LEVEL_DANGER or (risk.level == LEVEL_LINK and not ok)
    blocked = ("이중화가 없는 인터페이스 — 자동 원복 타이머를 먼저 거세요"
               if risk.level == LEVEL_LINK and not ok and not protected else None)
    return {"level": risk.level, "target": target, "redundant": ok, "redundant_why": why,
            "rollback_active": protected, "need_typed": typed, "blocked": blocked}


def parse_extra(text: str) -> dict[str, Any]:
    """``extra_script`` 출력 → 원복 타이머 상태와 NetworkManager 연결·저장값."""
    active, conn, props = False, None, {}
    for ln in text.splitlines():
        if ln.startswith("@@TIMER "):
            active = ln[8:].strip() == "active"
        elif ln.startswith("@@CONN "):
            name = ln[7:].strip()
            conn = None if name in ("", "--") else name
        elif ln.startswith("@@PROP "):
            name, _, val = ln[7:].partition("=")
            props[name] = val.strip()
    return {"rollback_active": active, "nm_connection": conn,
            "nm_props": [{"name": p, "value": props[p]} for p in NM_PROPS if p in props]}


def extra_script(iface: str) -> str:
    n = AN._q(iface)  # noqa: SLF001
    return f"""echo "@@TIMER $(systemctl is-active {rollback_unit(n)}.timer 2>/dev/null)"
command -v nmcli >/dev/null 2>&1 || exit 0
c=$(nmcli -e no -g GENERAL.CONNECTION device show {n} 2>/dev/null)
echo "@@CONN $c"
[ -n "$c" ] && for p in {" ".join(NM_PROPS)}; do v=$(nmcli -g "$p" connection show "$c" 2>/dev/null) && echo "@@PROP $p=$v"; done
exit 0"""


def read_state(ssh: "AN._Ssh", iface: str, cfg: dict[str, Any], nic_cfg: dict[str, Any]) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """(화면에 줄 상태, 인터페이스 원본). 조회만 한다."""
    ifaces = AN._collect(ssh, cfg, nic_cfg, "현재 값 읽기")  # noqa: SLF001
    it = next((i for i in ifaces if i.get("name") == iface), None)
    if it is None:
        raise RuntimeError(f"노드에 {iface} 가 없습니다")
    ring, ch = it.get("ring") or {}, it.get("channels") or {}
    bond, ok, why = redundancy(ifaces, iface)
    extra = ssh.run(extra_script(iface), "원복 타이머·NM 확인")
    return {
        "iface": iface, "bond": bond, "redundant": ok, "redundant_why": why,
        **{f"ring_{k}": ring.get(k) for k in ("rx", "rx_max", "tx", "tx_max")},
        "channels": ch.get("combined") if ch.get("combined_max") else None, "channels_max": ch.get("combined_max") or None,
        "ethtool": cfg.get("nic_ethtool") or "ethtool", "rollback_unit": rollback_unit(iface), **parse_extra(extra.stdout or ""),
    }, ifaces
