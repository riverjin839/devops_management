"""클러스터 라이프사이클(Day 0~3) 단계 상태.

- ``LifecycleClusterState`` : 클러스터당 1행 — 현재 단계·담당자·전환 이력. 행이 없으면 「미지정」(Day 2 로 본다).
  K8S 인스펙터 DAY 전환 게이트(``services/inspector/service.advance``)가 바꾼다.

옛 ``lifecycle_checks``·``lifecycle_check_results``·``lifecycle_runs``·``lifecycle_kinds`` 테이블은 K8S 인스펙터 재설계로
쓰지 않는다 — 모델을 빼고 테이블은 부팅 마이그레이션(``main._run_migrations``)이 DROP 한다.
"""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import Column, DateTime, ForeignKey, String
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base


class LifecycleClusterState(Base):
    __tablename__ = "lifecycle_cluster_states"

    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), primary_key=True)
    stage = Column(String(8), nullable=False, default="day0")
    since = Column(DateTime, default=datetime.utcnow, nullable=False)
    owner = Column(String(128), nullable=True)
    history = Column(JSONB, nullable=False, default=list)                # [{from, to, at, by, note, warns}]
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
