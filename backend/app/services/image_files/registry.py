"""OCI 레지스트리 읽기 — 이미지 이름 해석, 계정 고르기, manifest·blob 요청."""
from __future__ import annotations

import base64
import hashlib
import json
import re
import ssl
from contextlib import contextmanager
from dataclasses import dataclass
from typing import Any, Iterator, Optional
from urllib.parse import urlsplit

import httpx

from app.services import secret_box
from app.services.image_files.settings import REGISTRY

_INDEX = ("application/vnd.oci.image.index.v1+json", "application/vnd.docker.distribution.manifest.list.v2+json")
_MANIFEST = ("application/vnd.oci.image.manifest.v1+json", "application/vnd.docker.distribution.manifest.v2+json")
_ACCEPT = ", ".join(_INDEX + _MANIFEST)
_JSON_MAX = 8 * 1024 * 1024
_TIMEOUT = httpx.Timeout(30.0, connect=10.0)
_HUB_ALIASES = {"index.docker.io", "registry-1.docker.io"}


class ImageFilesError(Exception):
    """화면에 그대로 보일 실패 사유."""

    def __init__(self, message: str, status: int = 502) -> None:
        super().__init__(message)
        self.status = status


class NotInRegistry(ImageFilesError):
    pass


@dataclass(frozen=True)
class Ref:
    host: str
    repo: str
    tag: str
    digest: Optional[str]


def parse_ref(image: str) -> Ref:
    name, _, digest = image.strip().partition("@")
    host, slash, rest = name.partition("/")
    if not slash or not ("." in host or ":" in host or host == "localhost"):
        host, rest = "docker.io", name
    if host in _HUB_ALIASES:
        host = "docker.io"
    repo, colon, tag = rest.partition(":")
    if host == "docker.io" and "/" not in repo:
        repo = f"library/{repo}"
    if not re.fullmatch(r"[a-z0-9]+([._/-]+[a-z0-9]+)*", repo):
        raise ImageFilesError(f"이미지 이름을 읽을 수 없습니다: {image}", 422)
    return Ref(host.lower(), repo, tag if colon else "latest", digest or None)


def pull_credentials(secret: dict[str, Any], ref: Ref) -> Optional[tuple[str, str]]:
    """imagePullSecret 하나에서 이 이미지에 맞는 계정. 경로까지 적힌 항목이 먼저다(kubelet 과 같은 순서)."""
    data = secret.get("data") or {}
    raw = data.get(".dockerconfigjson") or data.get(".dockercfg")
    if not raw:
        return None
    try:
        doc = json.loads(base64.b64decode(raw))
        auths = doc.get("auths", {}) if ".dockerconfigjson" in data else doc
        for key in sorted(auths, key=len, reverse=True):
            bare = re.sub(r"^https?://", "", key).rstrip("/")
            bare = re.sub(r"/v[12]$", "", bare)
            host, _, path = bare.partition("/")
            host = "docker.io" if host in _HUB_ALIASES else host.lower()
            if host != ref.host or (path and not f"{ref.repo}/".startswith(f"{path}/")):
                continue
            entry = auths[key]
            if entry.get("auth"):
                user, _, password = base64.b64decode(entry["auth"]).decode().partition(":")
            else:
                user, password = entry.get("username") or "", entry.get("password") or ""
            if user:
                return user, password
    except (ValueError, AttributeError, TypeError):
        return None
    return None


class Registry:
    """이미지 하나를 읽는 연결. 설정에 이 레지스트리의 주소가 있으면 그쪽으로만 간다."""

    def __init__(self, ref: Ref, cfg: dict[str, Any], pull: Optional[tuple[str, str]],
                 transport: Optional[httpx.BaseTransport] = None) -> None:
        row = next((r for r in cfg["registries"] if r["host"] == ref.host), REGISTRY)
        at = urlsplit(row["url"] or f"https://{'registry-1.docker.io' if ref.host == 'docker.io' else ref.host}")
        self.ref, self.secure = ref, at.scheme == "https"
        self.netloc = at.netloc
        self.path = f"{at.path.strip('/')}/{ref.repo}".strip("/")
        self.base = f"{at.scheme}://{at.netloc}/v2/{self.path}"
        if row["user"] and row["password_encrypted"]:
            self.creds: Optional[tuple[str, str]] = (row["user"], secret_box.decrypt(row["password_encrypted"]) or "")
        else:
            # 파드의 계정은 원본 레지스트리 것이라 대신 쓰는 주소로는 보내지 않는다
            self.creds = None if row["url"] else pull
        verify: Any = row["verify_tls"]
        if verify and row["ca_cert"]:
            verify = ssl.create_default_context()
            verify.load_verify_locations(cadata=row["ca_cert"])
        self.http = httpx.Client(verify=verify, timeout=_TIMEOUT, follow_redirects=True, transport=transport)
        self._authorization: Optional[str] = None

    def __enter__(self) -> "Registry":
        return self

    def __exit__(self, *_: Any) -> None:
        self.http.close()

    @contextmanager
    def _open(self, path: str, accept: str = "*/*") -> Iterator[httpx.Response]:
        url = f"{self.base}/{path}"
        try:
            for attempt in (0, 1):
                headers = {"Accept": accept, "Accept-Encoding": "identity"}
                if self._authorization:
                    headers["Authorization"] = self._authorization
                with self.http.stream("GET", url, headers=headers) as r:
                    if r.status_code == 401 and attempt == 0:
                        self._authorization = self._authorize(r.headers.get("www-authenticate", ""))
                        continue
                    self._check(r)
                    yield r
                    return
        except httpx.TransportError as e:
            # 레이어는 다른 저장소로 넘겨 주는 레지스트리가 많다 — 막힌 곳이 어디인지 보인다
            at = e.request.url.host
            why = "응답 시간 초과" if isinstance(e, httpx.TimeoutException) else f"접속할 수 없음 — {str(e)[:150]}"
            via = "" if self.netloc.startswith(at) else f"{self.netloc} 가 넘긴 "
            raise ImageFilesError(f"{via}{at} {why}") from e
        except httpx.HTTPError as e:
            raise ImageFilesError(f"{self.netloc} 오류 — {str(e)[:150]}") from e

    def _check(self, r: httpx.Response) -> None:
        if r.status_code in (401, 403):
            why = "계정이 거부됨" if self.creds else "파드에 이 레지스트리의 imagePullSecret 이 없음 — 설정에 계정을 넣으세요"
            raise ImageFilesError(f"{self.netloc}/{self.path} 를 읽을 권한 없음({why})")
        if r.status_code == 404:
            raise NotInRegistry(f"{self.netloc}/{self.path} 에 이 이미지가 없음", 404)
        if r.status_code == 429:
            raise ImageFilesError(f"{self.netloc} 요청 한도를 넘음 — 잠시 뒤 다시 시도하세요")
        if r.status_code != 200:
            raise ImageFilesError(f"{self.netloc} 오류 — HTTP {r.status_code}")

    def _authorize(self, challenge: str) -> Optional[str]:
        kind = challenge.split(" ", 1)[0].lower()
        if kind == "basic":
            return self._basic()
        if kind != "bearer":
            return None
        ask = {k: quoted or plain for k, quoted, plain in re.findall(r'(\w+)=(?:"([^"]*)"|([^",\s]+))', challenge)}
        realm = ask.pop("realm", "")
        if urlsplit(realm).scheme != "https" and self.secure:
            raise ImageFilesError(f"{self.netloc} 의 토큰 주소가 HTTPS 가 아님")
        headers = {"Authorization": self._basic()} if self.creds else {}
        r = self.http.get(realm, headers=headers, params={
            **({"service": ask["service"]} if ask.get("service") else {}), "scope": f"repository:{self.path}:pull"})
        if r.status_code in (401, 403) and self.creds:
            raise ImageFilesError(f"{self.netloc} 가 계정을 거부함")
        if r.status_code != 200:
            return None
        try:
            body = r.json()
            token = body.get("token") or body.get("access_token")
        except (ValueError, AttributeError):
            token = None
        return f"Bearer {token}" if token else None

    def _basic(self) -> Optional[str]:
        return "Basic " + base64.b64encode(":".join(self.creds).encode()).decode() if self.creds else None

    def _json(self, path: str, digest: Optional[str], accept: str = "*/*") -> dict[str, Any]:
        body = bytearray()
        with self._open(path, accept) as r:
            for chunk in r.iter_raw():
                body += chunk
                if len(body) > _JSON_MAX:
                    raise ImageFilesError(f"{self.netloc} 의 이미지 정보가 너무 큼")
        if digest and digest.startswith("sha256:") and hashlib.sha256(body).hexdigest() != digest[7:]:
            raise ImageFilesError(f"{self.netloc} 가 준 이미지 정보의 digest 가 다름")
        try:
            doc = json.loads(bytes(body))
        except ValueError:
            doc = None
        if not isinstance(doc, dict):
            raise ImageFilesError(f"{self.netloc} 가 이미지 정보를 주지 않음 — 레지스트리 주소를 확인하세요")
        return doc

    def manifest(self, arch: str) -> tuple[dict[str, Any], bool]:
        """(이 노드 아키텍처의 manifest, 실행 중인 digest 로 읽었나). digest 가 지워졌으면 태그로 읽는다."""
        exact = bool(self.ref.digest)
        try:
            doc = self._json(f"manifests/{self.ref.digest or self.ref.tag}", self.ref.digest, _ACCEPT)
        except NotInRegistry:
            if not exact:
                raise
            doc, exact = self._json(f"manifests/{self.ref.tag}", None, _ACCEPT), False
        if "manifests" in doc:
            found = next((m["digest"] for m in doc["manifests"]
                          if (m.get("platform") or {}).get("os") == "linux" and m["platform"].get("architecture") == arch), None)
            if not found:
                raise ImageFilesError(f"이 이미지에 linux/{arch} 용이 없음", 422)
            doc = self._json(f"manifests/{found}", found, _ACCEPT)
        if not isinstance(doc.get("layers"), list):
            raise ImageFilesError("지원하지 않는 이미지 형식(manifest v1)", 422)
        return doc, exact

    def config(self, manifest: dict[str, Any]) -> dict[str, Any]:
        digest = manifest["config"]["digest"]
        return self._json(f"blobs/{digest}", digest)

    @contextmanager
    def blob(self, digest: str) -> Iterator[Iterator[bytes]]:
        with self._open(f"blobs/{digest}") as r:
            yield r.iter_raw(64 * 1024)
