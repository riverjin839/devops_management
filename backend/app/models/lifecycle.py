"""클러스터 라이프사이클(Day 0~3) · K8S 인스펙터.

- ``LifecycleCheck``        : 단계별 체크 항목 — **DB 행**(UI-First). 기본 항목은 부팅 시드(``origin=builtin``)로 들어가고
  관리자가 필수 여부·켜기/끄기·기준 값(``params``)을 화면에서 바꾼다. 판정기(``probe``)는 코드 레지스트리 키다.
- ``LifecycleClusterState`` : 클러스터당 1행 — 현재 단계·담당자·전환 이력. 행이 없으면 「미지정」(Day 2 로 본다).
- ``LifecycleCheckResult``  : (클러스터, 항목) 당 최신 판정 1행 — 실행·수동 확인이 덮어쓴다.
- ``LifecycleRun``          : 실행 1회 = 1행(로그성, 365일). 항목별 결과·실행 로그(cmd 줄은 관리자만).
- ``LifecycleKind``         : 사용자 정의 점검 종류 — 고른 항목 키 묶음(단계 전환 게이트와 무관).

판정·실행 로직은 ``services/lifecycle/`` 에 있다.
"""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base


class LifecycleCheck(Base):
    __tablename__ = "lifecycle_checks"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    key = Column(String(64), nullable=False, unique=True)                # 예: ipam, n.time
    stage = Column(String(8), nullable=False, default="day0")            # day0 | day1 | day2 | day3
    target = Column(String(8), nullable=False, default="cluster")        # cluster | node
    node_mode = Column(String(16), nullable=True)                        # design | prejoin | regular | preupgrade | tuning
    title = Column(String(200), nullable=False)
    hint = Column(String(500), nullable=False, default="")
    fact = Column(String(200), nullable=False, default="")               # 판정 근거(표시용)
    probe = Column(String(64), nullable=True)                            # 판정기 키 — 비면 수동 항목
    manual = Column(Boolean, nullable=False, default=False)
    required = Column(Boolean, nullable=False, default=True)
    enabled = Column(Boolean, nullable=False, default=True)
    params = Column(JSONB, nullable=False, default=dict)                 # 판정 기준 값(예: warn_days, max_pct)
    link = Column(String(300), nullable=True)                            # 이 일을 하는 화면 — {cid} 치환
    origin = Column(String(16), nullable=False, default="builtin")
    sort_order = Column(Integer, nullable=False, default=0)
    updated_by = Column(String(128), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class LifecycleClusterState(Base):
    __tablename__ = "lifecycle_cluster_states"

    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), primary_key=True)
    stage = Column(String(8), nullable=False, default="day0")
    since = Column(DateTime, default=datetime.utcnow, nullable=False)
    owner = Column(String(128), nullable=True)
    history = Column(JSONB, nullable=False, default=list)                # [{from, to, at, by, note, warns}]
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class LifecycleCheckResult(Base):
    __tablename__ = "lifecycle_check_results"
    __table_args__ = (UniqueConstraint("cluster_id", "check_key", name="uq_lifecycle_results_cluster_key"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False, index=True)
    check_key = Column(String(64), nullable=False)
    status = Column(String(8), nullable=False, default="pending")       # pass | warn | fail | pending | na
    evidence = Column(String(1000), nullable=False, default="")
    nodes = Column(JSONB, nullable=False, default=list)                  # [{name, value}] — 노드 검사 위반 노드
    confirmed_by = Column(String(128), nullable=True)                    # 수동 확인자
    confirmed_at = Column(DateTime, nullable=True)
    run_id = Column(UUID(as_uuid=True), nullable=True)
    checked_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class LifecycleRun(Base):
    __tablename__ = "lifecycle_runs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    seq = Column(Integer, nullable=False, default=0)                     # 클러스터별 실행 번호
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False, index=True)
    kind_id = Column(String(64), nullable=False, default="day0")         # day0..day3 | 사용자 정의 종류 id
    kind_label = Column(String(64), nullable=False, default="")
    stage = Column(String(8), nullable=True)
    scope = Column(String(200), nullable=False, default="")              # 「클러스터 · 노드(정기 점검)」
    check_keys = Column(JSONB, nullable=False, default=list)
    results = Column(JSONB, nullable=False, default=dict)                # {key: {status, evidence, nodes}}
    summary = Column(JSONB, nullable=False, default=dict)                # {pass, warn, fail, pending, na}
    status = Column(String(16), nullable=False, default="running")       # running | done | failed
    requested_by = Column(String(128), nullable=True)
    log_lines = Column(JSONB, nullable=False, default=list)              # [[ts, level, message]] — cmd 줄은 관리자만
    error = Column(Text, nullable=True)
    started_at = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)
    finished_at = Column(DateTime, nullable=True)


class LifecycleKind(Base):
    __tablename__ = "lifecycle_kinds"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String(100), nullable=False)
    label = Column(String(12), nullable=False)
    hint = Column(String(500), nullable=False, default="")
    check_keys = Column(JSONB, nullable=False, default=list)
    created_by = Column(String(128), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
