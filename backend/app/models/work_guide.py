import uuid
from datetime import datetime
from sqlalchemy import Boolean, Column, String, Text, DateTime, Integer, ForeignKey
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import deferred
from pgvector.sqlalchemy import Vector
from app.config import settings
from app.database import Base


class WorkGuide(Base):
    __tablename__ = "work_guides"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    # 멀티테넌시 3단계 — NULL = 전체 공유, 값이 있으면 그 테넌트 멤버·admin 만 본다 (services/tenant_scope.py).
    tenant_id = Column(UUID(as_uuid=True), ForeignKey("tenants.id", ondelete="RESTRICT"), nullable=True, index=True)
    parent_id = Column(UUID(as_uuid=True), nullable=True)  # 상위 페이지 (계층 구조)
    title = Column(String(200), nullable=False)
    content = Column(Text, nullable=True)
    category = Column(String(50), nullable=True)   # 배포, 트러블슈팅, 모니터링, 보안, 기타
    priority = Column(String(20), default='medium')  # high / medium / low
    tags = Column(String(500), nullable=True)        # 쉼표 구분
    status = Column(String(20), default='draft')     # draft / active / archived
    author = Column(String(100), nullable=True)
    sort_order = Column(Integer, default=0)          # 동일 레벨 내 정렬 순서
    confluence_url = Column(Text, nullable=True)     # Confluence 문서 링크
    # ── 문서 허브 축(D-287) — 문서 트리의 서비스 탭이 유형·서비스로 묶는다 ──
    doc_type = Column(String(20), nullable=True, index=True)     # services/guide_access.DOC_TYPES
    service_key = Column(String(64), nullable=True, index=True)  # 서비스 카탈로그 key (k8s·keycloak…)
    # ── 공개 범위(D-288) — private 은 소유자(created_by)·admin 만, show_author=False 면 남에게 작성자를 가린다 ──
    visibility = Column(String(20), nullable=False, default="shared", server_default="shared")
    show_author = Column(Boolean, nullable=False, default=True, server_default="true")
    created_by = Column(String(100), nullable=True, index=True)  # 만든 사용자 username(소유자)
    # 작업·장애 기록에서 정리한 문서(D-292) — 같은 업무를 두 번 문서로 만들지 않게 한다.
    work_item_id = Column(UUID(as_uuid=True), ForeignKey("work_items.id", ondelete="SET NULL"), nullable=True, index=True)
    # ── Confluence 동기화 메타 (routers/confluence.py — import/export 공용) ──
    source = Column(String(20), default='pep')       # pep / confluence — 최초 생성 출처
    confluence_page_id = Column(String(50), nullable=True, index=True)  # 연결 페이지 ID (매칭 키)
    confluence_space_key = Column(String(50), nullable=True)
    confluence_version = Column(Integer, nullable=True)   # 마지막 동기화 시점 페이지 버전
    confluence_synced_at = Column(DateTime, nullable=True)
    # synced(동일) / modified(PEP 수정 후 미게시) / error(마지막 동기화 실패) — 미연결이면 NULL
    confluence_sync_status = Column(String(20), nullable=True)
    confluence_sync_error = Column(Text, nullable=True)
    # Confluence 원본 작성자·마지막 수정자(표시 이름) — author 는 가져온 PEP 사용자로 남는다.
    confluence_owner = Column(String(100), nullable=True)
    confluence_last_editor = Column(String(100), nullable=True)
    # 유사 문서 검색용 임베딩(제목+본문) — Celery 비동기로 계산·저장 (동기 쓰기 경로에 없음).
    # deferred() — 기본 SELECT 에 포함되지 않도록 지연 로딩 (work_item.py 의 동일 컬럼 참고).
    embedding = deferred(Column(Vector(settings.embedding_dim), nullable=True))
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    def __repr__(self) -> str:
        return f"<WorkGuide(title={self.title})>"
