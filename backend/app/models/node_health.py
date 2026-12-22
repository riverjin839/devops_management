"""노드 상태 판정 — 지금 상태, 상태가 바뀐 구간, 문제 발생·복구 기록.

- ``NodeHealthCluster`` : 클러스터별 판정 시각과 마지막으로 읽은 K8S 노드 목록(판정 입력).
- ``NodeHealthState``   : 노드의 지금 상태와 풀리지 않은 문제. 바뀔 때만 쓴다.
- ``NodeHealthSpan``    : 같은 상태가 이어진 구간. ``ended_at`` 이 비면 지금 상태다.
- ``NodeHealthEvent``   : 문제가 생기고·심해지고·풀린 기록과 설정 변경. 알림을 보냈으면 ``alerted_at``.
"""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import BigInteger, Boolean, Column, DateTime, ForeignKey, Index, String, Text, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base


class NodeHealthCluster(Base):
    __tablename__ = "node_health_clusters"

    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), primary_key=True)
    checked_at = Column(DateTime, nullable=True)
    # 판정을 시작했거나 PEP 가 멈췄다 다시 시작한 시각 — 이 시각 전의 무응답은 세지 않는다
    watch_from = Column(DateTime, nullable=True)
    # PEP 가 어떤 에이전트의 보고도 받지 못한 마지막 판정 시각 — 이 시각 전의 무응답은 노드 탓으로 세지 않는다
    deaf_until = Column(DateTime, nullable=True)
    # {이름: {ready, since, reason, created}} — 한 번도 못 읽었으면 NULL
    k8s_nodes = Column(JSONB(none_as_null=True), nullable=True)
    k8s_at = Column(DateTime, nullable=True)
    k8s_error = Column(Text, nullable=True)


class NodeHealthState(Base):
    __tablename__ = "node_health_states"
    __table_args__ = (UniqueConstraint("cluster_id", "node", name="uq_node_health_states_cluster_node"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False)
    node = Column(String(253), nullable=False)
    state = Column(String(12), nullable=False)      # good | concerning | bad | unknown | disabled
    since = Column(DateTime, nullable=False)
    # [{rule, metric, instance, name, detail, level, since, event_id, alerted}]
    problems = Column(JSONB, nullable=False, default=list)


class NodeHealthSpan(Base):
    __tablename__ = "node_health_spans"
    __table_args__ = (
        Index("ix_node_health_spans_node", "cluster_id", "node", "started_at"),
        Index("uq_node_health_spans_open", "cluster_id", "node", unique=True, postgresql_where=text("ended_at IS NULL")),
    )

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False)
    node = Column(String(253), nullable=False)
    state = Column(String(12), nullable=False)
    started_at = Column(DateTime, nullable=False)
    ended_at = Column(DateTime, nullable=True)


class NodeHealthEvent(Base):
    __tablename__ = "node_health_events"
    __table_args__ = (
        Index("ix_node_health_events_node", "cluster_id", "node", "at"),
        Index("ix_node_health_events_pending", "cluster_id", postgresql_where=text("pending")),
    )

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False)
    node = Column(String(253), nullable=False)
    at = Column(DateTime, nullable=False, default=datetime.utcnow)
    kind = Column(String(12), nullable=False)       # opened | raised | eased | closed | removed | changed
    level = Column(String(12), nullable=False)      # critical | warning | info
    rule = Column(String(16), nullable=False)
    metric = Column(String(64), nullable=True)
    instance = Column(String(300), nullable=False, default="")
    name = Column(String(200), nullable=False)
    detail = Column(Text, nullable=False, default="")
    alerted_at = Column(DateTime, nullable=True)
    # 아직 보내지 않은 설정 변경·복구 알림 — 보낼 때까지 판정마다 다시 시도한다
    pending = Column(Boolean, nullable=False, default=False, server_default=text("false"))
