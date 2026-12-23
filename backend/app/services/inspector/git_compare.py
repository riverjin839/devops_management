"""클러스터 브랜치와 지금 설정의 비교(읽기 전용). 외부 호출 실패는 예외가 아니라 ``status`` 로 돌려준다.

아직 동기화 기록이 없어 어느 쪽이 나중에 바뀌었는지는 알 수 없다 — ``pep``(PEP 에만) · ``git``(GitLab 에만) · ``both``(다름)로만 나눈다.
"""
from __future__ import annotations

from typing import Any, Optional

import httpx
from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.services import gitlab_service as GL
from app.services.inspector import git_files as F

_KIND_ORDER = {"cluster": 0, "schedule": 1, "group": 2, "item": 3}


def _entry(path: str, side: str, pep: Optional[F.Doc], git: Optional[F.Doc], error: Optional[str] = None) -> dict[str, Any]:
    doc = pep or git
    summary = F.summarize(git.data, pep.data) if pep and git else ""
    return {"path": path, "side": side, "kind": doc.kind if doc else F.kind_of(path), "name": doc.name if doc else path,
            "summary": summary, "error": error,
            "diff": "" if error else F.unified(git.text if git else "", pep.text if pep else ""),
            "updated_by": pep.updated_by if pep else None, "updated_at": pep.updated_at if pep else None}


async def _remote(gl: GL.GitLabClient, ref: str, path: str, docs: dict[str, F.Doc]) -> dict[str, F.Doc | F.FileError]:
    """브랜치의 파일. 내용이 지금 설정과 똑같은 파일은 내려받지 않는다."""
    tree = {p: i for p, i in (await gl.tree(ref, path)).items() if F.kind_of(p)}
    same = {p for p, i in tree.items() if p in docs and F.blob_id(docs[p].text, i) == i}
    raw = await gl.blobs([i for p, i in tree.items() if p not in same])
    out: dict[str, F.Doc | F.FileError] = {p: docs[p] for p in same}
    for p, i in tree.items():
        if p in same:
            continue
        try:
            if len(raw[i]) > GL.MAX_BLOB_BYTES:
                raise F.FileError(f"파일이 {GL.MAX_BLOB_BYTES // 1024}KB 를 넘습니다.")
            out[p] = F.parse(p, raw[i])
        except F.FileError as e:
            out[p] = e
    return out


async def compare(cfg: dict[str, Any], cluster_name: str, others: list[str], docs: dict[str, F.Doc], *,
                  transport: Optional[httpx.AsyncBaseTransport] = None) -> dict[str, Any]:
    out: dict[str, Any] = {"status": "ok", "detail": None, "branch": None, "branch_url": None, "exists": False, "protected": None,
                           "commit": None, "same": 0, "entries": []}
    if not cfg["enabled"]:
        return {**out, "status": "disabled"}
    try:
        out["branch"] = branch = GL.branch_for(cfg, cluster_name)
        if any(GL.cluster_slug(n) == GL.cluster_slug(cluster_name) for n in others):
            raise GL.GitLabError(f"다른 클러스터와 브랜치 이름이 같습니다: {branch}")
        async with GL.GitLabClient(cfg, transport=transport) as gl:
            info = await gl.branch(branch)
            if info is None:
                await gl.project()   # 브랜치가 없는 것과 프로젝트를 못 찾는 것을 가른다
                remote: dict[str, F.Doc | F.FileError] = {}
            else:
                commit = info["commit"]
                out |= {"exists": True, "branch_url": info.get("web_url"), "protected": info.get("protected"),
                        "commit": {"id": commit["short_id"], "title": commit.get("title"), "author": commit.get("author_name"),
                                   "at": commit.get("committed_date")}}
                remote = await _remote(gl, commit["id"], cfg["path"], docs)
    except GL.GitLabError as e:
        return {**out, "status": "error", "detail": str(e)}
    entries = []
    for path in {**docs, **remote}:
        pep, git = docs.get(path), remote.get(path)
        if isinstance(git, F.FileError):
            entries.append(_entry(path, "both" if pep else "git", pep, None, str(git)))
        elif pep and git:
            if pep.text != git.text:
                entries.append(_entry(path, "both", pep, git))
        else:
            entries.append(_entry(path, "pep" if pep else "git", pep, git))
    out["same"] = len(docs) - sum(1 for e in entries if e["path"] in docs)
    out["entries"] = sorted(entries, key=lambda e: (not e["error"], _KIND_ORDER[e["kind"]], e["name"]))
    return out


async def compare_cluster(db: Session, cluster: Cluster) -> dict[str, Any]:
    cfg = GL.load_config(db)
    docs = F.local_docs(db, cluster) if cfg["enabled"] else {}
    others = [n for (n,) in db.query(Cluster.name).filter(Cluster.id != cluster.id)]
    name = cluster.name
    db.rollback()   # GitLab 을 기다리는 동안 DB 접속을 잡고 있지 않는다
    return await compare(cfg, name, others, docs)
