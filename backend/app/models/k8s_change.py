"""K8S 리소스 변경 기록 — 「무엇이 언제 어떻게 바뀌었나」.

- ``K8sResourceState``  : 감시 대상 리소스의 마지막으로 본 정규화 본문(잡음 필드 제거, Secret 값은 해시) + 해시.
  다음 수집과 비교하는 기준점이라 로그가 아니라 캐시다(지워도 다음 수집이 기준점을 다시 만든다).
- ``K8sResourceChange`` : 바뀐 1건 = 1행(created|updated|deleted) — 필드 경로별 이전·이후 값과 변경 주체(managedFields manager).
  로그성, 보관 일수는 AppSetting ``k8s_changes.settings.retention_days``.

수집·비교는 ``services/k8s_changes/``.
"""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Column, DateTime, ForeignKey, Index, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base


class K8sResourceState(Base):
    __tablename__ = "k8s_resource_states"
    __table_args__ = (
        UniqueConstraint("cluster_id", "kind", "namespace", "name", name="uq_k8s_resource_states_obj"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False, index=True)
    kind = Column(String(64), nullable=False)          # KIND_MAP 키(plural) — deployments·configmaps…
    namespace = Column(String(253), nullable=False, default="")  # cluster-scoped 는 ""
    name = Column(String(253), nullable=False)
    body_hash = Column(String(64), nullable=False)
    body = Column(JSONB, nullable=False)
    seen_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class K8sResourceChange(Base):
    __tablename__ = "k8s_resource_changes"
    __table_args__ = (
        Index("ix_k8s_resource_changes_cluster_time", "cluster_id", "detected_at"),
        Index("ix_k8s_resource_changes_obj", "cluster_id", "kind", "namespace", "name", "detected_at"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False)
    kind = Column(String(64), nullable=False)
    namespace = Column(String(253), nullable=False, default="")
    name = Column(String(253), nullable=False)
    action = Column(String(16), nullable=False)        # created | updated | deleted
    summary = Column(String(500), nullable=True)       # 바뀐 경로 요약 한 줄
    diff = Column(JSONB, nullable=False, default=list)  # [{path, old, new}]
    manager = Column(String(128), nullable=True)       # 마지막 쓰기 주체(managedFields) — kubectl·helm·argocd…
    detected_at = Column(DateTime, default=datetime.utcnow, nullable=False)
