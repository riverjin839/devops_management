"""서비스 구성 — 수집 스냅샷에서 노드별 '현재 값'을 뽑는 순수 함수들(DB 없음, 단위 테스트 대상).

입력은 서비스와 관련된 ``cluster_config_snapshots`` 의 컴포넌트별 **최신** 스냅샷(``SnapLike``)과 설정 항목 목록이다.
출력은 ``{"values": {key: {node: value}}, "sources": [...]}`` — 같은 키라도 노드마다 값이 다를 수 있어 노드별로 둔다.

출처(서비스별):
- etcd       : ``etcd``(K8S API 정적 파드 플래그 ``data.flags``) · ``etcd_systemd:{host}``(env 파일 ``env_content`` + ExecStart 플래그)
- containerd : ``containerd_config:{host}`` (``data.flat`` — 수집 때 TOML 을 평탄화해 둔 값)
- cilium     : ``cilium_config`` (``data.data`` — ConfigMap, 클러스터 하나의 값)
- linux      : ``node_params:{node}``(노드 에이전트 ``data.runtime``) 우선, 없으면 ``kernel_params:{host}``(SSH ``data.params``)
- kube-apiserver·kube-controller-manager·kube-scheduler(·etcd): ``static_pod:{service}:{node}``(서비스 구성의 K8S API 수집 —
  컨트롤 플레인 노드마다 ``data.flags``) 우선, 없으면 버전 수집의 대표 파드 1개(``kube_apiserver`` 등)
- kubelet    : ``kubelet_config:{host}``(SSH ``data.config_content`` — KubeletConfiguration YAML 을 평탄화)
- nic        : ``nic:{node}``(``data.flat`` — 에이전트 보고·SSH 수집을 ``services/nic_watch/snapshot.py`` 가 평탄화).
  ring·채널 값은 ``현재/최대``(예 ``1024/8192``), 인터페이스마다 다르면 ``ens1f0=1024/8192 ens1f1=4096/8192``.
  버전 값(숫자 또는 ``max``)과는 ``same_value`` 로 비교한다.
"""
from __future__ import annotations

import json
import re
import shlex
from datetime import datetime
from typing import Any, Iterable, Optional, Protocol


class SnapLike(Protocol):
    component: str
    data: Any
    collected_at: Optional[datetime]


class ItemLike(Protocol):
    key: str
    source_keys: Any
    # ``versions``(버전별 source_keys, ``component_version``)는 선택 속성 — 없으면 source_keys 그대로 읽는다.


# 서비스별로 읽어야 할 스냅샷 컴포넌트 — 정확히 같은 이름(exact) 또는 접두어(prefix).
SERVICE_COMPONENTS: dict[str, dict[str, tuple[str, ...]]] = {
    "etcd": {"exact": ("etcd",), "prefix": ("etcd_systemd:", "static_pod:etcd:")},
    "kube-apiserver": {"exact": ("kube_apiserver",), "prefix": ("static_pod:kube-apiserver:",)},
    "kube-controller-manager": {"exact": ("kube_controller_manager",), "prefix": ("static_pod:kube-controller-manager:",)},
    "kube-scheduler": {"exact": ("kube_scheduler",), "prefix": ("static_pod:kube-scheduler:",)},
    "kubelet": {"exact": (), "prefix": ("kubelet_config:",)},
    "containerd": {"exact": (), "prefix": ("containerd_config:",)},
    "cilium": {"exact": ("cilium_config",), "prefix": ()},
    "linux": {"exact": (), "prefix": ("node_params:", "kernel_params:")},
    "nic": {"exact": (), "prefix": ("nic:",)},
}

_CUR_MAX = re.compile(r"^(\d+)/(\d+)$")
_IFACE_PART = re.compile(r"^[^=\s]+=(\S+)$")
_NIC_SOURCE = {"agent": "노드 에이전트", "ssh": "SSH 수집", "apply": "PEP 적용"}

STATIC_POD_PREFIX = "static_pod:"
CLUSTER_NODE = "(클러스터)"  # 노드 구분 없이 클러스터에 하나뿐인 값(cilium-config)


def wants_component(service: str, component: str) -> bool:
    spec = SERVICE_COMPONENTS.get(service) or {}
    return component in spec.get("exact", ()) or any(component.startswith(p) for p in spec.get("prefix", ()))


def norm(value: Any) -> Optional[str]:
    """비교·표시용 문자열 — 공백 정규화, bool 은 소문자, 목록·표는 JSON."""
    if value is None:
        return None
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (list, dict)):
        return json.dumps(value, ensure_ascii=False, sort_keys=True)
    return " ".join(str(value).split())


def _parts(value: str) -> list[str]:
    """인터페이스별 값 ``a=x b=y`` → [x, y]. 아니면 [value]."""
    toks = value.split()
    if len(toks) > 1 and all(_IFACE_PART.match(t) for t in toks):
        return [_IFACE_PART.match(t).group(1) for t in toks]  # type: ignore[union-attr]
    return [value]


def same_value(expected: Any, current: Any) -> bool:
    """기대(버전) 값과 노드 현재 값이 같은가. 일반 값은 정규화 문자열 비교.

    NIC 표기: 현재 값 ``N/M``(현재/최대)은 기대 ``N`` 또는 ``max``(N == M)와 같다. 인터페이스별 값 ``a=x b=y`` 는
    모든 인터페이스가 같아야 같다."""
    e, c = norm(expected), norm(current)
    if e == c:
        return True
    if e is None or c is None:
        return False
    parts = _parts(c)
    if len(parts) > 1:
        return all(same_value(e, p) for p in parts)
    m = _CUR_MAX.match(c)
    if m:
        return e == m.group(1) or (e == "max" and m.group(1) == m.group(2))
    return False


def to_version_value(current: Any) -> Optional[str]:
    """노드 현재 값 → 버전에 저장할 값(V1 가져오기). ``N/M`` → ``N``, 인터페이스별 값은 가장 많은 값."""
    c = norm(current)
    if c is None:
        return None
    parts = _parts(c)
    if len(parts) > 1:
        counts: dict[str, int] = {}
        for p in parts:
            counts[p] = counts.get(p, 0) + 1
        c = max(sorted(counts), key=lambda k: counts[k])
    m = _CUR_MAX.match(c)
    return m.group(1) if m else c


# ── 파서 ─────────────────────────────────────────────────────────────────────

def parse_env_text(text: Optional[str]) -> dict[str, str]:
    """``KEY=value`` env 파일 → dict. ``export`` 접두어·따옴표·주석을 처리한다."""
    out: dict[str, str] = {}
    for raw in (text or "").splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[7:].strip()
        if "=" not in line:
            continue
        k, v = line.split("=", 1)
        v = v.strip()
        if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
            v = v[1:-1]
        out[k.strip()] = v
    return out


def parse_cli_flags(cmdline: Optional[str]) -> dict[str, str]:
    """``--flag=value`` / ``--flag value`` / ``--flag``(=true) → dict."""
    try:
        tokens = shlex.split(cmdline or "")
    except ValueError:
        tokens = (cmdline or "").split()
    out: dict[str, str] = {}
    i = 0
    while i < len(tokens):
        tok = tokens[i]
        if tok.startswith("--") and len(tok) > 2:
            if "=" in tok:
                k, v = tok[2:].split("=", 1)
                out[k] = v
            elif i + 1 < len(tokens) and not tokens[i + 1].startswith("-"):
                out[tok[2:]] = tokens[i + 1]
                i += 1
            else:
                out[tok[2:]] = "true"
        i += 1
    return out


_BARE_KEY = re.compile(r"^[A-Za-z0-9_-]+$")


def _seg(key: str) -> str:
    return key if _BARE_KEY.match(key) else json.dumps(key)


def flatten_toml(obj: Any, prefix: str = "") -> dict[str, str]:
    """TOML(dict) → ``a.b."c.d".e`` 형식의 평탄화 키 → 문자열 값. 점이 든 키는 TOML 처럼 따옴표로 감싼다."""
    out: dict[str, str] = {}
    if isinstance(obj, dict):
        for k, v in obj.items():
            path = f"{prefix}.{_seg(str(k))}" if prefix else _seg(str(k))
            if isinstance(v, dict):
                out.update(flatten_toml(v, path))
            else:
                out[path] = norm(v) or ""
    return out


def parse_containerd_toml(text: str) -> dict[str, str]:
    import tomllib

    return flatten_toml(tomllib.loads(text))


def parse_kubelet_yaml(text: Optional[str]) -> dict[str, str]:
    """KubeletConfiguration YAML → 평탄화 키(``evictionHard."memory.available"``) → 문자열 값. 해석 실패면 빈 dict."""
    import yaml

    try:
        doc = yaml.safe_load(text or "") or {}
    except Exception:  # noqa: BLE001
        return {}
    return flatten_toml(doc) if isinstance(doc, dict) else {}


def _static_node(service: str, s: SnapLike) -> str:
    """스냅샷 → 노드 이름. ``static_pod:{svc}:{node}`` 이면 node, 대표 파드 스냅샷이면 파드 이름에서 ``{svc}-`` 접두를 뗀다."""
    if s.component.startswith(STATIC_POD_PREFIX):
        return s.component.split(":", 2)[2]
    pod = str((s.data or {}).get("podName") or service)
    return pod[len(service) + 1:] if pod.startswith(service + "-") else pod


# ── 서비스별 현재 값 ─────────────────────────────────────────────────────────

def _src(component: str, node: str, source: str, snap: SnapLike) -> dict[str, Any]:
    return {
        "component": component, "node": node, "source": source,
        "collected_at": snap.collected_at.isoformat() if snap.collected_at else None,
    }


def current_values(service: str, snaps: Iterable[SnapLike], items: Iterable[ItemLike],
                   detected: Optional[dict[str, Any]] = None) -> dict[str, Any]:
    """``detected``(``component_version.detect_versions``)를 주면 노드 버전에 맞는 ``source_keys`` 로 읽는다."""
    from app.services.service_config import component_version as CV

    items = list(items)

    def sk(it: ItemLike, node: str) -> dict[str, Any]:
        base = it.source_keys or {}
        if not detected:
            return base
        return CV.resolve_source_keys(base, getattr(it, "versions", None), CV.version_for(detected, node)) or {}

    snaps = [s for s in snaps if wants_component(service, s.component)]
    values: dict[str, dict[str, str]] = {it.key: {} for it in items}
    sources: list[dict[str, Any]] = []

    def put(key: str, node: str, raw: Any) -> None:
        v = norm(raw)
        if v is not None:
            values.setdefault(key, {})[node] = v

    static_snaps = [s for s in snaps if s.component.startswith(STATIC_POD_PREFIX)]
    if service in ("kube-apiserver", "kube-controller-manager", "kube-scheduler"):
        # 노드별 수집이 있으면 그것만, 없으면 버전 수집의 대표 파드 1개
        for s in (static_snaps or snaps):
            node = _static_node(service, s)
            flags = (s.data or {}).get("flags") or {}
            label = "K8S API · 정적 파드 플래그" + ("" if s.component.startswith(STATIC_POD_PREFIX) else " (대표 파드 1개)")
            sources.append(_src(s.component, node, label, s))
            for it in items:
                f = sk(it, node).get("flag") or it.key
                if f in flags:
                    put(it.key, node, flags[f])

    elif service == "kubelet":
        for s in snaps:
            node = s.component.split(":", 1)[1]
            data = s.data or {}
            flat = parse_kubelet_yaml(data.get("config_content"))
            sources.append(_src(s.component, node, f"SSH · {data.get('config_file') or 'kubelet 설정 파일'}", s))
            for it in items:
                path = sk(it, node).get("path") or it.key
                if path in flat:
                    put(it.key, node, flat[path])

    elif service == "etcd":
        if static_snaps:  # 노드별 정적 파드 수집이 있으면 대표 파드 1개(etcd)는 쓰지 않는다
            snaps = [s for s in snaps if s.component != "etcd"]
        for s in snaps:
            data = s.data or {}
            if s.component == "etcd" or s.component.startswith(STATIC_POD_PREFIX):
                node = _static_node("etcd", s)
                flags = data.get("flags") or {}
                env: dict[str, str] = {}
                sources.append(_src(s.component, node, "K8S API · 정적 파드 플래그", s))
            else:
                node = s.component.split(":", 1)[1]
                flags = parse_cli_flags(data.get("exec_start") or data.get("ps_cmdline"))
                env = parse_env_text(data.get("env_content"))
                sources.append(_src(s.component, node, f"SSH · systemd env {data.get('env_file') or ''}".strip(), s))
            for it in items:
                keys = sk(it, node)
                if keys.get("flag") in flags:
                    put(it.key, node, flags[keys["flag"]])
                elif keys.get("env") in env:
                    put(it.key, node, env[keys["env"]])

    elif service == "containerd":
        for s in snaps:
            node = s.component.split(":", 1)[1]
            flat = (s.data or {}).get("flat") or {}
            sources.append(_src(s.component, node, f"SSH · {(s.data or {}).get('source_label') or 'containerd config'}", s))
            for it in items:
                for path in sk(it, node).get("paths") or []:
                    if path in flat:
                        put(it.key, node, flat[path])
                        break

    elif service == "cilium":
        for s in snaps:
            cm = (s.data or {}).get("data") or {}
            sources.append(_src(s.component, CLUSTER_NODE, "K8S API · kube-system/cilium-config", s))
            for it in items:
                k = sk(it, CLUSTER_NODE).get("key") or it.key
                if k in cm:
                    put(it.key, CLUSTER_NODE, cm[k])

    elif service == "linux":
        agent = [s for s in snaps if s.component.startswith("node_params:")]
        chosen = agent or [s for s in snaps if s.component.startswith("kernel_params:")]
        for s in chosen:
            node = s.component.split(":", 1)[1]
            is_agent = s.component.startswith("node_params:")
            params = ((s.data or {}).get("runtime") if is_agent else (s.data or {}).get("params")) or {}
            sources.append(_src(s.component, node, "노드 에이전트" if is_agent else "SSH 수집(sysctl)", s))
            for it in items:
                k = sk(it, node).get("key") or it.key
                if k in params:
                    put(it.key, node, params[k])

    elif service == "nic":
        for s in snaps:
            node = s.component.split(":", 1)[1]
            data = s.data or {}
            flat = data.get("flat") or {}
            sources.append(_src(s.component, node, f"NIC · {_NIC_SOURCE.get(str(data.get('source')), '수집')}", s))
            for it in items:
                k = sk(it, node).get("key") or it.key
                if k in flat:
                    put(it.key, node, flat[k])

    return {"values": values, "sources": sources}


def summarize(node_values: dict[str, str]) -> dict[str, Any]:
    """노드별 값 → 화면 요약. ``groups`` 는 값별 노드 목록(많은 값 먼저)."""
    groups: dict[str, list[str]] = {}
    for node, v in sorted(node_values.items()):
        groups.setdefault(v, []).append(node)
    ordered = sorted(groups.items(), key=lambda kv: (-len(kv[1]), kv[0]))
    return {
        "uniform": len(ordered) <= 1,
        "value": ordered[0][0] if ordered else None,
        "groups": [{"value": v, "nodes": nodes} for v, nodes in ordered],
        "node_count": len(node_values),
    }


def item_status(version_value: Optional[str], summary: dict[str, Any]) -> str:
    """unknown(값 없음) · mixed(노드마다 다름) · differs(버전 값과 다름) · same."""
    if not summary["groups"]:
        return "unknown"
    if not summary["uniform"]:
        # 노드 값 표기가 달라도(NIC 최대값이 노드마다 다름) 모두 버전 값과 같으면 같은 것으로 본다
        if version_value is not None and all(same_value(version_value, g["value"]) for g in summary["groups"]):
            return "same"
        return "mixed"
    if version_value is not None and not same_value(version_value, summary["value"]):
        return "differs"
    return "same"
