"""유지보수 창(Maintenance Window) — 노드·클러스터를 정해진 기간 동안 "작업 중" 으로 표시한다.

KM 패턴(`.claude/skills/km-patterns/modules/04-maintenance-mode.md`):
**상태 판정은 멈추지 않고 알림·일괄 작업 대상 선정만 바뀐다.** 끝나는 시각은 필수(무기한 금지)이고
누가·언제·왜 켰는지 남긴다. 판정은 ``services/maintenance.py`` 한 곳에서만 한다.

- ``scope``  : ``node``(``target`` 의 glob 과 일치하는 노드) | ``cluster``(클러스터 전체)
- ``suppress_alerts`` : 켜져 있으면 대상 노드의 알람은 인박스에 저장되지만 알림(개인 알림·채널)은 보내지 않는다.
- ``exclude_bulk``    : 켜져 있으면 일괄 작업 화면이 대상에서 기본 제외한다(사용자가 다시 넣을 수 있다).
- ``ended_at``        : 예정보다 일찍 끝낸 시각. NULL 이면 ``ends_at`` 에 저절로 끝난다.
"""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Index, String, Text
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base


class MaintenanceWindow(Base):
    __tablename__ = "maintenance_windows"
    __table_args__ = (Index("ix_maintenance_windows_cluster_ends", "cluster_id", "ends_at"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False, index=True)
    scope = Column(String(16), nullable=False, default="node")        # node | cluster
    target = Column(String(500), nullable=True)                       # node glob (쉼표로 여러 개). cluster 면 NULL
    reason = Column(Text, nullable=False)
    starts_at = Column(DateTime, nullable=False)
    ends_at = Column(DateTime, nullable=False)
    suppress_alerts = Column(Boolean, nullable=False, default=True)
    exclude_bulk = Column(Boolean, nullable=False, default=True)
    created_by = Column(String(128), nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    ended_at = Column(DateTime, nullable=True)
    ended_by = Column(String(128), nullable=True)

    def __repr__(self) -> str:
        return f"<MaintenanceWindow({self.scope}:{self.target} {self.starts_at}~{self.ends_at})>"
