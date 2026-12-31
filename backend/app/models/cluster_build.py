"""K8S 구축 관리 — 클러스터마다 구성이 있는 Git 위치 1행과 작업(신규 구축·노드 추가·업그레이드·노드 삭제) 1건 = 1행.

구성 파일은 복사하지 않고 커밋만 남긴다. 점검 결과는 인스펙터 기록이 지워져도 남게 작업 행에 복사한다.
클러스터를 지워도 작업 이력은 남는다(``cluster_name``). 연결·실행 설정은 AppSetting ``cluster_build.settings``.
"""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, LargeBinary, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base


class ClusterBuild(Base):
    __tablename__ = "cluster_builds"

    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), primary_key=True)
    project = Column(String(300), nullable=True)            # 설정의 그룹에서 고른 GitLab 프로젝트. 비우면 설정의 프로젝트
    branch = Column(String(200), nullable=False)
    inventory_path = Column(String(300), nullable=False)
    extra_vars_path = Column(String(300), nullable=True)
    kubespray_version = Column(String(32), nullable=False)
    # 아직 설치 전 — 정기 수집·점검에서 뺀다. 설치가 끝나 kubeconfig 를 등록하면 내린다
    preparing = Column(Boolean, nullable=False, default=False)
    runner = Column(String(36), nullable=True)              # 실행 클러스터 id. NULL 은 구축 설정의 우선 선택, 빈 값은 PEP 가 있는 클러스터
    forks = Column(Integer, nullable=True)                  # 동시 작업. NULL 은 구축 설정을 따른다
    created_by = Column(String(128), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class ClusterBuildRun(Base):
    __tablename__ = "cluster_build_runs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="SET NULL"), nullable=True, index=True)
    cluster_name = Column(String(100), nullable=False)
    seq = Column(Integer, nullable=False)
    kind = Column(String(16), nullable=False)               # install | add_node | upgrade | remove_node
    # config(구성 확인) → check(점검 중) → blocked(조치 필요) | ready → queued → running → failed | cancelled
    # → post(사후 점검 중) → review(조치 필요) | done. 그만두면 closed
    status = Column(String(16), nullable=False, default="config")
    params = Column(JSONB, nullable=False, default=dict)    # {nodes, kubespray_version, k8s_version, from_kubespray, from_k8s, serial, ungraceful}
    branch = Column(String(200), nullable=False)
    commit_sha = Column(String(40), nullable=True)
    mr = Column(JSONB, nullable=True)                       # {iid, web_url, state, source_branch, approvers, sha}
    image = Column(String(300), nullable=True)
    requested_by = Column(String(128), nullable=False)
    started_by = Column(String(128), nullable=True)
    precheck = Column(JSONB, nullable=True)                 # {run_id, sha, at, items: [{key, title, status, value, nodes, severity, waived: {by, reason, at}}]}
    postcheck = Column(JSONB, nullable=True)
    attempt = Column(Integer, nullable=False, default=0)
    steps = Column(JSONB, nullable=False, default=list)     # [{no, title, hosts, status, started_at, seconds, tasks}]
    hosts = Column(JSONB, nullable=False, default=list)     # [{host, ok, changed, failed, unreachable}]
    issue = Column(JSONB, nullable=True)                    # 처음 실패한 태스크 — {host, task, message}
    error = Column(Text, nullable=True)
    job_name = Column(String(63), nullable=True)
    runner = Column(JSONB, nullable=True)                   # Job 을 띄운 곳 {cluster_id, name, namespace} — 설정이 바뀌어도 이 작업은 여기를 본다
    token_hash = Column(String(64), nullable=True)          # 이 실행의 보고기만 쓰는 토큰
    report_seq = Column(Integer, nullable=False, default=0)
    watch_until = Column(DateTime, nullable=True)           # 로그를 열어 둔 사람이 있는 동안만 진행 중인 단계의 로그를 받는다
    last_report_at = Column(DateTime, nullable=True)
    saved_sha = Column(String(40), nullable=True)           # 작업 뒤 브랜치에 있는 것을 확인한 커밋
    saved_at = Column(DateTime, nullable=True)
    note = Column(Text, nullable=True)
    started_at = Column(DateTime, nullable=True)
    finished_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    __table_args__ = (UniqueConstraint("cluster_id", "seq", name="uq_cluster_build_run_seq"),)


class ClusterBuildLog(Base):
    """세부 단계 1개의 출력(gzip). 진행 중에는 받은 만큼 덧붙인다."""
    __tablename__ = "cluster_build_logs"

    run_id = Column(UUID(as_uuid=True), ForeignKey("cluster_build_runs.id", ondelete="CASCADE"), primary_key=True)
    attempt = Column(Integer, primary_key=True)
    step_no = Column(Integer, primary_key=True)
    content = Column(LargeBinary, nullable=False)
    lines = Column(Integer, nullable=False, default=0)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class ClusterBuildProbe(Base):
    """실행 클러스터에서 잠깐 도는 확인 Job — 준비 확인(prepare)과 설치할 노드의 SSH 포트 확인(ssh)."""
    __tablename__ = "cluster_build_probes"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    kind = Column(String(16), nullable=False)
    runner = Column(JSONB, nullable=False)                  # 확인할 때의 설정 그대로
    status = Column(String(16), nullable=False, default="running")  # running | done | failed
    step = Column(String(32), nullable=False, default="권한")
    results = Column(JSONB, nullable=False, default=list)   # [{address, ok, error}]
    error = Column(Text, nullable=True)
    token_hash = Column(String(64), nullable=True)
    requested_by = Column(String(128), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
