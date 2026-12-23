"""K8S 인스펙터 — 실행기(Bash · Ansible · Python · K8S API)로 명령을 보내 점검하는 검사기.

- ``InspectorItem``   : 점검 항목 — **DB 행**(UI-First). 영역 × 실행기 × 명령(``spec``) × 대상 × 통과 조건.
  기본 항목은 부팅 시드(``origin=builtin``)로 들어가고(지운 항목은 되살리지 않음 — AppSetting ``inspector.seeded``)
  화면에서 명령·통과 조건·그룹을 고친다. 항목은 여러 그룹에 속한다(``groups``).
- ``InspectorGroup``  : 항목 묶음. ``day0``~``day3`` 은 기본 그룹(``gate`` — 현재 단계 그룹의 실패 심각도 항목이
  모두 통과해야 다음 단계로 전환). 단계·담당자는 ``LifecycleClusterState`` 를 그대로 쓴다.
- ``InspectorResult`` : (클러스터, 항목) 당 최신 판정 1행 — 실행이 덮어쓴다. 그룹 통과 n/m·전환 관문의 근거.
- ``InspectorRun``    : 실행 1회 = 1행(로그성, 365일). 항목별 결과·단계·실행 로그(cmd 줄은 관리자만).
- ``InspectorOverride``: 이 클러스터만 다른 항목·그룹 값(``services/inspector/overrides.py``).
- ``InspectorSchedule``: (클러스터, 그룹) 당 정기 실행 1개 — cron·켜짐·마지막 JOB·무인 실행용 SSH 접속 정보.

화면에서 누른 실행의 SSH 접속 정보는 저장하지 않는다. 정기 실행만 배치잡과 같은 방식으로 암호화해 둔다
(``services/secret_box``, 화면·감사·로그에는 저장 여부만). 실행·판정은 ``services/inspector/``.
"""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base


class InspectorItem(Base):
    __tablename__ = "inspector_items"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    key = Column(String(64), nullable=False, unique=True)              # 예: os.swap_off
    title = Column(String(200), nullable=False)
    area = Column(String(16), nullable=False, default="linux")         # linux | k8s | hw | core
    executor = Column(String(16), nullable=False, default="bash")      # bash | ansible | python | k8s_api
    # 실행기별 명령 — bash {command} · ansible {tasks(YAML)} · python {builtin, params} | {source}
    # · k8s_api {resource|path, namespace, selector, jsonpath}
    spec = Column(JSONB, nullable=False, default=dict)
    target = Column(String(8), nullable=False, default="node")         # node | cluster
    node_glob = Column(String(500), nullable=True)                     # 비우면 모든 노드(대상 node 일 때)
    # 통과 조건 — 출력 해석(parse) → 연산자(op) → 기준값(expected). python 내장 판정기는 판정기가 직접 판정.
    parse = Column(String(24), nullable=False, default="first_line")
    parse_arg = Column(String(300), nullable=True)                     # JSON 경로·정규식 등
    op = Column(String(16), nullable=False, default="eq")
    expected = Column(String(500), nullable=True)
    severity = Column(String(8), nullable=False, default="fail")       # fail | warn
    groups = Column(JSONB, nullable=False, default=list)               # 그룹 key 목록
    hint = Column(String(500), nullable=False, default="")             # 무엇을 확인하나(hover)
    remediation = Column(Text, nullable=True)                          # 조치 명령 — 표시·복사만, 실행 안 함
    cluster_ids = Column(JSONB, nullable=False, default=list)          # 이 클러스터에서만 실행. 비우면 전체
    enabled = Column(Boolean, nullable=False, default=True)
    origin = Column(String(16), nullable=False, default="custom")      # builtin | custom
    sort_order = Column(Integer, nullable=False, default=0)
    updated_by = Column(String(128), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class InspectorGroup(Base):
    __tablename__ = "inspector_groups"

    key = Column(String(64), primary_key=True)                         # day0..day3 | 사용자 그룹 slug
    name = Column(String(64), nullable=False)
    hint = Column(String(300), nullable=False, default="")
    stage = Column(String(8), nullable=True)                           # day0..day3 — 전환 관문 그룹만
    builtin = Column(Boolean, nullable=False, default=False)
    cluster_ids = Column(JSONB, nullable=False, default=list, server_default=text("'[]'::jsonb"))  # 이 클러스터에만 있는 그룹. 비우면 전체
    sort_order = Column(Integer, nullable=False, default=0)
    created_by = Column(String(128), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class InspectorResult(Base):
    __tablename__ = "inspector_results"
    __table_args__ = (UniqueConstraint("cluster_id", "item_key", name="uq_inspector_result_cluster_item"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False, index=True)
    item_key = Column(String(64), nullable=False)
    status = Column(String(8), nullable=False, default="pending")       # pass | warn | fail | error | na
    value = Column(String(1000), nullable=False, default="")            # 결과 문장(노드별 값 요약)
    nodes = Column(JSONB, nullable=False, default=list)                 # [{name, value, status}] — 위반·수집 실패 노드
    run_id = Column(UUID(as_uuid=True), nullable=True)
    checked_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class InspectorRun(Base):
    __tablename__ = "inspector_runs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    seq = Column(Integer, nullable=False, default=0)                    # 클러스터별 실행 번호
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False, index=True)
    group_keys = Column(JSONB, nullable=False, default=list)
    item_keys = Column(JSONB, nullable=False, default=list)
    # 선택 조건(영역·실행기·대상 glob·SSH 사용 여부) — 자격증명 없음
    options = Column(JSONB, nullable=False, default=dict)
    trigger = Column(String(16), nullable=False, default="manual")      # manual(실행 탭) | schedule(cron) | job(정기 실행의 지금 실행)
    status = Column(String(16), nullable=False, default="running")      # queued | running | done | failed | cancelled
    summary = Column(JSONB, nullable=False, default=dict)               # {pass, warn, fail, error, na}
    results = Column(JSONB, nullable=False, default=list)               # [{key, status, value, nodes, ms}]
    steps = Column(JSONB, nullable=False, default=list)                 # [{name, label, status, sub}]
    log_lines = Column(JSONB, nullable=False, default=list)             # [[ts, level, message]] — cmd 줄은 관리자만
    requested_by = Column(String(128), nullable=True)
    error = Column(Text, nullable=True)
    cancel_requested = Column(Boolean, nullable=False, default=False, server_default=text("false"))
    heartbeat_at = Column(DateTime, nullable=True)                     # 실행하는 프로세스가 살아 있다는 표시(run_control)
    started_at = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)
    finished_at = Column(DateTime, nullable=True)


class InspectorSchedule(Base):
    __tablename__ = "inspector_schedules"
    __table_args__ = (UniqueConstraint("cluster_id", "group_key", name="uq_inspector_schedule_cluster_group"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False, index=True)
    group_key = Column(String(64), nullable=False)
    cron = Column(String(120), nullable=False)
    enabled = Column(Boolean, nullable=False, default=True)
    # 이 그룹의 결과를 클러스터 상태·「점검」 칸에 반영
    affects_status = Column(Boolean, nullable=False, default=True)
    ssh_username = Column(String(64), nullable=True)
    ssh_port = Column(Integer, nullable=False, default=22)
    use_sudo = Column(Boolean, nullable=False, default=True)
    encrypted_password = Column(Text, nullable=True)
    encrypted_private_key = Column(Text, nullable=True)
    last_run_at = Column(DateTime, nullable=True)                       # cron 기준점(UTC) — 큐에 넣을 때 앞으로 민다
    last_note = Column(String(300), nullable=True)                      # 디스패처의 마지막 판단
    last_checked_at = Column(DateTime, nullable=True)
    updated_by = Column(String(128), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class InspectorOverride(Base):
    """이 클러스터만 다른 값 — 공용 항목·그룹 위에 덮는다."""
    __tablename__ = "inspector_overrides"
    __table_args__ = (UniqueConstraint("cluster_id", "kind", "key", name="uq_inspector_override"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False, index=True)
    kind = Column(String(8), nullable=False)                            # item | group
    key = Column(String(64), nullable=False)
    patch = Column(JSONB, nullable=False, default=dict)                 # {열: 이 클러스터의 값}
    removed = Column(Boolean, nullable=False, default=False)            # 이 클러스터에서는 쓰지 않음
    updated_by = Column(String(128), nullable=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class InspectorGitSync(Base):
    """클러스터 브랜치와 마지막으로 같았던 내용 — 어느 쪽이 바뀌었는지 가르는 기준."""
    __tablename__ = "inspector_git_syncs"

    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), primary_key=True)
    target = Column(Text, nullable=False)                               # 주소·프로젝트·브랜치·폴더 — 바뀌면 기록을 버린다
    base = Column(JSONB, nullable=False, default=dict)                  # {경로: 파일 내용}
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class InspectorGitRequest(Base):
    """PEP 가 만든 GitLab MR."""
    __tablename__ = "inspector_git_requests"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False, index=True)
    target = Column(Text, nullable=False)
    iid = Column(Integer, nullable=False)
    url = Column(Text, nullable=False)
    kind = Column(String(8), nullable=False, default="export")          # export | rollback — 되돌리기는 병합돼도 PEP 값과 다르다
    title = Column(String(200), nullable=False)
    branch = Column(String(255), nullable=False)
    state = Column(String(16), nullable=False, default="opened")        # opened | merged | closed
    files = Column(JSONB, nullable=False, default=dict)                 # {경로: 올린 내용, 지운 파일은 null}
    created_by = Column(String(128), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    closed_at = Column(DateTime, nullable=True)
