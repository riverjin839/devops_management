"""노드 메트릭 — 읽기 명령·메트릭 정의와 노드별 최근 원문·이력.

- ``NodeMetricSource`` : 에이전트가 노드에서 읽는 것(명령 1줄). 여러 메트릭이 한 번 읽은 원문을 나눠 쓴다.
- ``NodeMetricDef``    : 원문에서 값을 꺼내 계산하는 방법 + 판정 기준. 모든 클러스터 공통이다.
- ``NodeMetricState``  : 노드별 마지막 두 번의 원문(초당 값 계산·과정 보기용)과 계산 결과.
- ``NodeMetricSample`` : 짧은 이력(보관 시간은 화면 설정). 장기 추이는 Prometheus 가 맡는다.
"""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import BigInteger, Boolean, Column, DateTime, Float, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base


class NodeMetricSource(Base):
    __tablename__ = "node_metric_sources"

    key = Column(String(64), primary_key=True)
    name = Column(String(100), nullable=False)
    command = Column(Text, nullable=False)
    description = Column(Text, nullable=True)
    builtin = Column(Boolean, nullable=False, default=False)
    updated_by = Column(String(128), nullable=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class NodeMetricDef(Base):
    __tablename__ = "node_metric_defs"

    key = Column(String(64), primary_key=True)
    name = Column(String(100), nullable=False)
    area = Column(String(16), nullable=False)
    source_key = Column(String(64), ForeignKey("node_metric_sources.key"), nullable=False)
    # 있으면 원문의 줄마다 값이 하나씩 나오고, 줄의 이 번째 단어(NIC 이름 등)가 대상 이름이다
    per_line = Column(Integer, nullable=True)
    # [{name, line, word, sep}] — line 으로 시작하는 첫 줄(빈 값 = 첫 줄)의 word 번째 값. word 0 은 그런 줄의 수
    fields = Column(JSONB, nullable=False, default=list)
    formula = Column(String(500), nullable=False)
    unit = Column(String(16), nullable=False, default="")
    direction = Column(String(4), nullable=False, default="gte")   # gte | lte — 기준값을 넘는 방향
    warn = Column(Float, nullable=True)
    crit = Column(Float, nullable=True)
    alert = Column(Boolean, nullable=False, default=True)          # 기준을 연속으로 넘으면 노드 상태에 넣고 알린다
    in_table = Column(Boolean, nullable=False, default=False)      # 노드 표의 열로 보인다
    enabled = Column(Boolean, nullable=False, default=True)
    description = Column(Text, nullable=True)
    seq = Column(Integer, nullable=False, default=1000)
    builtin = Column(Boolean, nullable=False, default=False)
    updated_by = Column(String(128), nullable=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class NodeMetricState(Base):
    __tablename__ = "node_metric_states"
    __table_args__ = (UniqueConstraint("cluster_id", "node", name="uq_node_metric_states_cluster_node"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False, index=True)
    node = Column(String(253), nullable=False)
    # {source_key: {rev, items: [{target, raw | error}]}}
    raw = Column(JSONB, nullable=False, default=dict)
    prev_raw = Column(JSONB, nullable=True)
    # 부팅 뒤 지난 초 — 벽시계가 바뀌어도 간격이 틀어지지 않는다. 줄어들면 재부팅이다.
    boot_sec = Column(Float, nullable=False)
    prev_boot_sec = Column(Float, nullable=True)
    values = Column(JSONB, nullable=False, default=dict)           # {metric_key: [{instance, value | error}]}
    # 기준을 연속으로 넘은 것 [{key, name, unit, instance, value, level}] — 노드 상태 판정(node_health)이 읽는다
    issues = Column(JSONB, nullable=False, default=list)
    received_at = Column(DateTime, nullable=False)


class NodeMetricSample(Base):
    __tablename__ = "node_metric_samples"
    __table_args__ = (Index("ix_node_metric_samples_node_at", "cluster_id", "node", "at"),)

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False)
    node = Column(String(253), nullable=False)
    at = Column(DateTime, nullable=False)
    values = Column(JSONB, nullable=False)                         # {metric_key: {instance: value}}
