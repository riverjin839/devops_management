"""K8S 인젝터 — 클러스터를 바꾸는 작업(백업·재시작·exec)의 정의와 실행 기록.

조회 전용인 K8S 인스펙터(``models/inspector.py``)와 나눈다. 작업은 클러스터마다 정의한다(대상 노드가 클러스터에 묶인다).
"""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, Text, text
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base


class InjectorJob(Base):
    __tablename__ = "injector_jobs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(100), nullable=False)
    executor = Column(String(16), nullable=False)                      # bash | ansible | pod_exec | k8s_api
    spec = Column(JSONB, nullable=False, default=dict)                 # executor 별 입력(명령·작업 YAML·파드 선택)
    params = Column(JSONB, nullable=False, default=list)               # [{name, value}] 명령의 {이름} 자리 — 자격증명 금지
    target_mode = Column(String(8), nullable=False, default="all")     # all | role | pick (노드 실행기만)
    target_role = Column(String(16), nullable=True)                    # control-plane | worker
    target_nodes = Column(JSONB, nullable=False, default=list)
    parallel = Column(Integer, nullable=False, default=1)
    stop_on_fail = Column(Boolean, nullable=False, default=True)
    timeout = Column(Integer, nullable=False, default=600)             # 대상 1개의 제한 시간(초)
    risk = Column(String(8), nullable=False, default="caution")        # low | caution | danger
    pre_checks = Column(JSONB, nullable=False, default=list)           # 인스펙터 항목 key — 실패하면 실행하지 않음
    post_checks = Column(JSONB, nullable=False, default=list)
    enabled = Column(Boolean, nullable=False, default=True)
    # 정기 실행 — 위험 low 만. SSH 접속 정보는 암호문만.
    cron = Column(String(120), nullable=True)
    cron_enabled = Column(Boolean, nullable=False, default=False, server_default=text("false"))
    ssh_username = Column(String(64), nullable=True)
    ssh_port = Column(Integer, nullable=False, default=22)
    use_sudo = Column(Boolean, nullable=False, default=True)
    encrypted_password = Column(Text, nullable=True)
    encrypted_private_key = Column(Text, nullable=True)
    last_run_at = Column(DateTime, nullable=True)                      # cron 기준점(UTC)
    last_note = Column(String(300), nullable=True)
    updated_by = Column(String(128), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class InjectorRun(Base):
    __tablename__ = "injector_runs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    seq = Column(Integer, nullable=False, default=0)                   # 클러스터별 실행 번호
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False, index=True)
    job_id = Column(UUID(as_uuid=True), ForeignKey("injector_jobs.id", ondelete="SET NULL"), nullable=True, index=True)
    job_name = Column(String(100), nullable=False)
    trigger = Column(String(16), nullable=False, default="manual")     # manual | schedule
    status = Column(String(16), nullable=False, default="running")     # queued | running | done | failed | cancelled
    targets = Column(JSONB, nullable=False, default=list)
    results = Column(JSONB, nullable=False, default=list)              # [{target, phase, label, status, value, ms}]
    requested_by = Column(String(128), nullable=True)
    error = Column(Text, nullable=True)
    cancel_requested = Column(Boolean, nullable=False, default=False, server_default=text("false"))
    heartbeat_at = Column(DateTime, nullable=True)
    started_at = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)
    finished_at = Column(DateTime, nullable=True)
