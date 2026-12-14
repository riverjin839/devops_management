"""DEVOPS AI ASSISTANT — 기능 센터(스킬)·도구 레지스트리·프로젝트 API.

대화 자체는 ``/agent/chat/stream``(``assistant=true`` · ``skill`` · ``project_id``)을 쓴다.
쓰기 도구는 없다 — 도구 레지스트리는 읽기만(``services/assistant/tools.py``), 기능 지침의 쓰기 동사는 저장 거부.
"""
from __future__ import annotations

import logging
import uuid
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.auth.deps import get_current_user
from app.database import get_db
from app.models.agent_conversation import AgentConversation
from app.models.assistant import AssistantProject, AssistantSkill, AssistantSkillVersion
from app.models.user import User
from app.services.assistant import feedback as feedback_svc
from app.services.assistant import projects as proj_svc
from app.services.assistant import skills as skill_svc
from app.services.assistant.tools import list_tools
from app.services import audit_logger

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/assistant", tags=["assistant"])


# ── 스키마 ────────────────────────────────────────────────────────────

class SkillRef(BaseModel):
    kind: str = Field(default="wiki_page", max_length=20)
    title: str = Field(..., min_length=1, max_length=200)
    ref: Optional[str] = Field(default=None, max_length=500)


class SkillIn(BaseModel):
    slug: str = Field(..., max_length=32)
    label: str = Field(..., max_length=60)
    description: str = Field(default="", max_length=200)
    category: str = "장애 분석"
    scope: str = "me"
    project_id: Optional[str] = None
    effort: str = "medium"
    body: str = Field(default="", max_length=8000)
    tools: list[str] = Field(default_factory=list)
    output_template: str = Field(default="", max_length=2000)
    refs: list[SkillRef] = Field(default_factory=list)
    examples: str = Field(default="", max_length=2000)
    enabled: bool = True
    pinned: bool = False
    base_version: Optional[int] = Field(default=None, description="편집 시작 시 버전 — 그새 다른 저장이 있으면 409")


class SkillToggle(BaseModel):
    enabled: Optional[bool] = None
    pinned: Optional[bool] = None


class SkillMdIn(BaseModel):
    text: str = Field(..., min_length=1, max_length=20000)


class SkillDraftIn(BaseModel):
    prompt: str = Field(..., min_length=5, max_length=500)


class ProjectIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    instructions: str = Field(default="", max_length=8000)
    cluster_id: Optional[str] = None
    namespace: Optional[str] = Field(default=None, max_length=128)
    default_skill: Optional[str] = Field(default=None, max_length=32)
    sources: list[SkillRef] = Field(default_factory=list)
    shared: bool = False
    tenant_id: Optional[str] = None


def _uuid(v: Optional[str]) -> Optional[uuid.UUID]:
    if not v:
        return None
    try:
        return uuid.UUID(str(v))
    except ValueError:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"잘못된 id: {v}")


def _audit(db: Session, user: User, action: str, target: str, detail: dict[str, Any]) -> None:
    try:
        audit_logger.record(db, action=action, actor=user, target_type="assistant_skill", target_id=target, details=detail)
    except Exception:  # noqa: BLE001 — 감사 실패가 저장을 막지 않는다
        logger.debug("audit skip: %s", action)


# ── 도구 ──────────────────────────────────────────────────────────────

@router.get("/tools")
def get_tools(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """도구 레지스트리(전부 읽기) + 도구별 이 사용자에게 보이는 기능 수."""
    counts: dict[str, int] = {}
    for sk in skill_svc.visible_query(db, user).all():
        for t in sk.tools or []:
            counts[t] = counts.get(t, 0) + 1
    return {"data": [{**t, "skills": counts.get(t["name"], 0)} for t in list_tools()]}


# ── 기능(스킬) ────────────────────────────────────────────────────────

@router.get("/skills")
def list_skills(
    category: Optional[str] = None,
    q: Optional[str] = None,
    feedback_days: int = Query(30, ge=1, le=365),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    query = skill_svc.visible_query(db, user)
    if category:
        query = query.filter(AssistantSkill.category == category)
    if q:
        like = f"%{q.strip()}%"
        query = query.filter(
            AssistantSkill.label.ilike(like) | AssistantSkill.slug.ilike(like) | AssistantSkill.description.ilike(like)
        )
    rows = query.order_by(AssistantSkill.pinned.desc(), AssistantSkill.label.asc()).all()
    fb = feedback_svc.summary(db, [r.id for r in rows], days=feedback_days)
    empty = {"up": 0, "down": 0, "top_reason": None, "top_reason_count": 0}
    return {
        "data": [{**skill_svc.to_dict(r, user), "feedback": fb.get(str(r.id), empty)} for r in rows],
        "meta": {"feedback_days": feedback_days, "feedback_reasons": feedback_svc.reasons_list(),
                 "categories": list(skill_svc.CATEGORIES), "scopes": list(skill_svc.SCOPES), "efforts": list(skill_svc.EFFORTS),
                 "can_save_all": skill_svc.is_admin(user), "can_save_project": skill_svc.is_operator(user)},
    }


@router.get("/skills/{skill_id}/feedback")
def skill_feedback(
    skill_id: str,
    days: int = Query(30, ge=1, le=365),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """그 기능의 아쉬워요 답 목록 — 관리자·기능 작성자만(다른 사용자의 질문이 보이므로)."""
    sk = skill_svc.get_visible(db, skill_id, user)
    admin = skill_svc.is_admin(user)
    if not admin and sk.owner != user.username:
        raise HTTPException(status_code=403, detail="관리자와 기능 작성자만 볼 수 있습니다.")
    return {"data": feedback_svc.down_list(db, sk.id, viewer=user.username, admin=admin, days=days),
            "meta": {"days": days, "reasons": feedback_svc.reasons_list()}}


def _check_and_normalize(db: Session, user: User, body: SkillIn, exclude_id: Optional[uuid.UUID] = None) -> dict[str, Any]:
    data = skill_svc.normalize(body.model_dump(exclude={"base_version"}))
    errs = skill_svc.validate(data)
    if errs:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, " · ".join(errs))
    skill_svc.assert_can_save_scope(db, user, data["scope"], data.get("project_id"))
    skill_svc.assert_slug_free(db, user, data["slug"], exclude_id)
    return data


@router.post("/skills", status_code=status.HTTP_201_CREATED)
def create_skill(body: SkillIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    data = _check_and_normalize(db, user, body)
    sk = AssistantSkill(owner=user.username, version=1, is_seed=False)
    skill_svc.apply_fields(sk, data, user)
    db.add(sk)
    db.flush()
    skill_svc.record_version(db, sk, user)
    db.commit()
    db.refresh(sk)
    _audit(db, user, "assistant.skill.create", str(sk.id), {"slug": sk.slug, "scope": sk.scope})
    return skill_svc.to_dict(sk, user)


@router.get("/skills/{skill_id}")
def get_skill(skill_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return skill_svc.to_dict(skill_svc.get_visible(db, skill_id, user), user)


@router.put("/skills/{skill_id}")
def update_skill(skill_id: str, body: SkillIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    sk = skill_svc.get_visible(db, skill_id, user)
    ok, why = skill_svc.can_edit(user, sk)
    if not ok:
        raise HTTPException(status.HTTP_403_FORBIDDEN, why)
    if body.base_version is not None and body.base_version != sk.version:
        raise HTTPException(status.HTTP_409_CONFLICT, f"그새 다른 저장이 있습니다(현재 v{sk.version}). 다시 열어 고치세요.")
    data = _check_and_normalize(db, user, body, sk.id)
    skill_svc.apply_fields(sk, data, user)
    sk.version = (sk.version or 0) + 1
    skill_svc.record_version(db, sk, user)
    db.commit()
    db.refresh(sk)
    _audit(db, user, "assistant.skill.update", str(sk.id), {"slug": sk.slug, "version": sk.version})
    return skill_svc.to_dict(sk, user)


@router.patch("/skills/{skill_id}")
def toggle_skill(skill_id: str, body: SkillToggle, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """켜기/끄기·고정 — 버전을 올리지 않는다(내용 변경이 아님)."""
    sk = skill_svc.get_visible(db, skill_id, user)
    ok, why = skill_svc.can_edit(user, sk)
    if not ok:
        raise HTTPException(status.HTTP_403_FORBIDDEN, why)
    if body.enabled is not None:
        sk.enabled = body.enabled
    if body.pinned is not None:
        sk.pinned = body.pinned
    sk.updated_by = user.username
    db.commit()
    return skill_svc.to_dict(sk, user)


@router.delete("/skills/{skill_id}")
def delete_skill(skill_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    sk = skill_svc.get_visible(db, skill_id, user)
    ok, why = skill_svc.can_edit(user, sk)
    if not ok:
        raise HTTPException(status.HTTP_403_FORBIDDEN, why)
    slug = sk.slug
    db.delete(sk)
    db.commit()
    _audit(db, user, "assistant.skill.delete", skill_id, {"slug": slug})
    return {"ok": True}


@router.post("/skills/{skill_id}/copy", status_code=status.HTTP_201_CREATED)
def copy_skill(skill_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """개인 사본(범위 나만) — 호출 뒤에 -2, -3 … 을 붙여 겹치지 않게."""
    src = skill_svc.get_visible(db, skill_id, user)
    base = src.slug[:28]
    n = 2
    taken = {s for (s,) in skill_svc.visible_query(db, user).with_entities(AssistantSkill.slug).all()}
    while f"{base}-{n}" in taken:
        n += 1
    data = skill_svc.snapshot(src)
    data.update(slug=f"{base}-{n}", label=f"{src.label} 사본"[:60], scope="me", project_id=None, pinned=False)
    sk = AssistantSkill(owner=user.username, version=1, is_seed=False)
    skill_svc.apply_fields(sk, data, user)
    db.add(sk)
    db.flush()
    skill_svc.record_version(db, sk, user)
    db.commit()
    db.refresh(sk)
    return skill_svc.to_dict(sk, user)


@router.get("/skills/{skill_id}/versions")
def list_versions(skill_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    sk = skill_svc.get_visible(db, skill_id, user)
    rows = (db.query(AssistantSkillVersion).filter(AssistantSkillVersion.skill_id == sk.id)
            .order_by(AssistantSkillVersion.version.desc()).limit(50).all())
    return {"data": [{"version": r.version, "saved_by": r.saved_by, "saved_at": r.saved_at.isoformat() if r.saved_at else None,
                      "snapshot": r.snapshot} for r in rows]}


@router.get("/skills/{skill_id}/export", response_class=PlainTextResponse)
def export_skill(skill_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    sk = skill_svc.get_visible(db, skill_id, user)
    return PlainTextResponse(
        skill_svc.render_skill_md(skill_svc.snapshot(sk)), media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{sk.slug}.SKILL.md"'},
    )


@router.post("/skills/parse")
def parse_skill(body: SkillMdIn, user: User = Depends(get_current_user)):  # noqa: ARG001 — 인증만
    """SKILL.md → 편집기 초안(저장하지 않는다)."""
    return skill_svc.parse_skill_md(body.text)


@router.post("/skills/render")
def render_skill(body: SkillIn, user: User = Depends(get_current_user)):  # noqa: ARG001
    """편집 중인 값 → SKILL.md 문자열(미리보기와 내보내기가 같은 형식을 쓰게)."""
    return {"text": skill_svc.render_skill_md(skill_svc.normalize(body.model_dump(exclude={"base_version"})))}


_DRAFT_PROMPT = """너는 PEP DEVOPS AI ASSISTANT 의 '기능(스킬)' 작성자다. 아래 요청으로 기능 초안을 JSON 하나로만 답하라.
키: label(한국어 1~3단어), slug(영문 소문자·숫자·-, 3~32자), description(무엇을·언제, 200자 이내),
category(장애 분석|로그|점검|문서|위키 중 하나), effort(low|medium|high), tools(아래 도구 이름 배열),
body(마크다운 단계별 지침, {{cluster}} {{namespace}} 변수 사용 가능), output_template(## 헤딩 3~4줄), examples(한 줄에 하나).
규칙: 클러스터를 바꾸는 명령(apply·patch·delete·scale·exec·restart·drain·cordon)을 지침에 쓰지 않는다 — 조치는 제안만.
도구: {tools}
요청: {prompt}"""


@router.post("/skills/draft")
async def draft_skill(body: SkillDraftIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """한 문장 → 기능 초안(LLM, 저장 안 함). LLM 이 없거나 답이 깨지면 ``status: offline|error`` 와 빈 초안 — 500 없음."""
    import json
    import re

    from app.services.llm import llm_service
    from app.services.llm.service import llm_tenant_context
    from app.services.tenant_scope import resolve_llm_tenant

    tools = ", ".join(t["name"] for t in list_tools())
    try:
        with llm_tenant_context(resolve_llm_tenant(db, user)):
            res = await llm_service.chat_for_purpose("chat", _DRAFT_PROMPT.format(tools=tools, prompt=body.prompt))
    except Exception as exc:  # noqa: BLE001
        return {"status": "error", "error": str(exc)[:200], "draft": None}
    text = res.text or ""
    if res.status != "ok" or not text:
        return {"status": res.status or "offline", "error": res.error, "draft": None}
    m = re.search(r"\{.*\}", text, re.S)
    try:
        raw = json.loads(m.group(0)) if m else {}
    except ValueError:
        return {"status": "error", "error": "초안 JSON 을 읽지 못했습니다", "draft": None}
    draft = skill_svc.normalize({
        "label": str(raw.get("label", ""))[:60], "slug": str(raw.get("slug", ""))[:32],
        "description": str(raw.get("description", ""))[:200],
        "category": raw.get("category") if raw.get("category") in skill_svc.CATEGORIES else "장애 분석",
        "effort": raw.get("effort") if raw.get("effort") in skill_svc.EFFORTS else "medium",
        "tools": [t for t in (raw.get("tools") or []) if isinstance(t, str)],
        "body": str(raw.get("body", ""))[:8000], "output_template": str(raw.get("output_template", ""))[:2000],
        "examples": raw.get("examples") if isinstance(raw.get("examples"), str) else "\n".join(map(str, raw.get("examples") or [])),
    })
    from app.services.assistant.tools import TOOL_NAMES

    draft["tools"] = [t for t in draft["tools"] if t in TOOL_NAMES]
    return {"status": "ok", "model": res.model, "draft": draft}


# ── 프로젝트 ──────────────────────────────────────────────────────────

def _cluster_names(db: Session, ids: set) -> dict:
    if not ids:
        return {}
    from app.models.cluster import Cluster

    return {str(c.id): c.name for c in db.query(Cluster).filter(Cluster.id.in_(list(ids))).all()}


def _conv_counts(db: Session, user: User) -> dict:
    rows = (db.query(AgentConversation.project_id, func.count(AgentConversation.id))
            .filter(AgentConversation.username == user.username, AgentConversation.project_id.isnot(None))
            .group_by(AgentConversation.project_id).all())
    return {str(pid): n for pid, n in rows}


@router.get("/projects")
def list_projects(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    rows = proj_svc.visible_query(db, user).order_by(AssistantProject.updated_at.desc()).all()
    names = _cluster_names(db, {r.cluster_id for r in rows if r.cluster_id})
    counts = _conv_counts(db, user)
    return {"data": [proj_svc.to_dict(r, user, conversations=counts.get(str(r.id), 0),
                                      cluster_name=names.get(str(r.cluster_id))) for r in rows]}


def _project_fields(p: AssistantProject, body: ProjectIn) -> None:
    p.name = body.name.strip()
    p.instructions = body.instructions
    p.cluster_id = _uuid(body.cluster_id)
    p.namespace = (body.namespace or "").strip() or None
    p.default_skill = (body.default_skill or "").strip() or None
    p.sources = [s.model_dump() for s in body.sources][:50]
    p.shared = body.shared
    p.tenant_id = _uuid(body.tenant_id)


@router.post("/projects", status_code=status.HTTP_201_CREATED)
def create_project(body: ProjectIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    p = AssistantProject(owner=user.username)
    _project_fields(p, body)
    db.add(p)
    db.commit()
    db.refresh(p)
    return proj_svc.to_dict(p, user)


@router.get("/projects/{project_id}")
def get_project(project_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    p = proj_svc.get_visible_project(db, project_id, user)
    names = _cluster_names(db, {p.cluster_id} if p.cluster_id else set())
    return proj_svc.to_dict(p, user, conversations=_conv_counts(db, user).get(str(p.id), 0),
                            cluster_name=names.get(str(p.cluster_id)))


@router.put("/projects/{project_id}")
def update_project(project_id: str, body: ProjectIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    p = proj_svc.get_visible_project(db, project_id, user)
    ok, why = proj_svc.can_edit(user, p)
    if not ok:
        raise HTTPException(status.HTTP_403_FORBIDDEN, why)
    _project_fields(p, body)
    db.commit()
    db.refresh(p)
    return proj_svc.to_dict(p, user)


@router.delete("/projects/{project_id}")
def delete_project(
    project_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
    keep_conversations: bool = Query(default=True),
):
    """프로젝트 삭제 — 대화는 남기고 프로젝트 소속만 푼다. 프로젝트 범위 기능은 함께 지운다."""
    p = proj_svc.get_visible_project(db, project_id, user)
    ok, why = proj_svc.can_edit(user, p)
    if not ok:
        raise HTTPException(status.HTTP_403_FORBIDDEN, why)
    if keep_conversations:
        db.query(AgentConversation).filter(AgentConversation.project_id == p.id).update(
            {AgentConversation.project_id: None}, synchronize_session=False)
    db.query(AssistantSkill).filter(AssistantSkill.scope == "project", AssistantSkill.project_id == p.id).delete(
        synchronize_session=False)
    db.delete(p)
    db.commit()
    return {"ok": True}
