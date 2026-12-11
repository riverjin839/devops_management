"""K8S LLM OPS — 내부 문서 LLM 위키(RAG) + 점검 결과 AI 진단·조치 가이드 + 운영 점검 리포트.

위키
- ``LlmWikiSource``   : 문서 소스(git | upload | path). 접속 정보는 저장하지 않고 ``credential_ref``
  (``credential:<name>`` → ``llm_credentials``)만 둔다.
- ``LlmWikiDocument`` : 소스의 MD 문서 1개 = 1행. ``sha`` 로 증분 동기화한다. 본문은 인용·위키 정리에 쓴다.
- ``LlmWikiChunk``    : 문서를 헤딩 경로 단위로 자른 조각 + 임베딩(pgvector). RAG 검색 대상.
- ``LlmWikiPage``     : 주제별 위키 페이지(LLM 초안 → 관리자 승인). 출처 청크 목록을 함께 둔다.
- ``LlmWikiProposal`` : 위키 변경 제안(LLM 정리 결과·해결된 이슈 환류). 관리자 승인 뒤에만 페이지에 반영한다.

AI 진단·리포트
- ``LlmOpsRun``       : 실행 1회 = 1행(분석 | 리포트 | 위키 동기화 | 위키 정리). steps·log_lines — 로그성.
- ``LlmOpsFinding``   : 클러스터별 이슈. ``fingerprint`` 가 같으면 다음 분석에서 같은 행을 갱신한다.
- ``LlmOpsReport``    : 운영 점검 리포트 — (클러스터|전체, 날짜)당 1행. 숫자는 코드가 집계하고 LLM 은 문장만 쓴다.

로직은 ``services/llm_ops/`` 에 있다. 분석 전용 — 이 모델의 어떤 값도 클러스터 변경을 실행하지 않는다.
"""
from __future__ import annotations

import uuid
from datetime import datetime

from pgvector.sqlalchemy import Vector
from sqlalchemy import (
    Boolean, Column, Date, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import deferred

from app.config import settings
from app.database import Base


# ── 위키 ─────────────────────────────────────────────────────────────────────

class LlmWikiSource(Base):
    __tablename__ = "llm_wiki_sources"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String(120), nullable=False, unique=True)
    kind = Column(String(16), nullable=False, default="git")           # git | upload | path | confluence
    # git: {url, branch, subdir} · path: {root} · upload: {}
    # confluence: {space_key, parent_page_id, labels, cql, max_pages, run_as} — 접속은 Confluence 연동 설정 +
    #   run_as(비우면 등록자) 사용자의 SSO 세션. 자격 증명은 저장하지 않는다.
    config = Column(JSONB, nullable=False, default=dict)
    include_globs = Column(JSONB, nullable=False, default=lambda: ["**/*.md"])
    exclude_globs = Column(JSONB, nullable=False, default=list)
    credential_ref = Column(String(120), nullable=True)                # credential:<name> (git HTTPS 토큰)
    schedule_cron = Column(String(64), nullable=True)                  # 비우면 수동 동기화만
    enabled = Column(Boolean, nullable=False, default=True)
    last_revision = Column(String(64), nullable=True)                  # git 커밋 sha · 업로드 시각
    last_sync_at = Column(DateTime, nullable=True)
    last_sync_status = Column(String(16), nullable=True)               # succeeded | failed | partial
    last_sync_summary = Column(JSONB, nullable=False, default=dict)    # {added, changed, removed, chunks, embed_failed}
    doc_count = Column(Integer, nullable=False, default=0)
    chunk_count = Column(Integer, nullable=False, default=0)
    created_by = Column(String(128), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class LlmWikiDocument(Base):
    __tablename__ = "llm_wiki_documents"
    __table_args__ = (UniqueConstraint("source_id", "path", name="uq_llm_wiki_documents_source_path"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    source_id = Column(UUID(as_uuid=True), ForeignKey("llm_wiki_sources.id", ondelete="CASCADE"),
                       nullable=False, index=True)
    path = Column(String(500), nullable=False)
    title = Column(String(300), nullable=False, default="")
    sha = Column(String(64), nullable=False)                           # 본문 sha256 — 증분 판정
    source_rev = Column(String(64), nullable=True)                     # 원본 쪽 버전(Confluence 페이지 버전) — 본문을 받기 전 증분 판정
    source_url = Column(String(1000), nullable=True)                   # 원본 문서 링크(Confluence 페이지)
    content = deferred(Column(Text, nullable=False, default=""))
    headings = Column(JSONB, nullable=False, default=list)             # [{level, text, line}]
    line_count = Column(Integer, nullable=False, default=0)
    chunk_count = Column(Integer, nullable=False, default=0)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class LlmWikiChunk(Base):
    __tablename__ = "llm_wiki_chunks"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    document_id = Column(UUID(as_uuid=True), ForeignKey("llm_wiki_documents.id", ondelete="CASCADE"),
                         nullable=False, index=True)
    source_id = Column(UUID(as_uuid=True), ForeignKey("llm_wiki_sources.id", ondelete="CASCADE"),
                       nullable=False, index=True)
    ordinal = Column(Integer, nullable=False, default=0)
    heading_path = Column(String(600), nullable=False, default="")     # "문서 › ## 3 › ### 3.2"
    text = Column(Text, nullable=False)
    line_from = Column(Integer, nullable=False, default=1)
    line_to = Column(Integer, nullable=False, default=1)
    embedding = deferred(Column(Vector(settings.embedding_dim), nullable=True))
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class LlmWikiPage(Base):
    __tablename__ = "llm_wiki_pages"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    slug = Column(String(120), nullable=False, unique=True)
    title = Column(String(200), nullable=False)
    topic = Column(String(300), nullable=False, default="")            # 관련 청크를 찾는 질의어
    body_md = Column(Text, nullable=False, default="")
    source_chunk_ids = Column(JSONB, nullable=False, default=list)
    version = Column(Integer, nullable=False, default=0)               # 0 = 아직 승인된 본문 없음
    history = Column(JSONB, nullable=False, default=list)              # [{version, at, by, reason}] 최근 50개
    approved_by = Column(String(128), nullable=True)
    embedding = deferred(Column(Vector(settings.embedding_dim), nullable=True))
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class LlmWikiProposal(Base):
    __tablename__ = "llm_wiki_proposals"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    page_id = Column(UUID(as_uuid=True), ForeignKey("llm_wiki_pages.id", ondelete="CASCADE"),
                     nullable=False, index=True)
    origin = Column(String(16), nullable=False, default="compile")     # compile | finding | manual
    reason = Column(String(500), nullable=False, default="")
    body_md = Column(Text, nullable=False)                             # 제안된 새 본문 전체
    source_chunk_ids = Column(JSONB, nullable=False, default=list)
    finding_id = Column(UUID(as_uuid=True), nullable=True)
    state = Column(String(16), nullable=False, default="open")         # open | approved | rejected
    decided_by = Column(String(128), nullable=True)
    decided_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)


# ── AI 진단 · 리포트 ─────────────────────────────────────────────────────────

class LlmOpsRun(Base):
    __tablename__ = "llm_ops_runs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    kind = Column(String(16), nullable=False, index=True)              # analysis | report | wiki_sync | wiki_compile
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=True, index=True)
    source_id = Column(UUID(as_uuid=True), nullable=True)              # wiki_sync 대상 소스
    trigger = Column(String(16), nullable=False, default="manual")     # manual | auto | cron
    status = Column(String(16), nullable=False, default="running")     # running | succeeded | failed | partial
    requested_by = Column(String(128), nullable=True)
    options = Column(JSONB, nullable=False, default=dict)
    summary = Column(JSONB, nullable=False, default=dict)
    llm = Column(JSONB, nullable=False, default=dict)                  # {profile, model, status, latency_ms, tokens}
    steps = Column(JSONB, nullable=False, default=list)                # [{name, label, status, detail}]
    log_lines = Column(JSONB, nullable=False, default=list)            # [[ts, level, message]] — cmd 줄은 관리자만
    error = Column(Text, nullable=True)
    started_at = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)
    finished_at = Column(DateTime, nullable=True)
    duration_ms = Column(Integer, nullable=True)


class LlmOpsFinding(Base):
    __tablename__ = "llm_ops_findings"
    __table_args__ = (UniqueConstraint("cluster_id", "fingerprint", name="uq_llm_ops_findings_cluster_fp"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False, index=True)
    fingerprint = Column(String(64), nullable=False)
    severity = Column(String(16), nullable=False, default="warning")   # critical | warning | info
    title = Column(String(300), nullable=False)
    summary = Column(Text, nullable=True)
    root_cause = Column(Text, nullable=True)
    evidence = Column(JSONB, nullable=False, default=list)             # [{source, ref, status, message}]
    guide_steps = Column(JSONB, nullable=False, default=list)          # [{kind: check|change, text, command, console}]
    citations = Column(JSONB, nullable=False, default=list)
    confidence = Column(Float, nullable=True)
    degraded = Column(Boolean, nullable=False, default=False)          # LLM 없이 규칙으로 만든 이슈
    state = Column(String(16), nullable=False, default="open")         # open | acked | resolved | dismissed
    occurrences = Column(Integer, nullable=False, default=1)
    feedback = Column(String(8), nullable=True)                        # up | down
    first_seen = Column(DateTime, default=datetime.utcnow, nullable=False)
    last_seen = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)
    resolved_at = Column(DateTime, nullable=True)
    last_run_id = Column(UUID(as_uuid=True), nullable=True)
    state_by = Column(String(128), nullable=True)


class LlmOpsReport(Base):
    __tablename__ = "llm_ops_reports"
    __table_args__ = (UniqueConstraint("scope_key", "report_date", name="uq_llm_ops_reports_scope_date"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    # 전체 리포트는 cluster_id NULL. NULL 은 유니크 제약에 안 걸리므로 scope_key("all" | cluster uuid)로 묶는다.
    scope_key = Column(String(40), nullable=False)
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=True, index=True)
    report_date = Column(Date, nullable=False, index=True)
    overall_status = Column(String(16), nullable=False, default="healthy")
    stats = Column(JSONB, nullable=False, default=dict)                # 코드 집계(결정적)
    narrative = Column(JSONB, nullable=False, default=dict)            # {summary, recommendations[]} — LLM
    markdown = Column(Text, nullable=False, default="")
    degraded = Column(Boolean, nullable=False, default=False)          # LLM 없이 집계만
    trigger = Column(String(16), nullable=False, default="cron")
    run_id = Column(UUID(as_uuid=True), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
