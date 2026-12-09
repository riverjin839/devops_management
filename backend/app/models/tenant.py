"""테넌트(팀) · 멤버십 · 클러스터 바인딩 — 멀티테넌시 1단계.

PEP 는 역할(admin/operator/viewer)만으로 권한을 나눠 왔고, operator 면 모든 클러스터에
exec/etcdctl/리소스 변경을 할 수 있었다. 이 모델은 "누가 어느 클러스터를 조작할 수 있나"를
표현한다.

규칙 (``services/cluster_access.py`` 가 판정):
- 바인딩이 **하나도 없는** 클러스터는 지금처럼 열려 있다 (기존 설치 호환 — opt-in 격리).
- 바인딩이 하나라도 있는 클러스터는 바인딩된 테넌트의 멤버만 접근할 수 있다.
  ``access='operate'`` 면 실행·변경까지, ``'read'`` 면 조회만(실행 불가).
- admin 은 항상 허용. 전역 role 게이트(``require_operator`` 등)는 그대로 먼저 적용된다 —
  테넌트 멤버십은 권한을 **좁힐** 뿐 넓히지 않는다(viewer 를 operate 테넌트에 넣어도 실행 불가).
"""
import uuid
from datetime import datetime

from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base

CLUSTER_ACCESS_LEVELS = ("read", "operate")


class Tenant(Base):
    __tablename__ = "tenants"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String(100), nullable=False, unique=True)
    description = Column(Text, nullable=True)
    # 멀티테넌시 4단계 — 이 테넌트 멤버가 쓰는 LLM 라우팅 오버라이드.
    # {purpose: {"primary": <profile>, "fallback": <profile|None>}} — 지정한 purpose 만 전역
    # llm_settings.routing 을 덮는다. 판정은 services/llm/service.py (llm_tenant_context).
    llm_routing = Column(JSONB, nullable=True)
    # 멀티테넌시 5단계 — 이 테넌트 클러스터에 대해 동시에 도는 백그라운드 실행(배치잡·운영 점검·
    # 점검 매트릭스 일괄 수행·심층 점검·효율화 적용) 상한. NULL/0 = 제한 없음.
    # 판정은 services/tenant_concurrency.py.
    max_concurrent_runs = Column(Integer, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class TenantMember(Base):
    __tablename__ = "tenant_members"
    __table_args__ = (UniqueConstraint("tenant_id", "user_id", name="uq_tenant_members_tenant_user"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_id = Column(UUID(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class ClusterBinding(Base):
    __tablename__ = "cluster_bindings"
    __table_args__ = (UniqueConstraint("tenant_id", "cluster_id", name="uq_cluster_bindings_tenant_cluster"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_id = Column(UUID(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True)
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False, index=True)
    # 'read' | 'operate' — CLUSTER_ACCESS_LEVELS
    access = Column(String(16), nullable=False, default="operate", server_default="operate")
    created_at = Column(DateTime, default=datetime.utcnow)


# 사용자별 직접 지정 — 'none'(숨김) | 'read' | 'operate'.
CLUSTER_GRANT_LEVELS = ("none", "read", "operate")


class ClusterUserGrant(Base):
    """admin 이 사용자 한 명에게 직접 지정한 클러스터 권한 (Settings → 클러스터 권한).

    판정(``services/cluster_access.py``):
    - 직접 지정이 있으면 테넌트 판정보다 **우선**한다(``none`` 이면 숨김, 테넌트가 operate 여도 낮춘다).
    - ``read``/``operate`` 지정이 하나라도 있는 클러스터는 "제한된 클러스터"가 된다 — 지정도 테넌트
      바인딩 멤버십도 없는 사용자에겐 숨겨진다(허용 목록). ``none`` 지정만으로는 제한되지 않는다.
    - 전역 role 게이트는 그대로 — ``operate`` 를 줘도 viewer 는 실행할 수 없다(범위만 연다).
    """
    __tablename__ = "cluster_user_grants"
    __table_args__ = (UniqueConstraint("cluster_id", "user_id", name="uq_cluster_user_grants_cluster_user"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    access = Column(String(16), nullable=False)
    granted_by = Column(String(100), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


# 역할별 지정 대상 — admin 은 항상 전체 편집이라 지정하지 않는다.
CLUSTER_GRANT_ROLES = ("operator", "viewer")


class ClusterRoleGrant(Base):
    """admin 이 전역 역할(operator·viewer) 단위로 지정한 클러스터 권한 (Settings → 클러스터 권한 ▸ 역할별).

    판정(``services/cluster_access.py``) 순서: admin → 사용자 직접 지정 → **역할 지정** → 테넌트·기본 규칙.
    - ``none`` 이면 그 역할 사용자에게 숨김, ``read``/``operate`` 면 그 access 로 고정한다(제한된 클러스터여도 연다).
    - 역할 지정은 클러스터를 "제한된 클러스터"로 만들지 않는다 — 다른 역할 사용자에겐 영향이 없다.
    - 전역 role 게이트는 그대로 — viewer 에 ``operate`` 를 줘도 실행할 수 없다(범위만 연다).
    """
    __tablename__ = "cluster_role_grants"
    __table_args__ = (UniqueConstraint("cluster_id", "role", name="uq_cluster_role_grants_cluster_role"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="CASCADE"), nullable=False, index=True)
    # CLUSTER_GRANT_ROLES
    role = Column(String(20), nullable=False)
    # CLUSTER_GRANT_LEVELS
    access = Column(String(16), nullable=False)
    granted_by = Column(String(100), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
