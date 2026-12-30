"""서비스 구성 — 구성 요소(COMPONENT) 버전: 이미 수집된 스냅샷에서 서비스별·노드별 버전을 뽑는다.

새 수집기를 두지 않는다. 버전은 기존 수집이 ``cluster_config_snapshots`` 에 남긴 값에서 파생한다:

- KUBE-APISERVER·CONTROLLER-MANAGER·SCHEDULER·ETCD : ``static_pod:{service}:{node}`` 이미지 태그(노드별, 서비스 구성 K8S API 수집).
  없으면 버전 수집의 대표 파드 1개(``kube_apiserver`` 등). ETCD 는 systemd 데몬이면 ``etcd_systemd:{host}``(``etcd --version``).
- KUBELET · CONTAINERD · LINUX : ``kubelet:{node}``(Node.status.nodeInfo — kubeletVersion·containerRuntime·kernelVersion·osImage).
  kube-proxy 는 DaemonSet 대표 파드 이미지(``kube_proxy``).
- CILIUM : ``cilium_agent:{node}``(노드별 agent 파드 이미지) · ``cilium_operator`` · ``cilium_config``(``cilium-version``).
- NIC : ``node_nic_states.interfaces[].driver``(드라이버 이름·버전·펌웨어 — 에이전트 보고·SSH 수집).

버전 skew 는 Kubernetes 공식 버전 차이 정책(upstream 규칙 — 설치 환경마다 달라지는 값이 아니다)으로 판정하는 **읽기 전용 경고**다.
``build`` 는 DB 없이 단위 테스트한다. ``service_versions`` / ``all_versions`` 는 DB 에서 읽고 실패는 ``errors`` 로(fail-safe).
"""
from __future__ import annotations

import re
from datetime import datetime
from typing import Any, Iterable, Optional

from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.services.service_config.catalog_seed import SERVICE_KEYS, SERVICES

CLUSTER_NODE = "(클러스터)"
REPRESENTATIVE_NODE = "(대표 파드)"
STATIC_POD_SERVICES = ("etcd", "kube-apiserver", "kube-controller-manager", "kube-scheduler")
_REP_COMPONENT = {
    "etcd": "etcd", "kube-apiserver": "kube_apiserver",
    "kube-controller-manager": "kube_controller_manager", "kube-scheduler": "kube_scheduler",
}

# 서비스 → 읽을 스냅샷(정확히 같은 이름 / 접두어). k8s_server 는 skew 기준(API 서버 버전)이라 모든 서비스가 함께 읽는다.
SNAPSHOT_COMPONENTS: dict[str, dict[str, tuple[str, ...]]] = {
    "etcd": {"exact": ("etcd",), "prefix": ("static_pod:etcd:", "etcd_systemd:")},
    "kube-apiserver": {"exact": ("kube_apiserver",), "prefix": ("static_pod:kube-apiserver:",)},
    "kube-controller-manager": {"exact": ("kube_controller_manager",),
                                "prefix": ("static_pod:kube-controller-manager:", "static_pod:kube-apiserver:")},
    "kube-scheduler": {"exact": ("kube_scheduler",), "prefix": ("static_pod:kube-scheduler:", "static_pod:kube-apiserver:")},
    "kubelet": {"exact": ("kube_proxy",), "prefix": ("kubelet:", "static_pod:kube-apiserver:")},
    "containerd": {"exact": (), "prefix": ("kubelet:",)},
    "linux": {"exact": (), "prefix": ("kubelet:",)},
    "cilium": {"exact": ("cilium_agent", "cilium_operator", "cilium_config"), "prefix": ("cilium_agent:",)},
    "nic": {"exact": (), "prefix": ()},
}
_COMMON_EXACT = ("k8s_server",)

_SEMVER = re.compile(r"v?(\d+)\.(\d+)(?:\.(\d+))?")
_DIGEST = re.compile(r"^[0-9a-f]{32,}$")

# Kubernetes 버전 차이 정책 — kubelet 은 API 서버보다 높을 수 없고 3 minor 까지 낮을 수 있다,
# controller-manager·scheduler 는 1 minor 까지 낮을 수 있다, HA API 서버끼리는 1 minor 까지.
SKEW_POLICY = {"kubelet": 3, "kube-controller-manager": 1, "kube-scheduler": 1, "kube-apiserver": 1}


# ── 정규화 ───────────────────────────────────────────────────────────────────

def image_tag(image: Optional[str]) -> Optional[str]:
    """``reg:5000/ns/name:v1.2.3@sha256:…`` → ``v1.2.3``. 태그가 없으면 None(다이제스트만 고정된 이미지)."""
    if not image:
        return None
    base = str(image).split("@", 1)[0]
    last = base.rsplit("/", 1)[-1]
    return last.rsplit(":", 1)[1] if ":" in last else None


def runtime_version(runtime: Optional[str]) -> tuple[Optional[str], Optional[str]]:
    """``containerd://1.7.13`` → (``containerd``, ``1.7.13``)."""
    if not runtime:
        return None, None
    s = str(runtime)
    if "://" in s:
        name, ver = s.split("://", 1)
        return name or None, ver or None
    return None, s


def parse_minor(version: Optional[str]) -> Optional[tuple[int, int]]:
    m = _SEMVER.search(version or "")
    return (int(m.group(1)), int(m.group(2))) if m else None


def _ver(v: Any) -> Optional[str]:
    s = " ".join(str(v).split()) if v is not None else ""
    return s or None


def _snap_version(snap: Any) -> Optional[str]:
    """스냅샷 버전 — data.image 가 있으면 다이제스트를 걷어낸 태그를 다시 뽑는다(옛 수집이 다이제스트 조각을 남긴 경우)."""
    data = snap.data if isinstance(getattr(snap, "data", None), dict) else {}
    tag = image_tag(data.get("image"))
    v = _ver(getattr(snap, "version", None))
    if tag and (not v or _DIGEST.match(v) or v == "latest"):
        return tag
    return v or tag


def _iso(dt: Optional[datetime]) -> Optional[str]:
    return dt.isoformat() if dt else None


# ── 파생 ─────────────────────────────────────────────────────────────────────

class _Comp:
    def __init__(self, key: str, label: str, source: str):
        self.key, self.label, self.source = key, label, source
        self.nodes: list[dict[str, Any]] = []

    def add(self, node: str, version: Optional[str], source: str, at: Optional[datetime], extra: Optional[str] = None):
        self.nodes.append({"node": node, "version": version, "source": source, "recorded_at": _iso(at),
                           **({"detail": extra} if extra else {})})

    def out(self) -> dict[str, Any]:
        counts: dict[str, int] = {}
        for n in self.nodes:
            if n["version"]:
                counts[n["version"]] = counts.get(n["version"], 0) + 1
        versions = sorted(({"version": v, "count": c} for v, c in counts.items()), key=lambda x: (-x["count"], x["version"]))
        missing = sum(1 for n in self.nodes if not n["version"])
        self.nodes.sort(key=lambda n: n["node"])
        return {"key": self.key, "label": self.label, "source": self.source, "nodes": self.nodes,
                "versions": versions, "primary": versions[0]["version"] if versions else None,
                "mixed": len(versions) > 1, "missing": missing}


def _by_prefix(snaps: list[Any], prefix: str) -> list[Any]:
    return [s for s in snaps if s.component.startswith(prefix)]


def _one(snaps: list[Any], component: str) -> Optional[Any]:
    return next((s for s in snaps if s.component == component), None)


def _node_of(snap: Any, prefix: str) -> str:
    return snap.component[len(prefix):]


def _static(snaps: list[Any], service: str, label: str) -> Optional[_Comp]:
    prefix = f"static_pod:{service}:"
    rows = _by_prefix(snaps, prefix)
    comp = _Comp(service, label, "K8S API · kube-system 정적 파드 이미지")
    for s in rows:
        comp.add(_node_of(s, prefix), _snap_version(s), "K8S API · 정적 파드", s.collected_at)
    if not rows:
        rep = _one(snaps, _REP_COMPONENT[service])
        if rep is None:
            return None
        comp.source = "K8S API · 대표 파드 1개 이미지"
        comp.add(REPRESENTATIVE_NODE, _snap_version(rep), "K8S API · 대표 파드", rep.collected_at)
    return comp


def _node_info(snaps: list[Any], label: str, key: str, field: str, parse=None) -> Optional[_Comp]:
    rows = _by_prefix(snaps, "kubelet:")
    if not rows:
        return None
    comp = _Comp(key, label, "K8S API · Node.status.nodeInfo")
    for s in rows:
        data = s.data if isinstance(s.data, dict) else {}
        raw = data.get(field)
        extra = None
        if parse:
            extra, ver = parse(raw)
        else:
            ver = _ver(raw)
        comp.add(_node_of(s, "kubelet:"), ver, "K8S API · nodeInfo", s.collected_at, extra)
    return comp


def _api_reference(snaps: list[Any]) -> Optional[str]:
    """skew 기준 API 서버 버전 — 정적 파드 중 가장 높은 것, 없으면 k8s_server(/version)."""
    best: Optional[tuple[tuple[int, int], str]] = None
    for s in _by_prefix(snaps, "static_pod:kube-apiserver:"):
        v = _snap_version(s)
        mm = parse_minor(v)
        if mm and (best is None or mm > best[0]):
            best = (mm, v or "")
    if best:
        return best[1]
    srv = _one(snaps, "k8s_server")
    return _ver(srv.version) if srv is not None else None


def _skew(service: str, comps: list[dict[str, Any]], ref: Optional[str]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for c in comps:
        if c["mixed"]:
            out.append({"level": "warning", "component": c["label"], "node": None,
                        "message": f"{c['label']} 노드 간 버전이 {len(c['versions']):,}가지 — "
                                   + " · ".join(f"{v['version']} ×{v['count']}" for v in c["versions"])})
    allowed = SKEW_POLICY.get(service)
    ref_mm = parse_minor(ref)
    if allowed is None or not ref_mm:
        return out
    target = next((c for c in comps if c["key"] == service), None)
    if target is None:
        return out
    for n in target["nodes"]:
        mm = parse_minor(n["version"])
        if not mm or mm[0] != ref_mm[0]:
            continue
        diff = ref_mm[1] - mm[1]
        if service == "kube-apiserver":
            if abs(diff) > allowed:
                out.append({"level": "critical", "component": target["label"], "node": n["node"],
                            "message": f"{n['node']} {n['version']} — 가장 높은 API 서버 {ref} 와 {abs(diff):,} minor 차이(허용 {allowed:,})"})
            continue
        if diff < 0:
            out.append({"level": "critical", "component": target["label"], "node": n["node"],
                        "message": f"{n['node']} {n['version']} — API 서버 {ref} 보다 높음(허용 안 됨)"})
        elif diff > allowed:
            out.append({"level": "critical", "component": target["label"], "node": n["node"],
                        "message": f"{n['node']} {n['version']} — API 서버 {ref} 보다 {diff:,} minor 낮음(허용 {allowed:,})"})
        elif diff == allowed and diff > 0:
            out.append({"level": "warning", "component": target["label"], "node": n["node"],
                        "message": f"{n['node']} {n['version']} — API 서버 {ref} 보다 {diff:,} minor 낮음(허용 한계)"})
    return out


def _nic(nic_states: Iterable[Any]) -> list[_Comp]:
    drv = _Comp("nic-driver", "드라이버", "노드 NIC 보고 · ethtool -i")
    fw = _Comp("nic-firmware", "펌웨어", "노드 NIC 보고 · ethtool -i")
    for st in nic_states:
        src = {"agent": "노드 에이전트", "ssh": "SSH 수집"}.get(getattr(st, "source", None) or "", "NIC 보고")
        at = getattr(st, "collected_at", None) or getattr(st, "received_at", None)
        for it in getattr(st, "interfaces", None) or []:
            if not isinstance(it, dict):
                continue
            d = it.get("driver") if isinstance(it.get("driver"), dict) else None
            if not d:
                continue
            node = f"{st.node} · {it.get('name') or '?'}"
            name = _ver(d.get("driver"))
            drv.add(node, " ".join(x for x in (name, _ver(d.get("version"))) if x) or None, src, at)
            fw.add(node, _ver(d.get("firmware")), src, at, name)
    return [c for c in (drv, fw) if c.nodes]


def build(service: str, snaps: Iterable[Any], nic_states: Iterable[Any] = ()) -> dict[str, Any]:
    """서비스 하나의 구성 요소 버전(노드별) + 버전 차이 경고. ``snaps`` 는 컴포넌트별 최신 스냅샷."""
    snaps = list(snaps)
    comps: list[_Comp] = []
    label = next((s["label"] for s in SERVICES if s["key"] == service), service)

    if service in STATIC_POD_SERVICES:
        c = _static(snaps, service, label.lower())
        if c:
            comps.append(c)
        if service == "etcd":
            rows = _by_prefix(snaps, "etcd_systemd:")
            if rows:
                sd = _Comp("etcd-systemd", "etcd (systemd)", "SSH · etcd --version")
                for s in rows:
                    sd.add(_node_of(s, "etcd_systemd:"), _snap_version(s), "SSH · etcd --version", s.collected_at)
                comps.append(sd)
    elif service == "kubelet":
        c = _node_info(snaps, "kubelet", "kubelet", "kubeletVersion")
        if c:
            comps.append(c)
        kp = _one(snaps, "kube_proxy")
        if kp is not None:
            p = _Comp("kube-proxy", "kube-proxy", "K8S API · DaemonSet 대표 파드 이미지")
            p.add(REPRESENTATIVE_NODE, _snap_version(kp), "K8S API · 대표 파드", kp.collected_at)
            comps.append(p)
    elif service == "containerd":
        c = _node_info(snaps, "containerd", "containerd", "containerRuntime", runtime_version)
        if c:
            comps.append(c)
    elif service == "linux":
        for key, lab, field in (("kernel", "커널", "kernelVersion"), ("os-image", "OS 이미지", "osImage")):
            c = _node_info(snaps, lab, key, field)
            if c:
                comps.append(c)
    elif service == "cilium":
        rows = _by_prefix(snaps, "cilium_agent:")
        agent = _Comp("cilium-agent", "cilium agent", "K8S API · kube-system cilium 파드 이미지")
        for s in rows:
            agent.add(_node_of(s, "cilium_agent:"), _snap_version(s), "K8S API · agent 파드", s.collected_at)
        if not rows and (rep := _one(snaps, "cilium_agent")) is not None:
            agent.source = "K8S API · 대표 파드 1개 이미지"
            agent.add(REPRESENTATIVE_NODE, _snap_version(rep), "K8S API · 대표 파드", rep.collected_at)
        if agent.nodes:
            comps.append(agent)
        if (op := _one(snaps, "cilium_operator")) is not None:
            o = _Comp("cilium-operator", "cilium operator", "K8S API · operator 파드 이미지")
            o.add(REPRESENTATIVE_NODE, _snap_version(op), "K8S API · 대표 파드", op.collected_at)
            comps.append(o)
        if (cfg := _one(snaps, "cilium_config")) is not None and _ver(cfg.version):
            k = _Comp("cilium-config", "cilium-config", "K8S API · cilium-config cilium-version")
            k.add(CLUSTER_NODE, _ver(cfg.version), "K8S API · ConfigMap", cfg.collected_at)
            comps.append(k)
    elif service == "nic":
        comps.extend(_nic(nic_states))

    outs = [c.out() for c in comps]
    ref = _api_reference(snaps) if service in SKEW_POLICY else None
    skew = _skew(service, outs, ref)
    primary = outs[0] if outs else None
    return {
        "service": service, "label": label, "components": outs, "skew": skew, "api_reference": ref,
        "primary": primary["primary"] if primary else None,
        "distinct": len(primary["versions"]) if primary else 0,
        "level": "critical" if any(s["level"] == "critical" for s in skew) else ("warning" if skew else "ok"),
        "errors": [],
    }


# ── DB ───────────────────────────────────────────────────────────────────────

def _load_snapshots(db: Session, cluster_id, service: str) -> list[Any]:
    from app.models import ClusterConfigSnapshot as S

    spec = SNAPSHOT_COMPONENTS.get(service) or {"exact": (), "prefix": ()}
    conds = [S.component == c for c in (*spec["exact"], *_COMMON_EXACT)]
    conds += [S.component.like(f"{p}%") for p in spec["prefix"]]
    return (
        db.query(S)
        .filter(S.cluster_id == cluster_id, or_(*conds))
        .order_by(S.component.asc(), S.collected_at.desc())
        .distinct(S.component)
        .all()
    )


def _load_nic(db: Session, cluster_id) -> list[Any]:
    from app.models.node_nic import NodeNicState

    return db.query(NodeNicState).filter(NodeNicState.cluster_id == cluster_id).all()


def service_versions(db: Session, cluster: Any, service: str) -> dict[str, Any]:
    try:
        snaps = _load_snapshots(db, cluster.id, service) if service != "nic" else []
        nic = _load_nic(db, cluster.id) if service == "nic" else []
        return build(service, snaps, nic)
    except Exception as exc:  # noqa: BLE001 — 버전 표기 실패가 화면을 막지 않는다
        db.rollback()
        out = build(service, [])
        out["errors"] = [f"버전 조회 실패: {str(exc)[:200]}"]
        return out


def all_versions(db: Session, cluster: Any) -> dict[str, Any]:
    """서비스별 대표 버전·가짓수·수준 — 레일 사유용(노드 목록은 빼서 가볍게)."""
    out: dict[str, Any] = {}
    for key in SERVICE_KEYS:
        v = service_versions(db, cluster, key)
        out[key] = {"primary": v["primary"], "distinct": v["distinct"], "level": v["level"],
                    "reasons": [s["message"] for s in v["skew"]][:3]}
    return {"services": out}
