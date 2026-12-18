"""노드 NIC 일 스냅샷 — 매일 00:30(KST) 각 노드의 마지막 NIC 보고에서 인벤토리 필드만 떼어 남긴다.

노드×날짜당 1행(``cluster_id``+``day``+``node``). ``interfaces`` 는 물리·본딩 인터페이스의 ring·채널·드라이버·PCI·본딩/LACP 값만
(카운터·offload 는 뺀다). K8S MANAGER ▸ NIC 탭의 「기준일」 보기와 전일 대비 「변경」 칸이 읽는다(로그성, 보관 90일).
"""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Column, Date, DateTime, ForeignKey, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base


class NodeNicDailySnapshot(Base):
    __tablename__ = "node_nic_daily_snapshots"
    __table_args__ = (UniqueConstraint("cluster_id", "day", "node", name="uq_node_nic_daily_cluster_day_node"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False, index=True)
    day = Column(Date, nullable=False)                  # KST 날짜(스냅샷을 뜬 날)
    node = Column(String(253), nullable=False)
    collected_at = Column(DateTime, nullable=True)      # 원본 보고를 읽은 시각(UTC)
    interfaces = Column(JSONB, nullable=False, default=list)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
