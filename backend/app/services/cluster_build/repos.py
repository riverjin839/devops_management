"""설치에 필요한 것을 받는 곳 — ``직접``(원본) · ``Nexus``(프록시). 주소 계산, Nexus 에서 찾기, 받아지는지 확인(D-378).

접속이 안 돼도 방식을 저절로 바꾸지 않는다 — 폐쇄망에서 외부를 두드리지 않게.
"""
from __future__ import annotations

import json
import re
import ssl
from typing import Any, Optional
from urllib.parse import urlsplit

import httpx

from app.services import secret_box
from app.services.cluster_build import BuildError

# (원본, 종류, Kubespray 변수, 받아지는지 볼 것)
ORIGINS: list[tuple[str, str, str, str]] = [
    ("registry.k8s.io", "image", "kube_image_repo", "pause:3.10"),
    ("quay.io", "image", "quay_image_repo", "coreos/etcd:v3.5.0"),
    ("docker.io", "image", "docker_image_repo", "library/alpine:3.20"),
    ("ghcr.io", "image", "github_image_repo", "kube-vip/kube-vip:v0.8.0"),
    ("github.com", "file", "github_url", "kubernetes-sigs/kubespray/releases.atom"),
    ("dl.k8s.io", "file", "dl_k8s_io_url", "release/stable.txt"),
    ("get.helm.sh", "file", "get_helm_url", "helm-latest-version"),
    ("storage.googleapis.com", "file", "storage_googleapis_url", "kubernetes-release/release/stable.txt"),
    ("helm.cilium.io", "chart", "cilium_install_extra_flags", "index.yaml"),
]
_KIND = {o: k for o, k, _, _ in ORIGINS}
# 값은 extra vars 에 그대로 들어간다 — 따옴표·공백·중괄호(Jinja)를 받지 않는다
_IMAGE = re.compile(r"[A-Za-z0-9.-]+(:\d+)?(/[A-Za-z0-9._-]+)*")
_URL = re.compile(r"https?://[A-Za-z0-9.-]+(:\d+)?(/[A-Za-z0-9._~%-]+)*")
_HUB = {"docker.io": "registry-1.docker.io", "registry-1.docker.io": "docker.io", "index.docker.io": "docker.io"}
_ACCEPT = ", ".join(["application/vnd.oci.image.index.v1+json", "application/vnd.oci.image.manifest.v1+json",
                     "application/vnd.docker.distribution.manifest.list.v2+json", "application/vnd.docker.distribution.manifest.v2+json"])
TIMEOUT = 15.0


def check_address(origin: str, value: str) -> str:
    value = value.strip().rstrip("/")
    if value and not (_IMAGE if _KIND[origin] == "image" else _URL).fullmatch(value):
        raise ValueError(f"{origin} 주소를 읽을 수 없습니다 — {'nexus.example.com/docker-quay' if _KIND[origin] == 'image' else 'https://nexus.example.com/repository/raw-github'} 모양")
    return value


def mirrored(cfg: dict[str, Any], origin: str) -> str:
    """Nexus 방식에서 이 원본에 넣은 주소. 없으면 빈 글."""
    return (cfg["repos"].get(origin) or "") if cfg["repo_mode"] == "nexus" else ""


def base(cfg: dict[str, Any], origin: str) -> str:
    """이 원본 대신 쓸 주소 — 이미지는 ``host/경로``, 파일은 URL."""
    return mirrored(cfg, origin) or (origin if _KIND[origin] == "image" else f"https://{origin}")


def via_mirror(cfg: dict[str, Any], kind: str) -> bool:
    """새 노드가 원본 이름 그대로 받는 이미지 — containerd 미러가 돌려 주므로 PEP 가 바꾸지도, 확인하지도 않는다."""
    return kind == "image" and cfg["repo_mode"] == "nexus" and cfg["node_images"] == "origin"


def variables(cfg: dict[str, Any]) -> dict[str, str]:
    """Kubespray 변수 — 바꿔 받는 원본만. 직접 방식이면 비어 있다(Kubespray 기본값)."""
    return {var: value for origin, kind, var, _ in ORIGINS if kind != "chart" and not via_mirror(cfg, kind) and (value := mirrored(cfg, origin))}


def extra_rows(cfg: dict[str, Any], cni: str) -> list[str]:
    rows = [f"{k}: {json.dumps(v)}" for k, v in variables(cfg).items()]
    if cni == "cilium" and (chart := mirrored(cfg, "helm.cilium.io")):
        rows.append(f"cilium_install_extra_flags: {json.dumps('--repository ' + chart)}")
    return rows


# ── 요청 ─────────────────────────────────────────────────────────────────────

def client(cfg: dict[str, Any], transport: Optional[httpx.BaseTransport] = None) -> httpx.Client:
    verify: Any = bool(cfg["nexus_verify_tls"])
    cas = [c for c in (cfg["nexus_ca_cert"], cfg["ca_cert"]) if c.strip()]
    if verify and cas:
        verify = ssl.create_default_context()
        for ca in cas:
            verify.load_verify_locations(cadata=ca)
    return httpx.Client(verify=verify, timeout=TIMEOUT, follow_redirects=True, transport=transport)


def auth(cfg: dict[str, Any], url: str) -> Optional[tuple[str, str]]:
    """Nexus 계정은 Nexus 로만 보낸다."""
    if not (cfg["nexus_user"] and cfg["nexus_password_encrypted"] and cfg["nexus_url"]):
        return None
    at, want = urlsplit(url), urlsplit(cfg["nexus_url"])
    if at.hostname != want.hostname or (want.scheme == "https" and at.scheme != "https"):
        return None
    return cfg["nexus_user"], secret_box.decrypt(cfg["nexus_password_encrypted"]) or ""


def why(e: Exception) -> str:
    if isinstance(e, httpx.HTTPStatusError):
        return f"HTTP {e.response.status_code}"
    if isinstance(e, httpx.TimeoutException):
        return "시간 초과"
    if isinstance(e, httpx.TransportError):
        return f"접속할 수 없음 — {str(e)[:150]}"
    return str(e)[:200]


def get(cfg: dict[str, Any], http: httpx.Client, url: str) -> str:
    r = http.get(url, auth=auth(cfg, url) or httpx.USE_CLIENT_DEFAULT)
    r.raise_for_status()
    return r.text


def _head_file(cfg: dict[str, Any], http: httpx.Client, url: str) -> None:
    with http.stream("GET", url, auth=auth(cfg, url) or httpx.USE_CLIENT_DEFAULT) as r:    # 본문은 받지 않는다
        r.raise_for_status()


def image_url(ref: str) -> str:
    """``host/경로:태그`` → 그 이미지의 manifest 주소."""
    host, _, rest = ref.partition("/")
    name, _, tag = rest.rpartition(":")
    if host == "docker.io":
        host, name = _HUB[host], name if "/" in name else f"library/{name}"
    return f"https://{host}/v2/{name}/manifests/{tag}"


def _head_image(cfg: dict[str, Any], http: httpx.Client, ref: str) -> None:
    url, headers = image_url(ref), {"Accept": _ACCEPT}
    r = http.head(url, headers=headers, auth=auth(cfg, url) or httpx.USE_CLIENT_DEFAULT)
    challenge = r.headers.get("www-authenticate", "")
    if r.status_code == 401 and challenge.lower().startswith("bearer "):
        ask = dict(re.findall(r'(\w+)="([^"]*)"', challenge))
        realm = ask.pop("realm", "")
        got = http.get(realm, params=ask, auth=auth(cfg, realm) or httpx.USE_CLIENT_DEFAULT)
        got.raise_for_status()
        token = got.json().get("token") or got.json().get("access_token")
        r = http.head(url, headers={**headers, "Authorization": f"Bearer {token}"})
    r.raise_for_status()


def probe_ref(cfg: dict[str, Any], http: httpx.Client, kind: str, ref: str) -> Optional[str]:
    """받을 수 없으면 사유."""
    try:
        (_head_image if kind == "image" else _head_file)(cfg, http, ref)
    except (httpx.HTTPError, ValueError) as e:
        return why(e)
    return None


def check_origins(cfg: dict[str, Any], transport: Optional[httpx.BaseTransport] = None) -> list[dict[str, Any]]:
    """원본마다 지금 설정의 주소에서 하나씩 받아 본다(PEP 에서). ``ok`` 가 None 이면 확인하지 않은 것."""
    out = []
    with client(cfg, transport) as http:
        for origin, kind, var, sample in ORIGINS:
            # 실행 클러스터도 원본 이름을 쓰면 Nexus 주소로 받는 곳이 없다
            if via_mirror(cfg, kind) and cfg["runner_images"] == "origin":
                out.append({"origin": origin, "ok": None, "error": None})
                continue
            error = probe_ref(cfg, http, "image" if kind == "image" else "file", f"{base(cfg, origin)}/{sample}")
            out.append({"origin": origin, "ok": not error, "error": error})
    return out


def discover(cfg: dict[str, Any], transport: Optional[httpx.BaseTransport] = None) -> dict[str, str]:
    """Nexus 의 프록시 저장소를 원본 주소로 맞춰 본다."""
    if not cfg["nexus_url"]:
        raise BuildError(422, "Nexus 주소를 넣고 저장하세요")
    try:
        with client(cfg, transport) as http:
            rows = json.loads(get(cfg, http, f"{cfg['nexus_url']}/service/rest/v1/repositories"))
    except (httpx.HTTPError, ValueError) as e:
        raise BuildError(502, f"Nexus 저장소 목록을 읽을 수 없음 — {why(e)}") from e
    netloc = urlsplit(cfg["nexus_url"]).netloc
    found: dict[str, str] = {}
    for r in rows if isinstance(rows, list) else []:
        remote = ((r.get("attributes") or {}).get("proxy") or {}).get("remoteUrl") or ""
        host = urlsplit(remote).hostname or ""
        host = host if host in _KIND else _HUB.get(host, host)
        kind, fmt, name = _KIND.get(host), r.get("format"), r.get("name") or ""
        if r.get("type") != "proxy" or not kind or fmt not in {"image": ("docker",), "file": ("raw",), "chart": ("helm", "raw")}[kind]:
            continue
        # Docker 는 경로 방식 주소를 먼저 넣는다. 포트 방식이면 화면에서 고친다
        value = f"{netloc}/{name}" if kind == "image" else f"{cfg['nexus_url']}/repository/{name}"
        if (_IMAGE if kind == "image" else _URL).fullmatch(value):
            found.setdefault(host, value)
    return found
