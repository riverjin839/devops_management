"""사용자별 클러스터 권한(직접 지정) — Settings ▸ 클러스터 권한 탭 스키마."""
from __future__ import annotations

from typing import Literal, Optional
from uuid import UUID

from pydantic import BaseModel, Field

GrantLevel = Literal["none", "read", "operate"]


class ClusterAccessRow(BaseModel):
    cluster_id: UUID
    cluster_name: str
    # 직접 지정 값 — None 이면 지정 없음(테넌트·기본 규칙에 따름)
    grant: Optional[GrantLevel] = None
    # 실제 적용 — 'operate' | 'read' | None(숨김). 전역 역할 제한 전 값.
    effective: Optional[Literal["read", "operate"]] = None
    # 그 사용자 역할에 지정된 값(역할별 지정) — None 이면 없음
    role_grant: Optional[GrantLevel] = None
    # 'admin' | 'grant' | 'role:<역할>' | 'tenant:<이름>' | 'restricted' | 'open'
    source: str
    # 전역 역할이 viewer 라 operate 범위여도 실행할 수 없음
    role_limited: bool = False


class UserClusterAccessOut(BaseModel):
    user_id: str
    username: Optional[str] = None
    display_name: Optional[str] = None
    role: str
    clusters: list[ClusterAccessRow]


class GrantSummaryItem(BaseModel):
    user_id: str
    grants: int


class GrantChange(BaseModel):
    user_id: str = Field(min_length=1, max_length=36)
    cluster_id: UUID
    # None = 지정 해제
    access: Optional[GrantLevel] = None


class GrantBulkIn(BaseModel):
    changes: list[GrantChange] = Field(default_factory=list, max_length=2000)


class GrantBulkOut(BaseModel):
    created: int
    updated: int
    removed: int


# ── 역할별 지정 ─────────────────────────────────────────────────────────────

GrantRole = Literal["operator", "viewer"]


class RoleGrantClusterRow(BaseModel):
    cluster_id: UUID
    cluster_name: str
    # 역할 → 지정 값. 지정 없는 역할은 키가 없다.
    grants: dict[str, GrantLevel] = Field(default_factory=dict)
    # 이 클러스터가 제한된 클러스터인가(테넌트 바인딩 또는 사용자 읽기·편집 지정) — 역할 「기본」의 결과가 달라진다.
    restricted: bool = False


class RoleGrantRoleSummary(BaseModel):
    role: GrantRole
    users: int
    grants: int


class RoleGrantsOut(BaseModel):
    roles: list[RoleGrantRoleSummary]
    clusters: list[RoleGrantClusterRow]


class RoleGrantChange(BaseModel):
    role: GrantRole
    cluster_id: UUID
    # None = 지정 해제
    access: Optional[GrantLevel] = None


class RoleGrantBulkIn(BaseModel):
    changes: list[RoleGrantChange] = Field(default_factory=list, max_length=2000)
