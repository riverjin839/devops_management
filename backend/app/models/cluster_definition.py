"""클러스터별 정의 — 메트릭·읽기 명령·점검 항목·그룹의 공통 정의와 다른 부분만 둔다(D-321).

행이 없으면 공통 정의를 그대로 쓴다. 합치기는 ``services/cluster_defs.py``.
"""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Column, DateTime, ForeignKey, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base


class ClusterDefinitionOverride(Base):
    __tablename__ = "cluster_definition_overrides"
    __table_args__ = (UniqueConstraint("cluster_id", "kind", "key", name="uq_cluster_definition_override"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False, index=True)
    kind = Column(String(8), nullable=False)       # metric | source | item | group
    key = Column(String(64), nullable=False)
    # patch: 다른 값만 · own: 이 클러스터에만 있는 정의(전체 값) · off: 이 클러스터에서는 뺀다
    mode = Column(String(8), nullable=False)
    patch = Column(JSONB, nullable=False, default=dict)
    updated_by = Column(String(128), nullable=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
