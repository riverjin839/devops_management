"""GitLab 동기화 — 클러스터마다 마지막으로 맞춘 상태와 PEP 가 올린 MR(D-321). 연결 설정은 AppSetting ``gitlab.sync``."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base


class GitlabSyncState(Base):
    __tablename__ = "gitlab_sync_states"

    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), primary_key=True)
    branch = Column(String(200), nullable=False, unique=True)
    # {경로: [Git blob, PEP blob]} — 마지막으로 같았던 짝. 한쪽만 달라졌으면 그쪽이 바뀐 것이다
    base = Column(JSONB, nullable=False, default=dict)
    first_sha = Column(String(40), nullable=True)      # v1 커밋(PEP 가 브랜치를 만들었을 때)
    head_sha = Column(String(40), nullable=True)       # 마지막으로 확인한 브랜치 끝
    applied_sha = Column(String(40), nullable=True)    # 여기까지 PEP 에 모두 반영됨
    counts = Column(JSONB, nullable=False, default=dict)   # {out, in, both} — 전체 클러스터 표
    checked_at = Column(DateTime, nullable=True)
    synced_at = Column(DateTime, nullable=True)
    error = Column(Text, nullable=True)


class GitlabSyncRequest(Base):
    """PEP 가 올린 MR. GitLab 작성자는 봇이라 실제 요청자를 남겨 본인 승인을 승인 수에서 뺀다."""
    __tablename__ = "gitlab_sync_requests"

    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), primary_key=True)
    iid = Column(Integer, primary_key=True)
    kind = Column(String(16), nullable=False)          # export | rollback | emergency
    branch = Column(String(250), nullable=False)
    paths = Column(JSONB, nullable=False, default=list)
    requesters = Column(JSONB, nullable=False, default=list)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
