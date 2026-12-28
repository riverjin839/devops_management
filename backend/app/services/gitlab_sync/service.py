"""GitLab 동기화 — 클러스터 브랜치와 PEP 정의를 비교하고, MR 로 내보내고, 병합된 것을 가져온다(D-321).

세 쪽을 비교한다: 마지막으로 같았던 짝(``state.base``) · 지금 PEP · 지금 Git.
PEP 만 바뀌었으면 내보내기(out), Git 만 바뀌었으면 가져오기(in), 둘 다 다르게 바뀌었으면 충돌(both).
"""
from __future__ import annotations

import difflib
import logging
import re
import secrets
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any, Iterable, Optional
from zoneinfo import ZoneInfo

from sqlalchemy import text
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.models.gitlab_sync import GitlabSyncRequest, GitlabSyncState
from app.services.cluster_status_service import recompute
from app.services.gitlab_sync import apply as A
from app.services.gitlab_sync import files as F
from app.services.gitlab_sync.client import Gitlab, GitlabError
from app.services.gitlab_sync.settings import configured, get_settings
from app.services.inspector.schedule import timezone_name

logger = logging.getLogger(__name__)

AUTO_USER = "GitLab 자동 가져오기"
KIND_LABEL = {"export": "내보내기", "rollback": "롤백", "emergency": "긴급 적용"}
KEPT = ""       # base 짝의 PEP 자리 — Git 변경을 적용하지 않고 PEP 값을 남기기로 했다. 그 커밋은 「적용됨」으로 세지 않는다
ADMIN_ONLY = {"metric", "source"}      # 메트릭 정의는 화면에서도 관리자만 고친다
_SHA = re.compile(r"[0-9a-f]{40}")


@dataclass
class Row:
    path: str
    dir: str                                  # out | in | both
    pep: Optional[F.Entry]
    git: Optional[dict[str, Any]]             # None = Git 에 없음(또는 읽지 못함 → error)
    git_text: str
    base_text: Optional[str] = None
    error: Optional[str] = None
    mr: Optional[int] = None

    @property
    def pep_obj(self) -> Optional[dict[str, Any]]:
        return self.pep.obj if self.pep else None

    @property
    def secret(self) -> Optional[str]:
        """GitLab 에 올릴 수 없는 이유 — PEP 값에 비밀값으로 보이는 글자가 있다."""
        lines = F.secret_lines(F.text_of(self.path, self.pep.obj)) if self.pep and self.dir != "in" else []
        return f"비밀값으로 보이는 글자가 있어 올릴 수 없습니다({lines[0]}번째 줄) — 환경 변수나 파일로 옮기세요" if lines else None

    def out(self) -> dict[str, Any]:
        kind = F.split(self.path)[0]
        old, new = (self.pep_obj, self.git) if self.dir == "in" else (self.git, self.pep_obj)
        pep_text = F.text_of(self.path, self.pep.obj) if self.pep else ""
        git_text = F.text_of(self.path, self.git) if self.git else self.git_text
        if self.dir == "both" and self.base_text is not None:
            diffs = [{"label": "PEP", "lines": diff_lines(self.base_text, pep_text)}, {"label": "Git", "lines": diff_lines(self.base_text, git_text)}]
        elif self.dir == "out":
            diffs = [{"label": "Git → PEP", "lines": diff_lines(git_text, pep_text)}]
        else:
            diffs = [{"label": "PEP → Git", "lines": diff_lines(pep_text, git_text)}]
        return {"path": self.path, "kind": kind.label, "name": F.name_of(self.path, self.pep_obj, self.git), "dir": self.dir,
                "summary": self.error or F.summary(self.path, old, new), "error": self.error, "secret": self.secret, "mr": self.mr, "diffs": diffs,
                "admin_only": kind.key in ADMIN_ONLY or A.has_python(self.pep_obj, self.git),
                "updated_by": self.pep.updated_by if self.pep and self.dir != "in" else None,
                "updated_at": _iso(self.pep.updated_at) if self.pep and self.dir != "in" else None}


@dataclass
class Snapshot:
    """한 시점의 브랜치 내용."""
    head: str
    tree: dict[str, str]
    texts: dict[str, str] = field(default_factory=dict)      # {blob: 내용}
    ignored: list[str] = field(default_factory=list)


def _iso(v: Any) -> Any:
    return v.isoformat() if isinstance(v, datetime) else v


def diff_lines(old: str, new: str) -> list[list[Any]]:
    """[[부호, 내용, 옛 줄, 새 줄]] — 바뀐 곳 앞뒤 3줄만. 떨어진 곳 사이는 부호 「…」."""
    a, b = old.splitlines(), new.splitlines()
    out: list[list[Any]] = []
    for group in difflib.SequenceMatcher(None, a, b, autojunk=False).get_grouped_opcodes(3):
        if out:
            out.append(["…", "", None, None])
        for tag, i1, i2, j1, j2 in group:
            if tag == "equal":
                out += [[" ", a[i], i + 1, j1 + i - i1 + 1] for i in range(i1, i2)]
                continue
            out += [["-", a[i], i + 1, None] for i in range(i1, i2)]
            out += [["+", b[j], None, j + 1] for j in range(j1, j2)]
    return out


# ── 상태 ─────────────────────────────────────────────────────────────────────

def lock(db: Session, cluster_id: Any) -> GitlabSyncState:
    """클러스터마다 한 번에 하나 — commit/rollback 까지 잡는다."""
    try:
        db.execute(text("SET LOCAL lock_timeout = '15s'"))
        state = db.query(GitlabSyncState).filter(GitlabSyncState.cluster_id == cluster_id).populate_existing().with_for_update().first()
    except OperationalError as exc:
        db.rollback()
        raise GitlabError("이 클러스터를 다른 사용자가 동기화하고 있습니다 — 잠시 뒤 다시 하세요", 409) from exc
    if state is None:
        raise GitlabError("이 클러스터의 브랜치가 아직 없습니다", 409)
    return state


def fetch(gl: Gitlab, cluster: Cluster, branch: str, cfg: dict[str, Any], pep: dict[str, F.Entry], base: dict[str, list]) -> Snapshot:
    head = gl.head(branch)
    if head is None:
        raise GitlabError(f"GitLab 에 브랜치가 없습니다: {branch}", 409)
    tree = gl.tree(head)
    if F.MANIFEST not in tree:
        raise GitlabError(f"{branch} 에 {F.MANIFEST} 이 없습니다 — PEP 가 만든 브랜치가 아닙니다", 409)
    snap = Snapshot(head, tree, gl.texts([tree[F.MANIFEST]]), [p for p in tree if p.startswith(("metrics/", "inspector/")) and not F.split(p)])
    try:
        F.check_manifest(snap.texts[tree[F.MANIFEST]], cluster)
    except F.FileError as exc:
        raise GitlabError(str(exc), 409) from exc
    _read_changed(gl, snap, cfg, pep, base)
    return snap


def _read_changed(gl: Gitlab, snap: Snapshot, cfg: dict[str, Any], pep: dict[str, F.Entry], base: dict[str, list]) -> None:
    """해시가 다른 파일만 받는다. 양쪽이 다 바뀐 것은 마지막으로 같았던 내용도 받는다."""
    want: set[str] = set()
    for path, sha in snap.tree.items():
        if not F.in_targets(path, cfg["targets"]):
            continue
        mine, before = F.blob(F.text_of(path, pep[path].obj)) if path in pep else None, base.get(path)
        if mine != sha:
            want.add(sha)
            if before and sha != before[0] and mine != before[1]:
                want.add(before[0])
    snap.texts |= gl.texts(want - snap.texts.keys())


def judge(state: GitlabSyncState, snap: Snapshot, pep: dict[str, F.Entry], targets: list[str]) -> list[Row]:
    """다른 정의만 골라 방향을 정한다. 같은 것은 새 기준으로 삼는다(``state.base``)."""
    base = dict(state.base)
    rows: list[Row] = []
    for path in sorted({p for p in (*pep, *snap.tree, *base) if F.in_targets(p, targets)}, key=F.order):
        mine = pep.get(path)
        a, c, before = F.blob(F.text_of(path, mine.obj)) if mine else None, snap.tree.get(path), base.get(path)
        obj, error = None, None
        if a != c and c:
            try:
                obj = F.parse(path, snap.texts[c], mine.obj if mine else None)
            except F.FileError as exc:
                error = str(exc)
        if a == c or (mine and obj == mine.obj):
            if a:
                base[path] = [c, a]
            else:
                base.pop(path, None)
            continue
        if before is None:
            side = "in" if a is None else "out" if c is None else "both"
        else:
            side = {(True, True): "both", (False, True): "in"}.get((a != before[1], c != before[0]), "out")
        rows.append(Row(path, side, mine, obj, snap.texts[c] if c else "", snap.texts.get(before[0]) if before else None, error))
    state.base = base
    state.counts = {**{d: sum(r.dir == d for r in rows) for d in ("out", "in", "both")}, "mrs": (state.counts or {}).get("mrs", [])}
    state.head_sha, state.checked_at, state.error = snap.head, datetime.utcnow(), None
    kept = any(base[r.path][1] == KEPT for r in rows if r.path in base)
    if not state.counts["in"] and not state.counts["both"] and not kept and state.applied_sha != snap.head:
        state.applied_sha, state.synced_at = snap.head, datetime.utcnow()
    return rows


@dataclass
class Work:
    """비교 한 번에 쓰는 것 — 잠근 상태·브랜치 내용·차이."""
    db: Session
    gl: Gitlab
    cfg: dict[str, Any]
    cluster: Cluster
    state: GitlabSyncState
    snap: Snapshot
    rows: list[Row]

    def again(self) -> None:
        """PEP 값을 바꾼 뒤 — 받아 둔 브랜치 내용으로 다시 비교한다."""
        self.db.flush()
        self.db.expire_all()
        pep = F.export(self.db, self.cluster.id, self.cfg["targets"])
        _read_changed(self.gl, self.snap, self.cfg, pep, self.state.base)
        self.rows = judge(self.state, self.snap, pep, self.cfg["targets"])

    def expect(self, head: Optional[str]) -> None:
        if head and head != self.snap.head:
            raise GitlabError("확인한 뒤에 Git 이 바뀌었습니다 — 비교를 다시 확인하세요", 409)

    def pick(self, paths: Iterable[str]) -> list[Row]:
        found = {r.path: r for r in self.rows}
        lost = [p for p in paths if p not in found]
        if lost:
            raise GitlabError(f"이제 차이가 없는 항목이 있습니다: {', '.join(lost[:3])} — 비교를 다시 확인하세요", 409)
        return [found[p] for p in dict.fromkeys(paths)]

    def keep(self, paths: Iterable[str]) -> None:
        """Git 쪽 변경을 본 것으로 친다 — PEP 값이 내보내기가 된다."""
        base = dict(self.state.base)
        for p in paths:
            if p in self.snap.tree:
                base[p] = [self.snap.tree[p], KEPT]
            else:
                base.pop(p, None)
        self.state.base = base


def open_work(db: Session, gl: Gitlab, cfg: dict[str, Any], cluster: Cluster) -> Work:
    state = lock(db, cluster.id)
    pep = F.export(db, cluster.id, cfg["targets"])
    snap = fetch(gl, cluster, state.branch, cfg, pep, state.base)
    return Work(db, gl, cfg, cluster, state, snap, judge(state, snap, pep, cfg["targets"]))


def _requests(db: Session, cluster_id: Any) -> dict[int, GitlabSyncRequest]:
    return {r.iid: r for r in db.query(GitlabSyncRequest).filter(GitlabSyncRequest.cluster_id == cluster_id)}


# ── 비교 ─────────────────────────────────────────────────────────────────────

def changes(db: Session, gl: Gitlab, cfg: dict[str, Any], cluster: Cluster) -> dict[str, Any]:
    w = open_work(db, gl, cfg, cluster)
    _mark_mrs(w)
    db.commit()
    return {"head": w.snap.head, "applied": w.state.applied_sha, "branch": w.state.branch, "checked_at": _iso(w.state.checked_at),
            "ignored": w.snap.ignored, "rows": [r.out() for r in w.rows]}


def _mark_mrs(w: Work) -> None:
    """이미 열린 MR 에 같은 내용으로 올라간 변경을 표시한다."""
    opened = w.gl.mrs(w.state.branch, "opened", pages=1)
    w.state.counts = {**w.state.counts, "mrs": [{"iid": m["iid"], "url": m["web_url"]} for m in opened]}
    ours = _requests(w.db, w.cluster.id)
    for m in opened:
        req = ours.get(m["iid"])
        rows = [r for r in w.rows if req and r.dir == "out" and r.path in req.paths]
        if not rows:
            continue
        tree = w.gl.tree(m["sha"])
        for r in rows:
            if tree.get(r.path) == (F.blob(F.text_of(r.path, r.pep.obj)) if r.pep else None):
                r.mr = m["iid"]


# ── 브랜치 만들기 ─────────────────────────────────────────────────────────────

def branch_name(db: Session, cfg: dict[str, Any], cluster: Cluster) -> str:
    slug = re.sub(r"[^A-Za-z0-9._-]+|\.{2,}", "-", cluster.name).strip("-._").removesuffix(".lock") or str(cluster.id)[:8]
    name = cfg["branch"].replace("{cluster}", slug)
    taken = db.query(GitlabSyncState).filter(GitlabSyncState.branch == name, GitlabSyncState.cluster_id != cluster.id).first()
    return cfg["branch"].replace("{cluster}", f"{slug}-{str(cluster.id)[:4]}") if taken else name


def create_branch(db: Session, gl: Gitlab, cfg: dict[str, Any], cluster: Cluster, user: str) -> dict[str, Any]:
    """지금 PEP 값으로 클러스터 브랜치를 만든다. 이미 있는 이 클러스터의 브랜치면 잇기만 한다."""
    if db.get(GitlabSyncState, cluster.id):
        raise GitlabError("이미 브랜치가 있습니다", 409)
    branch, note = branch_name(db, cfg, cluster), None
    state = GitlabSyncState(cluster_id=cluster.id, branch=branch, base={}, counts={})
    if gl.head(branch) is None:
        info = gl.info()
        start = None if info.get("empty_repo") else info["default_branch"]
        pep = F.export(db, cluster.id, cfg["targets"])
        _refuse_secrets([Row(p, "out", e, None, "") for p, e in pep.items()])
        want = {p: F.text_of(p, e.obj) for p, e in pep.items()} | {F.MANIFEST: F.manifest(cluster)}
        tree = {p: s for p, s in gl.tree(start).items() if F.split(p) or p == F.MANIFEST} if start else {}
        acts = _actions(tree, {**{p: None for p in tree}, **want})
        state.first_sha = state.applied_sha = gl.commit(branch, f"{_one_line(cluster.name)} 처음 내보내기\n\nPEP 요청: {user}", acts, start_branch=start)
        state.synced_at = datetime.utcnow()
        try:
            gl.protect(branch)
        except GitlabError as exc:
            note = f"보호 브랜치로 만들지 못했습니다: {exc.message}"
    db.add(state)
    db.flush()
    open_work(db, gl, cfg, cluster)
    db.commit()
    return {"branch": branch, "note": note}


def unlink(db: Session, cluster_id: Any) -> None:
    """PEP 의 연결 정보만 지운다 — GitLab 브랜치와 PEP 정의는 그대로다."""
    db.query(GitlabSyncRequest).filter(GitlabSyncRequest.cluster_id == cluster_id).delete()
    db.query(GitlabSyncState).filter(GitlabSyncState.cluster_id == cluster_id).delete()
    db.commit()


def _actions(tree: dict[str, str], want: dict[str, Optional[str]]) -> list[dict[str, Any]]:
    out = []
    for path, content in sorted(want.items()):
        if content is None:
            if path in tree:
                out.append({"action": "delete", "file_path": path})
        elif tree.get(path) != F.blob(content):
            out.append({"action": "update" if path in tree else "create", "file_path": path, "content": content})
    return out


# ── 내보내기 ─────────────────────────────────────────────────────────────────

def _refuse_secrets(rows: list[Row]) -> None:
    found = [(F.name_of(r.path, r.pep_obj), r.secret) for r in rows if r.secret]
    if found:
        more = f" 외 {len(found) - 1:,}건" if len(found) > 1 else ""
        raise GitlabError(f"「{found[0][0]}」{more}: {found[0][1]}", 422)


def _one_line(s: str) -> str:
    """제목 — 줄바꿈 뒤나 맨 앞의 ``/tag`` 같은 GitLab 빠른 명령과 ``@all`` 멘션이 토큰 권한으로 실행되지 않게 한다."""
    return " ".join(s.split()).lstrip("/ ").replace("@", "@\u200b")  # 제목은 코드로 감쌀 수 없어 폭 없는 공백으로 끊는다


def _code(s: str) -> str:
    """사용자가 쓴 글자를 코드로 감싼다 — GitLab 이 멘션·빠른 명령(``/merge``)으로 읽지 않는다."""
    return "`" + " ".join(s.replace("`", "'").split()) + "`"


def export_mr(db: Session, gl: Gitlab, cfg: dict[str, Any], cluster: Cluster, paths: Optional[list[str]], title: str, user: str,
              head: Optional[str] = None) -> dict[str, Any]:
    """고른 변경으로 MR. PEP 가 올린 열린 MR 이 아직 승인 전이면 새로 만들지 않고 거기에 더한다. ``paths`` 가 None 이면 전부."""
    w = open_work(db, gl, cfg, cluster)
    w.expect(head)
    outs = {r.path: r for r in w.rows if r.dir == "out"}
    rows = list(outs.values()) if paths is None else w.pick(paths)
    if not rows:
        raise GitlabError("내보낼 변경이 없습니다", 409)
    if wrong := [r for r in rows if r.dir != "out"]:
        raise GitlabError(f"내보낼 수 없는 변경입니다: {F.name_of(wrong[0].path, wrong[0].pep_obj, wrong[0].git)} — 충돌은 먼저 남길 쪽을 고르세요", 409)
    ours = _requests(db, cluster.id)
    req = mr = None
    for m in gl.mrs(w.state.branch, "opened", pages=1):
        if m["iid"] in ours and ours[m["iid"]].kind == "export" and not gl.approvals(m["iid"]):
            req, mr = ours[m["iid"]], m
            break
    if req:
        rows = list({r.path: r for r in [*(outs[p] for p in req.paths if p in outs), *rows]}.values())
    _refuse_secrets(rows)
    want = {r.path: F.text_of(r.path, r.pep.obj) if r.pep else None for r in rows} | {F.MANIFEST: F.manifest(cluster)}
    lines = [f"{F.name_of(r.path, r.pep_obj, r.git)}: {F.summary(r.path, r.git, r.pep_obj)}" for r in rows]
    title = _one_line(title) or _one_line(lines[0])[:180] + (f" 외 {len(lines) - 1:,}건" if len(lines) > 1 else "")
    mr = _push(w, "export", want, title, lines, [r.path for r in rows], user, req, mr)
    db.commit()
    return {"iid": mr["iid"], "url": mr["web_url"], "updated": req is not None, "count": len(rows)}


def _push(w: Work, kind: str, want: dict[str, Optional[str]], title: str, lines: list[str], paths: list[str], user: str,
          req: Optional[GitlabSyncRequest] = None, mr: Optional[dict[str, Any]] = None) -> dict[str, Any]:
    """작업 브랜치에 커밋 하나를 올리고 MR 을 만든다(``req`` 가 있으면 그 브랜치를 새 커밋으로 바꾼다)."""
    acts = _actions(w.snap.tree, want)
    slug = w.state.branch.rsplit("/", 1)[-1]
    # 같은 초에 MR 을 둘 만들어도 이름이 겹치지 않게 임의 문자를 붙인다
    stamp = f"{datetime.now(ZoneInfo(timezone_name())):%y%m%d-%H%M%S}-{secrets.token_hex(3)}"
    branch = req.branch if req else w.cfg["work_branch"].replace("{cluster}", slug).replace("{time}", stamp)
    body = "\n".join(f"- {_code(ln)}" for ln in lines[:100]) + (f"\n- 외 {len(lines) - 100:,}건" if len(lines) > 100 else "")
    note = f"{body}\n\nPEP {KIND_LABEL[kind]} · 클러스터 {_code(w.cluster.name)} · 요청 {_code(user)}"
    w.gl.commit(branch, f"{title}\n\n{note}", acts, start_sha=w.snap.head, force=req is not None)
    if req:
        req.paths, req.requesters = paths, sorted({*req.requesters, user})
        return mr
    mr = w.gl.create_mr(branch, w.state.branch, title, note)
    w.db.add(GitlabSyncRequest(cluster_id=w.cluster.id, iid=mr["iid"], kind=kind, branch=branch, paths=paths, requesters=[user]))
    return mr


def keep_pep(db: Session, gl: Gitlab, cfg: dict[str, Any], cluster: Cluster, paths: list[str], head: Optional[str]) -> dict[str, Any]:
    """충돌에서 PEP 값을 고른다 — 다음 MR 로 나간다."""
    w = open_work(db, gl, cfg, cluster)
    w.expect(head)
    w.keep(r.path for r in w.pick(paths) if r.dir == "both")
    w.again()
    db.commit()
    return {"ok": True}


# ── 가져오기 ─────────────────────────────────────────────────────────────────

def _newer(w: Work) -> Optional[list[dict[str, Any]]]:
    """아직 반영하지 않은 커밋. 반영한 지점을 찾지 못하면 None."""
    if w.state.applied_sha == w.snap.head:
        return []
    commits = w.gl.commits(w.snap.head)
    at = next((i for i, c in enumerate(commits) if c["id"] == w.state.applied_sha), None)
    return None if at is None else commits[:at]


def check_approved(w: Work, is_admin: bool) -> None:
    """새 커밋이 모두 병합된 MR 에서 왔고 승인 수가 찼는지. GitLab Free 는 승인을 강제하지 않아 PEP 가 확인한다."""
    commits = _newer(w)
    if commits is None:
        if not is_admin:
            raise GitlabError("마지막으로 맞춘 커밋이 브랜치에 없어 승인을 확인할 수 없습니다 — 관리자가 가져와야 합니다", 403)
        return
    ours, seen = _requests(w.db, w.cluster.id), set()
    for c in commits:
        mr = next((m for m in w.gl.mr_of(c["id"]) if m["state"] == "merged" and m["target_branch"] == w.state.branch), None)
        if mr is None:
            raise GitlabError(f"MR 없이 올라간 커밋이 있습니다: {c['short_id']} {c['title'][:80]}", 409)
        if mr["iid"] in seen:
            continue
        seen.add(mr["iid"])
        n = len(approvers(w.gl, mr, ours.get(mr["iid"])))
        if n < w.cfg["approvals"]:
            raise GitlabError(f"!{mr['iid']} 승인이 모자랍니다({n:,}/{w.cfg['approvals']}) — 작성자·요청자와 마지막 푸시 전 승인은 세지 않습니다", 409)


def approvers(gl: Gitlab, mr: dict[str, Any], req: Optional[GitlabSyncRequest]) -> list[str]:
    mine = {(mr.get("author") or {}).get("username"), *(req.requesters if req else [])}
    rows = [a for a in gl.approvals(mr["iid"]) if a["user"]["username"] not in mine]
    pushed = _time(gl.last_push(mr["iid"])) if rows else None
    return [a["user"]["username"] for a in rows if not (pushed and a.get("approved_at") and _time(a["approved_at"]) < pushed)]


def _time(v: Optional[str]) -> Optional[datetime]:
    return datetime.fromisoformat(v.replace("Z", "+00:00")) if v else None


def import_git(db: Session, gl: Gitlab, cfg: dict[str, Any], cluster: Cluster, paths: list[str], user: str, *, is_admin: bool,
               head: Optional[str] = None) -> dict[str, Any]:
    """고른 정의를 Git 값으로 — 전부 검사를 통과해야 저장한다. 충돌·내보내기 변경을 고르면 PEP 값을 버린다."""
    w = open_work(db, gl, cfg, cluster)
    w.expect(head)
    rows = w.pick(paths)
    check_approved(w, is_admin)
    for r in rows:
        kind = F.split(r.path)[0]
        if r.error:
            raise GitlabError(f"{r.path} — {r.error}", 422)
        if not is_admin and (kind.key in ADMIN_ONLY or A.has_python(r.pep_obj, r.git)):
            raise GitlabError(f"{F.name_of(r.path, r.pep_obj, r.git)} — {kind.label if kind.key in ADMIN_ONLY else 'Python 코드'} 변경은 관리자만 가져올 수 있습니다", 403)
    _save(w, {r.path: r.git for r in rows}, user)
    db.commit()
    recompute(db, cluster.id)
    return {"applied": len(rows)}


def _save(w: Work, values: A.Changes, user: str) -> None:
    errors = A.save(w.db, w.cluster.id, values, user)
    if errors:
        w.db.rollback()
        raise GitlabError("저장하지 않았습니다 — " + " / ".join(errors)[:800], 422)
    w.again()


# ── MR·버전 ──────────────────────────────────────────────────────────────────

def _shas(mr: dict[str, Any]) -> set[str]:
    return {mr[k] for k in ("merge_commit_sha", "squash_commit_sha", "sha") if mr.get(k)}


def merge_requests(db: Session, gl: Gitlab, cfg: dict[str, Any], cluster: Cluster) -> dict[str, Any]:
    w = open_work(db, gl, cfg, cluster)
    ours, rows = _requests(db, cluster.id), gl.mrs(w.state.branch, pages=1)
    newer = {c["id"] for c in _newer(w) or []}
    waiting = {m["iid"] for m in rows if m["state"] == "merged" and _shas(m) & newer}
    ask = [m for m in rows if m["state"] == "opened" or m["iid"] in waiting]
    with ThreadPoolExecutor(max_workers=6) as pool:
        ok = dict(zip([m["iid"] for m in ask], pool.map(lambda m: approvers(gl, m, ours.get(m["iid"])), ask)))
    db.commit()
    return {"need": cfg["approvals"], "rows": [{
        "iid": m["iid"], "url": m["web_url"], "title": m["title"], "kind": KIND_LABEL[ours[m["iid"]].kind] if m["iid"] in ours else "직접 수정",
        "state": "waiting" if m["iid"] in waiting else m["state"], "approvers": ok.get(m["iid"]),
        "count": len(ours[m["iid"]].paths) if m["iid"] in ours else None,
        "author": ", ".join(ours[m["iid"]].requesters) if m["iid"] in ours else (m.get("author") or {}).get("username"),
        "updated_at": m.get("merged_at") or m.get("updated_at")} for m in rows]}


def versions(db: Session, gl: Gitlab, cfg: dict[str, Any], cluster: Cluster) -> dict[str, Any]:
    """클러스터 브랜치에 병합된 것 하나 = 버전 하나."""
    w = open_work(db, gl, cfg, cluster)
    commits = _history(w)
    by_sha = {s: m for m in gl.mrs(w.state.branch, "merged", pages=10) for s in _shas(m)}
    ours, newer = _requests(db, cluster.id), {c["id"] for c in _newer(w) or []}
    db.commit()
    out = []
    for i, c in enumerate(commits):
        m = by_sha.get(c["id"])
        req = ours.get(m["iid"]) if m else None
        out.append({"version": len(commits) - i, "sha": c["id"], "title": m["title"] if m else c["title"], "iid": m["iid"] if m else None,
                    "url": m["web_url"] if m else None, "at": (m or {}).get("merged_at") or c["committed_date"],
                    "author": ", ".join(req.requesters) if req else ((m or {}).get("author") or {}).get("username") or c["author_name"],
                    "state": "waiting" if c["id"] in newer else "applied" if c["id"] == w.state.applied_sha else ""})
    return {"head": w.snap.head, "rows": out}


def _history(w: Work) -> list[dict[str, Any]]:
    commits = w.gl.commits(w.snap.head)
    first = next((i for i, c in enumerate(commits) if c["id"] == w.state.first_sha), None)
    return commits if first is None else commits[:first + 1]


def _version_files(w: Work, sha: str) -> tuple[int, dict[str, Optional[str]]]:
    """(버전 번호, 그 버전으로 만드는 데 필요한 {경로: 내용}). 그 버전에 없던 파일은 None."""
    commits = _history(w)
    at = next((i for i, c in enumerate(commits) if c["id"] == sha), None) if _SHA.fullmatch(sha) else None
    if at is None:
        raise GitlabError("이 클러스터 브랜치에 없는 버전입니다", 404)
    then = {p: s for p, s in w.gl.tree(sha).items() if F.in_targets(p, w.cfg["targets"])}
    now = {p for p in w.snap.tree if F.in_targets(p, w.cfg["targets"])}
    w.snap.texts |= w.gl.texts({s for p, s in then.items() if s not in w.snap.texts}
                               | {w.snap.tree[p] for p in now if then.get(p) != w.snap.tree[p] and w.snap.tree[p] not in w.snap.texts})
    return len(commits) - at, {**{p: None for p in now}, **{p: w.snap.texts[s] for p, s in then.items()}}


def _parsed(path: str, content: Optional[str], current: Optional[dict[str, Any]] = None) -> Optional[dict[str, Any]]:
    return F.parse(path, content, current) if content is not None else None


def _back_rows(w: Work, files: dict[str, Optional[str]]) -> list[dict[str, Any]]:
    rows = []
    for path in sorted(files, key=F.order):
        old, new = w.snap.texts.get(w.snap.tree.get(path, "")), files[path]
        if (F.blob(new) if new is not None else None) == w.snap.tree.get(path):
            continue
        try:
            a, b = _parsed(path, old), _parsed(path, new)
            name, summary = F.name_of(path, b, a), F.summary(path, a, b)
        except F.FileError as exc:
            name, summary = F.split(path)[1], str(exc)
        rows.append({"path": path, "kind": F.split(path)[0].label, "name": name, "summary": summary or "모양만 다름", "lines": diff_lines(old or "", new or "")})
    return rows


def _pep_changes(w: Work, files: dict[str, Optional[str]]) -> A.Changes:
    """이 버전으로 맞추려면 PEP 에서 바꿀 것."""
    pep = F.export(w.db, w.cluster.id, w.cfg["targets"])
    out: A.Changes = {}
    for path in {*pep, *files}:
        now = pep[path].obj if path in pep else None
        want = _parsed(path, files.get(path), now)
        if want != now:
            out[path] = want
    return out


def version_detail(db: Session, gl: Gitlab, cfg: dict[str, Any], cluster: Cluster, sha: str) -> dict[str, Any]:
    """지금 Git(최신) → 이 버전. 아직 가져오지 않은 최신 버전이 있으면 그것까지 되돌리는 비교다."""
    w = open_work(db, gl, cfg, cluster)
    number, files = _version_files(w, sha)
    db.commit()
    try:
        pep = len(_pep_changes(w, files))
    except F.FileError:
        pep = None      # 지금 PEP 가 읽지 못하는 옛 파일 — 긴급 적용할 수 없다
    return {"head": w.snap.head, "version": number, "pep_changes": pep, "rows": _back_rows(w, files)}


def rollback(db: Session, gl: Gitlab, cfg: dict[str, Any], cluster: Cluster, sha: str, user: str, *, emergency: bool,
             head: Optional[str] = None) -> dict[str, Any]:
    """그 버전 내용으로 새 커밋을 만들어 MR — 이력은 지우지 않는다. ``emergency`` 면 PEP 에 먼저 적용한다."""
    w = open_work(db, gl, cfg, cluster)
    w.expect(head)
    number, files = _version_files(w, sha)
    rows = _back_rows(w, files)
    applied = 0
    if emergency:
        try:
            values = _pep_changes(w, files)
        except F.FileError as exc:
            raise GitlabError(f"v{number} 을 지금 PEP 가 읽지 못합니다 — {exc}", 422) from exc
        # Git 의 최신 값을 본 것으로 친다 — 자동 가져오기가 되돌린 값을 다시 덮지 않는다
        w.keep(p for p in {*w.snap.tree, *w.state.base} if F.in_targets(p, cfg["targets"]))
        _save(w, values, user)
        applied = len(values)
        db.commit()
        recompute(db, cluster.id)
        w.state = lock(db, cluster.id)
    out: dict[str, Any] = {"version": number, "applied": applied, "iid": None, "url": None, "mr_error": None}
    if not rows:
        if not emergency:
            raise GitlabError(f"v{number} 은 지금 Git 내용과 같습니다", 409)
        db.commit()
        return out
    kind = "emergency" if emergency else "rollback"
    try:
        mr = _push(w, kind, files, f"v{number} 로 {KIND_LABEL[kind]}", [f"{r['name']}: {r['summary']}" for r in rows], [r["path"] for r in rows], user)
    except GitlabError as exc:
        if not emergency:
            raise
        db.rollback()
        return {**out, "mr_error": exc.message}      # 적용은 끝났다 — 변경은 내보내기로 남아 있다
    db.commit()
    return {**out, "iid": mr["iid"], "url": mr["web_url"]}


# ── 전체·주기 확인 ────────────────────────────────────────────────────────────

def overview(db: Session, clusters: list[Cluster]) -> list[dict[str, Any]]:
    states = {s.cluster_id: s for s in db.query(GitlabSyncState)}
    out = []
    for c in clusters:
        s = states.get(c.id)
        counts = (s.counts if s else None) or {}
        out.append({"cluster_id": str(c.id), "name": c.name, "branch": s.branch if s else None, "out": counts.get("out", 0), "in": counts.get("in", 0),
                    "both": counts.get("both", 0), "mrs": counts.get("mrs", []), "applied": s.applied_sha if s else None,
                    "checked_at": _iso(s.checked_at) if s else None, "synced_at": _iso(s.synced_at) if s else None, "error": s.error if s else None})
    return out


def poll(db: Session) -> int:
    """확인 주기가 지난 클러스터의 차이를 다시 센다. 자동 가져오기를 켰으면 승인·병합된 변경을 적용한다."""
    cfg = get_settings(db)
    if not configured(cfg):
        return 0
    before = datetime.utcnow() - timedelta(minutes=cfg["interval_min"]) + timedelta(seconds=30)
    due = [s.cluster_id for s in db.query(GitlabSyncState) if s.checked_at is None or s.checked_at < before]
    db.commit()
    done = 0
    for cid in due:
        try:
            with Gitlab(cfg) as gl:
                _poll_one(db, gl, cfg, db.get(Cluster, cid))
            done += 1
        except Exception as exc:  # noqa: BLE001 — 한 클러스터의 실패가 나머지를 막지 않는다
            db.rollback()
            if not isinstance(exc, GitlabError):
                logger.exception("gitlab sync poll %s", cid)
            db.query(GitlabSyncState).filter(GitlabSyncState.cluster_id == cid).update(
                {"error": str(exc)[:500], "checked_at": datetime.utcnow()}, synchronize_session=False)
            db.commit()
    return done


def _poll_one(db: Session, gl: Gitlab, cfg: dict[str, Any], cluster: Cluster) -> None:
    w = open_work(db, gl, cfg, cluster)
    _mark_mrs(w)
    ready = [r for r in w.rows if r.dir == "in" and not r.error and not A.has_python(r.pep_obj, r.git)]
    if not (cfg["auto_import"] and ready and w.state.applied_sha):
        db.commit()
        return
    check_approved(w, is_admin=False)
    _save(w, {r.path: r.git for r in ready}, AUTO_USER)
    db.commit()
    recompute(db, cluster.id)
    from app.services import audit_logger
    audit_logger.record(db, action="gitlab_sync.auto_import", actor_username=AUTO_USER, target_type="cluster", target_id=str(cluster.id),
                        details={"paths": [r.path for r in ready][:200], "head": w.snap.head})
