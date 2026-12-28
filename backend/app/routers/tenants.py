"""테넌트 · 멤버 · 클러스터 바인딩 관리 — 멀티테넌시 1단계 (Settings ▸ 테넌트 탭).

- GET    /tenants                         → 전체 목록(멤버·바인딩 포함) — admin
- POST   /tenants                         → 생성 — admin
- PUT    /tenants/{tenant_id}             → 이름/설명 수정 — admin
- DELETE /tenants/{tenant_id}             → 삭제(멤버·바인딩 CASCADE) — admin
- PUT    /tenants/{tenant_id}/members     → 멤버 집합 교체 — admin
- PUT    /tenants/{tenant_id}/bindings    → 클러스터 바인딩 집합 교체 — admin
- GET    /tenants/my-cluster-access       → 로그인 사용자의 클러스터별 access (바인딩 있는 클러스터만)
- GET    /tenants/run-slots               → 테넌트별 백그라운드 실행 슬롯(실행 중·대기) — admin (5단계)

판정 규칙은 ``models/tenant.py`` / ``services/cluster_access.py`` 참고.
"""
from __future__ import annotations

from datetime import datetime
from typing import Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth.deps import get_current_user, require_admin
from app.database import get_db
from app.models.cluster import Cluster
from app.models.tenant import ClusterBinding, ClusterRoleGrant, ClusterUserGrant, Tenant, TenantMember
from app.models.user import User
from app.services import audit_logger
from app.services.cluster_access import restricted_cluster_ids, cluster_access_level

router = APIRouter(prefix="/tenants", tags=["tenants"])


# ── Schemas ──────────────────────────────────────────────────────────────────

class TenantMemberOut(BaseModel):
    user_id: str
    username: Optional[str] = None
    display_name: Optional[str] = None
    role: Optional[str] = None


class ClusterBindingIn(BaseModel):
    cluster_id: UUID
    access: Literal["read", "operate"] = "operate"


class ClusterBindingOut(ClusterBindingIn):
    cluster_name: Optional[str] = None


class TenantOut(BaseModel):
    id: UUID
    name: str
    description: Optional[str] = None
    members: list[TenantMemberOut] = []
    bindings: list[ClusterBindingOut] = []
    # 멀티테넌시 4단계 — {purpose: {primary, fallback}}
    llm_routing: dict = {}
    # 멀티테넌시 5단계 — 백그라운드 실행 동시성 상한 (None = 제한 없음)
    max_concurrent_runs: Optional[int] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None


class TenantCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    description: Optional[str] = None
    max_concurrent_runs: Optional[int] = Field(default=None, ge=0, le=1000)


class TenantUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=100)
    description: Optional[str] = None
    # 0 또는 null = 제한 없음
    max_concurrent_runs: Optional[int] = Field(default=None, ge=0, le=1000)


class RunSlotEntry(BaseModel):
    kind: Optional[str] = None
    ref: Optional[str] = None
    label: Optional[str] = None
    cluster_id: Optional[str] = None
    cluster_name: Optional[str] = None
    since: Optional[datetime] = None


class TenantRunSlots(BaseModel):
    tenant_id: UUID
    tenant_name: str
    limit: Optional[int] = None
    # Redis 사용 불가면 False — 이때는 상한이 적용되지 않는다(fail-open)
    available: bool = True
    running: list[RunSlotEntry] = []
    waiting: list[RunSlotEntry] = []


class TenantMembersPut(BaseModel):
    user_ids: list[str] = []


class TenantBindingsPut(BaseModel):
    bindings: list[ClusterBindingIn] = []


class LlmRouteIn(BaseModel):
    primary: Optional[str] = None
    fallback: Optional[str] = None
    # 용도별 모델(LiteLLM 등 한 프로필에 여러 모델) — 비우면 프로필 기본 모델.
    primary_model: str = Field(default="", max_length=200)
    fallback_model: str = Field(default="", max_length=200)


class TenantLlmRoutingPut(BaseModel):
    # purpose → 라우팅. primary 가 비면 그 purpose 는 전역 라우팅을 따른다(오버라이드 제거).
    routing: dict[str, LlmRouteIn] = {}


class TenantLlmUsage(BaseModel):
    tenant_id: str
    tenant_name: Optional[str] = None
    count: int = 0
    errors: int = 0
    prompt_tokens: int = 0
    completion_tokens: int = 0


class TenantBrief(BaseModel):
    id: UUID
    name: str


class MyClusterAccessOut(BaseModel):
    # 바인딩이 있는(=제한된) 클러스터만 담는다. 값이 None 이면 접근 불가.
    # 여기 없는 클러스터는 제한 없음(전역 role 만 적용).
    clusters: dict[str, Optional[Literal["read", "operate"]]] = {}


# ── Helpers ──────────────────────────────────────────────────────────────────

def _get_tenant_or_404(db: Session, tenant_id: UUID) -> Tenant:
    t = db.query(Tenant).filter(Tenant.id == tenant_id).first()
    if t is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="테넌트를 찾을 수 없습니다.")
    return t


def _tenant_out(db: Session, t: Tenant) -> TenantOut:
    members = (
        db.query(User)
        .join(TenantMember, TenantMember.user_id == User.id)
        .filter(TenantMember.tenant_id == t.id)
        .order_by(User.display_name, User.username)
        .all()
    )
    bindings = (
        db.query(ClusterBinding, Cluster.name)
        .join(Cluster, Cluster.id == ClusterBinding.cluster_id)
        .filter(ClusterBinding.tenant_id == t.id)
        .order_by(Cluster.name)
        .all()
    )
    return TenantOut(
        id=t.id,
        name=t.name,
        description=t.description,
        members=[
            TenantMemberOut(user_id=u.id, username=u.username, display_name=u.display_name, role=u.role)
            for u in members
        ],
        bindings=[
            ClusterBindingOut(cluster_id=b.cluster_id, access=b.access, cluster_name=name)
            for b, name in bindings
        ],
        llm_routing=t.llm_routing or {},
        max_concurrent_runs=t.max_concurrent_runs,
        created_at=t.created_at,
        updated_at=t.updated_at,
    )


def _tenant_data_counts(db: Session, tenant_id: UUID) -> dict[str, int]:
    from sqlalchemy import text

    from app.services.tenant_scope import TENANT_SCOPED_TABLES

    out: dict[str, int] = {}
    for table in TENANT_SCOPED_TABLES:
        n = db.execute(text(f"SELECT COUNT(*) FROM {table} WHERE tenant_id = :tid"), {"tid": tenant_id}).scalar()
        if n:
            out[table] = int(n)
    return out


def _ensure_unique_name(db: Session, name: str, exclude_id: UUID | None = None) -> None:
    q = db.query(Tenant).filter(Tenant.name == name)
    if exclude_id is not None:
        q = q.filter(Tenant.id != exclude_id)
    if q.first() is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"같은 이름의 테넌트가 있습니다: {name}")


# ── Endpoints ────────────────────────────────────────────────────────────────

@router.get("/my-cluster-access", response_model=MyClusterAccessOut)
def my_cluster_access(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """화면이 실행 버튼을 미리 비활성화할 수 있도록 제한된 클러스터별 access 를 알려준다."""
    restricted = restricted_cluster_ids(db) | {
        cid for (cid,) in db.query(ClusterUserGrant.cluster_id).filter(ClusterUserGrant.user_id == str(user.id)).all()
    } | {
        cid for (cid,) in db.query(ClusterRoleGrant.cluster_id).filter(ClusterRoleGrant.role == user.role).all()
    }
    return MyClusterAccessOut(
        clusters={str(cid): cluster_access_level(db, user, cid) for cid in restricted},
    )


@router.get("/mine", response_model=list[TenantBrief])
def my_tenants(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """업무·지식 데이터 작성 폼의 "공유 범위" 선택지 — admin 은 전체, 그 외는 내가 속한 테넌트."""
    q = db.query(Tenant)
    if user.role != "admin":
        q = q.join(TenantMember, TenantMember.tenant_id == Tenant.id).filter(TenantMember.user_id == user.id)
    return [TenantBrief(id=t.id, name=t.name) for t in q.order_by(Tenant.name).all()]


@router.get("/llm-usage", response_model=list[TenantLlmUsage])
def tenant_llm_usage(db: Session = Depends(get_db), _: User = Depends(require_admin)):
    """테넌트별 최근 24h LLM 사용량(호출·오류·토큰) — 비용 귀속용. Redis 미가용이면 빈 목록."""
    from app.services.llm import llm_service

    stats = llm_service.tenant_usage_stats()
    names = {str(t.id): t.name for t in db.query(Tenant).all()}
    return [
        TenantLlmUsage(tenant_id=tid, tenant_name=names.get(tid), **agg)
        for tid, agg in sorted(stats.items(), key=lambda kv: -kv[1].get("count", 0))
    ]


@router.get("/run-slots", response_model=list[TenantRunSlots])
def tenant_run_slots(db: Session = Depends(get_db), _: User = Depends(require_admin)):
    """상한을 지정한 테넌트별 백그라운드 실행 슬롯 — 실행 중·대기 중 목록 (멀티테넌시 5단계)."""
    from datetime import timezone

    from app.services.tenant_concurrency import tenant_run_slots as slots

    names = {str(cid): n for cid, n in db.query(Cluster.id, Cluster.name).all()}

    def _entries(rows: list[dict]) -> list[RunSlotEntry]:
        out = []
        for m in rows:
            since = m.get("since")
            out.append(RunSlotEntry(
                kind=m.get("kind"), ref=m.get("ref"), label=m.get("label"),
                cluster_id=m.get("cluster_id"), cluster_name=names.get(str(m.get("cluster_id"))),
                since=datetime.fromtimestamp(float(since), tz=timezone.utc) if since else None,
            ))
        return out

    result = []
    tenants = (db.query(Tenant).filter(Tenant.max_concurrent_runs.isnot(None), Tenant.max_concurrent_runs > 0)
               .order_by(Tenant.name).all())
    for t in tenants:
        snap = slots.snapshot(t.id)
        result.append(TenantRunSlots(
            tenant_id=t.id, tenant_name=t.name, limit=t.max_concurrent_runs, available=snap is not None,
            running=_entries((snap or {}).get("running", [])),
            waiting=_entries((snap or {}).get("waiting", [])),
        ))
    return result


@router.get("", response_model=list[TenantOut])
def list_tenants(db: Session = Depends(get_db), _: User = Depends(require_admin)):
    return [_tenant_out(db, t) for t in db.query(Tenant).order_by(Tenant.name).all()]


@router.post("", response_model=TenantOut, status_code=status.HTTP_201_CREATED)
def create_tenant(body: TenantCreate, request: Request, db: Session = Depends(get_db),
                  actor: User = Depends(require_admin)):
    name = body.name.strip()
    _ensure_unique_name(db, name)
    t = Tenant(name=name, description=body.description, max_concurrent_runs=body.max_concurrent_runs or None)
    db.add(t)
    db.commit()
    db.refresh(t)
    audit_logger.record(db, action="tenant.create", actor=actor, target_type="tenant", target_id=t.id,
                        details={"name": t.name}, request=request)
    return _tenant_out(db, t)


@router.put("/{tenant_id}", response_model=TenantOut)
def update_tenant(tenant_id: UUID, body: TenantUpdate, request: Request, db: Session = Depends(get_db),
                  actor: User = Depends(require_admin)):
    t = _get_tenant_or_404(db, tenant_id)
    before = {"name": t.name, "description": t.description, "max_concurrent_runs": t.max_concurrent_runs}
    if body.name is not None:
        name = body.name.strip()
        _ensure_unique_name(db, name, exclude_id=t.id)
        t.name = name
    if "description" in body.model_fields_set:
        t.description = body.description
    if "max_concurrent_runs" in body.model_fields_set:
        t.max_concurrent_runs = body.max_concurrent_runs or None
    db.commit()
    db.refresh(t)
    audit_logger.record(db, action="tenant.update", actor=actor, target_type="tenant", target_id=t.id,
                        details={"before": before, "after": {"name": t.name, "description": t.description,
                                                             "max_concurrent_runs": t.max_concurrent_runs}},
                        request=request)
    return _tenant_out(db, t)


@router.delete("/{tenant_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_tenant(tenant_id: UUID, request: Request, db: Session = Depends(get_db),
                  actor: User = Depends(require_admin)):
    t = _get_tenant_or_404(db, tenant_id)
    name = t.name
    # 이 테넌트로 제한된 업무·지식 데이터가 남아 있으면 막는다 — 지우면 그 데이터의 범위가 사라져
    # (FK RESTRICT) 삭제가 실패하거나, 풀어 버리면 전체 공개로 바뀌기 때문이다. 먼저 옮기게 한다.
    in_use = _tenant_data_counts(db, t.id)
    if in_use:
        summary = ", ".join(f"{k} {v:,}건" for k, v in in_use.items())
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"이 테넌트로 제한된 데이터가 남아 있어 삭제할 수 없습니다 ({summary}). "
                   "공유 범위를 다른 테넌트나 '전체 공유'로 바꾼 뒤 삭제하세요.",
        )
    # FK 는 ondelete=CASCADE 지만 ORM 세션 일관성을 위해 자식 행을 명시적으로 지운다.
    db.query(TenantMember).filter(TenantMember.tenant_id == t.id).delete(synchronize_session=False)
    db.query(ClusterBinding).filter(ClusterBinding.tenant_id == t.id).delete(synchronize_session=False)
    db.delete(t)
    db.commit()
    audit_logger.record(db, action="tenant.delete", actor=actor, target_type="tenant", target_id=tenant_id,
                        details={"name": name}, request=request, tenant_name=name)


@router.put("/{tenant_id}/members", response_model=TenantOut)
def put_members(tenant_id: UUID, body: TenantMembersPut, request: Request, db: Session = Depends(get_db),
                actor: User = Depends(require_admin)):
    t = _get_tenant_or_404(db, tenant_id)
    wanted = {u for u in body.user_ids if u}
    if wanted:
        found = {u.id for u in db.query(User.id).filter(User.id.in_(wanted)).all()}
        missing = wanted - found
        if missing:
            raise HTTPException(status_code=422, detail=f"존재하지 않는 사용자: {', '.join(sorted(missing))}")
    current = {m.user_id for m in db.query(TenantMember).filter(TenantMember.tenant_id == t.id).all()}
    removed = current - wanted
    added = wanted - current
    if removed:
        db.query(TenantMember).filter(
            TenantMember.tenant_id == t.id, TenantMember.user_id.in_(removed),
        ).delete(synchronize_session=False)
    for uid in added:
        db.add(TenantMember(tenant_id=t.id, user_id=uid))
    db.commit()
    audit_logger.record(db, action="tenant.members.update", actor=actor, target_type="tenant", target_id=t.id,
                        details={"name": t.name, "added": sorted(added), "removed": sorted(removed)},
                        request=request)
    return _tenant_out(db, t)


@router.put("/{tenant_id}/bindings", response_model=TenantOut)
def put_bindings(tenant_id: UUID, body: TenantBindingsPut, request: Request, db: Session = Depends(get_db),
                 actor: User = Depends(require_admin)):
    t = _get_tenant_or_404(db, tenant_id)
    wanted: dict[UUID, str] = {}
    for b in body.bindings:
        wanted[b.cluster_id] = b.access  # 같은 클러스터가 중복되면 마지막 값
    if wanted:
        found = {c.id for c in db.query(Cluster.id).filter(Cluster.id.in_(list(wanted))).all()}
        missing = set(wanted) - found
        if missing:
            raise HTTPException(status_code=422,
                                detail=f"존재하지 않는 클러스터: {', '.join(sorted(map(str, missing)))}")
    rows = {b.cluster_id: b for b in db.query(ClusterBinding).filter(ClusterBinding.tenant_id == t.id).all()}
    changes: list[dict] = []
    for cid, row in rows.items():
        if cid not in wanted:
            db.delete(row)
            changes.append({"cluster_id": str(cid), "before": row.access, "after": None})
        elif row.access != wanted[cid]:
            changes.append({"cluster_id": str(cid), "before": row.access, "after": wanted[cid]})
            row.access = wanted[cid]
    for cid, access in wanted.items():
        if cid not in rows:
            db.add(ClusterBinding(tenant_id=t.id, cluster_id=cid, access=access))
            changes.append({"cluster_id": str(cid), "before": None, "after": access})
    db.commit()
    audit_logger.record(db, action="tenant.bindings.update", actor=actor, target_type="tenant", target_id=t.id,
                        details={"name": t.name, "changes": changes}, request=request)
    return _tenant_out(db, t)


@router.put("/{tenant_id}/llm-routing", response_model=TenantOut)
def put_llm_routing(tenant_id: UUID, body: TenantLlmRoutingPut, request: Request,
                    db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    """테넌트 LLM 라우팅 오버라이드 저장 — 지정한 purpose 만 전역 llm_settings.routing 을 덮는다.

    이 테넌트 멤버가 Agent 채팅 등 사용자 요청으로 LLM 을 부를 때 적용된다(services/llm/service.py
    ``effective_route``). 테넌트 전용 키(``credential:<name>``)를 쓰는 프로필로 보내면 비용이 분리된다.
    """
    from app.services.llm import llm_service
    from app.services.llm.service import PURPOSES, TENANT_ROUTING_EXCLUDED

    t = _get_tenant_or_404(db, tenant_id)
    profiles = {p["name"] for p in llm_service.resolve_settings(db)["profiles"]}
    cleaned: dict[str, dict] = {}
    for purpose, route in body.routing.items():
        if not route.primary:
            continue  # 비우면 전역 라우팅
        if purpose not in PURPOSES or purpose in TENANT_ROUTING_EXCLUDED:
            raise HTTPException(status_code=422, detail=f"테넌트별로 바꿀 수 없는 용도입니다: {purpose}")
        for name in (route.primary, route.fallback):
            if name and name not in profiles:
                raise HTTPException(status_code=422, detail=f"존재하지 않는 LLM 프로필: {name}")
        pm, fm = route.primary_model.strip(), route.fallback_model.strip()
        same = route.fallback == route.primary and fm == pm
        cleaned[purpose] = {
            "primary": route.primary,
            "fallback": route.fallback if route.fallback and not same else None,
            "primary_model": pm,
            "fallback_model": fm if route.fallback and not same else "",
        }
    before = t.llm_routing or {}
    t.llm_routing = cleaned or None
    db.commit()
    db.refresh(t)
    audit_logger.record(db, action="tenant.llm_routing.update", actor=actor, target_type="tenant",
                        target_id=t.id, details={"name": t.name, "before": before, "after": cleaned},
                        request=request)
    return _tenant_out(db, t)
