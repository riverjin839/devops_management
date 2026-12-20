from pydantic import BaseModel, Field, field_validator
from datetime import datetime
from uuid import UUID
from typing import Literal, Optional, List

DocType = Literal['sop', 'history', 'incident', 'ops', 'design', 'meeting', 'etc']
Visibility = Literal['shared', 'private']


class WorkGuideCreate(BaseModel):
    # 멀티테넌시 3단계 — None = 전체 공유, 값이 있으면 그 테넌트 멤버·admin 만 본다.
    tenant_id: Optional[UUID] = None
    title: str = Field(..., min_length=1, max_length=200)
    content: Optional[str] = None
    category: Optional[str] = None
    priority: str = 'medium'
    tags: Optional[str] = None
    status: str = 'draft'
    author: Optional[str] = None
    parent_id: Optional[UUID] = None
    sort_order: int = 0
    confluence_url: Optional[str] = Field(None, max_length=2048)
    # 문서 허브 축(D-281)·공개 범위(D-282)
    doc_type: Optional[DocType] = None
    service_key: Optional[str] = Field(None, max_length=64)
    visibility: Visibility = 'shared'
    show_author: bool = True


class WorkGuideUpdate(BaseModel):
    # 멀티테넌시 3단계 — None = 전체 공유, 값이 있으면 그 테넌트 멤버·admin 만 본다.
    tenant_id: Optional[UUID] = None
    title: Optional[str] = Field(None, min_length=1, max_length=200)
    content: Optional[str] = None
    category: Optional[str] = None
    priority: Optional[str] = None
    tags: Optional[str] = None
    status: Optional[str] = None
    author: Optional[str] = None
    parent_id: Optional[UUID] = None
    sort_order: Optional[int] = None
    confluence_url: Optional[str] = Field(None, max_length=2048)
    # 문서 허브 축(D-281)·공개 범위(D-282)
    doc_type: Optional[DocType] = None
    service_key: Optional[str] = Field(None, max_length=64)
    visibility: Optional[Visibility] = None
    show_author: Optional[bool] = None

    # 수정에서 `null` 은 "비우기"다(D-162) — 본문·카테고리·태그·작성자·Confluence URL·상위 페이지·테넌트는
    # null 로 비울 수 있다. NOT NULL 성격의 필드는 null 이 오면 500(IntegrityError) 대신 422 로 거부한다.
    @field_validator("title", "priority", "status", "sort_order", "visibility", "show_author")
    @classmethod
    def _reject_null(cls, v, info):
        if v is None:
            raise ValueError(f"{info.field_name} 은(는) 비울 수 없습니다")
        return v


class WorkGuideResponse(BaseModel):
    # 멀티테넌시 3단계 — None = 전체 공유, 값이 있으면 그 테넌트 멤버·admin 만 본다.
    tenant_id: Optional[UUID] = None
    id: UUID
    parent_id: Optional[UUID] = None
    title: str
    content: Optional[str] = None
    category: Optional[str] = None
    priority: str
    tags: Optional[str] = None
    status: str
    author: Optional[str] = None
    sort_order: int = 0
    confluence_url: Optional[str] = None
    # Confluence 동기화 메타 (routers/confluence.py 가 관리)
    source: Optional[str] = 'pep'
    confluence_page_id: Optional[str] = None
    confluence_space_key: Optional[str] = None
    confluence_version: Optional[int] = None
    confluence_synced_at: Optional[datetime] = None
    confluence_sync_status: Optional[str] = None
    confluence_sync_error: Optional[str] = None
    doc_type: Optional[str] = None
    service_key: Optional[str] = None
    visibility: str = 'shared'
    show_author: bool = True
    created_by: Optional[str] = None
    work_item_id: Optional[UUID] = None
    # 작성자를 가렸으면 True — author·created_by 는 비워서 돌려준다(D-282)
    author_hidden: bool = False
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


class WorkGuideListResponse(BaseModel):
    data: List[WorkGuideResponse]


class WorkGuideTreeNode(BaseModel):
    """문서 트리·매트릭스용 가벼운 행 — 본문 없음."""
    id: UUID
    parent_id: Optional[UUID] = None
    title: str
    doc_type: Optional[str] = None
    service_key: Optional[str] = None
    status: str
    visibility: str = 'shared'
    sort_order: int = 0
    updated_at: datetime

    class Config:
        from_attributes = True


class WorkGuideTreeResponse(BaseModel):
    data: List[WorkGuideTreeNode]
