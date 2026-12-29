"""구성을 Git 에서 읽고, 화면에서 고친 것을 작업 브랜치와 MR 로 올린다."""
from __future__ import annotations

import io
import posixpath
import re
import tarfile
from datetime import datetime, timezone
from typing import Any, Callable, Optional

from app.models.cluster_build import ClusterBuild
from app.services.cluster_build import BuildError
from app.services.cluster_build import inventory as INV
from app.services.gitlab_sync.client import Gitlab, GitlabError

MAX_ARCHIVE = 900_000        # K8S Secret 하나의 한도는 1MiB

SAMPLE_INVENTORY = """# 컨트롤 플레인과 etcd 는 홀수로 둔다. ip 는 노드 IP 가 접속 주소와 다를 때만 적는다.
[kube_control_plane]
{cp}

[etcd:children]
kube_control_plane

[kube_node]
{workers}

[k8s_cluster:children]
kube_control_plane
kube_node
"""


class NoConfig(BuildError):
    """브랜치나 인벤토리가 아직 없다 — 읽기 실패가 아니라 구성을 만들기 전."""


def connect(cfg: dict[str, Any]) -> Gitlab:
    return Gitlab(cfg)


def for_build(cfg: dict[str, Any], b: ClusterBuild) -> dict[str, Any]:
    """그 클러스터의 프로젝트를 가리키는 연결 설정."""
    project = b.project or cfg["project"]
    if not project:
        raise BuildError(409, "GitLab 프로젝트가 없습니다 — 구성 탭의 「등록 정보」에서 고르세요")
    return {**cfg, "project": project}


def fill(pattern: str, cluster: str, **extra: str) -> str:
    slug = re.sub(r"[^A-Za-z0-9._-]+", "-", cluster).strip("-.") or "cluster"
    for k, v in {"cluster": slug, **extra}.items():
        pattern = pattern.replace("{%s}" % k, v)
    return pattern


def files_at(gl: Gitlab, ref: str, b: ClusterBuild) -> dict[str, str]:
    """{경로: blob} — 인벤토리 폴더와 extra vars 폴더만. Kubespray 원본이 함께 있는 브랜치도 그 폴더만 읽는다."""
    out: dict[str, str] = {}
    for folder in {posixpath.dirname(p) for p in (b.inventory_path, b.extra_vars_path) if p}:
        try:
            out |= gl.tree(ref, folder or None)
        except GitlabError as e:
            if "404" not in e.message:
                raise
    return out


def load(gl: Gitlab, b: ClusterBuild, ref: Optional[str] = None) -> tuple[INV.Config, dict[str, str]]:
    """(구성, {경로: 내용}). ``ref`` 를 비우면 브랜치 끝."""
    sha = ref or gl.head(b.branch)
    if not sha:
        raise NoConfig(404, f"브랜치 없음 — {b.branch}")
    tree = files_at(gl, sha, b)
    if b.inventory_path not in tree:
        raise NoConfig(404, f"인벤토리 없음 — {b.branch} 의 {b.inventory_path}")
    keep = INV.wanted(tree, b.inventory_path, b.extra_vars_path)
    blobs = gl.texts(tree[p] for p in keep)
    texts = {p: blobs[tree[p]] for p in keep if tree[p] in blobs}
    try:
        return INV.build_config(sha, texts, list(tree), b.inventory_path, b.extra_vars_path), texts
    except INV.ConfigError as e:
        raise BuildError(422, str(e)) from e


def archive(texts: dict[str, str]) -> bytes:
    """설치 Job 에 넣는 구성 묶음(tar.gz). 저장소 경로 그대로 푼다."""
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        for path, text in sorted(texts.items()):
            raw = text.encode()
            info = tarfile.TarInfo(path)
            info.size, info.mode = len(raw), 0o600
            tar.addfile(info, io.BytesIO(raw))
    data = buf.getvalue()
    if len(data) > MAX_ARCHIVE:
        raise BuildError(422, f"구성 파일이 너무 큽니다({len(data):,}바이트) — {MAX_ARCHIVE:,}바이트까지 넣을 수 있습니다")
    return data


# ── MR ───────────────────────────────────────────────────────────────────────

def mr_out(gl: Gitlab, m: dict[str, Any]) -> dict[str, Any]:
    names = [a["user"]["username"] for a in gl.approvals(m["iid"])]
    author = (m.get("author") or {}).get("username")
    # MR 을 만든 사람의 승인은 세지 않는다
    return {"iid": m["iid"], "title": m.get("title"), "web_url": m.get("web_url"), "state": m["state"], "source_branch": m["source_branch"],
            "sha": m.get("sha"), "merged_at": m.get("merged_at"), "author": author,
            "approvers": [n for n in dict.fromkeys(names) if n != author]}


def merged_mr(gl: Gitlab, branch: str, sha: str) -> Optional[dict[str, Any]]:
    """이 커밋을 브랜치에 넣은 MR."""
    for m in gl.mr_of(sha):
        if m["state"] == "merged" and m["target_branch"] == branch and sha in (m.get("merge_commit_sha"), m.get("squash_commit_sha"), m.get("sha")):
            return mr_out(gl, m)
    return None


def open_mrs(gl: Gitlab, branch: str) -> list[dict[str, Any]]:
    return [mr_out(gl, m) for m in gl.mrs(branch, state="opened", pages=1)]


def propose(gl: Gitlab, cfg: dict[str, Any], b: ClusterBuild, cluster: str, title: str, actor: str,
            change: Callable[[dict[str, str]], dict[str, Optional[str]]], head: Optional[str] = None) -> dict[str, Any]:
    """브랜치 끝에서 시작한 작업 브랜치에 커밋하고 MR 을 연다. ``change(texts)`` → {경로: 새 내용}(None 은 삭제)."""
    sha = gl.head(b.branch)
    if not sha:
        raise BuildError(404, f"브랜치 없음 — {b.branch}")
    if head and head != sha:
        raise BuildError(409, "그새 브랜치가 바뀌었습니다 — 다시 읽고 고치세요")
    _, texts = load(gl, b, sha)
    try:
        new = {p: t for p, t in change(texts).items() if t != texts.get(p)}
    except INV.ConfigError as e:
        raise BuildError(422, str(e)) from e
    if not new:
        raise BuildError(422, "바뀐 내용이 없습니다")
    merged = {p: t for p, t in {**texts, **new}.items() if t is not None}
    try:
        got = INV.build_config(sha, merged, list(merged), b.inventory_path, b.extra_vars_path)
    except INV.ConfigError as e:
        raise BuildError(422, str(e)) from e
    if got.secrets:
        f, name = got.secrets[0]
        raise BuildError(422, f"평문 비밀값은 올릴 수 없습니다 — {name} ({f}). ansible-vault 로 암호화하세요")
    return _open_mr(gl, cfg, b, cluster, title, actor, sha, new, texts)


def first_mr(gl: Gitlab, cfg: dict[str, Any], b: ClusterBuild, cluster: str, texts: dict[str, str], actor: str) -> dict[str, Any]:
    """구성이 없는 클러스터의 첫 파일을 MR 로 올린다. 브랜치가 없으면 기본 브랜치에서 만든다."""
    head = gl.head(b.branch)
    if not head:
        info = gl.info()
        if info.get("empty_repo"):
            raise BuildError(409, "GitLab 프로젝트가 비어 있습니다 — README 하나를 올려 기본 브랜치를 만드세요")
        base = gl.head(info["default_branch"])
        gl.create_branch(b.branch, base)
        head = base
    have = files_at(gl, head, b)
    if b.inventory_path in have:
        raise BuildError(409, f"이미 구성 파일이 있습니다 — {b.inventory_path}")
    return _open_mr(gl, cfg, b, cluster, f"{cluster}: 구성 추가", actor, head, texts, have)


def _open_mr(gl: Gitlab, cfg: dict[str, Any], b: ClusterBuild, cluster: str, title: str, actor: str, sha: str, new: dict[str, Optional[str]],
             have: dict[str, str]) -> dict[str, Any]:
    work = fill(cfg["work_branch"], cluster, time=datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S"))
    actions = [{"action": "delete" if t is None else "update" if p in have else "create", "file_path": p, **({} if t is None else {"content": t})}
               for p, t in new.items()]
    gl.commit(work, f"{title}\n\nPEP 요청자: {actor}", actions, start_sha=sha)
    m = gl.create_mr(work, b.branch, title, f"PEP K8S 구축에서 만든 변경입니다.\n\n요청자: {actor}")
    return {"iid": m["iid"], "web_url": m.get("web_url"), "source_branch": work, "paths": sorted(new)}
