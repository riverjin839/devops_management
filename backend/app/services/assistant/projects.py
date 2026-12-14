"""어시스턴트 프로젝트 — 가시 범위와 대화 컨텍스트.

보이는 프로젝트 = 내가 만든 것 + ``shared`` 인 것(테넌트가 있으면 그 테넌트 멤버만, 없으면 전체) + admin 은 전부.
"""
from __future__ import annotations

import uuid
from typing import Any, Optional

from fastapi import HTTPException, status
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.models.assistant import AssistantProject
from app.models.user import User
from app.services.tenant_scope import user_tenant_ids

SOURCE_KINDS = ("wiki_page", "wiki_source", "work_project", "ops_note", "work_guide", "url")


def visible_query(db: Session, user: User):
    q = db.query(AssistantProject)
    if user.role == "admin":
        return q
    tids = list(user_tenant_ids(db, user))
    shared_ok = AssistantProject.tenant_id.is_(None)
    if tids:
        shared_ok = or_(shared_ok, AssistantProject.tenant_id.in_(tids))
    return q.filter(or_(AssistantProject.owner == user.username, (AssistantProject.shared.is_(True)) & shared_ok))


def visible_project_ids(db: Session, user: User) -> set[uuid.UUID]:
    return {pid for (pid,) in visible_query(db, user).with_entities(AssistantProject.id).all()}


def get_visible_project(db: Session, project_id: Any, user: User) -> AssistantProject:
    try:
        pid = uuid.UUID(str(project_id))
    except ValueError:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "프로젝트를 찾을 수 없습니다.")
    row = visible_query(db, user).filter(AssistantProject.id == pid).first()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "프로젝트를 찾을 수 없습니다.")
    return row


def can_edit(user: User, p: AssistantProject) -> tuple[bool, Optional[str]]:
    if p.owner == user.username or user.role == "admin":
        return True, None
    return False, "만든 사람이나 관리자만 고칠 수 있습니다"


def to_dict(p: AssistantProject, user: Optional[User] = None, *, conversations: int = 0, cluster_name: Optional[str] = None) -> dict[str, Any]:
    d = {
        "id": str(p.id), "name": p.name, "instructions": p.instructions or "",
        "cluster_id": str(p.cluster_id) if p.cluster_id else None, "cluster_name": cluster_name,
        "namespace": p.namespace, "default_skill": p.default_skill, "sources": p.sources or [],
        "owner": p.owner, "shared": bool(p.shared), "tenant_id": str(p.tenant_id) if p.tenant_id else None,
        "conversations": conversations,
        "created_at": p.created_at.isoformat() if p.created_at else None,
        "updated_at": p.updated_at.isoformat() if p.updated_at else None,
    }
    if user is not None:
        ok, why = can_edit(user, p)
        d["can_edit"], d["edit_hint"] = ok, why
    return d
