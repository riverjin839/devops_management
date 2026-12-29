"""TCPDUMP 대상 추천 — 테스트 호출을 보내는 동안 K8S 노드 전부에서 짧게 캡처해 패킷이 지나간 노드를 찾는다.

추천 근거(강한 순):
1. **출발 포트 일치** — 호출마다 고정한 출발 포트가 그 노드에서 보였다(DNAT 는 출발 포트를 바꾸지 않는다).
2. **목적지 일치** — SNAT 로 출발 포트가 바뀌었어도 호출 시각에 이 호출의 목적지(서비스·백엔드 파드)로 가는 SYN 이 보였다.
3. **테스트 실행 노드** — 항상 추천한다. 판정이 「출발지에서 SYN 이 나갔나」부터 보므로 이 지점이 없으면 구간을 못 가린다.

목적지가 K8S 서비스(ClusterIP·NodePort·LoadBalancer·서비스 DNS 이름)면 EndpointSlice 로 백엔드 파드를 풀어 파드도
추천한다. 노드에 부담을 주지 않게 TCP 는 SYN·RST 만, 이 호출의 포트·목적지로 좁혀 캡처한다.
"""
from __future__ import annotations

import ipaddress
import logging
import re
from dataclasses import dataclass, field, replace
from typing import Any, Callable

from app.services import tcpdump_multi as TM
from app.services.ssh_runner import SSHTarget, _exec_ssh

logger = logging.getLogger(__name__)

PROBE_CALLS = 3
PROBE_GAP_SEC = 0.5
_K8S_TIMEOUT = (5, 15)
_MAX_ENDPOINTS = 20

_CUSTOM_URL_RE = re.compile(r"(https?)://([A-Za-z0-9.-]+)(?::(\d{1,5}))?")
_CUSTOM_HOSTPORT_RE = re.compile(r"(?<![\w.-])([A-Za-z0-9][A-Za-z0-9.-]*):(\d{1,5})(?!\S*:\d)")
_CUSTOM_NC_RE = re.compile(r"\b(?:nc|ncat|telnet)\b[^|;&]*?\s([A-Za-z0-9][A-Za-z0-9.-]*)\s+(\d{1,5})(?=\s|$)")


@dataclass
class Node:
    name: str
    ip: str
    ready: bool = True


@dataclass
class Endpoint:
    namespace: str
    pod: str
    ip: str
    node: str
    port: int


@dataclass
class Target:
    """테스트 호출의 목적지 — 서비스면 백엔드 파드까지 푼 것."""
    host: str = ""
    port: int | None = None
    service: str = ""
    ips: set[str] = field(default_factory=set)
    endpoints: list[Endpoint] = field(default_factory=list)

    @property
    def ports(self) -> list[int]:
        return sorted({p for p in (self.port, *(e.port for e in self.endpoints)) if p})


def _is_ip(value: str) -> bool:
    try:
        ipaddress.ip_address(value)
    except ValueError:
        return False
    return True


def uses_sport(test: TM.TestSpec) -> bool:
    return test.method != "custom" or "{sport}" in test.target


def guess_target(test: TM.TestSpec) -> tuple[str, int | None]:
    """목적지 주소·포트. 직접 입력 명령은 URL → ``nc 주소 포트`` → ``주소:포트`` 순으로 찾고, 없으면 ("", None)."""
    if test.method != "custom":
        return TM.parse_target(test)
    m = _CUSTOM_URL_RE.search(test.target)
    if m:
        return m.group(2), int(m.group(3)) if m.group(3) else (443 if m.group(1) == "https" else 80)
    m = _CUSTOM_NC_RE.search(test.target) or _CUSTOM_HOSTPORT_RE.search(test.target)
    if m and 1 <= int(m.group(2)) <= 65535:
        return m.group(1), int(m.group(2))
    return "", None


# ── K8S 조회 ─────────────────────────────────────────────────────────────────

def load_nodes(api_client: Any) -> list[Node]:
    from kubernetes import client as k8s

    out = []
    for n in k8s.CoreV1Api(api_client).list_node(_request_timeout=_K8S_TIMEOUT).items:
        addrs = {a.type: a.address for a in (n.status.addresses or [])}
        ip = addrs.get("InternalIP") or addrs.get("ExternalIP")
        if ip:
            ready = any(c.type == "Ready" and c.status == "True" for c in (n.status.conditions or []))
            out.append(Node(name=n.metadata.name, ip=ip, ready=ready))
    return sorted(out, key=lambda n: n.name)


def _service_port(svc: Any, host: str, port: int | None, node_ips: set[str]) -> Any | None:
    """이 서비스가 ``host:port`` 를 받으면 그 ServicePort."""
    spec = svc.spec
    ports = spec.ports or []
    lb = [i.ip or i.hostname for i in ((svc.status.load_balancer.ingress if svc.status.load_balancer else None) or [])]
    vips = {*(spec.cluster_i_ps or []), spec.cluster_ip, *(spec.external_i_ps or []), spec.load_balancer_ip, *lb}
    name, ns = svc.metadata.name, svc.metadata.namespace
    if host in vips or host == f"{name}.{ns}" or host.startswith(f"{name}.{ns}.svc"):
        return next((p for p in ports if p.port == port), None)
    if host in node_ips:
        return next((p for p in ports if p.node_port and p.node_port == port), None)
    return None


def resolve_target(api_client: Any, host: str, port: int | None, nodes: list[Node]) -> Target:
    """목적지가 K8S 서비스면 백엔드 파드까지 푼다. 서비스가 아니면 주소·포트만 담는다."""
    from kubernetes import client as k8s

    target = Target(host=host, port=port, ips={host} if _is_ip(host) else set())
    if not host or port is None:
        return target
    node_ips = {n.ip for n in nodes} | {n.name for n in nodes}
    services = k8s.CoreV1Api(api_client).list_service_for_all_namespaces(_request_timeout=_K8S_TIMEOUT).items
    found = next(((s, sp) for s in services if (sp := _service_port(s, host, port, node_ips))), None)
    if found is None:
        return target
    svc, sport = found
    target.service = f"{svc.metadata.namespace}/{svc.metadata.name}"
    if svc.spec.cluster_ip and svc.spec.cluster_ip != "None":
        target.ips.add(svc.spec.cluster_ip)
    slices = k8s.DiscoveryV1Api(api_client).list_namespaced_endpoint_slice(
        svc.metadata.namespace, label_selector=f"kubernetes.io/service-name={svc.metadata.name}",
        _request_timeout=_K8S_TIMEOUT).items
    for sl in slices:
        eport = next((p.port for p in (sl.ports or []) if (p.name or "") == (sport.name or "")), None)
        if not eport:
            continue
        for ep in sl.endpoints or []:
            if ep.conditions and ep.conditions.ready is False:
                continue
            for ip in ep.addresses or []:
                target.ips.add(ip)
                target.endpoints.append(Endpoint(
                    namespace=svc.metadata.namespace, pod=ep.target_ref.name if ep.target_ref else ip,
                    ip=ip, node=ep.node_name or "", port=eport))
    return target


def pick_nodes(nodes: list[Node], sender_host: str, target: Target, limit: int) -> list[Node]:
    """탐색할 노드 — 상한에 걸리면 테스트 실행 노드·목적지 노드·백엔드 노드를 먼저 남긴다. NotReady 는 뺀다."""
    backends = {e.node for e in target.endpoints}

    def rank(n: Node) -> int:
        if sender_host in (n.ip, n.name):
            return 0
        if target.host in (n.ip, n.name):
            return 1
        return 2 if n.name in backends else 3

    alive = [n for n in nodes if n.ready or rank(n) == 0]
    return sorted(alive, key=lambda n: (rank(n), n.name))[:limit]


# ── 캡처·판정 ────────────────────────────────────────────────────────────────

def build_probe_filter(test: TM.TestSpec, opts: TM.Options, target: Target) -> str:
    ports: list[str] = []
    if uses_sport(test):
        ports.append(f"portrange {test.sport}-{test.sport + test.count - 1}")
    dst = [f"port {p}" for p in target.ports]
    if dst:
        clause = "(" + " or ".join(dst) + ")"
        if target.ips:
            clause = f"({clause} and (" + " or ".join(f"host {ip}" for ip in sorted(target.ips)) + "))"
        ports.append(clause)
    if not ports:
        raise TM.TcpdumpMultiError(
            "명령에서 목적지 포트를 찾지 못했습니다 — 출발 포트 자리에 {sport} 를 쓰거나 대상을 직접 고르세요.")
    flags = "tcp[tcpflags] & (tcp-syn|tcp-rst) != 0" if opts.proto == "tcp" else ""
    base = TM.build_filter(replace(opts), [])
    return " and ".join(p for p in (base, flags, "(" + " or ".join(ports) + ")") if p)


@dataclass
class Seen:
    """노드 하나에서 이 호출의 패킷으로 본 것."""
    packets: list[dict[str, Any]] = field(default_factory=list)
    by_sport: bool = False

    @property
    def devs(self) -> list[str]:
        return list(dict.fromkeys(p["dev"] for p in self.packets if p["dev"]))[:4]

    @property
    def ips(self) -> set[str]:
        return {ip for p in self.packets for ip in (p["src"], p["dst"])}

    @property
    def port(self) -> int | None:
        """받는 포트 — 처음 본 요청 패킷의 목적지 포트."""
        first = next((p for p in self.packets if "." not in p["flags"]), None)
        return first["dport"] if first else None


def match_seen(packets: list[dict[str, Any]], calls: list[dict[str, Any]], test: TM.TestSpec, target: Target) -> Seen:
    if uses_sport(test):
        sports = set(range(test.sport, test.sport + test.count))
        hit = [p for p in packets if p["sport"] in sports or p["dport"] in sports]
        if hit:
            return Seen(hit, by_sport=True)
    ports = set(target.ports)
    windows = [(c["ts"] - 0.5, c["ts"] + TM.CALL_WINDOW_SEC) for c in calls]
    hit = [p for p in packets if p["dport"] in ports and (not target.ips or p["dst"] in target.ips)
           and any(a <= p["ts"] <= b for a, b in windows)]
    return Seen(hit)


def _reason(seen: Seen, *extra: str) -> str:
    parts = [e for e in extra if e]
    if seen.packets:
        parts.append("출발 포트 일치" if seen.by_sport else "목적지·시각 일치")
        if seen.devs:
            parts.append(" → ".join(seen.devs))
    return " · ".join(parts)


def build_candidates(caps: list[TM.Capture], seen: dict[str, Seen], target: Target, sender_host: str,
                     nodes: list[Node]) -> list[dict[str, Any]]:
    """추천 먼저(테스트 실행 노드 → 패킷을 본 순서 → 파드), 나머지 K8S 노드는 이름순."""
    k8s_names = {n.name for n in nodes}
    node_ip = {n.name: n.ip for n in nodes}
    backends = {e.node for e in target.endpoints}
    hops: list[tuple[tuple, dict[str, Any]]] = []
    for c in caps:
        p, s = c.point, seen[c.point.name]
        is_sender = p.host == sender_host
        reason = _reason(s, "테스트 실행 노드" if is_sender else "", "백엔드 노드" if p.name in backends else "",
                         "목적지 노드" if target.host in (p.host, p.name) else "")
        if is_sender and not s.packets and not c.error:
            reason += " · 나가는 패킷이 안 보임"
        hops.append((
            (0 if is_sender else 1 if s.packets else 3, s.packets[0]["ts"] if s.packets else 0, p.name),
            {"role": "src" if is_sender else "hop", "name": p.name, "host": p.host, "ip": p.host,
             "port": None if is_sender else s.port, "iface": "any", "backend": p.name in backends and not is_sender,
             "recommended": bool(is_sender or s.packets) and not c.error, "reason": reason,
             "packets": len(s.packets), "error": c.error, "k8s": p.name in k8s_names}))
    all_ips = set().union(*(s.ips for s in seen.values())) if seen else set()
    pods = []
    for e in target.endpoints[:_MAX_ENDPOINTS]:
        host = node_ip.get(e.node)
        if not host or e.ip in node_ip.values():  # hostNetwork 파드는 노드 캡처가 곧 파드 캡처다
            continue
        hit = e.ip in all_ips
        pods.append(((2 if hit else 4, 0, e.pod), {
            "role": "pod", "name": e.pod, "host": host, "ip": e.ip, "port": e.port, "iface": "any", "backend": False,
            "pod_ip": e.ip, "pod_namespace": e.namespace, "pod_name": e.pod, "recommended": hit,
            "reason": "이 호출이 향한 백엔드 파드" if hit else "백엔드 파드 · 이번 호출은 가지 않음",
            "packets": 0, "error": None, "k8s": True}))
    return [row for _, row in sorted([*hops, *pods], key=lambda x: x[0])]


Step = Callable[[str, str, str], None]


def run_probe(nodes: list[Node], all_nodes: list[Node], target: Target, sender: Node, test: TM.TestSpec,
              opts: TM.Options, target_for: Callable[[str], SSHTarget], step: Step,
              connect_timeout: int = 6) -> dict[str, Any]:
    test = replace(test, count=min(test.count, PROBE_CALLS), gap=PROBE_GAP_SEC)
    opts = replace(opts, duration=TM.min_duration(test) + int(TM.READY_TIMEOUT_SEC) + 5, packets=2000, snaplen=96)
    bpf = build_probe_filter(test, opts, target)
    targets = nodes if any(n.ip == sender.ip for n in nodes) else [sender, *nodes]
    caps = [TM.Capture(point=TM.Point(role="hop", name=n.name, host=n.ip)) for n in targets]
    try:
        step("capture", f"노드 캡처 0/{len(caps):,}", "running")
        ready = TM.open_captures(caps, target_for, opts, bpf, connect_timeout)
        step("capture", f"노드 캡처 {len(ready):,}/{len(caps):,}", "done" if ready else "failed")
        if not ready:
            raise TM.TcpdumpMultiError(f"어느 노드에서도 tcpdump 를 시작하지 못했습니다 — {caps[0].point.name}: {caps[0].error}")
        step("call", f"테스트 호출 {test.count:,}회", "running")
        res = _exec_ssh(target_for(sender.ip), TM.build_test_command(test), connect_timeout,
                        TM.min_duration(test) + 10, max_stdout_chars=20000)
        calls = TM.parse_test_output(test.method, res.stdout)
        if not calls:
            step("call", "테스트 호출 실패", "failed")
            raise TM.TcpdumpMultiError(
                f"테스트 호출 출력이 없습니다 — {res.error or res.stderr.strip()[:200] or res.status}")
        ok = sum(1 for c in calls if c["outcome"] == "ok")
        step("call", f"테스트 호출 {ok:,}/{len(calls):,} 연결", "done")
        step("analyze", "추천", "running")
    finally:
        TM.close_captures(caps)
    seen = {}
    for c in caps:
        packets = TM.parse_packets("\n".join(c.lines))
        seen[c.point.name] = match_seen(packets, calls, test, target)
    rows = build_candidates(caps, seen, target, sender.ip, all_nodes)
    step("analyze", f"추천 {sum(1 for r in rows if r['recommended']):,}", "done")
    return {
        "filter": bpf, "service": target.service, "candidates": rows, "calls_used": test.count,
        "probed": len(nodes), "total": len(all_nodes),
        "calls": [{"outcome": c["outcome"], "message": c["message"]} for c in calls],
    }
