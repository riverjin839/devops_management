"""Confluence 문서 가져오기/내보내기 (routers/confluence.py) Pydantic 스키마."""
from __future__ import annotations

from datetime import datetime
from typing import List, Optional
from uuid import UUID

from pydantic import BaseModel, Field


# ── 검색 ────────────────────────────────────────────────────────────────────
class ConfluenceDocSearchRequest(BaseModel):
    """CQL 직접 입력 또는 조건 조합(space/contributor/label/기간/text) 검색 — cql 이 있으면 우선.

    조건 조합은 `_build_confluence_cql()` (routers/confluence.py) 이 조립한다 — Jira 가져오기의
    `_build_filter_jql` 과 동일 패턴."""
    cql: Optional[str] = None
    space_key: Optional[str] = Field(None, max_length=50)
    text: Optional[str] = Field(None, max_length=200)
    # 문서 제목만 좁혀 검색(`title ~ "..."`) — text 는 제목+본문 통합 검색이라 축이 다르다.
    title: Optional[str] = Field(None, max_length=200)
    # 상위 페이지 ID(Confluence CQL `ancestor`) — 특정 트리 하위만 검색 범위로 좁힌다.
    # 이름이 ConfluenceDocsSettings.parent_page_id(게시 대상)와 겹치지 않게 ancestor_id 로 명명.
    ancestor_id: Optional[str] = Field(None, max_length=50)
    # 기여자(Confluence CQL `contributor` 필드) — me: 본인(기본값) · user: contributor 값 사용
    # (콤마로 여러 명) · any: 조건 없음.
    contributor_mode: str = Field("me", pattern="^(me|user|any)$")
    contributor: Optional[str] = Field(None, max_length=300)
    labels: List[str] = Field(default_factory=list)
    updated_since_days: Optional[int] = Field(None, ge=1, le=365)
    limit: int = Field(25, ge=1, le=100)


class ConfluenceDocSearchItem(BaseModel):
    id: str
    title: str
    space_key: str = ""
    url: str = ""
    updated: str = ""
    owner: str = ""               # Confluence 원본 작성자(표시 이름)
    linked: bool = False          # 이미 work_guides 에 연결된 페이지인지
    linked_guide_id: Optional[UUID] = None


class ConfluenceDocSearchResult(BaseModel):
    status: str
    detail: str = ""
    total: int = 0
    items: List[ConfluenceDocSearchItem] = []


# ── 가져오기 (dry-run 프리뷰 → only_page_ids 커밋 — Jira import 패턴) ───────
class ConfluenceDocImportRequest(BaseModel):
    page_ids: List[str] = Field(default_factory=list, max_length=50)
    dry_run: bool = True
    only_page_ids: Optional[List[str]] = None   # 커밋 시 선택된 페이지만
    parent_guide_id: Optional[UUID] = None      # 가져올 위치 (상위 문서)
    category: Optional[str] = None              # 미지정 시 설정의 default_category
    guide_status: str = "active"
    inline_images: bool = False                 # 첨부 이미지를 base64 로 인라인 (기본: 원본 링크)


class ConfluenceDocFieldChange(BaseModel):
    field: str
    old: Optional[str] = None
    new: Optional[str] = None


class ConfluenceDocImportPreview(BaseModel):
    page_id: str
    title: str
    space_key: str = ""
    version: Optional[int] = None
    owner: str = ""                              # Confluence 원본 작성자(표시 이름)
    action: str                                  # create / update / unchanged / error
    detail: str = ""
    warnings: List[str] = []
    changes: List[ConfluenceDocFieldChange] = []
    # update 인데 PEP 에서 고치고 게시하지 않은 문서 — 가져오면 그 수정이 덮인다(화면이 기본 해제)
    overwrites_local: bool = False


class ConfluenceDocImportResult(BaseModel):
    status: str
    detail: str = ""
    dry_run: bool = True
    imported: int = 0
    updated: int = 0
    skipped: int = 0
    errors: List[str] = []
    warnings: List[str] = []
    items: List[ConfluenceDocImportPreview] = []


# ── 내보내기 ────────────────────────────────────────────────────────────────
class ConfluenceDocExportRequest(BaseModel):
    space_key: Optional[str] = Field(None, max_length=50)   # 미지정 시 설정값
    parent_page_id: Optional[str] = Field(None, max_length=50)
    title: Optional[str] = Field(None, max_length=255)      # 미지정 시 문서 제목
    # 원격(Confluence)이 마지막 동기화 버전보다 앞서 있어도 그 위에 게시한다.
    # False 면 status="conflict" 로 돌려주고 게시하지 않는다(다른 사람의 수정을 덮지 않게).
    force: bool = False


class ConfluenceDocExportResult(BaseModel):
    status: str
    detail: str = ""
    action: str = ""                 # created / updated
    page_id: Optional[str] = None
    page_url: Optional[str] = None
    version: Optional[int] = None
    warnings: List[str] = []
    # status="conflict" 일 때 — 원격이 앞선 버전 정보
    remote_version: Optional[int] = None
    remote_updated_at: Optional[str] = None
    remote_updated_by: Optional[str] = None


class ConfluenceDocPullRequest(BaseModel):
    # PEP 에서 수정하고 아직 게시하지 않은 문서(sync_status=modified)도 덮어쓴다.
    # False 면 status="conflict" 로 돌려주고 덮어쓰지 않는다.
    force: bool = False


class ConfluenceDocPullResult(BaseModel):
    status: str
    detail: str = ""
    guide_id: Optional[UUID] = None
    version: Optional[int] = None
    warnings: List[str] = []


class ConfluenceDocRemoteInfo(BaseModel):
    """연결된 페이지의 현재 원격 버전 — 게시·가져오기 확인 화면용 (본문 제외)."""
    status: str
    detail: str = ""
    base_version: Optional[int] = None      # PEP 가 마지막으로 동기화한 버전
    version: Optional[int] = None           # 지금 Confluence 버전
    updated_at: Optional[str] = None
    updated_by: Optional[str] = None
    url: Optional[str] = None
    remote_ahead: bool = False              # version > base_version
    local_modified: bool = False            # PEP 수정본이 아직 게시되지 않음


# ── 설정 (AppSetting key=confluence_documents) ──────────────────────────────
class ConfluenceDocsSettings(BaseModel):
    space_key: str = ""
    parent_page_id: str = ""
    default_category: str = "기타"
    title_prefix: str = ""


# ── 시맨틱 검색 (GET /work-guides/search) ───────────────────────────────────
class GuideSearchItem(BaseModel):
    id: UUID
    title: str
    category: Optional[str] = None
    status: str
    author: Optional[str] = None
    source: str = "pep"
    confluence_url: Optional[str] = None
    updated_at: datetime
    similarity: Optional[float] = None     # 시맨틱 검색일 때만
    snippet: str = ""


class GuideSearchResult(BaseModel):
    items: List[GuideSearchItem] = []
    embedding_available: bool = False
