"""team(teamd)·OVS 본딩의 LACP 상태 — 조회 셸 조각과 그 출력 파서(순수 함수, 단위 테스트 대상).

커널 ``bonding`` 과 달리 상태가 sysfs 에 없고 데몬에게 물어야 한다(``teamdctl``·``ovs-appctl``, 보통 root 필요) — 그래서 SSH 수집만 읽는다.
결과는 하위 NIC 의 ``lag`` 에 붙인다. ``bond`` 로 넣지 않는 이유: 서비스 구성 NIC 적용이 ``bond`` 를 보고 sysfs ``bonding/*`` 에 쓴다.
모드 이름은 본딩 드라이버 표기로 맞춘다(기대 본딩 모드와 같은 기준으로 비교).

출력 형식: ``@@LAG <team|ovs> <상위 이름>`` 뒤에 ``@@SEC <이름>`` … ``@@END <종료 코드>``.
"""
from __future__ import annotations

import json
import re
from typing import Any

OVS_MASTER = "ovs-system"  # OVS 커널 datapath 가 모든 포트의 master 로 붙이는 고정 이름
NOT_BONDED = "OVS 본딩에 속하지 않은 포트"
TEAM_MODES = {"lacp": "802.3ad", "activebackup": "active-backup", "roundrobin": "balance-rr",
              "loadbalance": "balance-xor", "broadcast": "broadcast"}
STR_FIELDS = ("driver", "name", "mode", "lacp_rate", "hash_policy", "partner_mac", "error")
_OVS_HEAD = re.compile(r"^---- (\S+) ----$")
_OVS_MEMBER = re.compile(r"^(?:slave|member):? (\S+): (.*)$")


def script(teamdctl: str, ovs_appctl: str) -> str:
    """앞 단계가 모은 물리 NIC 의 상위 이름 ``$M`` 을 돌며 묻는다. 데몬이 멈춰 있어도 수집이 걸리지 않게 5초로 끊는다."""
    return f"""T=$(command -v timeout) && T="$T 5"
sec() {{ echo "@@SEC $1"; shift; if command -v "$1" >/dev/null 2>&1; then $T "$@" 2>&1; else echo "노드에 명령이 없음"; false; fi; echo "@@END $?"; }}
for m in $M; do
  d=/sys/class/net/$m
  if [ "$m" = {OVS_MASTER} ]; then
    echo "@@LAG ovs $m"; sec bond {ovs_appctl} bond/show; sec lacp {ovs_appctl} lacp/show
  elif [ ! -d "$d/bonding" ] && [ ! -d "$d/bridge" ] && [ ! -e "$d/device" ]; then
    r=""; [ -n "$E" ] && r=$("$E" -i "$m" 2>/dev/null | sed -n 's/^driver: //p')
    case "$r" in ""|team) echo "@@LAG team $m"; sec state {teamdctl} "$m" state dump; sec config {teamdctl} "$m" config dump actual;; esac
  fi
done
"""


def _json(text: str) -> dict[str, Any]:
    try:
        out = json.loads(text[text.index("{"):])
    except ValueError:
        return {}
    return out if isinstance(out, dict) else {}


def _error(cmd: str, sec: tuple[int, str]) -> str:
    rc, text = sec
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    if rc == 124:
        return f"{cmd} 응답 없음(5초)"
    return f"{cmd}: {lines[-1][:160]}" if rc and lines else f"{cmd} 출력을 해석하지 못함(종료 코드 {rc})"


def parse_team(name: str, secs: dict[str, tuple[int, str]]) -> dict[str, dict[str, Any]]:
    """``teamdctl <team> state dump``·``config dump actual``(JSON) → {하위 이름: lag}. 실패하면 키 ``""`` 에 이유."""
    st_sec = secs.get("state", (1, ""))
    st = _json(st_sec[1])
    runner_name = (st.get("setup") or {}).get("runner_name")
    if not runner_name:
        return {"": {"driver": "team", "name": name, "error": _error("teamdctl", st_sec)}}
    lacp = runner_name == "lacp"
    tx_hash = (_json(secs.get("config", (1, ""))[1]).get("runner") or {}).get("tx_hash")
    base = {"driver": "team", "name": name, "mode": TEAM_MODES.get(runner_name, runner_name),
            "lacp_rate": ("fast" if (st.get("runner") or {}).get("fast_rate") else "slow") if lacp else None,
            "hash_policy": "+".join(map(str, tx_hash)) if isinstance(tx_hash, list) and tx_hash else None}
    out: dict[str, dict[str, Any]] = {}
    for port, p in (st.get("ports") or {}).items():
        r = p.get("runner") or {}
        agg = r.get("aggregator") or {}
        out[port] = {**base, "aggregator_id": agg.get("id") if lacp else None,
                     "selected": bool(agg.get("selected")) if lacp and agg else None,
                     "partner_mac": (r.get("partner_lacpdu_info") or {}).get("system") if lacp else None}
    return out


def _ovs_blocks(text: str) -> list[tuple[str, dict[str, str], dict[str, dict[str, str]]]]:
    """[(본딩, 본딩 값, {하위: 값})] — 하위의 첫 줄 상태는 키 ``""``. 구버전 표기 ``slave`` 도 읽는다."""
    out: list[tuple[str, dict[str, str], dict[str, dict[str, str]]]] = []
    cur: dict[str, str] = {}
    for raw in text.splitlines():
        line = raw.strip()
        if m := _OVS_HEAD.match(line):
            cur = {}
            out.append((m.group(1), cur, {}))
        elif out and (m := _OVS_MEMBER.match(line)):
            cur = {"": m.group(2)}
            out[-1][2][m.group(1)] = cur
        elif ": " in line:
            k, v = line.split(": ", 1)
            cur[k.strip()] = v.strip()
    return out


def parse_ovs(secs: dict[str, tuple[int, str]]) -> dict[str, dict[str, Any]]:
    """``ovs-appctl bond/show``·``lacp/show`` → {하위 이름: lag}. 실패하면 키 ``""`` 에 이유. OVS 는 Aggregator 번호가 없다."""
    bond_sec = secs.get("bond", (1, ""))
    if bond_sec[0]:
        return {"": {"driver": "ovs", "name": OVS_MASTER, "error": _error("ovs-appctl", bond_sec)}}
    lacp = {name: (attrs, members) for name, attrs, members in _ovs_blocks(secs.get("lacp", (1, ""))[1])}
    out: dict[str, dict[str, Any]] = {"": {"driver": "ovs", "name": OVS_MASTER, "error": NOT_BONDED}}
    for name, attrs, members in _ovs_blocks(bond_sec[1]):
        on = attrs.get("lacp_status", "off") != "off"
        l_attrs, l_members = lacp.get(name, ({}, {}))
        for port in members:
            pm = l_members.get(port) or {}
            status = pm.get("", "").split()
            out[port] = {"driver": "ovs", "name": name, "mode": "802.3ad" if on else attrs.get("bond_mode"),
                         "hash_policy": attrs.get("bond_mode") if on else None,
                         "lacp_rate": l_attrs.get("lacp_time") if on else None, "aggregator_id": None,
                         "selected": "attached" in status if on and status else None,
                         "partner_mac": pm.get("partner sys_id") if on else None}
    return out


def attach(ifaces: list[dict[str, Any]], text: str) -> list[str]:
    """``@@LAG`` 구역들을 해석해 하위 NIC 에 ``lag`` 를 붙인다. 반환 = 읽지 못한 상위의 이유."""
    found: dict[str, dict[str, dict[str, Any]]] = {}
    for chunk in text.split("@@LAG ")[1:]:
        head, _, body = chunk.partition("\n")
        driver, _, name = head.strip().partition(" ")
        secs = {m.group(1): (int(m.group(3)), m.group(2))
                for m in re.finditer(r"^@@SEC (\S+)\n(.*?)^@@END (\d+)$", body, re.S | re.M)}
        found[name] = parse_ovs(secs) if driver == "ovs" else parse_team(name, secs)
    for it in ifaces:
        ports = found.get(it.get("master") or "")
        if ports and it.get("kind") == "physical":
            lag = ports.get(it["name"]) or ports.get("")
            if lag:
                it["lag"] = lag
    return [f"{name}: {p['']['error']}" for name, p in found.items() if "" in p and p[""]["error"] != NOT_BONDED]


def clean(raw: dict[str, Any]) -> dict[str, Any]:
    """저장용 정리 — 노드가 준 문자열 길이·타입만 맞춘다."""
    out: dict[str, Any] = {k: str(raw[k])[:200] if raw.get(k) is not None else None for k in STR_FIELDS}
    out["aggregator_id"] = raw["aggregator_id"] if isinstance(raw.get("aggregator_id"), int) else None
    out["selected"] = raw["selected"] if isinstance(raw.get("selected"), bool) else None
    return out
