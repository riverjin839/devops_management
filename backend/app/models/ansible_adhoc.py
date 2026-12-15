import uuid
from datetime import datetime

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base


class AnsibleAdhocRun(Base):
    """클러스터 콘솔 ▸ Ansible ▸ 모듈 실행 1건(ad-hoc) — append-only 실행 기록(로그성).

    ``PlaybookRun`` 과 같은 진행·취소 모양(``log_lines``·``cancel_requested``)이고, ``stats`` 는
    ``playbook_executor.PlaybookResult.stats`` 에 호스트별 출력(``outputs``)을 더한 모양이다.
    SSH 자격증명은 저장하지 않는다.
    """
    __tablename__ = "ansible_adhoc_runs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False, index=True)
    module = Column(String(100), nullable=False)
    args = Column(Text, nullable=True)
    target = Column(String(1000), nullable=True)  # --limit 패턴, NULL = 인벤토리 전체
    become = Column(Boolean, default=False, nullable=False)
    check_mode = Column(Boolean, default=False, nullable=False)
    inventory_name = Column(String(150), nullable=True)  # NULL = 클러스터 노드 동적 인벤토리

    # healthy / warning / critical / running / cancelled — PlaybookRun.status 와 같은 어휘.
    status = Column(String(20), nullable=False)
    triggered_by_user_id = Column(String(36), nullable=True)
    triggered_by_username = Column(String(64), nullable=True)
    message = Column(String(1000), nullable=True)
    stats = Column(JSONB, nullable=True)
    raw_output = Column(Text, nullable=True)
    duration_ms = Column(Integer, default=0)
    started_at = Column(DateTime, default=datetime.utcnow, index=True)
    finished_at = Column(DateTime, nullable=True)
    log_lines = Column(JSONB, nullable=True)
    cancel_requested = Column(Boolean, default=False, nullable=False)
    cancelled_by = Column(String(64), nullable=True)
