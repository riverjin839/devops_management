"""DevOps Manager 서비스 등록 — 클러스터 아래 K8S 와 같은 단계에 두는 「앱 서비스」·「노드 OS」.

- ``ManagerAppService`` : 네임스페이스 단위 주요 앱 서비스. 대상 리소스는 라벨 셀렉터(``selector_mode=label``)나
  직접 고른 목록(``pick``, ``resources`` = [{kind, name}])으로 정한다. 상태는 저장하지 않고 조회 때 K8S API 로
  판정한다(``services/manager_apps.py``) — 정상 기준(``health_policy``)은 화면에서 고친다.
- ``ManagerOsService`` : 클러스터 노드 OS 를 하나의 서비스로 관리하는 설정 — 기준 OS·커널·런타임(비우면
  노드 다수결과 비교), 담당자. 클러스터당 1행이고 행이 없으면 기본값(다수결)으로 판정한다.
"""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Column, DateTime, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base


class ManagerAppService(Base):
    __tablename__ = "manager_app_services"
    __table_args__ = (UniqueConstraint("cluster_id", "name", name="uq_manager_app_cluster_name"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False, index=True)
    namespace = Column(String(253), nullable=False)
    name = Column(String(120), nullable=False)
    selector_mode = Column(String(8), nullable=False, default="label")   # label | pick
    label_selector = Column(String(500), nullable=True)                  # 예: app.kubernetes.io/part-of=payment
    resources = Column(JSONB, nullable=False, default=list)              # pick: [{kind, name}]
    health_policy = Column(String(8), nullable=False, default="all")     # all(모든 레플리카 Ready) | half(최소 50%)
    owner = Column(String(128), nullable=True)
    description = Column(Text, nullable=True)
    created_by = Column(String(128), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class ManagerOsService(Base):
    __tablename__ = "manager_os_services"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False, unique=True)
    baseline_os = Column(String(200), nullable=True)        # 노드 osImage 앞부분 일치(예: Rocky Linux 9.4)
    baseline_kernel = Column(String(120), nullable=True)    # kernelVersion 앞부분 일치(예: 5.14.0-427)
    baseline_runtime = Column(String(120), nullable=True)   # containerRuntimeVersion 앞부분 일치(예: containerd://1.7)
    owner = Column(String(128), nullable=True)
    description = Column(Text, nullable=True)
    updated_by = Column(String(128), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class ManagerDevopsMeta(Base):
    """DevOps 관리 서비스(KEYCLOAK·JENKINS·ARGOCD·NEXUS = 공통 서비스 인스턴스, ISILON NAS = Isilon 서버)에
    DevOps Manager 가 덧붙이는 정보 — 담당자, (Isilon 만) 사용 클러스터. 본체는 각자 테이블에 있고
    여기는 (종류, id) 로 가리킨다(다형이라 FK 없음, 본체 삭제는 ``services/manager_devops.py`` 가 함께 지운다).
    공통 서비스의 사용 클러스터는 ``common_service_links`` 를 그대로 쓴다."""
    __tablename__ = "manager_devops_meta"
    __table_args__ = (UniqueConstraint("service_kind", "service_id", name="uq_manager_devops_meta_ref"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    service_kind = Column(String(16), nullable=False)                    # keycloak|jenkins|argocd|nexus|isilon
    service_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    owner = Column(String(120), nullable=True)
    cluster_ids = Column(JSONB, nullable=False, default=list)            # isilon 사용 클러스터 [uuid str]
    updated_by = Column(String(128), nullable=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
