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


class StaleError(Exception):
    """화면에서 본 뒤에 설정이나 브랜치가 바뀌었다."""


class RejectedError(Exception):
    """보낼 수 없는 사유."""


def _code(s: str) -> str:
    """사용자가 쓴 글자가 GitLab 의 멘션·빠른 명령으로 읽히지 않게 코드로 감싼다."""
    return "`" + " ".join(s.replace("`", "'").split()) + "`"


def _description(username: str, cluster: str, note: str, entries: list[dict[str, Any]]) -> str:
    lines = ["PEP K8S 인스펙터에서 만든 MR 입니다.", "", f"- 클러스터: {_code(cluster)}", f"- 만든 사람: {_code(username)}", ""]
    if note.strip():
        # 줄 머리의 ``/merge`` 같은 빠른 명령이 토큰 권한으로 실행되지 않게 인용문으로만 넣는다.
        lines += [f"> {line}" for line in note.strip().splitlines()] + [""]
    lines.append(f"변경 {len(entries)}건")
    lines += [f"- {_OP_LABEL[e['op']]} {_code(e['name'])}" + (f" — {_code(e['summary'])}" if e["summary"] else "")
              for e in entries[:_LISTED]]
    if len(entries) > _LISTED:
        lines.append(f"- 외 {len(entries) - _LISTED}건")
    return "\n".join(lines)


def _pick(out: dict[str, Any], head: Optional[str], revs: dict[str, str]) -> list[dict[str, Any]]:
    if out["status"] != "ok":
        raise GL.GitLabError(out["detail"] or "GitLab 연동이 꺼져 있습니다.")
    entries = {e["path"]: e for e in out["entries"]}
    if out["head"] != head or any(p not in entries or entries[p]["rev"] != rev for p, rev in revs.items()):
        raise StaleError("그 사이 설정이나 브랜치가 바뀌었습니다 — 다시 읽은 뒤 고르세요.")
    picked = [entries[p] for p in revs]
    if any(e["side"] == "import" for e in picked):
        raise RejectedError("GitLab 에서만 바뀐 것은 내보낼 수 없습니다.")
    secret = next((e for e in picked if e["secret_lines"]), None)
    if secret:
        raise RejectedError(f"「{secret['name']}」 {secret['secret_lines'][0]}번째 줄에 비밀값으로 보이는 글자가 있어 올리지 않습니다.")
    return picked


async def create_request(db: Session, cluster: Cluster, *, username: str, title: str, note: str, head: Optional[str],
                         revs: dict[str, str], transport: Optional[httpx.AsyncBaseTransport] = None) -> dict[str, Any]:
    """``head`` 와 ``revs``({경로: 화면에서 본 내용의 id})가 지금과 다르면 올리지 않는다."""
    cluster_id, name = cluster.id, cluster.name
    cfg, docs, out = await GC.load(db, cluster, transport=transport)
    picked = _pick(out, head, revs)
    db.rollback()
    title = " ".join(title.split())
    prefix = f"{cfg['path']}/" if cfg["path"] else ""
    work = f"{cfg['work_prefix']}/{GL.cluster_slug(name)}/{datetime.utcnow():%Y%m%d-%H%M%S}"
    async with GL.GitLabClient(cfg, transport=transport) as gl:
        head = head or await gl.create_branch(out["branch"])
        have = await gl.tree(head, cfg["path"])
        actions = []
        for path in revs:
            if path in docs:
                actions.append({"action": "update" if path in have else "create", "file_path": prefix + path, "content": docs[path].text})
            elif path in have:
                actions.append({"action": "delete", "file_path": prefix + path})
        await gl.commit(work, start_sha=head, message=title, actions=actions)
        try:
            mr = await gl.create_merge_request(source=work, target=out["branch"], title=title,
                                               description=_description(username, name, note, picked))
        except GL.GitLabError:
            await gl.delete_branch(work)
            raise
    row = InspectorGitRequest(cluster_id=cluster_id, target=GC.target_of(cfg, name), iid=mr["iid"], url=mr["web_url"], title=title,
                              branch=work, files={p: docs[p].text if p in docs else None for p in revs}, created_by=username)
    db.add(row)
    db.commit()
    return {"iid": row.iid, "url": row.url, "branch": work, "files": len(revs)}
