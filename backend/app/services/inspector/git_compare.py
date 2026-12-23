"""클러스터 브랜치와 지금 설정의 비교. 외부 호출 실패는 예외가 아니라 ``status`` 로 돌려준다.

마지막으로 양쪽이 같았던 내용(``base``)을 파일마다 남겨 두고, 어느 쪽이 그 뒤에 바뀌었는지로 방향을 정한다.

    export — PEP 만 바뀜 · import — GitLab 만 바뀜 · conflict — 양쪽이 다르게 바뀜(기록이 없는데 내용이 다른 것 포함)

``base`` 는 비교할 때 양쪽이 같은 파일과, 그 사이 병합된 MR 에 든 파일로 갱신한다.
"""
from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Optional

import httpx
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.models.inspector import InspectorGitRequest, InspectorGitSync
from app.services import gitlab_service as GL
from app.services.inspector import git_files as F

_KIND_ORDER = {"cluster": 0, "schedule": 1, "group": 2, "item": 3}
_MR_LIMIT = 20
Remote = dict[str, "F.Doc | F.FileError"]


@dataclass
class Request:
    """열려 있는 MR. ``files`` 는 {경로: 올린 내용, 지우는 파일은 None}."""
    iid: int
    url: str
    files: dict[str, Optional[str]]


@dataclass
class Sync:
    base: dict[str, str] = field(default_factory=dict)
    open: list[Request] = field(default_factory=list)
    # 이번 비교에서 알게 된 것 — 저장할 변경분
    learned: dict[str, Optional[str]] = field(default_factory=dict)
    closed: dict[int, tuple[str, Optional[datetime]]] = field(default_factory=dict)
    conflicts: set[int] = field(default_factory=set)

    def learn(self, path: str, text: Optional[str]) -> None:
        if self.base.get(path) == text:
            return
        self.learned[path] = text
        if text is None:
            self.base.pop(path, None)
        else:
            self.base[path] = text


# ── GitLab 읽기 ───────────────────────────────────────────────────────────────

def _when(raw: Any) -> Optional[datetime]:
    try:
        return datetime.fromisoformat(str(raw).replace("Z", "+00:00")).astimezone(timezone.utc).replace(tzinfo=None)
    except ValueError:
        return None


async def _refresh_requests(gl: GL.GitLabClient, branch: str, sync: Sync) -> None:
    found = await asyncio.gather(*(gl.merge_request(r.iid) for r in sync.open))
    merged = []
    for req, mr in zip(sync.open, found):
        state = (mr or {}).get("state", "closed")
        if state in ("opened", "locked"):
            if mr.get("has_conflicts"):
                sync.conflicts.add(req.iid)
            continue
        if state == "merged" and mr.get("target_branch") == branch:
            merged.append((_when(mr.get("merged_at")) or datetime.min, req))
        sync.closed[req.iid] = (state, _when(mr.get("merged_at") or mr.get("closed_at")) if mr else None)
    for _at, req in sorted(merged, key=lambda m: (m[0], m[1].iid)):
        for path, text in req.files.items():
            sync.learn(path, text)
    sync.open = [r for r in sync.open if r.iid not in sync.closed]


async def _remote(gl: GL.GitLabClient, ref: str, path: str, docs: dict[str, F.Doc]) -> Remote:
    """브랜치의 파일. 내용이 지금 설정과 똑같은 파일은 내려받지 않는다."""
    tree = {p: i for p, i in (await gl.tree(ref, path)).items() if F.kind_of(p)}
    same = {p for p, i in tree.items() if p in docs and F.blob_id(docs[p].text, i) == i}
    raw = await gl.blobs([i for p, i in tree.items() if p not in same])
    out: Remote = {p: docs[p] for p in same}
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


# ── 비교 ──────────────────────────────────────────────────────────────────────

def _side(path: str, pep: Optional[str], git: Optional[str], base: Optional[str]) -> str:
    if base is not None and base not in (pep, git):
        try:
            base = F.parse(path, base.encode()).text   # 예전 버전이 다른 모양으로 써 둔 기록
        except F.FileError:
            return "conflict"
    if base == pep:
        return "import"
    return "export" if base == git else "conflict"


def _entry(path: str, pep: Optional[F.Doc], git: Optional[F.Doc | F.FileError], sync: Sync) -> dict[str, Any]:
    error = str(git) if isinstance(git, F.FileError) else None
    remote = None if isinstance(git, F.FileError) else git
    texts = (pep.text if pep else None, remote.text if remote else None)
    side = _side(path, *texts, sync.base.get(path)) if not error else "conflict" if pep else "import"
    # 바꾸면 결과가 되는 쪽 — 가져오기는 PEP 에, 나머지는 GitLab 에 적용한다.
    before, after = (pep, remote) if side == "import" else (remote, pep)
    doc = pep or remote
    req = next((r for r in reversed(sync.open) if path in r.files), None)
    return {
        "path": path, "side": side, "kind": doc.kind if doc else F.kind_of(path), "name": doc.name if doc else path,
        "op": "edit" if error or (before and after) else "add" if after else "delete",
        "summary": F.summarize(before.data, after.data) if before and after else "", "error": error,
        "diff": "" if error else F.unified(before.text if before else "", after.text if after else ""),
        "rev": F.blob_id(pep.text, "") if pep else "",
        "secret_lines": F.secret_lines(pep.text) if pep and side != "import" else [],
        "request": {"iid": req.iid, "url": req.url, "stale": req.files[path] != texts[0]} if req else None,
        "updated_by": pep.updated_by if pep else None, "updated_at": pep.updated_at if pep else None,
    }


async def compare(cfg: dict[str, Any], cluster_name: str, others: list[str], docs: dict[str, F.Doc], sync: Sync, *,
                  transport: Optional[httpx.AsyncBaseTransport] = None) -> dict[str, Any]:
    out: dict[str, Any] = {"status": "ok", "detail": None, "branch": None, "branch_url": None, "exists": False, "protected": None,
                           "head": None, "commit": None, "same": 0, "entries": []}
    if not cfg["enabled"]:
        return {**out, "status": "disabled"}
    remote: Remote = {}
    try:
        out["branch"] = branch = GL.branch_for(cfg, cluster_name)
        if any(GL.cluster_slug(n) == GL.cluster_slug(cluster_name) for n in others):
            raise GL.GitLabError(f"다른 클러스터와 브랜치 이름이 같습니다: {branch}")
        async with GL.GitLabClient(cfg, transport=transport) as gl:
            await _refresh_requests(gl, branch, sync)
            info = await gl.branch(branch)
            if info is None:
                await gl.project()   # 브랜치가 없는 것과 프로젝트를 못 찾는 것을 가른다
                for path in list(sync.base):
                    sync.learn(path, None)
            else:
                commit = info["commit"]
                out |= {"exists": True, "branch_url": info.get("web_url"), "protected": info.get("protected"), "head": commit["id"],
                        "commit": {"id": commit["short_id"], "title": commit.get("title"), "author": commit.get("author_name"),
                                   "at": commit.get("committed_date")}}
                remote = await _remote(gl, commit["id"], cfg["path"], docs)
    except GL.GitLabError as e:
        return {**out, "status": "error", "detail": str(e)}
    entries = []
    for path in {**docs, **remote, **sync.base}:
        pep, git = docs.get(path), remote.get(path)
        if not isinstance(git, F.FileError) and (pep.text if pep else None) == (git.text if git else None):
            sync.learn(path, pep.text if pep else None)
        else:
            entries.append(_entry(path, pep, git, sync))
    out["same"] = len(docs) - sum(1 for e in entries if e["path"] in docs)
    out["entries"] = sorted(entries, key=lambda e: (not e["error"], _KIND_ORDER[e["kind"]], e["name"]))
    return out


# ── 저장된 기록 ───────────────────────────────────────────────────────────────

def target_of(cfg: dict[str, Any], cluster_name: str) -> str:
    """기록이 유효한 저장소 위치 — 주소·프로젝트·브랜치·폴더가 바뀌면 예전 기록은 쓰지 않는다."""
    try:
        return "\n".join((cfg["base_url"], cfg["project"], GL.branch_for(cfg, cluster_name), cfg["path"]))
    except GL.GitLabError:
        return ""


def _requests(db: Session, cluster_id: Any, target: str) -> Any:
    return db.query(InspectorGitRequest).filter(
        InspectorGitRequest.cluster_id == cluster_id, InspectorGitRequest.target == target)


def _load_sync(db: Session, cluster_id: Any, target: str) -> Sync:
    row = db.get(InspectorGitSync, cluster_id)
    opened = _requests(db, cluster_id, target).filter(InspectorGitRequest.state == "opened").order_by(InspectorGitRequest.iid)
    return Sync(base=dict(row.base) if row and row.target == target else {},
                open=[Request(r.iid, r.url, dict(r.files)) for r in opened])


def _save_sync(db: Session, cluster_id: Any, target: str, sync: Sync) -> None:
    if sync.closed:
        for r in _requests(db, cluster_id, target).filter(InspectorGitRequest.iid.in_(sync.closed)):
            r.state, r.closed_at = sync.closed[r.iid]
    if sync.learned:
        db.execute(insert(InspectorGitSync).values(cluster_id=cluster_id, target=target, base={}).on_conflict_do_nothing())
        row = db.query(InspectorGitSync).filter(InspectorGitSync.cluster_id == cluster_id).with_for_update().populate_existing().one()
        base = {**(row.base if row.target == target else {}), **sync.learned}
        row.target, row.base = target, {p: t for p, t in base.items() if t is not None}
    db.commit()


def _request_out(r: InspectorGitRequest, conflicts: set[int]) -> dict[str, Any]:
    return {"iid": r.iid, "url": r.url, "title": r.title, "state": r.state, "conflict": r.iid in conflicts, "files": len(r.files),
            "created_by": r.created_by, "created_at": r.created_at.isoformat(), "closed_at": r.closed_at.isoformat() if r.closed_at else None}


async def load(db: Session, cluster: Cluster, *, transport: Optional[httpx.AsyncBaseTransport] = None,
               ) -> tuple[dict[str, Any], dict[str, F.Doc], dict[str, Any]]:
    """(설정, PEP 쪽 파일, 비교 결과). 비교하며 알게 된 동기화 기록과 MR 상태를 저장한다."""
    cfg = GL.load_config(db)
    if not cfg["enabled"]:
        return cfg, {}, {**await compare(cfg, cluster.name, [], {}, Sync()), "requests": []}
    cluster_id, name, target = cluster.id, cluster.name, target_of(cfg, cluster.name)
    docs = F.local_docs(db, cluster)
    others = [n for (n,) in db.query(Cluster.name).filter(Cluster.id != cluster_id)]
    sync = _load_sync(db, cluster_id, target)
    db.rollback()   # GitLab 을 기다리는 동안 DB 접속을 잡고 있지 않는다
    out = await compare(cfg, name, others, docs, sync, transport=transport)
    if out["status"] == "ok":
        _save_sync(db, cluster_id, target, sync)
    rows = _requests(db, cluster_id, target).order_by(InspectorGitRequest.iid.desc()).limit(_MR_LIMIT)
    return cfg, docs, {**out, "requests": [_request_out(r, sync.conflicts) for r in rows]}


async def compare_cluster(db: Session, cluster: Cluster) -> dict[str, Any]:
    return (await load(db, cluster))[2]
