"""드롭 추적 — 출력 해석 · 매트릭스 칸 · 판정. 접속은 하지 않는다."""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any

from app.services.tcpdump_multi import _flag_kind

MAX_RAW_LINES = 300

# ``xx drop (Policy denied) flow 0x… to endpoint 0, …: 10.0.0.10:40102 -> 10.30.0.80:443 tcp SYN``
_CILIUM_RE = re.compile(r"\bdrop \((?P<reason>[^)]+)\).*?\s\S+?:(?P<sport>\d+) -> \S+?:(?P<dport>\d+)\b")
# pwru 한 줄: ``SKB CPU PROCESS … src:sport->dst:dport(tcp) FUNC``. 함수 칸에는 공백이 들어갈 수 있다(``kfree_skb_reason (134)``).
_PWRU_RE = re.compile(r"^(?P<skb>0x[0-9a-f]+)\s.*?\s\S+:(?P<sport>\d+)->\S+:(?P<dport>\d+)\(tcp[^)]*\)\s+(?P<func>.+?)\s*$")
_FREE_RE = re.compile(r"^(?:kfree_skb_reason|sk_skb_reason_drop|kfree_skb|__kfree_skb_reason)\b\s*(?:\((?P<reason>\w+)\))?")
_NOT_DROP = {"SKB_NOT_DROPPED_YET", "SKB_CONSUMED"}
_RP_FUNCS = {"fib_validate_source", "__fib_validate_source", "ip_handle_martian_source"}
# Cilium(tc BPF)이 버리면 커널은 이 이유로 남긴다 — 커널 스택이 아니다
_TC_REASONS = {"TC_INGRESS", "TC_EGRESS", "XDP"}


@dataclass
class KernelDrop:
    sport: int
    func: str       # 버리기 직전 함수
    reason: str     # 접두어를 뗀 drop reason. 커널 5.17 미만이면 비어 있다


@dataclass
class NodeTrace:
    """노드 하나에서 모은 것. None = 아직 수집 전, 오류는 ``errors[단계]``."""
    name: str
    host: str
    k8s: bool = True
    sender: bool = False
    syn: dict[int, float] | None = None          # 출발 포트 → 처음 본 시각
    synack: set[int] = field(default_factory=set)
    iface: str = ""
    cilium: list[tuple[int, str]] | None = None  # (출발 포트, 사유)
    last_func: str = ""
    drops: list[KernelDrop] | None = None
    counters: dict[str, int] | None = None
    rp_filter: tuple[int | None, int | None] | None = None
    ct: int | None = None
    raw: dict[str, str] = field(default_factory=dict)
    errors: dict[str, str] = field(default_factory=dict)

    @property
    def arrived(self) -> bool:
        return bool(self.syn)


def clip(lines: list[str]) -> str:
    more = len(lines) - MAX_RAW_LINES
    return "\n".join(lines[:MAX_RAW_LINES] + ([f"… {more:,}줄 더"] if more > 0 else []))


def read_tcpdump(node: NodeTrace, packets: list[dict[str, Any]], sports: set[int], iface: str) -> None:
    node.syn = {}
    for p in packets:
        kind = _flag_kind(p["flags"])
        if kind == "SYN" and p["sport"] in sports:
            node.syn.setdefault(p["sport"], p["ts"])
            if p["dir"] == "In":
                node.iface = p["dev"]   # bond·VLAN 이면 아래 장치부터 차례로 보인다 — 마지막이 라우팅에 쓰인 장치
        elif kind == "SYN·ACK" and p["dport"] in sports:
            node.synack.add(p["dport"])
    if iface != "any":
        node.iface = iface
    node.raw["tcpdump"] = clip([p["line"] for p in packets])


def read_cilium(text: str, sports: set[int]) -> tuple[list[tuple[int, str]], list[str]]:
    drops, lines = [], []
    for line in text.splitlines():
        m = _CILIUM_RE.search(line)
        port = next((int(m[k]) for k in ("sport", "dport") if int(m[k]) in sports), None) if m else None
        if m and port is not None:
            drops.append((port, m["reason"]))
            lines.append(line.strip())
    return drops, lines


def read_pwru(node: NodeTrace, lines: list[str], sports: set[int]) -> None:
    """skb 주소별로 함수 순서를 따라가 버린 지점을 찾는다. 버린 뒤에 찍히는 정리 함수는 세지 않는다."""
    node.drops, node.last_func = [], ""
    last: dict[str, str] = {}
    kept: list[str] = []
    for line in lines:
        m = _PWRU_RE.match(line)
        port = next((int(m[k]) for k in ("sport", "dport") if int(m[k]) in sports), None) if m else None
        if not m or port is None:
            continue
        kept.append(line.rstrip())
        skb, func = m["skb"], m["func"]
        free = _FREE_RE.match(func)
        if not free:
            last[skb] = func.removesuffix("(tc)")
            node.last_func = last[skb]
            continue
        reason = free["reason"] or ""
        if reason in _NOT_DROP or skb not in last:
            continue
        reason = "" if reason.isdigit() else reason.removeprefix("SKB_DROP_REASON_")
        node.drops.append(KernelDrop(port, last.pop(skb), reason))
    if node.drops:
        node.last_func = node.drops[-1].func
    node.raw["pwru"] = clip(kept)


def read_nstat(text: str) -> dict[str, int]:
    out = {}
    for line in text.splitlines():
        parts = line.split()
        if len(parts) >= 2 and not line.startswith("#") and parts[1].isdigit():
            out[parts[0]] = int(parts[1])
    return out


def _is_rp(d: KernelDrop) -> bool:
    return d.reason == "IP_RPFILTER" or (not d.reason and d.func.split(".")[0] in _RP_FUNCS)


def _rpf_delta(node: NodeTrace) -> int:
    return sum(v for k, v in (node.counters or {}).items() if "ReversePathFilter" in k)


def _top(values: list[str]) -> str:
    """가장 많은 값 — ``IP_RPFILTER 3``."""
    if not values:
        return ""
    best = max(dict.fromkeys(values), key=values.count)
    return f"{best} {values.count(best):,}"


# ── 매트릭스 칸 ──────────────────────────────────────────────────────────────

def _cell(text: str, tone: str = "") -> dict[str, str]:
    return {"text": text, "tone": tone}


def cells(n: NodeTrace, total: int, lost: set[int]) -> dict[str, dict[str, str] | None]:
    """칸 = {text, tone: "" | muted | warn | bad}. 수집 전은 None(화면 ``…``), 해당 없음·실패는 ``—``."""
    na = _cell("—", "muted")
    seen = n.arrived

    def step(stage: str, value: Any, cell: dict[str, str]) -> dict[str, str] | None:
        if stage in n.errors:
            return _cell("—", "warn")
        return None if value is None else cell

    drops = n.drops or []
    delta = max((n.counters or {}).values(), default=0)
    all_, dev = n.rp_filter or (None, None)
    rp = " / ".join("—" if v is None else str(v) for v in (all_, dev))
    return {
        "syn": step("tcpdump", n.syn, _cell(f"{len(n.syn or {}):,}/{total:,}", "" if seen else "muted")),
        "synack": step("tcpdump", n.syn,
                       _cell(f"{len(n.synack):,}/{total:,}", "bad" if lost & set(n.syn or {}) - n.synack else "") if seen else na),
        "cilium": step("cilium", n.cilium, _cell(_top([r for _, r in n.cilium]), "bad") if n.cilium
                       else _cell("없음", "muted") if seen else na),
        "func": step("pwru", n.drops, _cell(n.last_func or "—", "bad" if drops else "muted" if not n.last_func else "")),
        "reason": step("pwru", n.drops, _cell(_top([d.reason or "이름 없음" for d in drops]), "bad") if drops else na),
        "counter": step("nstat", n.counters, _cell(f"+{delta:,}" if delta else "0",
                                                   "bad" if _rpf_delta(n) else "warn" if delta else "muted")),
        "rp_filter": step("rp_filter", n.rp_filter,
                          _cell(rp, "warn" if seen and max(all_ or 0, dev or 0) == 1 else "" if seen else "muted")),
        "ct": step("ct", n.ct, _cell(str(n.ct) if n.ct else "없음", "" if n.ct else "muted") if seen else na),
    }


# ── 판정(첫 일치) ────────────────────────────────────────────────────────────

def verdict(nodes: list[NodeTrace], calls: list[dict[str, Any]], *, watched: int, total_nodes: int,
            xdp: bool, kernel_on: bool) -> dict[str, Any]:
    """``level`` ok|warn|error · ``layer`` · ``node`` · ``text``(화면 한 줄) · ``short``(이력 칸) · ``detail``(hover)."""
    lost = {c["sport"] for c in calls if c["outcome"] == "no_response"}

    def out(level: str, layer: str, text: str, short: str, node: str = "", detail: str = "") -> dict[str, Any]:
        return {"level": level, "layer": layer, "node": node, "text": text, "short": short, "detail": detail,
                "dropped": len(lost), "total": len(calls)}

    if not lost:
        bad = next((c for c in calls if c["outcome"] != "ok"), None)
        if bad is None:
            return out("ok", "none", "다시 보낸 호출이 모두 성공", "재현 안 됨")
        if bad["outcome"] == "rst":
            return out("warn", "rst", "상대가 거부(RST) — 드롭 아님", "RST")
        return out("warn", "test", f"호출 오류 — {bad['message'][:120] or '사유 없음'}", "호출 오류")

    sender = next((n for n in nodes if n.sender), None)
    if sender and "tcpdump" not in sender.errors and not (set(sender.syn or {}) & lost):
        return out("error", "sender", f"{sender.name} 에서 SYN 이 나가지 않음", "출발지", sender.name,
                   "보내는 노드의 라우팅·iptables OUTPUT 을 확인하세요.")

    hit = [n for n in nodes if set(n.syn or {}) & lost]
    for n in hit:
        reasons = [r for port, r in n.cilium or [] if port in lost]
        if reasons:
            top = _top(reasons).rsplit(" ", 1)[0]
            return out("error", "cilium", f"{n.name} Cilium 이 버림 — {top}", f"Cilium — {top}", n.name)
    for n in hit:
        drops = [d for d in n.drops or [] if d.sport in lost]
        incoming = lost & (n.synack if n.sender else set(n.syn or {}))  # 보내는 노드의 SYN 은 나가는 길이라 rp_filter 와 무관하다
        if any(_is_rp(d) for d in drops) or (not drops and incoming and _rpf_delta(n) >= len(incoming)):
            return out("error", "rp_filter", f"{n.name} 커널 rp_filter 가 버림", "커널 rp_filter", n.name,
                       "" if drops else "커널 추적 없이 카운터 TcpExtIPReversePathFilter 증가로 판정했습니다.")
        if drops:
            top = _top([d.reason or d.func for d in drops]).rsplit(" ", 1)[0]
            if top in _TC_REASONS:
                return out("error", "cilium", f"{n.name} Cilium(tc·XDP)이 버림", "Cilium", n.name,
                           f"커널 사유 {top} — cilium monitor 에는 남지 않았습니다.")
            return out("error", "kernel", f"{n.name} 커널이 버림 — {top}", f"커널 — {top}", n.name)

    reached = [n for n in hit if not n.sender]
    failed = [n.name for n in nodes if not n.sender and "tcpdump" in n.errors]
    if not reached:
        if failed or watched < total_nodes:
            return out("warn", "unknown", f"지켜본 노드 {watched - len(failed):,}/{total_nodes:,} 에 SYN 이 오지 않음", "판정 불가",
                       detail=f"캡처 실패: {', '.join(failed[:5])}" if failed else "나머지 노드는 보지 않았습니다.")
        where = "노드 앞(라우터·LB) 또는 XDP" if xdp else "노드 앞(라우터·LB)"
        return out("error", "upstream", f"{where} 에서 버림", where,
                   detail="XDP 에서 버린 패킷은 tcpdump 에 보이지 않습니다." if xdp else "")

    last = max(reached, key=lambda n: min(t for p, t in (n.syn or {}).items() if p in lost))
    back = next((n for n in reached if n.synack & lost), None)
    if back:
        if sender and sender.synack & lost:
            return out("error", "sender", f"{sender.name} 가 응답을 받고도 연결하지 않음", "출발지", sender.name)
        return out("error", "return", f"{back.name} 응답은 나감 — 돌아오는 길에서 버림", "복귀 경로(비대칭)", back.name)
    if not kernel_on or "pwru" in last.errors:
        return out("warn", "unknown", f"{last.name} 도착 뒤 판정 불가 — 커널 추적 없음", "판정 불가", last.name,
                   last.errors.get("pwru", "설정에서 커널 추적이 꺼져 있습니다."))
    return out("warn", "unknown", f"{last.name} 도착 뒤 응답 없음 — 커널·Cilium 드롭은 안 보임", "판정 불가", last.name,
               "출발지 주소가 바뀌어(SNAT) 다음 노드로 갔거나, 받는 프로그램이 응답하지 않았을 수 있습니다.")
