"""드롭 추적 실행 — 1회 = 1행(로그성, 90일). 자격증명은 저장하지 않는다. 실행은 ``services/drop_trace``."""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Index, String, Text, text
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base


class DropTraceRun(Base):
    __tablename__ = "drop_trace_runs"
    __table_args__ = (Index("ix_drop_trace_runs_cluster_started", "cluster_id", "started_at"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False)
    status = Column(String(16), nullable=False, default="running")      # running | done | failed | cancelled
    target = Column(String(300), nullable=False, default="")            # 도착지 주소:포트
    client_ip = Column(String(64), nullable=False, default="")          # 출발지
    settings = Column(JSONB, nullable=False, default=dict)              # 실행 시점 설정
    # {nodes: [{name, host, arrived, iface, cells, raw, errors}], calls, commands}
    result = Column(JSONB, nullable=False, default=dict)
    verdict = Column(JSONB, nullable=True)                              # {level, layer, node, text, short, detail, dropped, total}
    pod_namespace = Column(String(253), nullable=True)                  # 지우지 못한 추적 파드가 있을 수 있는 곳. 지우면 비운다
    error = Column(Text, nullable=True)
    actor = Column(String(128), nullable=True)
    cancel_requested = Column(Boolean, nullable=False, default=False, server_default=text("false"))
    heartbeat_at = Column(DateTime, nullable=True)
    started_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    finished_at = Column(DateTime, nullable=True)
