"""사내 GitLab 연동 — 연결 설정과 REST(v4) 클라이언트.

설정은 AppSetting ``gitlab_integration`` 한 행이다. 토큰은 ``secret_box`` 로 암호화해 ``token_encrypted`` 에만 두고
화면·로그·감사 기록에는 저장 여부만 남긴다. 저장된 토큰이 다른 서버로 나가지 않게, 주소를 바꾸거나 인증서 확인을 끌 때는
토큰을 다시 입력해야 한다. 리다이렉트도 따라가지 않는다.
"""
from __future__ import annotations

import asyncio
import re
import ssl
from typing import Any, Optional
from urllib.parse import quote, urlsplit

import httpx
from sqlalchemy.orm import Session

from app.models.app_setting import AppSetting
from app.services import secret_box

SETTINGS_KEY = "gitlab_integration"
CLUSTER_SLOT = "{cluster}"
DEFAULTS: dict[str, Any] = {
    "enabled": False, "base_url": "", "project": "", "branch_pattern": f"cluster/{CLUSTER_SLOT}", "path": "inspector",
    "work_prefix": "pep", "verify_tls": True, "ca_cert_pem": "", "token_encrypted": None,
}
ACCESS_LABEL = {10: "Guest", 15: "Planner", 20: "Reporter", 30: "Developer", 40: "Maintainer", 50: "Owner"}
MAX_FILES = 2000
MAX_COMMITS = 1000
MAX_BLOB_BYTES = 256 * 1024
_CONCURRENCY = 8
_PROJECT_RE = re.compile(r"^[\w.-]+(/[\w.-]+)+$|^\d+$")
_PATH_RE = re.compile(r"^[\w.-]+(/[\w.-]+)*$")


class GitLabError(Exception):
    """화면에 그대로 보여 줄 사유."""


# ── 설정 ──────────────────────────────────────────────────────────────────────

def _row(db: Session) -> Optional[AppSetting]:
    return db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()


def load_config(db: Session) -> dict[str, Any]:
    row = _row(db)
    return {**DEFAULTS, **(row.value if row and isinstance(row.value, dict) else {})}


def view(cfg: dict[str, Any]) -> dict[str, Any]:
    out = {k: v for k, v in cfg.items() if k in DEFAULTS and k != "token_encrypted"}
    return {**out, "has_token": bool(cfg.get("token_encrypted"))}


def _clean_url(raw: str) -> str:
    url = raw.strip().rstrip("/")
    if not url:
        return ""
    p = urlsplit(url)
    if p.scheme not in ("http", "https") or not p.hostname:
        raise ValueError("주소는 https://gitlab.example.com 형식이어야 합니다.")
    if p.username or p.password or p.query or p.fragment:
        raise ValueError("주소에 계정·쿼리를 넣을 수 없습니다.")
    return url


def _bad_ref(ref: str) -> bool:
    return (not re.fullmatch(r"[\w./-]+", ref) or ".." in ref or "//" in ref or ref.startswith(("/", "-", "."))
            or ref.endswith(("/", ".", ".lock")) or "/." in ref)


def _tls_context(pem: str) -> ssl.SSLContext:
    ctx = ssl.create_default_context()
    ctx.load_verify_locations(cadata=pem)
    return ctx


def merge_config(cfg: dict[str, Any], patch: dict[str, Any]) -> dict[str, Any]:
    """``patch`` 를 검사해 합친다. ``token`` 은 없으면 그대로 두고 빈 문자열이면 지운다."""
    out = dict(cfg)
    for key in ("enabled", "verify_tls"):
        if patch.get(key) is not None:
            out[key] = bool(patch[key])
    if patch.get("base_url") is not None:
        out["base_url"] = _clean_url(patch["base_url"])
    if patch.get("project") is not None:
        out["project"] = patch["project"].strip().strip("/")
        if out["project"] and not _PROJECT_RE.match(out["project"]):
            raise ValueError("프로젝트는 그룹/프로젝트 경로 또는 숫자 ID 여야 합니다.")
    if patch.get("branch_pattern") is not None:
        out["branch_pattern"] = patch["branch_pattern"].strip()
        if out["branch_pattern"].count(CLUSTER_SLOT) != 1:
            raise ValueError(f"브랜치 이름에는 {CLUSTER_SLOT} 가 한 번 들어가야 합니다.")
        if _bad_ref(out["branch_pattern"].replace(CLUSTER_SLOT, "x")):
            raise ValueError("브랜치 이름에 쓸 수 없는 글자가 있습니다.")
    if patch.get("work_prefix") is not None:
        out["work_prefix"] = patch["work_prefix"].strip().strip("/")
        if _bad_ref(out["work_prefix"]):
            raise ValueError("작업 브랜치 이름에 쓸 수 없는 글자가 있습니다.")
    if patch.get("path") is not None:
        out["path"] = patch["path"].strip().strip("/")
        if out["path"] and (not _PATH_RE.match(out["path"]) or ".." in out["path"]):
            raise ValueError("폴더 경로에 쓸 수 없는 글자가 있습니다.")
    if patch.get("ca_cert_pem") is not None:
        out["ca_cert_pem"] = patch["ca_cert_pem"].strip()
        if out["ca_cert_pem"]:
            try:
                _tls_context(out["ca_cert_pem"])
            except (ssl.SSLError, ValueError):
                raise ValueError("사내 인증서는 -----BEGIN CERTIFICATE----- 로 시작하는 올바른 PEM 이어야 합니다.") from None
    token = patch.get("token")
    if token is not None:
        out["token_encrypted"] = secret_box.encrypt(token.strip())
    elif cfg.get("token_encrypted") and (
            out["base_url"] != cfg["base_url"] or (cfg["verify_tls"] and not out["verify_tls"])):
        raise ValueError("주소를 바꾸거나 인증서 확인을 끄려면 토큰을 다시 입력해야 합니다.")
    if out["enabled"] and not (out["base_url"] and out["project"] and out["token_encrypted"]):
        raise ValueError("사용하려면 주소·프로젝트·토큰을 모두 넣어야 합니다.")
    return out


def save_config(db: Session, patch: dict[str, Any]) -> tuple[dict[str, Any], list[str]]:
    old = load_config(db)
    new = merge_config(old, patch)
    row = _row(db)
    if row is None:
        db.add(AppSetting(key=SETTINGS_KEY, value=new))
    else:
        row.value = new
    db.commit()
    return new, sorted(k.replace("token_encrypted", "token") for k in new if new[k] != old.get(k))


def cluster_slug(name: str) -> str:
    return re.sub(r"[^\w.-]+", "-", name).strip("-.")


def branch_for(cfg: dict[str, Any], cluster_name: str) -> str:
    slug = cluster_slug(cluster_name)
    branch = cfg["branch_pattern"].replace(CLUSTER_SLOT, slug)
    if not slug or _bad_ref(branch):
        raise GitLabError(f"클러스터 이름 「{cluster_name}」 로 브랜치 이름을 만들 수 없습니다.")
    return branch


def _message(r: httpx.Response) -> str:
    """GitLab 이 쓰기를 거절한 사유 — 문자열·목록·필드별 dict 로 온다."""
    try:
        body = r.json()
    except ValueError:
        return ""
    msg = body.get("message") or body.get("error") if isinstance(body, dict) else None
    if isinstance(msg, dict):
        msg = [f"{k}: {v}" for k, v in msg.items()]
    return " ".join(("; ".join(map(str, msg)) if isinstance(msg, list) else str(msg or "")).split())[:200]


# ── 클라이언트 ────────────────────────────────────────────────────────────────

class GitLabClient:
    """프로젝트 하나를 다룬다. 실패는 전부 ``GitLabError``."""

    def __init__(self, cfg: dict[str, Any], *, transport: Optional[httpx.AsyncBaseTransport] = None):
        try:
            token = secret_box.decrypt(cfg.get("token_encrypted"))
        except ValueError:
            raise GitLabError("저장된 토큰을 풀 수 없습니다 — 설정에서 다시 입력하세요.") from None
        if not (cfg["base_url"] and cfg["project"] and token):
            raise GitLabError("주소·프로젝트·토큰이 설정되지 않았습니다.")
        verify: Any = cfg["verify_tls"]
        if verify and cfg["ca_cert_pem"]:
            verify = _tls_context(cfg["ca_cert_pem"])
        self._http = httpx.AsyncClient(
            base_url=f"{cfg['base_url']}/api/v4/", headers={"PRIVATE-TOKEN": token}, verify=verify,
            timeout=httpx.Timeout(20.0, connect=5.0), follow_redirects=False, transport=transport)
        self._project = f"projects/{quote(cfg['project'], safe='')}"

    async def __aenter__(self) -> "GitLabClient":
        return self

    async def __aexit__(self, *_: Any) -> None:
        await self._http.aclose()

    async def _get(self, path: str, params: Optional[dict[str, Any]] = None, *, ok404: bool = False) -> Optional[httpx.Response]:
        """404 는 ``ok404`` 일 때 ``None``."""
        return await self._send("GET", path, params=params, ok404=ok404)

    async def _send(self, method: str, path: str, *, params: Optional[dict[str, Any]] = None, json: Any = None,
                    ok404: bool = False) -> Optional[httpx.Response]:
        try:
            r = await self._http.request(method, path, params=params, json=json)
        except httpx.TimeoutException:
            raise GitLabError("GitLab 응답 시간 초과") from None
        except httpx.HTTPError as e:
            if "CERTIFICATE_VERIFY_FAILED" in str(e):
                raise GitLabError("GitLab 인증서를 확인할 수 없습니다 — 사내 인증서(CA)를 넣으세요.") from None
            raise GitLabError(f"GitLab 에 연결할 수 없습니다: {str(e)[:200] or type(e).__name__}") from None
        if r.is_success:
            return r
        if r.status_code == 404 and ok404:
            return None
        reason = {401: "토큰이 틀렸거나 만료됨", 403: "토큰 권한 부족", 404: "프로젝트를 찾을 수 없음", 429: "요청이 너무 많음"}
        if r.is_redirect:
            raise GitLabError(f"GitLab 이 다른 주소로 넘깁니다({r.status_code}) — 주소를 확인하세요.")
        if method != "GET" and r.status_code == 403:
            raise GitLabError("토큰으로 쓸 수 없음 — api 범위와 Developer 이상 역할이 필요합니다. (HTTP 403)")
        why = _message(r) if method != "GET" and r.status_code != 401 else ""
        raise GitLabError(f"{why or reason.get(r.status_code, 'GitLab 오류')} (HTTP {r.status_code})")

    async def _json(self, path: str, params: Optional[dict[str, Any]] = None, *, ok404: bool = False) -> Any:
        r = await self._get(path, params, ok404=ok404)
        if r is None:
            return None
        try:
            return r.json()
        except ValueError:
            raise GitLabError("GitLab API 응답이 아닙니다 — 주소를 확인하세요.") from None

    async def project(self) -> dict[str, Any]:
        return await self._json(self._project)

    async def version(self) -> Optional[str]:
        """권한에 따라 막힐 수 있는 부가 정보라 실패해도 연결 확인을 깨지 않는다."""
        try:
            return (await self._json("version", ok404=True) or {}).get("version")
        except GitLabError:
            return None

    async def token_info(self) -> dict[str, Any]:
        try:
            return await self._json("personal_access_tokens/self", ok404=True) or {}
        except GitLabError:
            return {}

    async def branch(self, name: str) -> Optional[dict[str, Any]]:
        return await self._json(f"{self._project}/repository/branches/{quote(name, safe='')}", ok404=True)

    async def tree(self, ref: str, path: str) -> dict[str, str]:
        """{폴더 아래 상대 경로: blob id}. 폴더가 없으면 빈 dict."""
        out: dict[str, str] = {}
        page: Optional[str] = "1"
        prefix = f"{path}/" if path else ""
        while page:
            r = await self._get(f"{self._project}/repository/tree", ok404=True,
                                params={"ref": ref, "path": path, "recursive": "true", "per_page": 100, "page": page})
            if r is None:
                return {}
            for e in r.json():
                if e["type"] == "blob":
                    out[e["path"].removeprefix(prefix)] = e["id"]
            if len(out) > MAX_FILES:
                raise GitLabError(f"폴더에 파일이 {MAX_FILES}개를 넘습니다 — 폴더 설정을 확인하세요.")
            page = r.headers.get("x-next-page")
        return out

    async def blobs(self, ids: list[str]) -> dict[str, bytes]:
        gate = asyncio.Semaphore(_CONCURRENCY)

        async def one(blob_id: str) -> tuple[str, bytes]:
            async with gate:
                r = await self._get(f"{self._project}/repository/blobs/{blob_id}/raw")
            return blob_id, r.content

        return dict(await asyncio.gather(*(one(i) for i in set(ids))))

    async def commits(self, ref: str, path: str) -> tuple[list[dict[str, Any]], bool]:
        """(``path`` 를 바꾼 커밋, 끝까지 읽었는가) — 최신부터. 병합은 병합 커밋 하나로 센다."""
        out: list[dict[str, Any]] = []
        page: Optional[str] = "1"
        while page and len(out) < MAX_COMMITS:
            r = await self._get(f"{self._project}/repository/commits", params={
                "ref_name": ref, "first_parent": "true", "per_page": 100, "page": page} | ({"path": path} if path else {}))
            out += r.json()
            page = r.headers.get("x-next-page")
        return out, not page

    async def merge_request(self, iid: int) -> Optional[dict[str, Any]]:
        return await self._json(f"{self._project}/merge_requests/{iid}", ok404=True)

    async def create_branch(self, name: str) -> str:
        """기본 브랜치에서 새 브랜치를 만들고 그 커밋 id 를 돌려준다."""
        base = (await self.project()).get("default_branch")
        if not base:
            raise GitLabError("저장소가 비어 있습니다 — GitLab 에서 파일(README)을 하나 만든 뒤 다시 하세요.")
        r = await self._send("POST", f"{self._project}/repository/branches", params={"branch": name, "ref": base})
        return r.json()["commit"]["id"]

    async def commit(self, branch: str, *, start_sha: str, message: str, actions: list[dict[str, str]]) -> None:
        """``start_sha`` 에서 새 브랜치를 만들어 커밋 하나로 올린다."""
        await self._send("POST", f"{self._project}/repository/commits",
                         json={"branch": branch, "start_sha": start_sha, "commit_message": message, "actions": actions})

    async def create_merge_request(self, *, source: str, target: str, title: str, description: str) -> dict[str, Any]:
        r = await self._send("POST", f"{self._project}/merge_requests", json={
            "source_branch": source, "target_branch": target, "title": title, "description": description,
            "remove_source_branch": True})
        return r.json()

    async def delete_branch(self, name: str) -> None:
        """뒷정리 — 실패해도 원래 오류를 가리지 않는다."""
        try:
            await self._send("DELETE", f"{self._project}/repository/branches/{quote(name, safe='')}")
        except GitLabError:
            pass


async def check_connection(cfg: dict[str, Any], *, transport: Optional[httpx.AsyncBaseTransport] = None) -> dict[str, Any]:
    try:
        async with GitLabClient(cfg, transport=transport) as gl:
            project, version, token = await asyncio.gather(gl.project(), gl.version(), gl.token_info())
    except GitLabError as e:
        return {"ok": False, "detail": str(e)}
    perms = project.get("permissions") or {}
    level = max(((perms.get(k) or {}).get("access_level") or 0 for k in ("project_access", "group_access")), default=0)
    return {"ok": True, "detail": "연결됨", "version": version, "access": ACCESS_LABEL.get(level),
            "scopes": token.get("scopes") or [], "expires_at": token.get("expires_at"),
            "read_only": level < 30 or bool(token.get("scopes")) and "api" not in token["scopes"]}
