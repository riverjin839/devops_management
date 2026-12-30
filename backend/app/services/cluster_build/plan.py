"""구축 계획 — 역할·파드 대역·API 주소 추천과 인벤토리 검사(D-352). 같은 입력에 같은 결과가 나오는 규칙만 쓴다."""
from __future__ import annotations

import ipaddress
import json
import math
import re
from typing import Any, Iterable, Optional

from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.services import command_trace
from app.services.cluster_access import stored_nodes
from app.services.cluster_build import inventory as INV
from app.services.cluster_build import versions as V

# Kubespray 가 정한 기본값 — Git 에 적지 않으면 이 값으로 설치된다
DEFAULT_NETS = {"kube_pods_subnet": "10.233.64.0/18", "kube_service_addresses": "10.233.0.0/18"}
API_PORT = 6443
_MIB = {"Ki": 1 / 1024, "Mi": 1, "Gi": 1024, "Ti": 1024 * 1024}
Row = tuple[str, str]


# ── 규모 ─────────────────────────────────────────────────────────────────────

def forks(nodes: int, memory_limit: str) -> int:
    """Ansible 이 한꺼번에 작업할 서버 수. 서버 1대마다 프로세스가 하나라 설치 Job 의 메모리 한도를 넘지 않게 줄인다."""
    want = 50 if nodes >= 200 else 20 if nodes >= 50 else 5
    m = re.fullmatch(r"(\d+(?:\.\d+)?)([KMGT]i)", memory_limit)
    return max(5, min(want, int((float(m[1]) * _MIB[m[2]] - 1024) // 150))) if m else want


def nets(text: Any) -> list[Any]:
    return [ipaddress.ip_network(p.strip(), strict=False) for p in str(text or "").split(",") if p.strip() and "{{" not in p]


def room(var: dict[str, Any], pods: Any) -> int:
    """이 파드 대역으로 둘 수 있는 노드 수. calico 는 노드마다 대역을 떼지 않아 파드 수로 센다."""
    if str(var.get("kube_network_plugin") or "calico") == "calico":
        return pods.num_addresses // int(var.get("kubelet_max_pods") or 110)
    return 2 ** max(0, int(var.get("kube_network_node_prefix") or 24) - pods.prefixlen)


def _pods(var: dict[str, Any]) -> Optional[Any]:
    return next((n for n in nets(var.get("kube_pods_subnet") or DEFAULT_NETS["kube_pods_subnet"]) if n.version == 4), None)


def cluster_nets(db: Session, skip: Any = None) -> list[Any]:
    """등록된 다른 클러스터의 파드·서비스·노드 대역."""
    out = []
    for c in db.query(Cluster).filter(Cluster.id != skip) if skip else db.query(Cluster):
        for text in (c.pod_cidr, c.svc_cidr, c.cidr):
            try:
                out += nets(text)
            except ValueError:
                continue
    return out


def pick_pods(var: dict[str, Any], count: int, pool: str, avoid: Iterable[Any]) -> Optional[Any]:
    """``count`` 대를 담는 가장 작은 대역. 후보에서 겹치지 않는 첫 번째."""
    avoid = [a for a in avoid if a.version == 4]
    for prefix in range(18, 9, -1):
        for big in nets(pool):
            if big.prefixlen > prefix or room(var, next(big.subnets(new_prefix=prefix))) < count:
                continue
            for n in big.subnets(new_prefix=prefix):
                if not any(n.overlaps(a) for a in avoid):
                    return n
    return None


# ── 역할 ─────────────────────────────────────────────────────────────────────

def pick_control_planes(hosts: list[dict[str, Any]], min_cpu: int, min_memory_gb: int) -> list[str]:
    """컨트롤 플레인으로 쓸 서버 — 최소 사양을 넘는 것 중 사양이 작은 것부터, 랙이 겹치지 않게. 큰 서버는 워커로 남긴다."""
    want = 3 if len(hosts) >= 3 else 1
    small = lambda h: (h.get("cpu") is not None and h["cpu"] < min_cpu) or (h.get("memory_gb") is not None and h["memory_gb"] < min_memory_gb)  # noqa: E731
    order = sorted(hosts, key=lambda h: (small(h), h.get("cpu") or 0, h.get("memory_gb") or 0, h["name"]))
    got: list[dict[str, Any]] = []
    for apart in (True, False):
        for h in order:
            if len(got) < want and h not in got and not (apart and h.get("rack") and h["rack"] in {g.get("rack") for g in got}):
                got.append(h)
    return [h["name"] for h in got]


# ── API 주소 ─────────────────────────────────────────────────────────────────

def _network(ip: Any, known: list[Any]) -> Any:
    """이 IP 의 네트워크 — DC 인벤토리의 가장 좁은 대역, 없으면 /24."""
    hit = [n for n in known if n.version == ip.version and ip in n]
    return max(hit, key=lambda n: n.prefixlen) if hit else ipaddress.ip_network(f"{ip}/{24 if ip.version == 4 else 64}", strict=False)


def used_ips(db: Session) -> set[str]:
    from app.models.dc_inventory import DcIpAddress, DcPrefix
    from app.models.node_server_spec import NodeServerSpec

    out = {str(ipaddress.ip_interface(str(a)).ip) for (a,) in db.query(DcIpAddress.address)}
    out |= {str(ipaddress.ip_interface(str(g)).ip) for (g,) in db.query(DcPrefix.gateway).filter(DcPrefix.gateway.isnot(None))}
    for row in db.query(NodeServerSpec.internal_ip, NodeServerSpec.external_ip, NodeServerSpec.bmc_ip, NodeServerSpec.bond0_ip, NodeServerSpec.bond1_ip):
        out |= {x for x in row if x}
    for ips, endpoint in db.query(Cluster.node_ips, Cluster.api_endpoint):
        out |= set(node_addresses(ips)) | {re.sub(r"^https?://|:\d+/?$", "", endpoint or "")}
    return out


def node_addresses(raw: Optional[str]) -> list[str]:
    return [ip for _, addrs in stored_nodes(raw) for ip in addrs]


def claim(cluster: Cluster, conf: INV.Config) -> None:
    """설치 전에도 다른 구축이 같은 서버를 고르지 못하게 적어 둔다. 설치가 끝나면 K8S 에서 읽은 값으로 바뀐다."""
    cluster.node_ips = json.dumps(sorted({n["internal_ip"] for n in conf.nodes().values()}))


def answers(ip: str) -> Optional[str]:
    """이 IP 의 응답 — ``open`` 은 쓰는 장비가 있다. ``refused`` 는 장비일 수도, 앞단 방화벽일 수도 있다."""
    import socket
    from concurrent.futures import ThreadPoolExecutor

    ports = (22, 443, API_PORT)
    command_trace.record("tcp", ip, f"connect {ip}:{','.join(map(str, ports))}  # 안 쓰는 IP 인지 확인")

    def one(port: int) -> Optional[str]:
        try:
            with socket.create_connection((ip, port), timeout=0.7):
                return "open"
        except ConnectionRefusedError:
            return "refused"
        except OSError:
            return None
    with ThreadPoolExecutor(len(ports)) as pool:
        got = set(pool.map(one, ports))
    return next((x for x in ("open", "refused") if x in got), None)


def api_options(db: Session, cps: list[dict[str, str]], taken: Iterable[str], vip: Optional[str]) -> dict[str, Any]:
    """컨트롤 플레인으로 정한 서버에서 고를 수 있는 API 주소. ``taken`` 은 설치할 다른 서버의 IP."""
    from app.models.dc_inventory import DcPrefix

    ips = [ipaddress.ip_address(h["address"]) for h in cps]
    known = [ipaddress.ip_network(str(c)) for (c,) in db.query(DcPrefix.cidr)]
    where = {_network(ip, known) for ip in ips}
    used = used_ips(db) | set(taken) | {str(ip) for ip in ips}
    off = "컨트롤 플레인이 1대라 필요 없음" if len(cps) < 2 else "컨트롤 플레인의 네트워크가 서로 다름" if len(where) > 1 else None
    problem, free = None, None
    if not off:
        if vip:
            free, addr = vip, ipaddress.ip_address(vip)
            net = next(iter(where))
            problem = f"{vip} 는 컨트롤 플레인의 네트워크 {net} 밖입니다" if addr not in net else f"{vip} 는 다른 서버가 쓰는 IP 입니다" if vip in used else \
                f"{vip} 를 쓰는 장비가 있습니다" if answers(vip) == "open" else None
        else:
            free = _free(next(iter(where)), used)
            problem = None if free else "안 쓰는 IP 를 찾지 못했습니다 — 직접 넣으세요"
    options = [
        {"mode": "vip", "address": free, "off": off, "need": "같은 네트워크의 안 쓰는 IP 1개"},
        {"mode": "lb", "address": None, "off": None, "need": "미리 만든 로드밸런서"},
        {"mode": "cp", "address": cps[0]["address"], "off": None, "need": "이 서버가 꺼지면 접속할 수 없음" if len(cps) > 1 else "없음"}]
    return {"recommended": "cp" if len(cps) < 2 else "lb" if off else "vip", "options": options, "problem": problem}


def _free(net: Any, used: set[str]) -> Optional[str]:
    if net.version == 6 or net.prefixlen > 29:
        return None
    # 끝의 몇 개는 게이트웨이나 스위치가 쓰는 일이 많다
    last = int(net.broadcast_address) - 5
    tried = 0
    for n in range(last, max(int(net.network_address), last - 200), -1):
        ip = str(ipaddress.ip_address(n))
        if ip in used:
            continue
        if not answers(ip):
            return ip
        tried += 1
        if tried >= 5:
            return None
    return None


# ── 구성 만들기 ───────────────────────────────────────────────────────────────

INVENTORY = """# 컨트롤 플레인과 etcd 는 홀수로 둔다. ip 는 노드 IP 가 접속 주소와 다를 때만 적는다.
[kube_control_plane]
{cp}

[etcd:children]
kube_control_plane

[kube_node]
{workers}

[k8s_cluster:children]
kube_control_plane
kube_node
"""


def draft(kubespray: str, k8s: str, cni: str, cps: list[dict[str, str]], workers: list[dict[str, str]], api: Optional[dict[str, str]],
          extra: Optional[list[str]] = None) -> dict[str, str]:
    """``extra`` 는 저장소 주소(D-378)·고정한 컴포넌트 버전(D-379) 줄."""
    line = lambda h: f"{h['name']} ansible_host={h['address']}"  # noqa: E731
    # Kubespray v2.27 까지는 앞에 v 를 붙인다
    ver = ("v" if (V.parse(kubespray) or (9, 9, 9)) < (2, 28, 0) else "") + V.clean(k8s)
    rows = [f'kube_version: "{ver}"', f"kube_network_plugin: {cni}", *(f"{k}: {v}" for k, v in DEFAULT_NETS.items())]
    if api and api["mode"] != "cp":
        host, _, port = api["address"].partition(":")
        rows.append(f"loadbalancer_apiserver: {{address: {host}, port: {port or API_PORT}}}")
        if api["mode"] == "vip":
            rows += ["kube_vip_enabled: true", "kube_vip_controlplane_enabled: true", "kube_vip_arp_enabled: true", f"kube_vip_address: {host}", "kube_proxy_strict_arp: true"]
    rows += extra or []
    return {"inventory": INVENTORY.format(cp="\n".join(map(line, cps)), workers="\n".join(map(line, workers or cps))), "extra_vars": "\n".join(rows) + "\n"}


# ── 검사 ─────────────────────────────────────────────────────────────────────

def host_problems(db: Session, conf: INV.Config, cluster_id: Any = None) -> list[Row]:
    nodes, bad = conf.nodes(), []
    cp, etcd = conf.role(INV.CP), conf.role(INV.ETCD)
    if not cp:
        bad.append(("kube_control_plane", "호스트 없음"))
    if len(etcd) % 2 == 0:
        bad.append(("etcd", f"{len(etcd)}대 — 홀수여야 함"))
    bad += [(h, "주소를 다르게 두 번 적음") for h in conf.inventory.duplicates]
    seen: dict[str, str] = {}
    for h, n in nodes.items():
        if h != h.lower() or "_" in h:
            bad.append((h, "노드 이름에 쓸 수 없는 글자"))
        for ip in {n["internal_ip"], n["node_ip"]}:
            if seen.setdefault(ip, h) != h:
                bad.append((h, f"{seen[ip]} 과 같은 주소 {ip}"))
    for other in db.query(Cluster).filter(Cluster.id != cluster_id) if cluster_id else db.query(Cluster):
        bad += [(seen[ip], f"{ip} 은 {other.name} 의 노드") for ip in sorted(set(seen) & set(node_addresses(other.node_ips)))]
    return bad


def net_problems(conf: INV.Config) -> list[Row]:
    bad = []
    pods, svcs = (nets(conf.vars.get(k) or d) for k, d in DEFAULT_NETS.items())
    bad += [(f"파드 {p}", f"서비스 {s} 와 겹침") for p in pods for s in svcs if p.version == s.version and p.overlaps(s)]
    nodes = conf.nodes()
    for h, n in nodes.items():
        for ip in {n["internal_ip"], n["node_ip"]}:
            try:
                addr = ipaddress.ip_address(ip)
            except ValueError:
                continue
            bad += [(h, f"{ip} 이 {label} 대역 {net} 안에 있음") for label, group in (("파드", pods), ("서비스", svcs)) for net in group if addr in net]
    # calico 는 파드 수로 센 어림값이라 막지 않고 추천만 한다
    if (net := _pods(conf.vars)) and str(conf.vars.get("kube_network_plugin") or "calico") != "calico" and (fit := room(conf.vars, net)) < len(nodes):
        bad.append((f"파드 {net}", f"노드 {fit:,}대까지 — 지금 {len(nodes):,}대"))
    return bad


def recommend(db: Session, cfg: dict[str, Any], conf: INV.Config, cluster_id: Any = None) -> list[dict[str, Any]]:
    """고쳐 두면 좋은 변수 — [{key, title, now, to, why, value}]."""
    nodes, out = conf.nodes(), []
    net = _pods(conf.vars)
    need = math.ceil(len(nodes) * (100 + cfg["pod_spare_pct"]) / 100)
    if net and room(conf.vars, net) < need:
        avoid = [*nets(conf.vars.get("kube_service_addresses") or DEFAULT_NETS["kube_service_addresses"]), *cluster_nets(db, cluster_id)]
        for n in nodes.values():
            try:
                avoid.append(ipaddress.ip_network(f"{n['internal_ip']}/24", strict=False))
            except ValueError:
                continue
        if to := pick_pods(conf.vars, need, cfg["pods_pool"], set(avoid)):
            out.append({"key": "kube_pods_subnet", "title": "파드 대역", "now": f"{net} · 노드 {room(conf.vars, net):,}대까지", "to": f"{to} · 노드 {room(conf.vars, to):,}대까지",
                        "why": f"지금보다 {cfg['pod_spare_pct']}% 여유를 두고, 등록된 다른 클러스터와 겹치지 않게 고릅니다", "value": str(to)})
    if len(nodes) >= 100 and int(conf.vars.get("retry_stagger") or 5) < 60:
        out.append({"key": "retry_stagger", "title": "retry_stagger", "now": str(conf.vars.get("retry_stagger") or 5), "to": "60",
                    "why": "내려받기를 다시 시도할 때 한꺼번에 몰리지 않게 합니다", "value": "60"})
    return out


def _line(text: str, word: str) -> Optional[int]:
    return next((i for i, ln in enumerate(text.splitlines(), 1) if re.match(rf"\s*\[?{re.escape(word)}(?![\w.-])", ln)), None)


def check(db: Session, cfg: dict[str, Any], texts: dict[str, str], inv_path: str, vars_path: Optional[str], *, kubespray: str, cluster_id: Any = None,
          before: Optional[INV.Config] = None) -> dict[str, Any]:
    """화면에서 고친 구성의 검사 결과. ``before`` 는 이미 설치한 클러스터의 지금 구성."""
    inventory, extra_vars = texts[inv_path], texts.get(vars_path or "", "")
    out: dict[str, Any] = {"issues": [], "nodes": [], "recommend": [], "room": None}

    def issue(file: str, text: str, line: Optional[int]) -> None:
        out["issues"].append({"file": file, "line": line, "text": text})
    try:
        conf = INV.build_config("draft", texts, list(texts), inv_path, vars_path)
        for text in (conf.vars.get("kube_pods_subnet"), conf.vars.get("kube_service_addresses")):
            nets(text)
    except (INV.ConfigError, ValueError) as e:
        m = re.search(r"(\d+)행", str(e))
        issue("inventory" if isinstance(e, INV.ConfigError) and str(e).startswith(inv_path) else "extra_vars", re.sub(r"^\S+( \d+행)?: ", "", str(e)), int(m[1]) if m else None)
        return out
    for name, text in host_problems(db, conf, cluster_id):
        issue("inventory", f"{name} — {text}", _line(inventory, name))
    if not conf.role(INV.NODE):
        issue("inventory", "kube_node — 호스트 없음", _line(inventory, "kube_node"))
    for name, text in net_problems(conf):
        issue("extra_vars", f"{name} — {text}", _line(extra_vars, "kube_pods_subnet"))
    for file, name in conf.secrets:
        issue("inventory" if file == inv_path else "extra_vars", f"{name} — 평문 비밀값. ansible-vault 로 암호화해 GitLab 에 올리세요", _line(texts[file], name.split(".")[0]))
    if (row := V.row_of(cfg["versions"], kubespray)) and not V.supports(row, conf.vars.get("kube_version")):
        issue("extra_vars", f"kube_version — {kubespray} 은 K8S {row['k8s_min']}~{row['k8s_max']} 만 설치함", _line(extra_vars, "kube_version"))
    if before:
        for g, label in ((INV.CP, "컨트롤 플레인"), (INV.ETCD, "etcd")):
            if set(conf.role(g)) != set(before.role(g)):
                issue("inventory", f"{g} — 설치한 뒤에는 바꿀 수 없음({label})", _line(inventory, g))
        if gone := [h for h in before.nodes() if h not in conf.nodes()]:
            issue("inventory", f"{', '.join(gone[:3])}{f' 외 {len(gone) - 3:,}대' if len(gone) > 3 else ''} — 빼는 것은 「노드 삭제」 작업에서", None)
    net = _pods(conf.vars)
    lines = {ln.split()[0]: i for i, ln in reversed(list(enumerate(inventory.splitlines(), 1))) if ln.strip()}
    out |= {"nodes": [{"name": h, "address": n["internal_ip"], "roles": n["roles"], "line": lines.get(h)} for h, n in conf.nodes().items()],
            "recommend": [] if before else recommend(db, cfg, conf, cluster_id), "room": room(conf.vars, net) if net else None}
    return out
