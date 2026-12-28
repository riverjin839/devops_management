"""문서 허브 고도화(D-289~D-294) 스키마 — 설정·템플릿·버전·댓글·AI 정리·작업."""
from datetime import datetime
from typing import List, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, Field


class DocHubSettings(BaseModel):
    # draw.io 편집기 주소(폐쇄망 자체 호스팅 — 예: https://drawio.corp.local). 비우면 편집 대신 파일 가져오기만.
    drawio_url: str = Field("", max_length=500)
    # 사내 메신저(CUBE 등) 알림 — 알림 채널(Webhook·Slack) id. 비우면 보내지 않는다.
    notify_channel_id: Optional[UUID] = None
    # 어떤 일에 알릴지
    notify_on_approve: bool = True
    notify_on_incident: bool = True


_ORM = {"from_attributes": True}


# ── 템플릿(D-290) ─────────────────────────────────────────────
class DocTemplateIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    description: Optional[str] = Field(None, max_length=300)
    doc_type: Optional[str] = Field(None, max_length=20)
    html: str = ""


class DocTemplateOut(DocTemplateIn):
    model_config = _ORM
    id: UUID
    use_count: int
    created_by: Optional[str] = None
    updated_by: Optional[str] = None
    updated_at: Optional[datetime] = None


# ── 버전·댓글(D-291) ──────────────────────────────────────────
class GuideVersionRow(BaseModel):
    model_config = _ORM
    id: UUID
    version: int
    title: str
    edited_by: Optional[str] = None
    created_at: datetime


class GuideVersionOut(GuideVersionRow):
    content: Optional[str] = None


class GuideCommentIn(BaseModel):
    body: str = Field(..., min_length=1, max_length=5000)


class GuideCommentOut(BaseModel):
    model_config = _ORM
    id: UUID
    author: Optional[str] = None
    body: str
    created_at: datetime


# ── 작업·장애 → 문서(D-292) ───────────────────────────────────
class WorkRecordRow(BaseModel):
    id: UUID
    type: str
    title: str
    service: Optional[str] = None
    assignee: str
    status: str
    started_at: datetime
    closed_at: Optional[datetime] = None
    comment_count: int
    guide_id: Optional[UUID] = None


class WorkToGuideIn(BaseModel):
    parent_id: Optional[UUID] = None


# ── AI 정리 제안(D-293) ───────────────────────────────────────
ProposalKind = Literal["summary", "sop", "faq", "incident"]


class ProposalIn(BaseModel):
    kind: ProposalKind
    title: str = Field(..., min_length=1, max_length=200)
    source_ids: List[UUID] = Field(..., min_length=1, max_length=12)


class ProposalOut(BaseModel):
    model_config = _ORM
    id: UUID
    kind: str
    title: str
    content: Optional[str] = None
    source_ids: List[str]
    status: str
    error: Optional[str] = None
    created_by: Optional[str] = None
    reviewed_by: Optional[str] = None
    guide_id: Optional[UUID] = None
    created_at: datetime
    reviewed_at: Optional[datetime] = None


class ProposalApproveIn(BaseModel):
    title: Optional[str] = Field(None, max_length=200)
    content: Optional[str] = None
    parent_id: Optional[UUID] = None
    service_key: Optional[str] = Field(None, max_length=64)


# ── 연동(D-294) ───────────────────────────────────────────────
class ImportResult(BaseModel):
    created: int


class NotifyResult(BaseModel):
    sent: bool
    reason: Optional[str] = None
