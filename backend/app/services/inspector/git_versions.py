"""클러스터 브랜치의 버전 — 인스펙터 폴더를 바꾼 커밋(병합) 하나가 버전 하나다. 되돌리기는 옛 내용으로 돌아가는 MR 을 만든다."""
from __future__ import annotations

import re
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Any, AsyncIterator, Optional

import httpx
from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.services import gitlab_service as GL
from app.services.inspector import git_compare as GC
from app.services.inspector import git_files as F
from app.services.inspector.git_export import open_request

# GitLab 기본 병합 커밋 — 「Merge branch 'a' into 'b'」, 빈 줄, MR 제목, …, 「See merge request 그룹/프로젝트!12」.
_MERGE_RE = re.compile(r"^Merge branch .+\n\n(.+)")
_IID_RE = re.compile(r"See merge request \S*!(\d+)")


def _version(c: dict[str, Any], number: Optional[int]) -> dict[str, Any]:
    message = c.get("message") or c["title"]
    merged, iid = _MERGE_RE.match(message), _IID_RE.search(message)
    return {"sha": c["id"], "id": c["short_id"], "number": number, "title": merged[1] if merged else c["title"], "author": c.get("author_name"),
            "at": c.get("committed_date"), "url": c.get("web_url"), "request": int(iid[1]) if iid else None}


@dataclass
class _Repo:
    cfg: dict[str, Any]
    gl: GL.GitLabClient
    head: Optional[str]
    versions: list[dict[str, Any]]      # 최신부터

    def index(self, sha: str) -> int:
        """이 클러스터 브랜치의 커밋만 받는다 — 커밋 id 로 다른 클러스터의 내용을 볼 수 없다."""
        i = next((i for i, v in enumerate(self.versions) if v["sha"] == sha), None)
        if i is None:
            raise GC.RejectedError("이 클러스터의 버전이 아닙니다.")
        return i

    async def changes(self, before: Optional[str], after: str) -> list[tuple[str, GC.File, GC.File]]:
        a = await GC.tree_of(self.gl, before, self.cfg["path"]) if before else {}
        b = await GC.tree_of(self.gl, after, self.cfg["path"])
        diff = [p for p in {**a, **b} if a.get(p) != b.get(p)]
        old = await GC.read_files(self.gl, {p: a[p] for p in diff if p in a}, {})
        new = await GC.read_files(self.gl, {p: b[p] for p in diff if p in b}, {})
        # 주석·따옴표만 다른 파일은 뺀다.
        return [(p, old.get(p), new.get(p)) for p in diff
                if isinstance(old.get(p), F.FileError) or isinstance(new.get(p), F.FileError) or GC.text_of(old.get(p)) != GC.text_of(new.get(p))]


@asynccontextmanager
async def _open(db: Session, cluster: Cluster, transport: Optional[httpx.AsyncBaseTransport]) -> AsyncIterator[_Repo]:
    cfg = GL.load_config(db)
    if not cfg["enabled"]:
        raise GL.GitLabError("GitLab 연동이 꺼져 있습니다.")
    branch = GC.own_branch(cfg, cluster.name, GC.other_names(db, cluster.id))
    db.rollback()   # GitLab 을 기다리는 동안 DB 접속을 잡고 있지 않는다
    async with GL.GitLabClient(cfg, transport=transport) as gl:
        info = await gl.branch(branch)
        head = info["commit"]["id"] if info else None
        rows, complete = await gl.commits(head, cfg["path"]) if head else ([], True)
        yield _Repo(cfg, gl, head, [_version(c, len(rows) - i if complete else None) for i, c in enumerate(rows)])


async def versions(db: Session, cluster: Cluster, *, transport: Optional[httpx.AsyncBaseTransport] = None) -> dict[str, Any]:
    async with _open(db, cluster, transport) as repo:
        return {"head": repo.head, "items": repo.versions}


async def version_changes(db: Session, cluster: Cluster, sha: str, against: str, *,
                          transport: Optional[httpx.AsyncBaseTransport] = None) -> dict[str, Any]:
    """``against`` 가 prev 면 이 버전에서 바뀐 것, head 면 지금 브랜치를 이 버전으로 되돌릴 때 바뀌는 것."""
    async with _open(db, cluster, transport) as repo:
        i = repo.index(sha)
        before = repo.head if against == "head" else repo.versions[i + 1]["sha"] if i + 1 < len(repo.versions) else None
        return {"files": sorted((GC.change(*c) for c in await repo.changes(before, sha)), key=GC.order)}


async def rollback(db: Session, cluster: Cluster, sha: str, *, username: str, title: str, note: str, head: str,
                   transport: Optional[httpx.AsyncBaseTransport] = None) -> dict[str, Any]:
    cluster_id, name = cluster.id, cluster.name
    async with _open(db, cluster, transport) as repo:
        if repo.head != head:
            raise GC.StaleError("그 사이 브랜치가 바뀌었습니다 — 다시 읽은 뒤 되돌리세요.")
        version = repo.versions[repo.index(sha)]
        found = await repo.changes(repo.head, sha)
        if not found:
            raise GC.RejectedError("지금 브랜치와 같은 버전입니다.")
        bad = next((f"{p}: {new}" for p, _old, new in found if isinstance(new, F.FileError)), None)
        if bad:
            raise GC.RejectedError(f"이 버전에 읽을 수 없는 파일이 있습니다 — {bad}")
        return await open_request(db, repo.gl, repo.cfg, cluster_id, name, kind="rollback", head=head, title=title, note=note,
                                  intro=f"PEP K8S 인스펙터에서 만든 되돌리기 MR 입니다. 버전 {version['id']} 의 내용으로 돌아갑니다.",
                                  username=username, entries=sorted((GC.change(*c) for c in found), key=GC.order),
                                  files={p: GC.text_of(new) for p, _old, new in found})
