"""노드 인스펙터 — 노드 OS 기준 준수·노드 간 일관성 검사(Cloudera Host Inspector · Ambari Host Checks 대응).

- ``NodeInspectCheck`` : 검사 정의 — **DB 행**(UI-First). 기본 검사는 부팅 시 시드로 들어가고(``origin=builtin``),
  운영자가 화면에서 기준·심각도·대상 노드·켜기/끄기를 바꾼다. ``cluster_id`` NULL = 공통 정의,
  같은 ``check_id`` 의 클러스터 행이 있으면 그 클러스터에서는 클러스터 행이 공통 행을 가린다.
- ``NodeInspectRun``   : 실행 1회 = 1행(로그성, 365일). 수집한 사실(facts)과 그때의 정의(checks_snapshot)를 함께
  남겨 나중에 정의가 바뀌어도 기록을 재현하고, 저장된 사실로 다시 판정할 수 있다. SSH 자격증명은 저장하지 않는다.

판정 로직은 ``services/node_inspector/`` 에 있다(``evaluate.py`` 순수 함수).
"""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base


class NodeInspectCheck(Base):
    __tablename__ = "node_inspect_checks"
    __table_args__ = (UniqueConstraint("check_id", "cluster_id", name="uq_node_inspect_checks_id_cluster"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    check_id = Column(String(64), nullable=False, index=True)          # 예: os.thp, ver.kubelet
    # NULL = 모든 클러스터 공통. 클러스터 행 = 그 클러스터에서 공통 행을 재정의.
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=True, index=True)
    origin = Column(String(16), nullable=False, default="builtin")      # builtin | custom | sysctl_rule
    group = Column(String(32), nullable=False, default="os")            # dns | time | os | version | disk ...
    scope = Column(String(8), nullable=False, default="local")          # local | cross | pair
    # 사실 출처 — 경로 앞부분(api.* / agent.* / sysctl:* / ssh.*)으로 정해지지만 화면 표시용으로 따로 둔다.
    sources = Column(JSONB, nullable=False, default=list)
    fact = Column(String(200), nullable=False)                          # 예: api.kernel, agent.version, sysctl:vm.swappiness
    command = Column(Text, nullable=True)                               # SSH 수집 명령(ssh.* 사실만, 읽기 전용)
    extract = Column(JSONB, nullable=True)                              # {kind: first_line|key_value|regex|bracket_choice, arg}
    # eq|ne|gte|lte|in|regex|empty|nonempty|majority|glob_deny
    op = Column(String(16), nullable=False, default="eq")
    expected = Column(String(500), nullable=True)
    params = Column(JSONB, nullable=False, default=dict)                # 판정 보조 값(예: skew_minor, missing)
    severity = Column(String(8), nullable=False, default="warn")        # info | warn | fail
    node_glob = Column(String(500), nullable=True)                      # 비우면 모든 노드
    modes = Column(JSONB, nullable=False, default=list)                 # regular | prejoin | preupgrade (빈 목록 = 전부)
    enabled = Column(Boolean, nullable=False, default=True)
    title = Column(String(300), nullable=False)                         # 무엇을 확인하는가(hover·aria)
    msg_pass = Column(String(500), nullable=False)                      # 통과 결과 문장(템플릿)
    msg_fail = Column(String(500), nullable=False)                      # 위반 결과 문장(템플릿)
    remediation = Column(JSONB, nullable=False, default=dict)           # {inline, commands[], persist[]} — 표시만, 실행 안 함
    sort_order = Column(Integer, nullable=False, default=0)
    updated_by = Column(String(128), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class NodeInspectRun(Base):
    __tablename__ = "node_inspect_runs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    seq = Column(Integer, nullable=False, default=0)                    # 클러스터별 실행 번호(#418) — 화면 표시용
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False, index=True)
    mode = Column(String(16), nullable=False, default="regular")        # regular | prejoin | preupgrade
    # running | done | failed | cancelled
    status = Column(String(16), nullable=False, default="running")
    source = Column(String(16), nullable=False, default="manual")       # manual | ops_check | matrix | prejoin
    requested_by = Column(String(128), nullable=True)
    # 선택 그룹·대상 glob·유지보수 포함·SSH 사용 여부 — 자격증명 없음
    options = Column(JSONB, nullable=False, default=dict)
    node_count = Column(Integer, nullable=False, default=0)            # 대상 노드(유지보수 제외 후)
    inspected_count = Column(Integer, nullable=False, default=0)       # 사실을 하나라도 읽은 노드
    summary = Column(JSONB, nullable=False, default=dict)              # {pass, warn, fail, error, skip, new, resolved}
    findings = Column(JSONB, nullable=False, default=list)             # [{check_id, status, message, nodes[], evidence[], ...}]
    checks_snapshot = Column(JSONB, nullable=False, default=list)      # 실행 당시 정의
    facts = Column(JSONB, nullable=False, default=dict)                # {node: {...}} — 재판정용
    version_matrix = Column(JSONB, nullable=False, default=dict)       # {component: {version: [nodes]}}
    steps = Column(JSONB, nullable=False, default=list)                # [{name, label, status, detail}]
    log_lines = Column(JSONB, nullable=False, default=list)            # [[ts, level, message]] — cmd 줄은 관리자만
    ack = Column(JSONB, nullable=True)                                 # {by, at, count, note} — 경고 확인
    error = Column(Text, nullable=True)
    cancel_requested = Column(Boolean, nullable=False, default=False, server_default=text("false"))
    heartbeat_at = Column(DateTime, nullable=True)                     # 실행하는 프로세스가 살아 있다는 표시(run_control)
    started_at = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)
    finished_at = Column(DateTime, nullable=True)
