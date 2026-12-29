"""K8S 구축 판정기 — Python EXECUTOR 의 내장 판정기(``build.*``). 전부 조회만 한다.

구성(Git)을 읽는 판정기는 구축에 등록하지 않은 클러스터에서 「해당 없음」이다. 구축 화면이 시작한 실행은
``ctx.options`` 로 작업 종류·커밋·대상 노드를 받고, 인스펙터에서 바로 돌리면 브랜치 끝을 본다.
"""
from __future__ import annotations

import ipaddress
import json

from typing import Any, Callable, Optional

import yaml

from app.models.cluster import Cluster
from app.models.cluster_build import ClusterBuild, ClusterBuildRun
from app.services.cluster_build import BuildError, source
from app.services.cluster_build import inventory as INV
from app.services.cluster_build import versions as V
from app.services.cluster_build.settings import get_settings
from app.services.gitlab_sync.client import GitlabError
from app.services.inspector import evaluate as EV
from app.services.inspector.executors import K8sGetError, k8s_fetch

Result = dict[str, Any]
Bad = list[dict[str, str]]


def _r(status: str, evidence: str, nodes: Optional[Bad] = None) -> Result:
    return {"status": status, "evidence": evidence[:1000], "nodes": (nodes or [])[:200]}


def _row(name: str, value: Any) -> dict[str, str]:
    return {"name": str(name), "value": str(value)[:200]}


class Skip(Exception):
    pass


class Build:
    """한 실행에서 나눠 쓰는 구성·작업·K8S 응답."""

    def __init__(self, ctx: Any) -> None:
        self.ctx = ctx
        self.db = ctx.db
        self.row = ctx.db.get(ClusterBuild, ctx.cluster.id)
        opts = ctx.options
        self.run = ctx.db.get(ClusterBuildRun, opts["build_run"]) if opts.get("build_run") else None
        self.kind = self.run.kind if self.run else ""
        self.nodes: list[str] = list((self.run.params.get("nodes") if self.run else None) or [])
        self.again: list[str] = list((self.run.params.get("again") if self.run else None) or [])   # 이 작업의 앞 시도가 손댄 서버
        self.cfg = get_settings(ctx.db)
        self._conf: dict[Optional[str], INV.Config] = {}
        self._api: Any = None
        self._got: dict[str, Any] = {}

    def conf(self, sha: Optional[str] = None) -> INV.Config:
        if self.row is None:
            raise Skip("K8S 구축에 등록하지 않은 클러스터")
        sha = sha or (self.run.saved_sha or self.run.commit_sha if self.run else None)
        if sha not in self._conf:
            with source.connect(source.for_build(self.cfg, self.row)) as gl:
                self._conf[sha] = source.load(gl, self.row, sha)[0]
        return self._conf[sha]

    def get(self, path: str) -> Any:
        if self._api is None:
            from app.routers import k8s_resources as KR

            self._api = KR._api_client(self.ctx.cluster)
        if path not in self._got:
            self._got[path] = k8s_fetch(self._api, self.ctx.cluster.name, path, 20)
        return self._got[path]

    def items(self, path: str) -> list[dict[str, Any]]:
        return self.get(path).get("items") or []

    def optional(self, path: str) -> Any:
        try:
            return self.get(path)
        except K8sGetError as e:
            if e.status == 404:
                return None
            raise


def _build(ctx: Any) -> Build:
    if "build" not in ctx.cache:
        ctx.cache["build"] = Build(ctx)
    return ctx.cache["build"]


def inventory_nodes(ctx: Any) -> tuple[dict[str, dict], Optional[str]]:
    """구축 실행의 대상 노드 — 아직 K8S 노드가 아닌 서버라 인벤토리에서 읽는다. {노드: {internal_ip, roles, port}}."""
    try:
        nodes = Build(ctx).conf().nodes()
    except (BuildError, GitlabError) as e:
        return {}, e.message
    except Skip as e:
        return {}, str(e)
    only = ctx.options.get("nodes")
    return {h: n for h, n in nodes.items() if not only or h in only}, None


# ── 구성 검사(Git 만) ─────────────────────────────────────────────────────────

def p_approved(b: Build, params: dict[str, Any]) -> Result:
    need = b.cfg["approvals"]
    sha = b.conf().sha
    if b.kind == "remove_node":
        mr = b.run.mr or {}
    else:
        with source.connect(source.for_build(b.cfg, b.row)) as gl:
            mr = source.merged_mr(gl, b.row.branch, sha) or {}
    if not mr:
        return _r("pass" if need == 0 else "fail", f"{sha[:8]} 은 MR 로 들어온 커밋이 아님")
    ok = [a for a in mr["approvers"] if not b.run or a != b.run.requested_by]
    text = f"!{mr['iid']} 승인 {len(ok)}/{need}" + (f" — {', '.join(ok)}" if ok else "")
    return _r("pass" if len(ok) >= need else "fail", text)


def p_hosts(b: Build, params: dict[str, Any]) -> Result:
    c = b.conf()
    nodes, bad = c.nodes(), []
    cp, etcd = c.role(INV.CP), c.role(INV.ETCD)
    if not cp:
        bad.append(_row("kube_control_plane", "호스트 없음"))
    if len(etcd) % 2 == 0:
        bad.append(_row("etcd", f"{len(etcd)}대 — 홀수여야 함"))
    for h in c.inventory.duplicates:
        bad.append(_row(h, "주소를 다르게 두 번 적음"))
    seen: dict[str, str] = {}
    for h, n in nodes.items():
        if h != h.lower() or "_" in h:
            bad.append(_row(h, "노드 이름에 쓸 수 없는 글자"))
        for ip in {n["internal_ip"], n["node_ip"]}:
            if seen.setdefault(ip, h) != h:
                bad.append(_row(h, f"{seen[ip]} 과 같은 주소 {ip}"))
    ips = {ip for n in nodes.values() for ip in (n["internal_ip"], n["node_ip"])}
    for other in b.db.query(Cluster).filter(Cluster.id != b.ctx.cluster.id):
        try:
            theirs = set(json.loads(other.node_ips or "[]"))
        except ValueError:
            theirs = set()
        for ip in sorted(ips & {str(x) for x in theirs}):
            bad.append(_row(seen.get(ip, ip), f"{ip} 은 {other.name} 의 노드"))
    if bad:
        return _r("fail", f"문제 {len(bad)}개", bad)
    return _r("pass", f"{len(nodes)}대 — 컨트롤 플레인 {len(cp)} · etcd {len(etcd)} · 워커 {len(c.role(INV.NODE))}")


def _nets(text: Any) -> list[Any]:
    return [ipaddress.ip_network(p.strip(), strict=False) for p in str(text or "").split(",") if p.strip() and "{{" not in p]


# Kubespray 가 정한 기본 대역 — Git 에 적지 않으면 이 값으로 설치된다
DEFAULT_NETS = {"kube_pods_subnet": "10.233.64.0/18", "kube_service_addresses": "10.233.0.0/18"}


def p_networks(b: Build, params: dict[str, Any]) -> Result:
    c, bad = b.conf(), []
    nets = {k: _nets(c.vars.get(k) or d) for k, d in DEFAULT_NETS.items()}
    pods, svcs = nets["kube_pods_subnet"], nets["kube_service_addresses"]
    for p in pods:
        for s in svcs:
            if p.version == s.version and p.overlaps(s):
                bad.append(_row(f"파드 {p}", f"서비스 {s} 와 겹침"))
    for h, n in c.nodes().items():
        for ip in {n["internal_ip"], n["node_ip"]}:
            try:
                addr = ipaddress.ip_address(ip)
            except ValueError:
                continue
            for label, group in (("파드", pods), ("서비스", svcs)):
                bad += [_row(h, f"{ip} 이 {label} 대역 {net} 안에 있음") for net in group if addr in net]
    if bad:
        return _r("fail", f"겹침 {len(bad)}개", bad)
    return _r("pass", f"파드 {', '.join(map(str, pods))} · 서비스 {', '.join(map(str, svcs))}")


def p_version(b: Build, params: dict[str, Any]) -> Result:
    c = b.conf()
    k8s = V.clean(c.vars.get("kube_version"))
    ks = (b.run.params or {}).get("kubespray_version") if b.run else None
    ks = ks or b.row.kubespray_version
    if not k8s:
        return _r("fail", "kube_version 을 적지 않아 Kubespray 버전에 따라 K8S 버전이 바뀜")
    row = V.row_of(b.cfg["versions"], ks)
    if row is None:
        return _r("fail", f"{ks} 의 K8S 범위를 모름 — 구축 설정의 버전 표에 추가")
    if not V.supports(row, k8s):
        return _r("fail", f"{ks} 은 K8S {row['k8s_min']}~{row['k8s_max']} 만 설치함 — Git 은 {k8s}")
    if b.run and b.kind != "install":
        now = V.clean(b.run.params.get("from_k8s"))
        if b.kind == "upgrade":
            want = V.clean(b.run.params.get("k8s_version"))
            if k8s != want:
                return _r("fail", f"Git 의 kube_version {k8s}, 이번 작업은 {want}")
            why = V.check_step(b.cfg["versions"], b.run.params["from_kubespray"], now, ks, k8s)
            if why:
                return _r("fail", why)
            return _r("pass", f"{b.run.params['from_kubespray']} · {now} → {ks} · {k8s}")
        if now and now != k8s:
            return _r("fail", f"Git {k8s}, 실제 {now} — 버전은 업그레이드로 바꿈")
    return _r("pass", f"{ks} · K8S {k8s}")


def p_secrets(b: Build, params: dict[str, Any]) -> Result:
    c = b.conf()
    allow = {x.strip() for x in str(params.get("allow") or "").split(",") if x.strip()}
    bad = [_row(name, f) for f, name in c.secrets if name.split(".")[-1] not in allow]
    bad += [_row(p, "설치할 때 생긴 파일 — Git 에서 지우고 값을 교체") for p in c.leaked]
    return _r("fail", f"평문 비밀값·생성 파일 {len(bad)}개", bad) if bad else _r("pass", "평문 비밀값 없음")


def p_target(b: Build, params: dict[str, Any]) -> Result:
    """노드 추가·삭제 — 고른 노드가 Git·MR·실제 클러스터와 맞는지."""
    if b.kind not in ("add_node", "remove_node"):
        raise Skip("노드 추가·삭제 작업이 아님")
    c, bad = b.conf(), []
    nodes, workers = c.nodes(), set(c.role(INV.NODE))
    real = {n["metadata"]["name"] for n in b.items("/api/v1/nodes")}
    for h in b.nodes:
        if h not in nodes:
            bad.append(_row(h, "인벤토리에 없음"))
        elif h not in workers or set(nodes[h]["roles"]) != {INV.NODE}:
            bad.append(_row(h, "워커가 아님 — 컨트롤 플레인·etcd 는 PEP 에서 하지 않음"))
        elif b.kind == "add_node" and h in real and h not in b.again:
            bad.append(_row(h, "이미 클러스터에 있음"))
        elif b.kind == "remove_node" and h not in real and h not in b.again:
            bad.append(_row(h, "클러스터에 없음"))
    if b.kind == "remove_node" and not bad:
        after = b.conf(b.run.mr["sha"]).nodes()
        gone = set(nodes) - set(after)
        if gone != set(b.nodes) or set(after) - set(nodes):
            bad.append(_row(", ".join(b.nodes), f"MR !{b.run.mr['iid']} 에서 지운 노드: {', '.join(sorted(gone)) or '없음'}"))
    return _r("fail", bad[0]["value"], bad) if bad else _r("pass", ", ".join(b.nodes))


# ── 실제 클러스터 ─────────────────────────────────────────────────────────────

def _is_cp(node: dict[str, Any]) -> bool:
    labels = node["metadata"].get("labels") or {}
    return "node-role.kubernetes.io/control-plane" in labels or "node-role.kubernetes.io/master" in labels


def _ready(node: dict[str, Any]) -> bool:
    return any(c["type"] == "Ready" and c["status"] == "True" for c in node["status"].get("conditions") or [])


CNI_DAEMONSETS = {"calico-node": "calico", "cilium": "cilium", "kube-flannel": "flannel", "kube-ovn-cni": "kube-ovn", "kube-router": "kube-router"}


def _cni(b: Build) -> str:
    found = {v for ds in b.items("/apis/apps/v1/namespaces/kube-system/daemonsets") for k, v in CNI_DAEMONSETS.items() if ds["metadata"]["name"].startswith(k)}
    return ", ".join(sorted(found)) or "없음"


def _kubeadm(b: Build) -> dict[str, Any]:
    cm = b.get("/api/v1/namespaces/kube-system/configmaps/kubeadm-config")
    return yaml.safe_load(cm["data"]["ClusterConfiguration"]) or {}


def _proxy_mode(b: Build) -> str:
    cm = b.optional("/api/v1/namespaces/kube-system/configmaps/kube-proxy")
    return (yaml.safe_load(cm["data"]["config.conf"]) or {}).get("mode") or "iptables" if cm else "없음"


def _etcd(b: Build) -> set[str]:
    pods = b.items("/api/v1/namespaces/kube-system/pods?labelSelector=component%3Dkube-apiserver")
    out: set[str] = set()
    for p in pods:
        for c in p["spec"]["containers"]:
            for a in [*(c.get("command") or []), *(c.get("args") or [])]:
                if a.startswith("--etcd-servers="):
                    out |= {u.split("//")[-1].rsplit(":", 1)[0].strip("[]") for u in a.split("=", 1)[1].split(",")}
    return out


# Git 변수 → (Kubespray 기본값, 실제 값 읽기). 기본값이 None 이면 Git 에 없을 때 비교하지 않는다
VARS: dict[str, tuple[Optional[str], Callable[[Build], str]]] = {
    "kube_version": (None, lambda b: V.clean(b.get("/version")["gitVersion"])),
    "kube_pods_subnet": (DEFAULT_NETS["kube_pods_subnet"], lambda b: str((_kubeadm(b).get("networking") or {}).get("podSubnet") or "없음")),
    "kube_service_addresses": (DEFAULT_NETS["kube_service_addresses"], lambda b: str((_kubeadm(b).get("networking") or {}).get("serviceSubnet") or "없음")),
    "kube_network_plugin": ("calico", _cni),
    "container_manager": ("containerd", lambda b: ", ".join(sorted({n["status"]["nodeInfo"]["containerRuntimeVersion"].split(":")[0] for n in b.items("/api/v1/nodes")}))),
    "kube_proxy_mode": ("ipvs", _proxy_mode),
}
# 이름이 다른 같은 값
SAME = {"cri-o": "crio"}


def compare(b: Build, variables: str = "", extra: str = "") -> list[dict[str, Any]]:
    """구성 대조 표 — [{name, kind: host|var, git, real, same}]. ``extra`` 는 한 줄에 ``변수 | K8S 경로 | JSON 경로``."""
    c = b.conf()
    git_nodes, out = c.nodes(), []
    real = {n["metadata"]["name"]: n for n in b.items("/api/v1/nodes")}
    want_cp = set(c.role(INV.CP))
    # etcd 만 맡은 서버는 K8S 노드가 아니다
    k8s_nodes = {h for h, n in git_nodes.items() if n["roles"] != [INV.ETCD]}
    label = {True: "컨트롤 플레인", False: "워커"}
    for h in sorted(k8s_nodes | set(real)):
        g = label[h in want_cp] if h in k8s_nodes else "없음"
        r = label[_is_cp(real[h])] if h in real else "없음"
        out.append({"name": h, "kind": "host", "git": g, "real": r, "same": g == r})
    members = _etcd(b)
    if members:
        want = {git_nodes[h]["node_ip"] for h in c.role(INV.ETCD)}
        by_ip = {git_nodes[h]["node_ip"]: h for h in c.role(INV.ETCD)}
        name = lambda ips: ", ".join(sorted(by_ip.get(i, i) for i in ips)) or "없음"  # noqa: E731
        # 127.0.0.1 로 붙는 구성은 멤버를 알 수 없다
        if not any(ipaddress.ip_address(i).is_loopback for i in members if i.replace(".", "").isdigit()):
            out.append({"name": "etcd", "kind": "var", "git": name(want), "real": name(members), "same": want == members})
    picked = [v.strip() for v in str(variables or ",".join(VARS)).split(",") if v.strip()]
    for v in picked:
        if v not in VARS:
            out.append({"name": v, "kind": "var", "git": str(c.vars.get(v, "없음")), "real": "읽는 법 모름 — 추가 비교에 경로를 적으세요", "same": False})
            continue
        default, read = VARS[v]
        git = c.vars.get(v, default)
        if git is None or "{{" in str(git):
            continue
        git = V.clean(git) if v == "kube_version" else str(git)
        got = read(b)
        out.append({"name": v, "kind": "var", "git": git, "real": got, "same": SAME.get(git, git) == SAME.get(got, got)})
    for line in str(extra or "").splitlines():
        parts = [p.strip() for p in line.split("|")]
        if len(parts) == 3 and all(parts):
            vals, _ = EV.json_path(b.get(parts[1]), parts[2])
            got = ", ".join(sorted({str(x) for x in vals})) or "없음"
            git = str(c.vars.get(parts[0], "없음"))
            out.append({"name": parts[0], "kind": "var", "git": git, "real": got, "same": git == got})
    return out


def p_conform(b: Build, params: dict[str, Any]) -> Result:
    if b.kind == "install" and b.run.status == "check":
        raise Skip("설치 뒤에 비교함")
    rows = compare(b, params.get("variables") or "", params.get("extra") or "")
    bad = [_row(r["name"], f"Git {r['git']}, 실제 {r['real']}") for r in rows if not r["same"]]
    # 아직 추가하지 않은 노드와 이번에 올릴 버전은 차이가 아니라 할 일이다
    if b.run and b.run.status == "check":
        plan = set(b.nodes) if b.kind == "add_node" else {"kube_version"} if b.kind == "upgrade" else set()
        bad = [x for x in bad if x["name"] not in plan]
    if bad:
        return _r("fail", f"다름 {len(bad)}개 — {', '.join(x['name'] for x in bad[:5])}", bad)
    return _r("pass", f"{len(rows)}개 모두 같음")


def p_nodes_ready(b: Build, params: dict[str, Any]) -> Result:
    if b.kind == "install" and b.run.status == "check":
        raise Skip("설치 뒤에 확인함")
    real = {n["metadata"]["name"]: n for n in b.items("/api/v1/nodes")}
    if b.kind == "remove_node" and b.run.status == "post":
        left = [h for h in b.nodes if h in real]
        if left:
            return _r("fail", "삭제한 노드가 남아 있음", [_row(h, "남아 있음") for h in left])
    want = b.nodes if b.kind == "add_node" and b.run.status == "post" else []
    bad = [_row(h, "클러스터에 없음") for h in want if h not in real] + [_row(h, "NotReady") for h, n in real.items() if not _ready(n)]
    return _r("fail", f"준비되지 않은 노드 {len(bad)}대", bad) if bad else _r("pass", f"{len(real)}대 모두 Ready")


def _drained(b: Build) -> set[str]:
    return set(b.nodes) or {n["metadata"]["name"] for n in b.items("/api/v1/nodes")}


def _owner(p: dict[str, Any]) -> str:
    return next((o["kind"] for o in p["metadata"].get("ownerReferences") or [] if o.get("controller")), "")


def _movable(b: Build) -> list[dict[str, Any]]:
    """노드를 비울 때 옮겨 가는 파드 — DaemonSet·정적 파드·끝난 파드는 뺀다."""
    on = _drained(b)
    return [p for p in b.items("/api/v1/pods") if p["spec"].get("nodeName") in on and _owner(p) not in ("DaemonSet", "Node")
            and p["status"].get("phase") not in ("Succeeded", "Failed")]


def _matches(sel: dict[str, Any], labels: dict[str, str]) -> bool:
    for k, v in (sel.get("matchLabels") or {}).items():
        if labels.get(k) != v:
            return False
    for e in sel.get("matchExpressions") or []:
        have, vals = labels.get(e["key"]), e.get("values") or []
        if not {"In": have in vals, "NotIn": have not in vals, "Exists": have is not None, "DoesNotExist": have is None}[e["operator"]]:
            return False
    return True


def p_pdb(b: Build, params: dict[str, Any]) -> Result:
    blocked = [p for p in b.items("/apis/policy/v1/poddisruptionbudgets") if (p.get("status") or {}).get("disruptionsAllowed", 0) == 0
               and (p.get("status") or {}).get("expectedPods", 0) > 0]
    bad = []
    for p in _movable(b):
        for pdb in blocked:
            if pdb["metadata"]["namespace"] == p["metadata"]["namespace"] and _matches(pdb["spec"].get("selector") or {}, p["metadata"].get("labels") or {}):
                bad.append(_row(p["spec"]["nodeName"], f"{p['metadata']['namespace']}/{p['metadata']['name']} — {pdb['metadata']['name']} 여유 0"))
    return _r("fail", f"비울 수 없는 파드 {len(bad)}개", bad) if bad else _r("pass", "비울 수 있음")


def p_unmanaged(b: Build, params: dict[str, Any]) -> Result:
    bad = [_row(p["spec"]["nodeName"], f"{p['metadata']['namespace']}/{p['metadata']['name']}") for p in _movable(b) if not _owner(p)]
    return _r("fail", f"다시 만들어지지 않는 파드 {len(bad)}개 — 비우면 사라짐", bad) if bad else _r("pass", "없음")


def p_local_volumes(b: Build, params: dict[str, Any]) -> Result:
    on, bad = _drained(b), []
    for pv in b.items("/api/v1/persistentvolumes"):
        s = pv["spec"]
        if not (s.get("local") or s.get("hostPath")):
            continue
        terms = ((s.get("nodeAffinity") or {}).get("required") or {}).get("nodeSelectorTerms") or []
        hosts = {v for t in terms for e in t.get("matchExpressions") or [] if e["key"] == "kubernetes.io/hostname" for v in e.get("values") or []}
        claim = s.get("claimRef") or {}
        bad += [_row(h, f"{claim.get('namespace', '-')}/{claim.get('name', pv['metadata']['name'])}") for h in sorted(hosts & on)]
    return _r("fail", f"이 서버에만 있는 볼륨 {len(bad)}개", bad) if bad else _r("pass", "없음")


def _qty(raw: Any) -> float:
    from kubernetes.utils.quantity import parse_quantity

    return float(parse_quantity(str(raw or 0)))


def p_capacity(b: Build, params: dict[str, Any]) -> Result:
    """노드 1대를 비웠을 때 남은 워커가 그 요청량을 받을 수 있는가(합계로 봄)."""
    limit = float(params.get("max_pct") or 90)
    nodes = {n["metadata"]["name"]: n for n in b.items("/api/v1/nodes") if not n["spec"].get("unschedulable")
             and not any(t["effect"] in ("NoSchedule", "NoExecute") for t in n["spec"].get("taints") or [])}
    used: dict[str, dict[str, float]] = {}
    for p in b.items("/api/v1/pods"):
        if p["status"].get("phase") in ("Succeeded", "Failed"):
            continue
        u = used.setdefault(p["spec"].get("nodeName") or "", {"cpu": 0, "memory": 0})
        for c in p["spec"]["containers"]:
            for k in u:
                u[k] += _qty(((c.get("resources") or {}).get("requests") or {}).get(k))
    bad, worst = [], 0.0
    for h in sorted(_drained(b) & set(nodes)):
        rest = [n for n in nodes if n != h]
        if not rest:
            return _r("fail", "파드를 받을 다른 노드가 없음", [_row(h, "남는 워커 0대")])
        for k, label in (("cpu", "CPU"), ("memory", "메모리")):
            cap = sum(_qty(nodes[n]["status"]["allocatable"][k]) for n in rest)
            pct = 100 * sum(used.get(n, {}).get(k, 0) for n in [*rest, h]) / cap if cap else 999
            worst = max(worst, pct)
            if pct > limit:
                bad.append(_row(h, f"비우면 {label} 요청 {pct:.0f}%"))
    return _r("fail", f"자원이 모자람 — 기준 {limit:.0f}%", bad) if bad else _r("pass", f"비운 뒤 요청 최대 {worst:.0f}%")


def p_removed_api(b: Build, params: dict[str, Any]) -> Result:
    from app.services.k8s_audit import upgrade as U

    now = b.get("/version")["gitVersion"]
    want = (b.run.params or {}).get("k8s_version") if b.run else None
    cur = U.minor_of(now)
    target = U.minor_of(want) if want else (cur or 0) + 1
    if not cur or not target or target <= cur:
        return _r("pass", "마이너 버전이 바뀌지 않음")
    from app.routers import k8s_resources as KR

    found = U.analyze(KR._api_client(b.ctx.cluster), cur, now, target)["findings"]
    bad = [_row(f"{f.get('namespace') or '-'}/{f['name']}", f"{f['kind']} {f['api_version']}") for f in found]
    return _r("fail", f"1.{target} 에서 없어지는 API {len(bad)}개", bad) if bad else _r("pass", f"1.{target} 까지 없음")


def p_maintenance(b: Build, params: dict[str, Any]) -> Result:
    from app.services import maintenance as MW

    on = [w for w in MW.active_windows(b.db, b.ctx.cluster.id) if w.scope == "cluster"]
    if not on:
        return _r("fail", "클러스터 유지보수 창이 걸려 있지 않음")
    return _r("pass", f"{max(w.ends_at for w in on):%m-%d %H:%M}(UTC) 까지")


def p_api_empty(b: Build, params: dict[str, Any]) -> Result:
    """신규 구축 — 같은 주소에서 이미 응답하는 K8S 가 있으면 막는다."""
    import socket

    if b.kind != "install":
        raise Skip("신규 구축이 아님")
    c = b.conf()
    port = int(c.vars.get("kube_apiserver_port") or 6443)
    bad = []
    for h in c.role(INV.CP):
        if h in b.again:
            continue
        ip = c.nodes()[h]["internal_ip"]
        try:
            with socket.create_connection((ip, port), timeout=3):
                bad.append(_row(h, f"{ip}:{port} 응답"))
        except OSError:
            continue
    return _r("fail", "이미 K8S API 가 응답함", bad) if bad else _r("pass", "이 작업의 앞 시도가 설치함" if b.again else f"{port} 응답 없음")


def _guard(fn: Callable[[Build, dict[str, Any]], Result]) -> Callable[..., Result]:
    def run(ctx: Any, params: dict[str, Any]) -> Result:
        try:
            return fn(_build(ctx), params)
        except Skip as e:
            return _r("na", str(e))
        except (BuildError, GitlabError) as e:
            return _r("pending", e.message)
        except K8sGetError as e:
            return _r("pending", str(e))
    return run


PROBES: dict[str, Callable[..., Result]] = {"build." + k: _guard(f) for k, f in {
    "approved": p_approved, "hosts": p_hosts, "networks": p_networks, "version": p_version, "secrets": p_secrets, "target": p_target,
    "api_empty": p_api_empty, "conform": p_conform, "nodes_ready": p_nodes_ready, "pdb": p_pdb, "unmanaged": p_unmanaged,
    "local_volumes": p_local_volumes, "capacity": p_capacity, "removed_api": p_removed_api, "maintenance": p_maintenance}.items()}

FIELDS: list[dict[str, Any]] = [
    {"key": "build.conform", "label": "구성 대조", "fields": [
        {"name": "variables", "type": "string", "label": "비교 변수", "default": ",".join(VARS), "help": "쉼표로 구분. 기본으로 읽을 수 있는 변수: " + ", ".join(VARS)},
        {"name": "extra", "type": "text", "label": "추가 비교", "default": "", "help": "한 줄에 하나 — 변수 | K8S API 경로 | JSON 경로"}]},
    {"key": "build.capacity", "label": "남는 자원", "fields": [
        {"name": "max_pct", "type": "int", "label": "요청 한도(%)", "default": 90, "help": "노드 1대를 비운 뒤 남은 워커의 CPU·메모리 요청 합계가 이 비율을 넘으면 실패"}]},
    {"key": "build.secrets", "label": "비밀값", "fields": [
        {"name": "allow", "type": "string", "label": "제외 변수", "default": "", "help": "비밀값이 아닌데 걸리는 변수 이름. 쉼표로 구분"}]},
]

