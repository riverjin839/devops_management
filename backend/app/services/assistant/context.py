"""대화 프롬프트에 붙는 어시스턴트 컨텍스트 — 프로젝트 지침·범위 + 고른 기능 본문 + 켜진 기능 목록.

점진 로딩: 켜진 기능은 ``/호출 — 설명`` 한 줄씩만 싣고, 본문은 사용자가 고른 기능(또는 프로젝트 기본 기능)만 붙인다.
"""
from __future__ import annotations

import logging
import uuid
from typing import Optional

from sqlalchemy.orm import Session

from app.models.assistant import AssistantProject, AssistantSkill
from app.models.user import User

logger = logging.getLogger(__name__)

READ_ONLY_RULE = (
    "너는 DEVOPS AI ASSISTANT 다. 클러스터 정보는 읽기만 한다 — 변경 명령을 실행하거나 실행했다고 말하지 않는다. "
    "조치가 필요하면 확인 명령 예시와 PEP 화면 이름을 제안만 한다."
)


def _fill(text: str, values: dict[str, str]) -> str:
    for k, v in values.items():
        text = text.replace("{{" + k + "}}", v or "-")
    return text


def build(db: Session, user: User, *, skill_slug: Optional[str], project_id: Optional[str],
          scope: Optional[dict] = None) -> tuple[str, Optional[AssistantSkill]]:
    """(프롬프트 앞에 붙일 블록, 사용한 기능). 실패해도 대화는 계속 — 빈 블록."""
    from app.services.assistant import projects, skills

    try:
        project: Optional[AssistantProject] = None
        if project_id:
            project = projects.get_visible_project(db, project_id, user)
        values = {
            "cluster": (scope or {}).get("cluster_name") or "",
            "namespace": (scope or {}).get("namespace") or (project.namespace if project else "") or "",
            "project": project.name if project else "",
            "user": user.username,
        }
        parts = [READ_ONLY_RULE]
        if project is not None:
            parts.append(f"[프로젝트: {project.name}]\n{project.instructions.strip()}" if project.instructions else f"[프로젝트: {project.name}]")
            if project.sources:
                parts.append("[프로젝트 지식]\n" + "\n".join(f"- {s.get('kind', '')}: {s.get('title', '')}" for s in project.sources))
        if values["cluster"] or values["namespace"]:
            parts.append(f"[범위] 클러스터 {values['cluster'] or '전체'} · 네임스페이스 {values['namespace'] or '전체'}")
        enabled = skills.enabled_for(db, user, project.id if project else None)
        chosen = None
        slug = skill_slug or (project.default_skill if project else None)
        if slug:
            chosen = next((s for s in enabled if s.slug == slug), None)
        if enabled:
            parts.append("[쓸 수 있는 기능]\n" + "\n".join(f"- /{s.slug} — {s.description}" for s in enabled))
        if chosen is not None:
            block = f"[기능 /{chosen.slug} — {chosen.label}]\n{_fill(chosen.body, values)}"
            if chosen.output_template:
                block += f"\n\n[출력 틀]\n{chosen.output_template}"
            parts.append(block)
        return "\n\n".join(parts), chosen
    except Exception as exc:  # noqa: BLE001 — 컨텍스트 실패가 대화를 막지 않는다(권한 오류는 위로)
        from fastapi import HTTPException

        if isinstance(exc, HTTPException):
            raise
        logger.warning("assistant context 조립 실패: %s", exc)
        db.rollback()
        return READ_ONLY_RULE, None


def bump_use(db: Session, skill: Optional[AssistantSkill]) -> None:
    if skill is None:
        return
    try:
        db.query(AssistantSkill).filter(AssistantSkill.id == skill.id).update(
            {AssistantSkill.use_count: AssistantSkill.use_count + 1}, synchronize_session=False)
        db.commit()
    except Exception:  # noqa: BLE001
        db.rollback()


def project_uuid(project_id: Optional[str]) -> Optional[uuid.UUID]:
    try:
        return uuid.UUID(str(project_id)) if project_id else None
    except ValueError:
        return None
