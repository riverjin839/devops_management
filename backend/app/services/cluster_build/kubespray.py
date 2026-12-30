"""Kubespray 태그에서 버전과 내려받을 것을 읽는다 — 새 릴리스, 컴포넌트 버전, 설치 파일 목록(D-379).

값은 ``roles/kubespray_defaults`` 의 Jinja 식이다. 받아 온 파일이라 **ansible 로 평가하지 않는다** —
lookup 같은 것으로 PEP 에서 코드가 돌 수 있다. 샌드박스 Jinja 에 필요한 필터만 넣어 푼다.
"""
from __future__ import annotations

import logging
import operator
import re
import time
from collections import OrderedDict
from typing import Any, Optional

import httpx
import yaml
from jinja2 import StrictUndefined, TemplateError, pass_context
from jinja2.runtime import Context
from jinja2.sandbox import SandboxedEnvironment

from app.services.cluster_build import BuildError
from app.services.cluster_build import repos as RP
from app.services.cluster_build import versions as V

_log = logging.getLogger(__name__)
REPO = "kubernetes-sigs/kubespray"
# 뒤의 파일이 앞의 값을 덮는다
_FILES = ("defaults/main/main.yml", "vars/main/main.yml", "vars/main/checksums.yml", "defaults/main/download.yml")
# v2.27 까지는 폴더 이름과 파일 위치가 다르다
_OLD_FILES = ("defaults/main/main.yml", "defaults/main/checksums.yml", "defaults/main/download.yml")
_MAX_BYTES = 3_000_000
_TAG = re.compile(r"v\d+\.\d+\.\d+")
_RELEASE = re.compile(r"/releases/tag/(v\d+\.\d+\.\d+)(?![\w.-])")

# (화면 이름, 변수). 앞의 값이 없는 태그는 그 줄을 비운다
COMPONENTS = [("containerd", "containerd_version"), ("runc", "runc_version"), ("crictl", "crictl_version"), ("etcd", "etcd_version"),
              ("CoreDNS", "coredns_version"), ("Calico", "calico_version"), ("Cilium", "cilium_version"), ("CNI plugins", "cni_version"),
              ("pause", "pod_infra_version"), ("NodeLocal DNS", "nodelocaldns_version"), ("Helm", "helm_version"), ("nerdctl", "nerdctl_version")]
# 버전을 고정할 수 있는 것 — (화면 이름, 변수, 체크섬 표). 체크섬이 있는 버전만 설치할 수 있다
PINS = [("containerd", "containerd_version", "containerd_archive_checksums"), ("runc", "runc_version", "runc_checksums"),
        ("etcd", "etcd_version", "etcd_binary_checksums"), ("Calico", "calico_version", "calicoctl_binary_checksums")]
_BASE_FILES = ["kubeadm", "kubelet", "kubectl", "containerd", "runc", "crictl", "nerdctl", "cni", "etcd"]
_BASE_IMAGES = ["pod_infra", "coredns", "nodelocaldns", "dnsautoscaler"]
_CNI = {"calico": (["calicoctl", "calico_crds"], ["calico_node", "calico_cni", "calico_policy"]),
        "cilium": (["ciliumcli"], ["cilium", "cilium_operator"]), "flannel": ([], ["flannel", "flannel_init"]), "kube-ovn": ([], ["kube_ovn_container"])}

_cache: "OrderedDict[str, dict[str, Any]]" = OrderedDict()      # 태그 파일은 바뀌지 않는다
_releases: dict[str, tuple[float, list[str]]] = {}


def _root(cfg: dict[str, Any]) -> str:
    return f"{RP.base(cfg, 'github.com')}/{REPO}"


def load(cfg: dict[str, Any], tag: str, transport: Optional[httpx.BaseTransport] = None) -> dict[str, Any]:
    """태그의 변수 모음(풀기 전)."""
    if not _TAG.fullmatch(tag):
        raise BuildError(422, f"Kubespray 버전이 아닙니다 — {tag[:20]}")
    old = V.parse(tag) < (2, 28, 0)
    url = f"{_root(cfg)}/raw/{tag}/roles/{'kubespray-defaults' if old else 'kubespray_defaults'}/"
    if url in _cache:
        _cache.move_to_end(url)
        return _cache[url]
    out: dict[str, Any] = {}
    try:
        with RP.client(cfg, transport) as http:
            for name in _OLD_FILES if old else _FILES:
                text = RP.get(cfg, http, url + name)
                if len(text) > _MAX_BYTES:
                    raise ValueError("파일이 너무 큽니다")
                out.update(yaml.safe_load(text) or {})
    except (httpx.HTTPError, ValueError, TypeError, yaml.YAMLError) as e:
        raise BuildError(502, f"{tag} 의 값을 읽을 수 없음 — {RP.why(e)}") from e
    _cache[url] = out
    while len(_cache) > 12:
        _cache.popitem(last=False)
    return out


def _version(value: Any, other: Any, op: str = "==") -> bool:
    ops = {"<": operator.lt, "<=": operator.le, ">": operator.gt, ">=": operator.ge, "==": operator.eq, "!=": operator.ne}
    num = lambda s: tuple(int(x) for x in re.findall(r"\d+", str(s))[:3])  # noqa: E731
    return ops[op](num(value), num(other))


class Values:
    """Jinja 식을 필요할 때만 푼다. ``over`` 는 kube_version·저장소 주소처럼 우리가 정하는 값."""

    def __init__(self, raw: dict[str, Any], over: dict[str, Any]) -> None:
        self.raw, self.over = raw, {"image_arch": "amd64", "ansible_system": "Linux", "ansible_architecture": "x86_64", **over}
        values = self

        class Lazy(Context):
            def resolve_or_missing(self, key: str) -> Any:
                if key in values.over or key in values.raw:
                    return values[key]
                return super().resolve_or_missing(key)

        env = SandboxedEnvironment(undefined=StrictUndefined)
        env.context_class = Lazy

        def as_list(name: str) -> Any:      # ansible 처럼 목록을 돌려준다 — 식이 [0] 으로 고른다
            made = env.filters[name]
            return pass_context(lambda ctx, *a, **kw: list(made(ctx, *a, **kw)))
        env.filters.update({name: as_list(name) for name in ("select", "reject", "selectattr", "map")})
        env.tests["version"] = _version
        env.filters.update({
            "dict2items": lambda m: [{"key": k, "value": v} for k, v in m.items()],
            "split": lambda s, sep=None: str(s).split(sep),
            "regex_replace": lambda s, pattern, to="": re.sub(pattern, to, str(s)),
            "ternary": lambda c, a, b: a if c else b,
        })
        self.env, self.depth = env, 0

    def __getitem__(self, key: str) -> Any:
        return self.render(self.over[key] if key in self.over else self.raw[key])

    def render(self, value: Any) -> Any:
        if isinstance(value, dict):
            return _LazyDict(self, value)
        if not isinstance(value, str) or ("{{" not in value and "{%" not in value):
            return value
        self.depth += 1
        try:
            if self.depth > 30:
                raise ValueError("값이 자기 자신을 가리킵니다")
            # ansible 처럼 문자열 안의 역참조(\\1)를 남긴다 — Jinja 는 그대로 두면 제어 문자로 읽는다
            return self.env.from_string(re.sub(r"\\(?=\d)", r"\\\\", value)).render().strip()
        finally:
            self.depth -= 1

    def text(self, key: str) -> Optional[str]:
        """풀 수 없으면 None — 태그마다 있는 변수가 다르다."""
        try:
            return str(self[key])
        except (TemplateError, KeyError, ValueError, TypeError, IndexError, AttributeError) as e:
            _log.debug("kubespray 값 %s 를 풀 수 없음: %s", key, e)
            return None


class _LazyDict(dict):
    def __init__(self, values: Values, raw: dict[str, Any]) -> None:
        super().__init__(raw)
        self._values = values

    def __getitem__(self, key: Any) -> Any:
        return self._values.render(super().__getitem__(key))


def _checksums(raw: dict[str, Any], name: str) -> list[str]:
    return [str(k) for k in ((raw.get(name) or {}).get("amd64") or {})]


def k8s_versions(raw: dict[str, Any]) -> list[str]:
    """이 태그가 설치하는 K8S — 마이너마다 최신 패치, 높은 것부터."""
    latest: dict[tuple[int, int], str] = {}
    for k in _checksums(raw, "kubelet_checksums"):
        v = V.parse(k)
        if v and (v[:2] not in latest or v > V.parse(latest[v[:2]])):
            latest[v[:2]] = V.clean(k)
    return [latest[m] for m in sorted(latest, reverse=True)]


def _values(raw: dict[str, Any], k8s: str, over: Optional[dict[str, str]] = None) -> Values:
    # v2.27 까지의 체크섬 표는 v 를 붙인 키를 쓴다
    prefix = "v" if any(k.startswith("v") for k in _checksums(raw, "kubelet_checksums")) else ""
    return Values(raw, {**(over or {}), "kube_version": prefix + V.clean(k8s)})


def components(raw: dict[str, Any], k8s: str) -> list[dict[str, Optional[str]]]:
    values = _values(raw, k8s)
    return [{"name": name, "version": (values.text(var) or "").lstrip("v") or None} for name, var in COMPONENTS]


def pin_options(raw: dict[str, Any], k8s: str) -> list[dict[str, Any]]:
    values, out = _values(raw, k8s), []
    for name, var, table in PINS:
        default = values.text(var)
        have = _checksums(raw, table)
        if name == "etcd" and default:          # etcd 는 K8S 마이너가 정한 계열 안에서만 바꾼다
            have = [x for x in have if (V.parse(x) or (0,))[:2] == (V.parse(default) or (1,))[:2]]
        if default and have:
            out.append({"name": name, "default": default.lstrip("v"), "options": have[:8]})
    return out


def pin_rows(pins: dict[str, str]) -> list[str]:
    """고른 버전만 extra vars 줄로."""
    by_name = {name: var for name, var, _ in PINS}
    bad = [n for n, v in pins.items() if n not in by_name or not re.fullmatch(r"v?\d+\.\d+\.\d+", v)]
    if bad:
        raise BuildError(422, f"고정할 수 없는 버전입니다 — {bad[0][:30]}")
    return [f'{by_name[n]}: "{v}"' for n, v in pins.items()]


def artifacts(cfg: dict[str, Any], raw: dict[str, Any], k8s: str, cni: str, pins: dict[str, str]) -> list[dict[str, str]]:
    """설치할 때 내려받는 주요 파일·이미지 — 저장소 설정을 반영한 주소."""
    by_name = {name: var for name, var, _ in PINS}
    values = _values(raw, k8s, {**RP.variables(cfg), **{by_name[n]: v for n, v in pins.items() if n in by_name}})
    files, images = _CNI.get(cni, ([], []))
    out = []
    for key in [*_BASE_FILES, *files]:
        if url := values.text(f"{key}_download_url"):
            out.append({"name": key, "kind": "file", "ref": url})
    for key in [*_BASE_IMAGES, *images]:
        repo, tag = values.text(f"{key}_image_repo"), values.text(f"{key}_image_tag")
        if repo and tag:
            out.append({"name": key, "kind": "image", "ref": f"{repo}:{tag}"})
    if repo := values.text("kube_image_repo"):
        out += [{"name": n, "kind": "image", "ref": f"{repo}/{n}:v{V.clean(k8s)}"} for n in ("kube-apiserver", "kube-controller-manager", "kube-scheduler", "kube-proxy")]
    return out


def releases(cfg: dict[str, Any], transport: Optional[httpx.BaseTransport] = None, *, fresh: bool = False) -> list[str]:
    """Kubespray 릴리스 태그(새 것부터). 1시간 동안 다시 읽지 않는다."""
    url = f"{_root(cfg)}/releases.atom"
    if not fresh and url in _releases and time.monotonic() - _releases[url][0] < 3600:
        return _releases[url][1]
    try:
        with RP.client(cfg, transport) as http:
            tags = set(_RELEASE.findall(RP.get(cfg, http, url)))
    except (httpx.HTTPError, ValueError) as e:
        raise BuildError(502, f"릴리스 목록을 읽을 수 없음 — {RP.why(e)}") from e
    found = sorted(tags, key=lambda t: V.parse(t), reverse=True)
    _releases[url] = (time.monotonic(), found)
    return found


def new_releases(cfg: dict[str, Any], transport: Optional[httpx.BaseTransport] = None, *, fresh: bool = False) -> list[dict[str, str]]:
    """버전 표에 없고 표의 가장 높은 것보다 새 릴리스 — 태그의 체크섬에서 K8S 범위를 읽는다."""
    have = [V.parse(r["kubespray"]) for r in cfg["versions"]]
    out = []
    for tag in [t for t in releases(cfg, transport, fresh=fresh) if V.parse(t) > max(have, default=(0, 0, 0))][:5]:
        ks = [V.parse(k) for k in _checksums(load(cfg, tag, transport), "kubelet_checksums")]
        if ks:
            out.append({"kubespray": tag, "k8s_min": ".".join(map(str, min(ks))), "k8s_max": ".".join(map(str, max(ks)))})
    return out
