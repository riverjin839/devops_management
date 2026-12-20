"""문서 허브 고도화 모델 — 템플릿(D-284)·버전·댓글(D-285)·AI 정리 제안(D-287)."""
import uuid
from datetime import datetime

from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base


class DocTemplate(Base):
    """파트가 함께 고쳐 쓰는 문서 템플릿 — 기본 템플릿(코드)은 복사해서 여기로 가져와 고친다."""

    __tablename__ = "doc_templates"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String(100), nullable=False)
    description = Column(String(300), nullable=True)
    doc_type = Column(String(20), nullable=True)   # 이 템플릿으로 만든 문서의 기본 유형
    html = Column(Text, nullable=False, default="")
    use_count = Column(Integer, nullable=False, default=0, server_default="0")
    created_by = Column(String(100), nullable=True)
    updated_by = Column(String(100), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class WorkGuideVersion(Base):
    """문서 저장 직전 상태 스냅샷 — 본문·제목이 바뀔 때마다 1건."""

    __tablename__ = "work_guide_versions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    guide_id = Column(UUID(as_uuid=True), ForeignKey("work_guides.id", ondelete="CASCADE"), nullable=False, index=True)
    version = Column(Integer, nullable=False)
    title = Column(String(200), nullable=False)
    content = Column(Text, nullable=True)
    edited_by = Column(String(100), nullable=True)   # 이 스냅샷을 대체한 저장을 한 사람
    created_at = Column(DateTime, default=datetime.utcnow)


class WorkGuideComment(Base):
    __tablename__ = "work_guide_comments"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    guide_id = Column(UUID(as_uuid=True), ForeignKey("work_guides.id", ondelete="CASCADE"), nullable=False, index=True)
    author = Column(String(100), nullable=True)
    body = Column(Text, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)


class DocProposal(Base):
    """LLM 이 여러 문서를 정리해 만든 새 페이지 초안 — 사람이 승인해야 문서가 된다."""

    __tablename__ = "doc_proposals"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    kind = Column(String(20), nullable=False)          # summary / sop / faq / incident
    title = Column(String(200), nullable=False)
    content = Column(Text, nullable=True)
    source_ids = Column(JSONB, nullable=False, default=list)   # list[str(work_guide id)]
    status = Column(String(20), nullable=False, default="pending", index=True)  # pending/approved/rejected/failed
    error = Column(Text, nullable=True)
    created_by = Column(String(100), nullable=True)
    reviewed_by = Column(String(100), nullable=True)
    guide_id = Column(UUID(as_uuid=True), ForeignKey("work_guides.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    reviewed_at = Column(DateTime, nullable=True)
