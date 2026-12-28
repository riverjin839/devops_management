"""AI 챗봇 대화 지속성 — 대화(conversation) + 메시지(message).

AgentChat 이 새로고침 후에도 대화를 이어가고, 서버가 최근 메시지로 멀티턴
히스토리를 구성하기 위한 저장소. 로그성(무한 증가) — backup LOG_TABLES +
retention purge(180일) 대상. 메시지에는 실행 가능한 필드가 없다 (분석 전용).
"""
import uuid
from datetime import datetime

from sqlalchemy import Column, DateTime, Index, Integer, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base


class AgentConversation(Base):
    __tablename__ = "agent_conversations"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    # username — user 테이블 FK 를 걸지 않는다 (사용자 삭제가 대화 이력을 막지 않게).
    username = Column(String(128), nullable=False, index=True)
    title = Column(String(120), nullable=False, default="새 대화")
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=func.now())
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow)
    # 대화 요약 기억(설정 llm_settings.chat_memory.summarize) — 최근 메시지 창 밖으로 밀려난 대화를 LLM 이
    # 요약해 둔다. summary_upto = 요약에 들어간 앞쪽 메시지 수(그 뒤만 다시 요약한다).
    summary = Column(Text, nullable=True)
    summary_upto = Column(Integer, nullable=False, default=0, server_default="0")
    # DEVOPS AI ASSISTANT 프로젝트(``assistant_projects.id``) — FK 없음(프로젝트 삭제가 대화를 막지 않게).
    project_id = Column(UUID(as_uuid=True), nullable=True, index=True)


class AgentMessage(Base):
    __tablename__ = "agent_messages"
    __table_args__ = (
        Index("ix_agent_messages_conversation_created", "conversation_id", "created_at"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    conversation_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    role = Column(String(16), nullable=False)          # user | assistant
    content = Column(Text, nullable=False, default="")
    citations = Column(JSONB, nullable=True)           # RAG 근거 인용
    requests = Column(JSONB, nullable=True)            # need_more_info 정보요청
    steps = Column(JSONB, nullable=True)               # 어시스턴트 조사 과정 [{i, tool, target, status, summary, ms, cmd}] — cmd 는 관리자에게만 보인다
    model = Column(String(128), nullable=True)
    # DEVOPS AI ASSISTANT — 답을 만든 기능(``assistant_skills.id``, FK 없음 — 기능 삭제가 대화를 막지 않게)
    skill_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    # 답 평가(대화 주인 1명) — up | down. down 은 사유(FEEDBACK_REASONS) 필수, 메모 선택.
    feedback = Column(String(8), nullable=True)
    feedback_reason = Column(String(32), nullable=True)
    feedback_note = Column(Text, nullable=True)
    feedback_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=func.now())
