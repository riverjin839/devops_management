"""GitLab REST v4 — 필요한 호출만. 실패는 모두 화면에 보일 ``GitlabError`` 로 바꾼다."""
from __future__ import annotations

import ssl
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Iterable, Optional
from urllib.parse import quote

import httpx

from app.services import secret_box

MAX_PAGES = 20
TIMEOUT = httpx.Timeout(20.0, connect=8.0)


class GitlabError(Exception):
    def __init__(self, message: str, status: int = 502) -> None:
        super().__init__(message)
        self.message, self.status = message, status


class Gitlab:
    def __init__(self, cfg: dict[str, Any], transport: Optional[httpx.BaseTransport] = None) -> None:
        try:
            token = secret_box.decrypt(cfg["token_encrypted"])
        except ValueError as exc:
            raise GitlabError("저장된 토큰을 풀 수 없습니다 — 설정에서 다시 입력하세요", 409) from exc
        if not (cfg["url"] and (cfg["project"] or cfg.get("group")) and token):
            raise GitlabError("GitLab 연결 설정이 없습니다 — 설정에서 주소·프로젝트·토큰을 입력하세요", 409)
        verify: Any = cfg["verify_tls"]
        if verify and cfg["ca_cert"]:
            verify = ssl.create_default_context()
            verify.load_verify_locations(cadata=cfg["ca_cert"])
        self.http = httpx.Client(base_url=f"{cfg['url']}/api/v4", headers={"PRIVATE-TOKEN": token}, timeout=TIMEOUT, verify=verify, transport=transport)
        self.project = f"/projects/{quote(cfg['project'], safe='')}"

    def __enter__(self) -> "Gitlab":
        return self

    def __exit__(self, *_: Any) -> None:
        self.http.close()

    def call(self, method: str, path: str, *, missing_ok: bool = False, **kw: Any) -> Optional[httpx.Response]:
        try:
            r = self.http.request(method, path, **kw)
        except httpx.TimeoutException as exc:
            raise GitlabError("GitLab 응답 시간 초과") from exc
        except httpx.HTTPError as exc:
            raise GitlabError(f"GitLab 에 연결할 수 없습니다: {str(exc)[:200]}") from exc
        if r.status_code == 404 and missing_ok:
            return None
        if r.is_redirect:
            raise GitlabError("GitLab 이 다른 주소로 보냅니다 — 설정의 주소를 확인하세요")
        if r.is_error:
            raise GitlabError(_reason(r))
        return r

    def get(self, path: str, /, **params: Any) -> Any:
        return self.call("GET", self.project + path, params=params).json()

    def pages(self, path: str, /, limit: int = MAX_PAGES, **params: Any) -> list[Any]:
        out: list[Any] = []
        for page in range(1, limit + 1):
            rows = self.get(path, per_page=100, page=page, **params)
            out += rows
            if len(rows) < 100:
                break
        return out

    # ── 프로젝트·브랜치 ──
    def info(self) -> dict[str, Any]:
        return self.get("")

    def group_projects(self, group: str) -> list[str]:
        """그룹과 하위 그룹의 프로젝트 경로. ``group`` 은 경로나 ID."""
        out: list[str] = []
        for page in range(1, MAX_PAGES + 1):
            r = self.call("GET", f"/groups/{quote(group, safe='')}/projects", missing_ok=True,
                          params={"include_subgroups": True, "archived": False, "simple": True, "per_page": 100, "page": page})
            if r is None:
                raise GitlabError("GitLab 그룹을 찾을 수 없습니다(404) — 그룹 경로와 토큰을 확인하세요")
            out += [p["path_with_namespace"] for p in r.json()]
            if len(r.json()) < 100:
                break
        return sorted(out)

    def token_expiry(self) -> Optional[str]:
        r = self.call("GET", "/personal_access_tokens/self", missing_ok=True)
        return r.json().get("expires_at") if r else None

    def head(self, branch: str) -> Optional[str]:
        r = self.call("GET", f"{self.project}/repository/branches/{quote(branch, safe='')}", missing_ok=True)
        return r.json()["commit"]["id"] if r else None

    def protect(self, branch: str) -> None:
        """MR 로만 바뀌게 — 직접 푸시는 아무도 못 한다(0), 병합은 Maintainer(40)."""
        self.call("POST", f"{self.project}/protected_branches", json={"name": branch, "push_access_level": 0, "merge_access_level": 40, "allow_force_push": False})

    # ── 내용 ──
    def tree(self, ref: str, path: Optional[str] = None) -> dict[str, str]:
        """{경로: blob 해시}. ``path`` 를 주면 그 폴더만 — 없는 폴더는 404."""
        rows = self.pages("/repository/tree", ref=ref, recursive=True, **({"path": path} if path else {}))
        if len(rows) >= MAX_PAGES * 100:
            raise GitlabError(f"파일이 {MAX_PAGES * 100:,}개를 넘습니다 — PEP 전용 프로젝트를 쓰세요")
        return {r["path"]: r["id"] for r in rows if r["type"] == "blob"}

    def texts(self, blobs: Iterable[str]) -> dict[str, str]:
        """{blob: 내용}. 지워진 옛 blob 은 빠진다."""
        shas = sorted(set(blobs))

        def read(sha: str) -> Optional[str]:
            r = self.call("GET", f"{self.project}/repository/blobs/{sha}/raw", missing_ok=True)
            return r.content.decode("utf-8", "replace") if r else None

        with ThreadPoolExecutor(max_workers=8) as pool:
            return {s: t for s, t in zip(shas, pool.map(read, shas)) if t is not None}

    def commits(self, ref: str, pages: int = 10) -> list[dict[str, Any]]:
        """새것부터. 병합 커밋의 첫 부모만 따라가 MR 하나가 커밋 하나로 보인다."""
        return self.pages("/repository/commits", limit=pages, ref_name=ref, first_parent=True)

    def commit(self, branch: str, message: str, actions: list[dict[str, Any]], *, start_sha: Optional[str] = None,
               start_branch: Optional[str] = None, force: bool = False) -> str:
        body: dict[str, Any] = {"branch": branch, "commit_message": message, "actions": actions}
        body |= {k: v for k, v in (("start_sha", start_sha), ("start_branch", start_branch), ("force", force)) if v}
        return self.call("POST", f"{self.project}/repository/commits", json=body).json()["id"]

    # ── MR ──
    def mrs(self, target: str, state: str = "all", pages: int = 3) -> list[dict[str, Any]]:
        return self.pages("/merge_requests", limit=pages, target_branch=target, state=state, order_by="updated_at")

    def create_branch(self, name: str, sha: str) -> None:
        self.call("POST", f"{self.project}/repository/branches", json={"branch": name, "ref": sha})

    def in_branch(self, sha: str, branch: str) -> bool:
        return any(r["name"] == branch for r in self.pages(f"/repository/commits/{sha}/refs", type="branch"))

    def mr(self, iid: int) -> dict[str, Any]:
        return self.get(f"/merge_requests/{iid}")

    def merge(self, iid: int, sha: str) -> dict[str, Any]:
        """``sha`` 는 확인한 MR 의 끝 커밋 — 그새 바뀌었으면 GitLab 이 거절한다."""
        return self.call("PUT", f"{self.project}/merge_requests/{iid}/merge", json={"sha": sha, "should_remove_source_branch": True}).json()

    def mr_of(self, sha: str) -> list[dict[str, Any]]:
        return self.get(f"/repository/commits/{sha}/merge_requests")

    def approvals(self, iid: int) -> list[dict[str, Any]]:
        return self.get(f"/merge_requests/{iid}/approvals").get("approved_by") or []

    def last_push(self, iid: int) -> Optional[str]:
        rows = self.get(f"/merge_requests/{iid}/versions")
        return max((r["created_at"] for r in rows), default=None)

    def create_mr(self, source: str, target: str, title: str, description: str) -> dict[str, Any]:
        return self.call("POST", f"{self.project}/merge_requests", json={
            "source_branch": source, "target_branch": target, "title": title, "description": description, "remove_source_branch": True}).json()


def _reason(r: httpx.Response) -> str:
    if r.status_code == 401:
        return "토큰이 틀렸거나 만료됐습니다(401)"
    if r.status_code == 403:
        return "토큰에 권한이 없습니다(403) — api 범위와 Maintainer 역할이 필요합니다"
    if r.status_code == 404:
        return "프로젝트나 브랜치를 찾을 수 없습니다(404) — 프로젝트 경로와 토큰을 확인하세요"
    try:
        body = r.json()
        detail = body.get("message") or body.get("error") or ""
    except ValueError:
        detail = ""
    return f"GitLab 오류 {r.status_code}: {str(detail)[:300] or '사유 없음'}"
