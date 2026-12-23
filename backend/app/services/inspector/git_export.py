"""고른 변경을 GitLab MR 로 올린다 — 클러스터 브랜치에 직접 쓰지 않고 작업 브랜치에서 MR 을 연다."""
from __future__ import annotations

from datetime import datetime
from typing import Any, Optional

import httpx
from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.models.inspector import InspectorGitRequest
from app.services import gitlab_service as GL
from app.services.inspector import git_compare as GC

_OP_LABEL = {"add": "추가", "edit": "수정", "delete": "삭제"}
_LISTED = 100


def _code(s: str) -> str:
    """사용자가 쓴 글자가 GitLab 의 멘션·빠른 명령으로 읽히지 않게 코드로 감싼다."""
    return "`" + " ".join(s.replace("`", "'").split()) + "`"


def _description(intro: str, username: str, cluster: str, note: str, entries: list[dict[str, Any]]) -> str:
    lines = [intro, "", f"- 클러스터: {_code(cluster)}", f"- 만든 사람: {_code(username)}", ""]
    if note.strip():
        # 줄 머리의 ``/merge`` 같은 빠른 명령이 토큰 권한으로 실행되지 않게 인용문으로만 넣는다.
        lines += [f"> {line}" for line in note.strip().splitlines()] + [""]
    lines.append(f"변경 {len(entries)}건")
    lines += [f"- {_OP_LABEL[e['op']]} {_code(e['name'])}" + (f" — {_code(e['summary'])}" if e["summary"] else "")
              for e in entries[:_LISTED]]
    if len(entries) > _LISTED:
        lines.append(f"- 외 {len(entries) - _LISTED}건")
    return "\n".join(lines)


async def open_request(db: Session, gl: GL.GitLabClient, cfg: dict[str, Any], cluster_id: Any, cluster_name: str, *, kind: str, head: str,
                       title: str, note: str, intro: str, username: str, entries: list[dict[str, Any]],
                       files: dict[str, Optional[str]]) -> dict[str, Any]:
    """``files``({경로: 새 내용, 지우면 None})를 작업 브랜치에 커밋하고 클러스터 브랜치로 MR 을 연다."""
    title = " ".join(title.split())
    prefix = f"{cfg['path']}/" if cfg["path"] else ""
    work = f"{cfg['work_prefix']}/{GL.cluster_slug(cluster_name)}/{datetime.utcnow():%Y%m%d-%H%M%S}"
    have = await gl.tree(head, cfg["path"])
    actions = [{"action": "update" if p in have else "create", "file_path": prefix + p, "content": text} if text is not None
               else {"action": "delete", "file_path": prefix + p} for p, text in files.items() if text is not None or p in have]
    await gl.commit(work, start_sha=head, message=title, actions=actions)
    try:
        mr = await gl.create_merge_request(source=work, target=GL.branch_for(cfg, cluster_name), title=title,
                                           description=_description(intro, username, cluster_name, note, entries))
    except GL.GitLabError:
        await gl.delete_branch(work)
        raise
    db.add(InspectorGitRequest(cluster_id=cluster_id, target=GC.target_of(cfg, cluster_name), iid=mr["iid"], url=mr["web_url"],
                               kind=kind, title=title, branch=work, files=files, created_by=username))
    db.commit()
    return {"iid": mr["iid"], "url": mr["web_url"], "branch": work, "files": len(files)}


async def create_request(db: Session, cluster: Cluster, *, username: str, title: str, note: str, head: Optional[str],
                         revs: dict[str, str], transport: Optional[httpx.AsyncBaseTransport] = None) -> dict[str, Any]:
    """고른 변경을 PEP 값으로 올린다. 클러스터 브랜치가 없으면 기본 브랜치에서 만든다."""
    cluster_id, name = cluster.id, cluster.name
    now = await GC.load(db, cluster, transport=transport)
    picked = now.pick(head, revs)
    if any(e["side"] == "import" for e in picked):
        raise GC.RejectedError("GitLab 에서만 바뀐 것은 내보낼 수 없습니다.")
    secret = next((e for e in picked if e["secret_lines"]), None)
    if secret:
        raise GC.RejectedError(f"「{secret['name']}」 {secret['secret_lines'][0]}번째 줄에 비밀값으로 보이는 글자가 있어 올리지 않습니다.")
    db.rollback()
    async with GL.GitLabClient(now.cfg, transport=transport) as gl:
        return await open_request(db, gl, now.cfg, cluster_id, name, kind="export", head=head or await gl.create_branch(now.out["branch"]),
                                  title=title, note=note, intro="PEP K8S 인스펙터에서 만든 MR 입니다.", username=username, entries=picked,
                                  files={p: GC.text_of(now.docs.get(p)) for p in revs})
