"""K8S 부하 테스트 — 테스트 1번 = ``bench_runs`` 1행, 단계 출력 = ``bench_logs``, 합격 기준 = ``bench_criteria``.

``cluster_builds`` 에 묶지 않고 ``cluster_id`` 로만 잇는다. 클러스터를 지워도 결과는 남는다(``cluster_name``).
"""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, Column, DateTime, Float, ForeignKey, Integer, LargeBinary, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base


class BenchRun(Base):
    __tablename__ = "bench_runs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="SET NULL"), nullable=True, index=True)
    cluster_name = Column(String(100), nullable=False)
    seq = Column(Integer, nullable=False)
    suite_id = Column(UUID(as_uuid=True), nullable=True, index=True)     # 「한 번에 테스트」으로 함께 만든 테스트들
    kind = Column(String(16), nullable=False)               # etcd_disk | storage | network | etcd_perf | storage_check | cluster_load
    k8s_version = Column(String(32), nullable=True)         # 테스트할 때의 클러스터 버전 — 기준과 도구 이미지를 고른 근거
    previous_k8s_version = Column(String(32), nullable=True)    # 「이전」 값을 잰 버전
    level = Column(String(8), nullable=False)               # light | standard | heavy
    target = Column(JSONB, nullable=False, default=dict)    # {storage_class?, nodes[]}
    params = Column(JSONB, nullable=False, default=dict)
    # (waiting: 묶음에서 차례를 기다림 →) queued → running → done | failed | cancelled (중지 요청 중에는 cancelling)
    status = Column(String(16), nullable=False, default="queued")
    verdict = Column(String(8), nullable=True)              # pass | fail | none
    steps = Column(JSONB, nullable=False, default=list)     # [{no, title, command, node, status, seconds, error}]
    criteria = Column(JSONB, nullable=False, default=list)  # 시작할 때의 합격 기준 사본
    results = Column(JSONB, nullable=False, default=list)   # [{metric, label, target, value, unit, previous, limit, op, verdict}]
    leftovers = Column(JSONB, nullable=False, default=list)  # 지우지 못한 자원 이름
    error = Column(Text, nullable=True)
    requested_by = Column(String(128), nullable=False)
    queued_at = Column(DateTime, nullable=True)
    heartbeat_at = Column(DateTime, nullable=True)
    started_at = Column(DateTime, nullable=True)
    finished_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    __table_args__ = (UniqueConstraint("cluster_id", "seq", name="uq_bench_run_seq"),)


class BenchLog(Base):
    __tablename__ = "bench_logs"

    run_id = Column(UUID(as_uuid=True), ForeignKey("bench_runs.id", ondelete="CASCADE"), primary_key=True)
    step_no = Column(Integer, primary_key=True)
    content = Column(LargeBinary, nullable=False)           # gzip


class BenchAnalysis(Base):
    """AI 분석 — 테스트 1번이나 묶음 1개에 하나. 다시 분석하면 덮어쓴다."""
    __tablename__ = "bench_analyses"

    subject_id = Column(UUID(as_uuid=True), primary_key=True)   # bench_runs.id 또는 suite_id
    status = Column(String(8), nullable=False)                  # pending | ok | error
    # {summary, findings: [{title, detail, evidence: [결과 행]}], actions: [글]}
    content = Column(JSONB, nullable=True)
    error = Column(Text, nullable=True)
    model = Column(String(200), nullable=True)
    requested_by = Column(String(128), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    finished_at = Column(DateTime, nullable=True)


class BenchCriterion(Base):
    __tablename__ = "bench_criteria"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    kind = Column(String(16), nullable=False, index=True)
    metric = Column(String(64), nullable=False)
    label = Column(String(100), nullable=False)
    op = Column(String(2), nullable=False)                  # <= | >= | ==
    value = Column(Float, nullable=True)                    # 비어 있으면 값만 보이고 판정하지 않는다
    unit = Column(String(20), nullable=False, default="")
    step = Column(String(32), nullable=True)                # 직접 지정 항목이 읽을 단계
    extract = Column(String(300), nullable=True)            # JSON 경로(a/0/b) 또는 정규식(괄호 1개)
    k8s_min = Column(String(8), nullable=True)              # 적용할 K8S 마이너 범위(예: 1.34). 비면 모든 버전
    k8s_max = Column(String(8), nullable=True)
    enabled = Column(Boolean, nullable=False, default=True)
    template_key = Column(String(64), nullable=True)        # 기본 템플릿에서 온 항목
    source = Column(String(60), nullable=False, default="")     # 기준의 출처. 자세한 말은 note
    source_url = Column(String(300), nullable=False, default="")
    note = Column(String(500), nullable=False, default="")
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
