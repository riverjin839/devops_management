"""서비스 구성 — 컴포넌트 실행 버전 감지와 항목 적용 버전 판정(DB 없음, 단위 테스트 대상).

설정 키는 컴포넌트 버전마다 다르다(cilium 1.14 의 ``tunnel`` → ``routing-mode``/``tunnel-protocol``, kubelet 1.27 에
새로 생긴 필드 등). 항목(``service_config_items``)의 ``versions`` JSONB 가 이 차이를 담는다 — NULL 이면 모든 버전.

``versions`` 형식(전부 선택)::

    {
      "since": "1.14",          # 이 버전부터 있는 키(포함)
      "removed_in": "1.16",     # 이 버전부터 없는 키(미포함 경계)
      "replaced_by": "routing-mode",  # 없어진 키를 대신하는 키(화면 안내)
      "note": "1.13 이하는 tunnel 키",  # 운영자 메모
      "source_keys_by_version": [       # 버전 구간별로 값을 읽고 쓰는 위치가 다를 때 — 처음 일치한 구간
        {"since": null, "removed_in": "1.14", "source_keys": {"key": "tunnel"}}
      ]
    }

실행 버전은 **새로 수집하지 않고** 이미 있는 스냅샷의 ``version`` 컬럼·``data`` 에서 읽는다:

- etcd · 컨트롤 플레인 정적 파드 : ``static_pod:{svc}:{node}`` 이미지 태그 → 없으면 버전 수집 대표 파드
- etcd(systemd)                  : ``etcd_systemd:{host}`` 의 ``version``
- kubelet                        : ``kubelet:{node}``(Node.status.nodeInfo.kubeletVersion)
- containerd                     : ``kubelet:{node}`` 의 ``containerRuntime``(``containerd://1.7.13``)
- linux                          : ``kubelet:{node}`` 의 ``kernelVersion``
- cilium                         : ``cilium_agent`` 이미지 태그(클러스터 하나의 값)
- nic                            : 감지하지 않음(항상 '버전 모름' → 모든 항목 적용)

버전을 모르면 항목을 **적용 가능한 것으로** 본다 — 모르는 걸 숨기면 운영자가 값을 볼 수 없다.
"""
from __future__ import annotations

import re
from typing import Any, Iterable, Optional

# 버전 감지에 쓰는 스냅샷 — 현재 값 스냅샷(``current.SERVICE_COMPONENTS``)과 별도로 읽는다.
VERSION_COMPONENTS: dict[str, dict[str, tuple[str, ...]]] = {
    "etcd": {"exact": ("etcd",), "prefix": ("static_pod:etcd:", "etcd_systemd:")},
    "kube-apiserver": {"exact": ("kube_apiserver",), "prefix": ("static_pod:kube-apiserver:",)},
    "kube-controller-manager": {"exact": ("kube_controller_manager",), "prefix": ("static_pod:kube-controller-manager:",)},
    "kube-scheduler": {"exact": ("kube_scheduler",), "prefix": ("static_pod:kube-scheduler:",)},
    "kubelet": {"exact": (), "prefix": ("kubelet:",)},
    "containerd": {"exact": (), "prefix": ("kubelet:",)},
    "linux": {"exact": (), "prefix": ("kubelet:",)},
    "cilium": {"exact": ("cilium_agent",), "prefix": ()},
    "nic": {"exact": (), "prefix": ()},
}

CLUSTER_SCOPED = {"cilium"}
_VER = re.compile(r"(\d+(?:\.\d+)*)")
_RUNTIME = re.compile(r"^containerd://", re.I)


def parse_version(raw: Any) -> Optional[tuple[int, ...]]:
    """``v1.15.3`` · ``3.5.12-0`` · ``containerd://1.7.13`` · ``5.14.0-362.el9`` → (major, minor, patch…). 없으면 None."""
    if raw is None:
        return None
    m = _VER.search(str(raw))
    if not m:
        return None
    return tuple(int(p) for p in m.group(1).split("."))


def short_version(raw: Any) -> Optional[str]:
    """표시용 — 숫자 부분만(``v1.15.3`` → ``1.15.3``)."""
    v = parse_version(raw)
    return ".".join(str(p) for p in v) if v else None


def _cmp(a: tuple[int, ...], b: tuple[int, ...]) -> int:
    n = max(len(a), len(b))
    a2, b2 = a + (0,) * (n - len(a)), b + (0,) * (n - len(b))
    return (a2 > b2) - (a2 < b2)


def in_range(version: Optional[tuple[int, ...]], since: Any = None, removed_in: Any = None) -> Optional[bool]:
    """``since`` ≤ version < ``removed_in``. 버전을 모르면 None. 경계가 없으면 그쪽은 열려 있다.

    경계는 적힌 자릿수까지만 비교한다 — ``removed_in: "1.14"`` 는 1.14.0 부터 없다는 뜻."""
    if version is None:
        return None
    lo, hi = parse_version(since), parse_version(removed_in)
    if lo is not None and _cmp(version[:len(lo)], lo) < 0:
        return False
    if hi is not None and _cmp(version[:len(hi)], hi) >= 0:
        return False
    return True


# ── 감지 ────────────────────────────────────────────────────────────────────

def wants_component(service: str, component: str) -> bool:
    spec = VERSION_COMPONENTS.get(service) or {}
    return component in spec.get("exact", ()) or any(component.startswith(p) for p in spec.get("prefix", ()))


def _node_of(service: str, component: str, data: dict[str, Any]) -> str:
    if component.startswith("static_pod:"):
        return component.split(":", 2)[2]
    if ":" in component:
        return component.split(":", 1)[1]
    pod = str(data.get("podName") or service)
    return pod[len(service) + 1:] if pod.startswith(service + "-") else pod


def detect_versions(service: str, snaps: Iterable[Any]) -> dict[str, Any]:
    """스냅샷 → ``{"nodes": {node: "1.30.2"}, "cluster": "1.30.2"|None, "source": str|None, "uniform": bool}``.

    ``cluster`` 는 가장 많은 노드가 쓰는 버전(동률이면 낮은 쪽 — 보수적으로). 노드 이름이 수집 호스트(IP)와 달라
    매칭이 안 되는 서비스(containerd 설정은 SSH 호스트로 저장된다)는 이 값을 폴백으로 쓴다."""
    snaps = [s for s in snaps if wants_component(service, s.component)]
    nodes: dict[str, str] = {}
    source: Optional[str] = None
    static = [s for s in snaps if s.component.startswith("static_pod:")]
    if static:  # 노드별 정적 파드 수집이 있으면 대표 파드 1개는 쓰지 않는다
        snaps = [s for s in snaps if ":" in s.component]
    for s in snaps:
        data = s.data or {}
        if s.component.startswith("kubelet:"):
            field = {"kubelet": "kubeletVersion", "containerd": "containerRuntime", "linux": "kernelVersion"}[service]
            raw = data.get(field) or (s.version if service == "kubelet" else None)
            if service == "containerd" and raw and not _RUNTIME.match(str(raw)):
                continue  # containerd 가 아닌 런타임(cri-o 등)
            label = {"kubelet": "Node kubeletVersion", "containerd": "Node containerRuntimeVersion",
                     "linux": "Node kernelVersion"}[service]
        elif s.component.startswith("etcd_systemd:"):
            raw, label = s.version, "SSH · etcd --version"
        elif s.component.startswith("static_pod:"):
            raw, label = s.version, "정적 파드 이미지 태그"
        else:
            raw, label = s.version, "이미지 태그(대표 파드)"
        v = short_version(raw)
        if not v:
            continue
        node = "(클러스터)" if service in CLUSTER_SCOPED else _node_of(service, s.component, data)
        nodes[node] = v
        source = source or label
    counts: dict[str, int] = {}
    for v in nodes.values():
        counts[v] = counts.get(v, 0) + 1
    cluster = None
    if counts:
        cluster = sorted(counts, key=lambda v: (-counts[v], parse_version(v) or ()))[0]
    return {"nodes": nodes, "cluster": cluster, "source": source, "uniform": len(counts) <= 1}


def version_for(detected: dict[str, Any], node: str) -> Optional[str]:
    return (detected.get("nodes") or {}).get(node) or detected.get("cluster")


# ── 항목 판정 ───────────────────────────────────────────────────────────────

def item_applicable(versions: Any, version: Optional[str]) -> Optional[bool]:
    """이 버전에 키가 있는가. 규칙이 없으면 True, 버전을 모르면 None."""
    if not isinstance(versions, dict) or not (versions.get("since") or versions.get("removed_in")):
        return True
    return in_range(parse_version(version), versions.get("since"), versions.get("removed_in"))


def resolve_source_keys(source_keys: Any, versions: Any, version: Optional[str]) -> Any:
    """버전에 맞는 ``source_keys`` — ``source_keys_by_version`` 의 처음 일치한 구간, 없으면 기본 ``source_keys``."""
    if isinstance(versions, dict) and version:
        pv = parse_version(version)
        for entry in versions.get("source_keys_by_version") or []:
            if isinstance(entry, dict) and isinstance(entry.get("source_keys"), dict) \
                    and in_range(pv, entry.get("since"), entry.get("removed_in")):
                return entry["source_keys"]
    return source_keys


def scope_applicability(versions: Any, detected: dict[str, Any], nodes: list[str]) -> dict[str, Any]:
    """범위(노드 목록) 기준 — ``state``: yes(전부 있음) · no(감지된 노드 전부 없음) · partial · unknown(버전 모름)."""
    targets = nodes or ["(클러스터)"]
    yes: list[str] = []
    no: list[str] = []
    for n in targets:
        a = item_applicable(versions, version_for(detected, n))
        if a is True:
            yes.append(n)
        elif a is False:
            no.append(n)
    has_rule = isinstance(versions, dict) and bool(versions.get("since") or versions.get("removed_in"))
    if not has_rule:
        state = "yes"
    elif no and yes:
        state = "partial"
    elif no:
        state = "no"
    else:
        state = "yes" if yes else "unknown"
    return {"state": state, "not_applicable_nodes": no}


def describe(versions: Any) -> Optional[str]:
    """화면·로그용 한 줄 — ``1.14 이상`` · ``1.16 에서 제거(대체: x)``."""
    if not isinstance(versions, dict):
        return None
    parts = []
    if versions.get("since") and versions.get("removed_in"):
        parts.append(f"{versions['since']} 이상 {versions['removed_in']} 미만")
    elif versions.get("since"):
        parts.append(f"{versions['since']} 이상")
    elif versions.get("removed_in"):
        parts.append(f"{versions['removed_in']} 에서 제거")
    if versions.get("replaced_by"):
        parts.append(f"대체: {versions['replaced_by']}")
    return " · ".join(parts) or None


def validate_versions(versions: Any) -> Optional[dict[str, Any]]:
    """관리자 입력 검증 — 형식이 틀리면 ``ValueError``(한국어 사유)."""
    if versions in (None, {}):
        return None
    if not isinstance(versions, dict):
        raise ValueError("versions 는 객체여야 합니다.")
    allowed = {"since", "removed_in", "replaced_by", "note", "source_keys_by_version"}
    extra = set(versions) - allowed
    if extra:
        raise ValueError(f"알 수 없는 필드: {', '.join(sorted(extra))}")
    out: dict[str, Any] = {}
    for f in ("since", "removed_in"):
        v = versions.get(f)
        if v in (None, ""):
            continue
        if parse_version(v) is None:
            raise ValueError(f"{f} 는 버전 형식(예: 1.14)이어야 합니다: {v}")
        out[f] = str(v).strip()
    if out.get("since") and out.get("removed_in") and \
            _cmp(parse_version(out["since"]) or (), parse_version(out["removed_in"]) or ()) >= 0:
        raise ValueError("since 는 removed_in 보다 낮아야 합니다.")
    for f in ("replaced_by", "note"):
        v = versions.get(f)
        if v not in (None, ""):
            out[f] = str(v)[:500]
    entries = versions.get("source_keys_by_version")
    if entries:
        if not isinstance(entries, list):
            raise ValueError("source_keys_by_version 는 목록이어야 합니다.")
        clean = []
        for e in entries[:20]:
            if not isinstance(e, dict) or not isinstance(e.get("source_keys"), dict):
                raise ValueError("source_keys_by_version 의 각 구간에는 source_keys 객체가 있어야 합니다.")
            for f in ("since", "removed_in"):
                if e.get(f) not in (None, "") and parse_version(e[f]) is None:
                    raise ValueError(f"source_keys_by_version.{f} 형식이 틀렸습니다: {e[f]}")
            clean.append({"since": e.get("since") or None, "removed_in": e.get("removed_in") or None,
                          "source_keys": e["source_keys"]})
        out["source_keys_by_version"] = clean
    return out or None
