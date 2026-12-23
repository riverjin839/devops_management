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
File = Optional["F.Doc | F.FileError"]
Remote = dict[str, "F.Doc | F.FileError"]


class StaleError(Exception):
    """화면에서 본 뒤에 설정이나 브랜치가 바뀌었다."""


class RejectedError(Exception):
    """받아들일 수 없는 사유."""


@dataclass
class Request:
    """열려 있는 MR. ``files`` 는 {경로: 올린 내용, 지우는 파일은 None}."""
    iid: int
    url: str
    files: dict[str, Optional[str]]
    kind: str = "export"


@dataclass
class Sync:
    base: dict[str, str] = field(default_factory=dict)
    open: list[Request] = field(default_factory=list)
    # 이번 비교에서 알게 된 것 — 저장할 변경분
    learned: dict[str, Optional[str]] = field(default_factory=dict)
    closed: dict[int, tuple[str, Optional[datetime]]] = field(default_factory=dict)
    conflicts: set[int] = field(default_factory=set)
    remote: Remote = field(default_factory=dict)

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
        # 되돌리기 MR 의 내용은 PEP 값과 다르다 — 병합되면 가져올 것으로 남아야 한다.
        if state == "merged" and mr.get("target_branch") == branch and req.kind == "export":
            merged.append((_when(mr.get("merged_at")) or datetime.min, req))
        sync.closed[req.iid] = (state, _when(mr.get("merged_at") or mr.get("closed_at")) if mr else None)
    for _at, req in sorted(merged, key=lambda m: (m[0], m[1].iid)):
        for path, text in req.files.items():
            sync.learn(path, text)
    sync.open = [r for r in sync.open if r.iid not in sync.closed]


async def read_files(gl: GL.GitLabClient, tree: dict[str, str], known: dict[str, F.Doc]) -> Remote:
    """``tree``({경로: blob id})의 파일. 내용이 ``known`` 과 똑같은 파일은 내려받지 않는다."""
    same = {p for p, i in tree.items() if p in known and F.blob_id(known[p].text, i) == i}
    raw = await gl.blobs([i for p, i in tree.items() if p not in same])
    out: Remote = {}
    for p, i in tree.items():
        try:
            if p in same:
                out[p] = known[p]
                continue
            if len(raw[i]) > GL.MAX_BLOB_BYTES:
                raise F.FileError(f"파일이 {GL.MAX_BLOB_BYTES // 1024}KB 를 넘습니다.")
            out[p] = F.parse(p, raw[i])
        except F.FileError as e:
            out[p] = e
    return out


async def tree_of(gl: GL.GitLabClient, ref: str, path: str) -> dict[str, str]:
    return {p: i for p, i in (await gl.tree(ref, path)).items() if F.kind_of(p)}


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


def text_of(doc: File) -> Optional[str]:
    return doc.text if isinstance(doc, F.Doc) else None


def change(path: str, before: File, after: File) -> dict[str, Any]:
    """``before`` → ``after`` 로 바뀌는 내용 한 줄."""
    error = next((str(d) for d in (after, before) if isinstance(d, F.FileError)), None)
    docs = [d if isinstance(d, F.Doc) else None for d in (before, after)]
    doc = docs[1] or docs[0]
    return {
        "path": path, "kind": doc.kind if doc else F.kind_of(path), "name": doc.name if doc else path,
        "op": "edit" if before and after else "add" if after else "delete",
        "summary": F.summarize(docs[0].data, docs[1].data) if all(docs) else "", "error": error,
        "diff": "" if error else F.unified(text_of(before) or "", text_of(after) or ""),
    }


def order(c: dict[str, Any]) -> tuple[Any, ...]:
    return not c["error"], _KIND_ORDER[c["kind"]], c["name"]


def _entry(path: str, pep: Optional[F.Doc], git: File, sync: Sync) -> dict[str, Any]:
    if isinstance(git, F.FileError):
        side = "conflict" if pep else "import"
    else:
        side = _side(path, text_of(pep), text_of(git), sync.base.get(path))
    # 바꾸면 결과가 되는 쪽 — 가져오기는 PEP 에, 나머지는 GitLab 에 적용한다.
    out = change(path, pep, git) if side == "import" else change(path, git, pep)
    # 충돌에서 GitLab 값을 고르면 반대로 바뀐다.
    back = change(path, pep, git) if side == "conflict" else None
    req = next((r for r in reversed(sync.open) if path in r.files), None)
    return {
        **out, "side": side, "name": pep.name if pep else out["name"],
        "apply": {"op": back["op"], "summary": back["summary"]} if back else None,
        "rev": F.blob_id(pep.text, "") if pep else "",
        "secret_lines": F.secret_lines(pep.text) if pep and side != "import" else [],
        "request": {"iid": req.iid, "url": req.url, "stale": req.kind == "export" and req.files[path] != text_of(pep)} if req else None,
        "updated_by": pep.updated_by if pep else None, "updated_at": pep.updated_at if pep else None,
    }


def own_branch(cfg: dict[str, Any], cluster_name: str, others: list[str]) -> str:
    branch = GL.branch_for(cfg, cluster_name)
    if any(GL.cluster_slug(n) == GL.cluster_slug(cluster_name) for n in others):
        raise GL.GitLabError(f"다른 클러스터와 브랜치 이름이 같습니다: {branch}")
    return branch


def other_names(db: Session, cluster_id: Any) -> list[str]:
    return [n for (n,) in db.query(Cluster.name).filter(Cluster.id != cluster_id)]


async def compare(cfg: dict[str, Any], cluster_name: str, others: list[str], docs: dict[str, F.Doc], sync: Sync, *,
                  transport: Optional[httpx.AsyncBaseTransport] = None) -> dict[str, Any]:
    out: dict[str, Any] = {"status": "ok", "detail": None, "branch": None, "branch_url": None, "exists": False, "protected": None,
                           "head": None, "commit": None, "same": 0, "entries": []}
    if not cfg["enabled"]:
        return {**out, "status": "disabled"}
    try:
        out["branch"] = branch = GL.branch_for(cfg, cluster_name)
        own_branch(cfg, cluster_name, others)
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
                sync.remote = await read_files(gl, await tree_of(gl, commit["id"], cfg["path"]), docs)
    except GL.GitLabError as e:
        return {**out, "status": "error", "detail": str(e)}
    entries = []
    for path in {**docs, **sync.remote, **sync.base}:
        pep, git = docs.get(path), sync.remote.get(path)
        if not isinstance(git, F.FileError) and text_of(pep) == text_of(git):
            sync.learn(path, text_of(pep))
        else:
            entries.append(_entry(path, pep, git, sync))
    out["same"] = len(docs) - sum(1 for e in entries if e["path"] in docs)
    out["entries"] = sorted(entries, key=order)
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
                open=[Request(r.iid, r.url, dict(r.files), r.kind) for r in opened])


def save_sync(db: Session, cluster_id: Any, target: str, sync: Sync) -> None:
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
    return {"iid": r.iid, "url": r.url, "kind": r.kind, "title": r.title, "state": r.state,
            "conflict": r.iid in conflicts, "files": len(r.files), "created_by": r.created_by,
            "created_at": r.created_at.isoformat(), "closed_at": r.closed_at.isoformat() if r.closed_at else None}


@dataclass
class Loaded:
    cfg: dict[str, Any]
    docs: dict[str, F.Doc]              # PEP 쪽 파일
    remote: Remote                      # 클러스터 브랜치의 파일
    out: dict[str, Any]                 # 화면에 주는 비교 결과

    def pick(self, head: Optional[str], revs: dict[str, str]) -> list[dict[str, Any]]:
        """화면에서 고른 변경. ``head`` 와 ``revs``({경로: 화면에서 본 PEP 내용의 id})가 지금과 다르면 거절한다."""
        if self.out["status"] != "ok":
            raise GL.GitLabError(self.out["detail"] or "GitLab 연동이 꺼져 있습니다.")
        entries = {e["path"]: e for e in self.out["entries"]}
        if self.out["head"] != head or any(p not in entries or entries[p]["rev"] != rev for p, rev in revs.items()):
            raise StaleError("그 사이 설정이나 브랜치가 바뀌었습니다 — 다시 읽은 뒤 고르세요.")
        return [entries[p] for p in revs]


async def load(db: Session, cluster: Cluster, *, transport: Optional[httpx.AsyncBaseTransport] = None) -> Loaded:
    """비교하며 알게 된 동기화 기록과 MR 상태를 저장한다."""
    cfg = GL.load_config(db)
    if not cfg["enabled"]:
        return Loaded(cfg, {}, {}, {**await compare(cfg, cluster.name, [], {}, Sync()), "requests": []})
    cluster_id, name, target = cluster.id, cluster.name, target_of(cfg, cluster.name)
    docs = F.local_docs(db, cluster)
    others = other_names(db, cluster_id)
    sync = _load_sync(db, cluster_id, target)
    db.rollback()   # GitLab 을 기다리는 동안 DB 접속을 잡고 있지 않는다
    out = await compare(cfg, name, others, docs, sync, transport=transport)
    if out["status"] == "ok":
        save_sync(db, cluster_id, target, sync)
    rows = _requests(db, cluster_id, target).order_by(InspectorGitRequest.iid.desc()).limit(_MR_LIMIT)
    return Loaded(cfg, docs, sync.remote, {**out, "requests": [_request_out(r, sync.conflicts) for r in rows]})
