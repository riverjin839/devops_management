"""DEVOPS AI ASSISTANT — 기능 센터(스킬)·기능 버전·프로젝트.

- ``AssistantSkill`` — 지침·허용 도구·출력 틀을 묶은 재사용 단위(Agent Skills 방식). 시드지만 DB 행이라 화면에서 고친다
  (지운 시드는 되살리지 않는다). 범위 ``me``(본인) · ``project``(그 프로젝트 대화) · ``all``(모든 사용자, admin 저장).
- ``AssistantSkillVersion`` — 저장 1회 = 1행, 그 시점 전체 스냅샷. 되돌리기는 스냅샷을 편집기에 채워 새 버전으로 저장한다.
- ``AssistantProject`` — 대화 묶음 + 공통 지침 + 기본 범위(클러스터·네임스페이스) + 지식 원천 참조.

대화 자체는 기존 ``agent_conversations``/``agent_messages`` 를 쓰고, 프로젝트 소속만 ``agent_conversations.project_id`` 로 잇는다.
"""
import uuid
from datetime import datetime

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base


class AssistantSkill(Base):
    __tablename__ = "assistant_skills"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    slug = Column(String(32), nullable=False, index=True)          # 대화에서 /slug 로 부른다
    label = Column(String(60), nullable=False)
    description = Column(String(200), nullable=False, default="")  # 모델이 기능을 고르는 근거 — 무엇을 · 언제
    category = Column(String(20), nullable=False, default="장애 분석")
    scope = Column(String(10), nullable=False, default="me")       # me | project | all
    owner = Column(String(128), nullable=True, index=True)         # 만든 사람(username) — scope=me 의 소유자
    project_id = Column(UUID(as_uuid=True), nullable=True, index=True)  # scope=project
    effort = Column(String(10), nullable=False, default="medium")  # low | medium | high
    body = Column(Text, nullable=False, default="")
    tools = Column(JSONB, nullable=False, default=list)            # 허용 도구 이름 — 전부 읽기 도구
    output_template = Column(Text, nullable=False, default="")
    refs = Column(JSONB, nullable=False, default=list)             # [{kind, title, ref}]
    examples = Column(Text, nullable=False, default="")            # 한 줄에 하나
    enabled = Column(Boolean, nullable=False, default=True)
    pinned = Column(Boolean, nullable=False, default=False)
    is_seed = Column(Boolean, nullable=False, default=False)
    version = Column(Integer, nullable=False, default=1)
    use_count = Column(Integer, nullable=False, default=0, server_default="0")
    updated_by = Column(String(128), nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=func.now())
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow)


class AssistantSkillVersion(Base):
    __tablename__ = "assistant_skill_versions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    skill_id = Column(UUID(as_uuid=True), ForeignKey("assistant_skills.id", ondelete="CASCADE"), nullable=False, index=True)
    version = Column(Integer, nullable=False)
    snapshot = Column(JSONB, nullable=False)
    saved_by = Column(String(128), nullable=True)
    saved_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=func.now())


class AssistantProject(Base):
    __tablename__ = "assistant_projects"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String(80), nullable=False)
    instructions = Column(Text, nullable=False, default="")
    cluster_id = Column(UUID(as_uuid=True), nullable=True)         # 기본 범위 — FK 없음(클러스터 삭제가 막히지 않게)
    namespace = Column(String(128), nullable=True)
    default_skill = Column(String(32), nullable=True)              # 기본 기능 slug
    sources = Column(JSONB, nullable=False, default=list)          # 지식 원천 [{kind, title, ref}]
    owner = Column(String(128), nullable=False, index=True)
    shared = Column(Boolean, nullable=False, default=False)        # 다른 사용자에게 보이기(테넌트가 있으면 그 멤버만)
    tenant_id = Column(UUID(as_uuid=True), nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=func.now())
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow)
