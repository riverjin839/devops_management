"""K8S 인스펙터 라우터 — 점검 항목·그룹·실행기 설정 편집과 클러스터별 실행(SSE)·결과·단계 전환.

- 항목·그룹 편집은 operator 이상. Python 사용자 코드(``spec.source``)를 넣거나 고치는 것은 admin 만.
- 실행기 설정은 admin. 실행·시험 실행은 operator(조회 전용 명령만 나간다 — 저장·실행 전에 같은 검사).
- 경로의 ``cluster_id`` 는 마운트 의존성(``enforce_cluster_access``)이 read/operate 를 판정한다.
- SSH 접속 정보는 실행 요청에만 — 실행 기록·감사·로그에 남기지 않는다. 정기 실행용만 암호화해 저장하고 응답에는
  저장 여부만 준다.
"""
from __future__ import annotations

import re
from contextlib import contextmanager
from typing import Any, Iterator, Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth.deps import get_cluster_scope, get_current_user, require_admin, require_operator
from app.database import get_db
from app.models.cluster import Cluster
from app.models.inspector import InspectorGroup, InspectorItem, InspectorResult, InspectorRun, InspectorSchedule
from app.models.user import User
from app.routers.node_inspector import SshAuth, _creds
from app.services import audit_logger, command_trace, run_control
from app.services import gitlab_service as GL
from app.services.cluster_access import ClusterScope, require_cluster_access
from app.services.cluster_status_service import recompute
from app.services.inspector import catalog as CAT
from app.services.inspector import checks as CHK
from app.services.inspector import evaluate as EV
from app.services.inspector import executors as EX
from app.services.inspector import git_compare, git_export, git_import, git_versions, health
from app.services.inspector import overrides as OV
from app.services.inspector import schedule as SCH
from app.services.inspector import service as svc
from app.services.inspector import settings as ST
from app.services.inspector.git_files import FIELD_LABEL
from app.services.inspector.item_input import ItemBody, changes_code, clean_spec, fields_of, validate_item
from app.services.secret_box import encrypt
from app.services.sse import Emit, stream_async_job

router = APIRouter(prefix="/inspector", tags=["K8S Inspector"])


def _cluster(db: Session, cluster_id: UUID) -> Cluster:
    c = db.query(Cluster).filter(Cluster.id == cluster_id).first()
    if c is None:
        raise HTTPException(status_code=404, detail="클러스터를 찾을 수 없습니다.")
    return c


def _run(db: Session, cluster_id: UUID, run_id: UUID) -> InspectorRun:
    r = db.query(InspectorRun).filter(InspectorRun.id == run_id, InspectorRun.cluster_id == cluster_id).first()
    if r is None:
        raise HTTPException(status_code=404, detail="실행 기록을 찾을 수 없습니다.")
    return r


def _http(e: svc.InspectorError) -> HTTPException:
    return HTTPException(status_code=e.status, detail=e.message)


# ── 메타·항목 ────────────────────────────────────────────────────────────────

@router.get("/meta")
def meta(_: User = Depends(get_current_user)) -> dict[str, Any]:
    from app.services.lifecycle.probes import PROBES

    def opts(d: dict[str, str]) -> list[dict[str, str]]:
        return [{"value": k, "label": v} for k, v in d.items()]

    return {"areas": opts(CAT.AREAS), "executors": opts(CAT.EXECUTOR_LABEL), "parses": opts(EV.PARSES),
            "ops": opts(EV.OPS), "arg_parses": sorted(EV.ARG_PARSES), "no_expected_ops": sorted(EV.NO_EXPECTED_OPS),
            "builtins": sorted(PROBES), "builtin_fields": CHK.field_specs(), "py_imports": sorted(EX.PY_IMPORTS),
            "ansible_modules": sorted(EX.ANSIBLE_MODULES)}


@router.get("/items")
def list_items(db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    items = CAT.load_items(db)
    return {"items": [CAT.item_out(it) for it in items],
            "groups": [CAT.group_out(g, items) for g in CAT.load_groups(db)]}


def _python_source_guard(user: User, body: ItemBody, prev: Any) -> None:
    if changes_code(body.executor, body.spec, prev) and user.role != "admin":
        raise HTTPException(status_code=403, detail="Python 코드 항목은 관리자만 고칠 수 있습니다.")


def _group_keys(db: Session) -> set[str]:
    return {g.key for g in CAT.load_groups(db)}


class ValidateRequest(BaseModel):
    items: list[ItemBody] = Field(max_length=500)


@router.post("/items/validate")
def validate_items(body: ValidateRequest, db: Session = Depends(get_db),
                   _: User = Depends(get_current_user)) -> dict[str, Any]:
    """파일 가져오기·편집기 미리 검사 — 저장하지 않는다. 행마다 오류 목록."""
    have, groups = {k for (k,) in db.query(InspectorItem.key).all()}, _group_keys(db)
    return {"items": [{"index": i, "key": b.key, "exists": bool(b.key and b.key in have),
                       "errors": validate_item(b, groups)} for i, b in enumerate(body.items)]}


def _slug(title: str, have: set[str]) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:40] or "item"
    key, n = f"custom.{base}", 2
    while key in have:
        key, n = f"custom.{base}-{n}", n + 1
    return key


def _apply(it: InspectorItem, body: ItemBody, user: User) -> None:
    for k, v in fields_of(body).items():
        setattr(it, k, v)
    it.updated_by = user.username


@router.post("/items")
def create_item(body: ItemBody, request: Request, db: Session = Depends(get_db),
                user: User = Depends(require_operator)) -> dict[str, Any]:
    _python_source_guard(user, body, None)
    errs = validate_item(body, _group_keys(db))
    if errs:
        raise HTTPException(status_code=422, detail="; ".join(errs)[:500])
    have = {k for (k,) in db.query(InspectorItem.key).all()}
    if body.key and body.key in have:
        raise HTTPException(status_code=409, detail=f"이미 있는 항목 key: {body.key}")
    top = max((it.sort_order for it in CAT.load_items(db)), default=0)
    it = InspectorItem(key=body.key or _slug(body.title, have), origin="custom", sort_order=top + 10)
    _apply(it, body, user)
    db.add(it)
    db.commit()
    audit_logger.record(db, action="inspector.item.create", actor=user, target_type="inspector_item",
                        target_id=it.key, details={"executor": it.executor}, request=request)
    return {"item": CAT.item_out(it)}


@router.put("/items/{key}")
def update_item(key: str, body: ItemBody, request: Request, db: Session = Depends(get_db),
                user: User = Depends(require_operator)) -> dict[str, Any]:
    it = db.query(InspectorItem).filter(InspectorItem.key == key).first()
    if it is None:
        raise HTTPException(status_code=404, detail="점검 항목을 찾을 수 없습니다.")
    _python_source_guard(user, body, it)
    errs = validate_item(body, _group_keys(db))
    if errs:
        raise HTTPException(status_code=422, detail="; ".join(errs)[:500])
    _apply(it, body, user)
    db.commit()
    audit_logger.record(db, action="inspector.item.update", actor=user, target_type="inspector_item",
                        target_id=key, details={"executor": it.executor}, request=request)
    return {"item": CAT.item_out(it)}


class ImportRequest(BaseModel):
    items: list[ItemBody] = Field(min_length=1, max_length=500)
    overwrite: bool = False


@router.post("/items/import")
def import_items(body: ImportRequest, request: Request, db: Session = Depends(get_db),
                 user: User = Depends(require_operator)) -> dict[str, Any]:
    """파일 가져오기 — 전부 검사를 통과해야 저장한다(일부만 저장하지 않음). 있는 key 는 overwrite 일 때만 덮는다."""
    by_key = {it.key: it for it in db.query(InspectorItem).all()}
    errors, groups = [], _group_keys(db)
    for i, b in enumerate(body.items):
        prev = by_key.get(b.key or "")
        _python_source_guard(user, b, prev)
        errs = validate_item(b, groups)
        if prev is not None and not body.overwrite:
            errs.append(f"이미 있는 key {b.key}")
        if errs:
            errors.append(f"{i + 1}행 {b.title}: {'; '.join(errs)}")
    if errors:
        raise HTTPException(status_code=422, detail=" / ".join(errors)[:800])
    top = max((it.sort_order for it in by_key.values()), default=0)
    have = set(by_key)
    created, updated = 0, 0
    for b in body.items:
        it = by_key.get(b.key or "")
        if it is None:
            top += 10
            it = InspectorItem(key=b.key or _slug(b.title, have), origin="custom", sort_order=top)
            have.add(it.key)
            db.add(it)
            created += 1
        else:
            updated += 1
        _apply(it, b, user)
    db.commit()
    audit_logger.record(db, action="inspector.item.import", actor=user, target_type="inspector_item",
                        target_id="*", details={"created": created, "updated": updated}, request=request)
    return {"created": created, "updated": updated}


@router.delete("/items/{key}")
def delete_item(key: str, request: Request, db: Session = Depends(get_db),
                user: User = Depends(require_operator)) -> dict[str, Any]:
    it = db.query(InspectorItem).filter(InspectorItem.key == key).first()
    if it is None:
        raise HTTPException(status_code=404, detail="점검 항목을 찾을 수 없습니다.")
    if (it.spec or {}).get("source") and user.role != "admin":
        raise HTTPException(status_code=403, detail="Python 코드 항목은 관리자만 지울 수 있습니다.")
    db.query(InspectorResult).filter(InspectorResult.item_key == key).delete()
    OV.drop(db, "item", key)
    db.delete(it)
    db.commit()
    audit_logger.record(db, action="inspector.item.delete", actor=user, target_type="inspector_item",
                        target_id=key, details={}, request=request)
    return {"ok": True}


# ── 그룹 ─────────────────────────────────────────────────────────────────────

class GroupBody(BaseModel):
    name: str = Field(min_length=1, max_length=64)
    hint: str = Field(default="", max_length=300)
    item_keys: Optional[list[str]] = Field(default=None, max_length=1000)
    # 화면에서 보던 클러스터 — 이 클러스터만 다른 그룹·항목은 그 값만 고친다.
    cluster_id: Optional[UUID] = None


def _own(db: Session, user: User, cluster_id: Optional[UUID]) -> OV.Own:
    if cluster_id is None:
        return {}
    require_cluster_access(db, user, cluster_id, "operate")
    return OV.load(db, cluster_id)


def _set_members(db: Session, group_key: str, item_keys: list[str], own: OV.Own) -> None:
    """``own`` 은 화면에서 보던 클러스터의 덮어쓰기 — 그 클러스터만 그룹이 다른 항목은 공용 값을 건드리지 않는다."""
    want = set(item_keys)
    for it in db.query(InspectorItem).all():
        mine = own.get(("item", it.key))
        if mine and mine.removed:
            continue
        local = mine is not None and "groups" in mine.patch
        groups = list((mine.patch["groups"] if local else it.groups) or [])
        if (it.key in want) == (group_key in groups):
            continue
        groups = groups + [group_key] if it.key in want else [g for g in groups if g != group_key]
        if local:
            mine.patch = {**mine.patch, "groups": groups}
        else:
            it.groups = groups


@router.post("/groups")
def create_group(body: GroupBody, request: Request, db: Session = Depends(get_db),
                 user: User = Depends(require_operator)) -> dict[str, Any]:
    have = {k for (k,) in db.query(InspectorGroup.key).all()}
    base = re.sub(r"[^a-z0-9]+", "-", body.name.lower()).strip("-")[:40] or "group"
    key, n = base, 2
    while key in have:
        key, n = f"{base}-{n}", n + 1
    top = max((g.sort_order for g in CAT.load_groups(db)), default=0)
    g = InspectorGroup(key=key, name=body.name.strip(), hint=body.hint, builtin=False, sort_order=top + 10,
                       created_by=user.username)
    db.add(g)
    if body.item_keys is not None:
        _set_members(db, key, body.item_keys, _own(db, user, body.cluster_id))
    db.commit()
    audit_logger.record(db, action="inspector.group.create", actor=user, target_type="inspector_group",
                        target_id=key, details={"items": len(body.item_keys or [])}, request=request)
    return {"group": CAT.group_out(g, CAT.load_items(db))}


@router.put("/groups/{key}")
def update_group(key: str, body: GroupBody, request: Request, db: Session = Depends(get_db),
                 user: User = Depends(require_operator)) -> dict[str, Any]:
    g = db.get(InspectorGroup, key)
    if g is None:
        raise HTTPException(status_code=404, detail="그룹을 찾을 수 없습니다.")
    own = _own(db, user, body.cluster_id)
    mine = own.get(("group", key))
    if mine:
        OV.set_group(db, body.cluster_id, g, {"sort_order": g.sort_order, **mine.patch, "name": body.name.strip(), "hint": body.hint},
                     own, user.username)
    else:
        g.name = body.name.strip()
        g.hint = body.hint
    if body.item_keys is not None:
        _set_members(db, key, body.item_keys, own)
    db.commit()
    audit_logger.record(db, action="inspector.group.update", actor=user, target_type="inspector_group",
                        target_id=key, details={"items": None if body.item_keys is None else len(body.item_keys)},
                        request=request)
    return {"group": CAT.group_out(g, CAT.load_items(db))}


@router.delete("/groups/{key}")
def delete_group(key: str, request: Request, db: Session = Depends(get_db),
                 user: User = Depends(require_operator)) -> dict[str, Any]:
    g = db.get(InspectorGroup, key)
    if g is None:
        raise HTTPException(status_code=404, detail="그룹을 찾을 수 없습니다.")
    if g.stage:
        raise HTTPException(status_code=409, detail="DAY 단계 그룹은 지울 수 없습니다 — 단계 전환 관문입니다.")
    _set_members(db, key, [], {})
    OV.drop(db, "group", key)
    db.query(InspectorSchedule).filter(InspectorSchedule.group_key == key).delete()
    db.delete(g)
    db.commit()
    audit_logger.record(db, action="inspector.group.delete", actor=user, target_type="inspector_group",
                        target_id=key, details={}, request=request)
    return {"ok": True}


# ── 실행기 설정 ──────────────────────────────────────────────────────────────

@router.get("/executors")
def get_executors(db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    items = CAT.load_items(db)
    cfg = ST.get_settings(db)
    return {"executors": [{"key": ex, "label": CAT.EXECUTOR_LABEL[ex], "settings": cfg[ex],
                           "items": sum(1 for it in items if it.executor == ex)} for ex in ST.EXECUTORS]}


class ExecutorsUpdate(BaseModel):
    bash: Optional[dict[str, Any]] = None
    ansible: Optional[dict[str, Any]] = None
    python: Optional[dict[str, Any]] = None
    k8s_api: Optional[dict[str, Any]] = None


@router.put("/executors")
def put_executors(body: ExecutorsUpdate, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(require_admin)) -> dict[str, Any]:
    patch = body.model_dump(exclude_none=True)
    ST.set_settings(db, patch)
    audit_logger.record(db, action="inspector.executors.update", actor=user, target_type="app_setting",
                        target_id=ST.SETTINGS_KEY, details={"executors": sorted(patch)}, request=request)
    return get_executors(db, user)


# ── 클러스터 실행 ─────────────────────────────────────────────────────────────

@router.get("/clusters/{cluster_id}")
def cluster_detail(cluster_id: UUID, db: Session = Depends(get_db),
                   _: User = Depends(get_current_user)) -> dict[str, Any]:
    cluster = _cluster(db, cluster_id)
    run_control.close_stale(db, InspectorRun, cluster_id)
    db.commit()
    return svc.cluster_detail(db, cluster)


# ── 클러스터별 값 ─────────────────────────────────────────────────────────────

def _own_out(own: OV.Own, kind: str, key: str) -> Optional[dict[str, Any]]:
    o = own.get((kind, key))
    return {"fields": [FIELD_LABEL.get(f, f) for f in o.patch], "removed": o.removed} if o else None


@router.get("/clusters/{cluster_id}/items")
def list_cluster_items(cluster_id: UUID, db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    """이 클러스터에서 실제로 쓰는 값. 다른 클러스터 전용이거나 이 클러스터에서 뺀 항목도 목록에는 남긴다."""
    _cluster(db, cluster_id)
    own = OV.load(db, cluster_id)
    mine = {it.key: it for it in OV.cluster_items(db, cluster_id)}
    items = []
    for it in CAT.load_items(db):
        o = _own_out(own, "item", it.key)
        row = CAT.item_out(mine.get(it.key, it)) | {"own": o}
        if o and o["removed"]:
            row |= {"enabled": False, "groups": []}
        elif o:
            row["spec"] = CAT.effective_spec(row["spec"], cluster_id)
        items.append(row)
    return {"items": items,
            "groups": [CAT.group_out(g, list(mine.values())) | {"own": _own_out(own, "group", g.key)} for g in OV.cluster_groups(db, cluster_id)],
            "removed_groups": [{"key": g.key, "name": g.name} for g in CAT.load_groups(db) if (o := own.get(("group", g.key))) and o.removed]}


@router.put("/clusters/{cluster_id}/items/{key}")
def update_cluster_item(cluster_id: UUID, key: str, body: ItemBody, request: Request, db: Session = Depends(get_db),
                        user: User = Depends(require_operator)) -> dict[str, Any]:
    """이 클러스터의 값만 고친다. 공용 값과 같아진 칸은 다시 공용 값을 따라간다."""
    _cluster(db, cluster_id)
    prev = next((it for it in OV.cluster_items(db, cluster_id) if it.key == key), None)
    if prev is None:
        raise HTTPException(status_code=404, detail="이 클러스터에서 쓰는 점검 항목이 아닙니다.")
    _python_source_guard(user, body, prev)
    errs = validate_item(body, {g.key for g in OV.cluster_groups(db, cluster_id)})
    if errs:
        raise HTTPException(status_code=422, detail="; ".join(errs)[:500])
    it = db.query(InspectorItem).filter(InspectorItem.key == key).one()
    data = fields_of(body)
    OV.set_item(db, cluster_id, it, {**data, "spec": CAT.effective_spec(data["spec"], cluster_id)}, OV.load(db, cluster_id), user.username)
    db.commit()
    recompute(db, cluster_id)
    own = OV.load(db, cluster_id)
    audit_logger.record(db, action="inspector.override.update", actor=user, target_type="cluster", target_id=str(cluster_id),
                        details={"item": key, "fields": sorted(own[("item", key)].patch) if ("item", key) in own else []}, request=request)
    saved = next(x for x in OV.cluster_items(db, cluster_id) if x.key == key)
    return {"item": CAT.item_out(saved) | {"spec": CAT.effective_spec(saved.spec, cluster_id), "own": _own_out(own, "item", key)}}


@router.delete("/clusters/{cluster_id}/overrides/{kind}/{key}")
def delete_override(cluster_id: UUID, kind: Literal["item", "group"], key: str, request: Request, db: Session = Depends(get_db),
                    user: User = Depends(require_operator)) -> dict[str, Any]:
    """공용 값으로 되돌린다 — 이 클러스터에서 뺀 항목·그룹도 다시 쓴다."""
    row = OV.load(db, cluster_id).get((kind, key))
    if row is None:
        raise HTTPException(status_code=404, detail="이 클러스터만 다른 값이 없습니다.")
    shared = db.query(InspectorItem).filter(InspectorItem.key == key).first() if kind == "item" else None
    if shared is not None and user.role != "admin" and (row.removed or "spec" in row.patch) and (
            (shared.spec or {}).get("source") or (row.patch.get("spec") or {}).get("source")):
        raise HTTPException(status_code=403, detail="Python 코드 항목은 관리자만 고칠 수 있습니다.")
    details = {kind: key, "fields": sorted(row.patch), "removed": row.removed}
    db.delete(row)
    db.commit()
    recompute(db, cluster_id)
    audit_logger.record(db, action="inspector.override.delete", actor=user, target_type="cluster", target_id=str(cluster_id),
                        details=details, request=request)
    return {"ok": True}


class RunRequest(BaseModel):
    group_keys: list[str] = Field(default_factory=list, max_length=20)
    item_keys: Optional[list[str]] = Field(default=None, max_length=1000)
    ssh: Optional[SshAuth] = None


@router.post("/clusters/{cluster_id}/runs")
async def start_run(cluster_id: UUID, body: RunRequest, request: Request, db: Session = Depends(get_db),
                    user: User = Depends(require_operator)):
    """그룹(또는 고른 항목) 실행 — SSE(log·step·item·result). 조회 전용 명령만 나가므로 확인 없이 실행."""
    cluster = _cluster(db, cluster_id)
    try:
        pool = svc.resolve(db, cluster, body.group_keys, body.item_keys)
    except svc.InspectorError as e:
        raise _http(e) from None
    creds = _creds(body.ssh)
    try:
        run = svc.create_run(db, cluster, body.group_keys, pool, user.username,
                             {"ssh": bool(creds), "ssh_user": creds.username if creds else None})
    except svc.InspectorError as e:
        raise _http(e) from None
    audit_logger.record(db, action="inspector.run", actor=user, target_type="cluster", target_id=str(cluster_id),
                        details={"run_id": str(run.id), "seq": run.seq, "groups": body.group_keys,
                                 "items": len(pool)}, request=request)
    run_id = run.id
    is_admin = command_trace.is_admin_user(user)

    async def job(sdb: Session, emit: Emit) -> dict[str, Any]:
        r = await svc.run_inspector(sdb, run_id, creds, emit)
        return {"run": svc.run_out(r, is_admin=is_admin), **svc.cluster_detail(sdb, sdb.get(Cluster, cluster_id))}

    return stream_async_job(job, name="inspector-run")


class TestRequest(BaseModel):
    item: ItemBody
    ssh: Optional[SshAuth] = None


@router.post("/clusters/{cluster_id}/test")
async def test_item(cluster_id: UUID, body: TestRequest, db: Session = Depends(get_db),
                    user: User = Depends(require_operator)) -> dict[str, Any]:
    """편집 중인 항목 시험 실행 — 결과·원래 출력 일부만 돌려주고 저장하지 않는다."""
    import asyncio

    cluster = _cluster(db, cluster_id)
    _python_source_guard(user, body.item, None)
    draft = body.item.model_dump()
    draft["spec"] = clean_spec(body.item.executor, body.item.spec) if body.item.executor in CAT.EXECUTOR_LABEL else {}
    creds = _creds(body.ssh)
    try:
        return {"result": await asyncio.to_thread(svc.test_item, db, cluster, draft, creds)}
    except svc.InspectorError as e:
        raise _http(e) from None


@router.get("/clusters/{cluster_id}/runs")
def list_runs(cluster_id: UUID, limit: int = Query(default=30, ge=1, le=200),
              group_key: Optional[str] = Query(default=None, max_length=64),
              jobs: bool = Query(default=False, description="정기 실행의 JOB 만(실행 탭에서 누른 것은 뺌)"),
              db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    _cluster(db, cluster_id)
    run_control.close_stale(db, InspectorRun, cluster_id)
    db.commit()
    q = db.query(InspectorRun).options(*SCH.LIGHT).filter(InspectorRun.cluster_id == cluster_id)
    if group_key:
        q = q.filter(InspectorRun.group_keys.contains([group_key]))
    if jobs:
        q = q.filter(InspectorRun.trigger.in_(SCH.JOB_TRIGGERS))
    rows = q.order_by(InspectorRun.started_at.desc()).limit(limit).all()
    return {"items": [svc.run_out(r, is_admin=False, detail=False) for r in rows]}


@router.get("/clusters/{cluster_id}/runs/{run_id}")
def get_run(cluster_id: UUID, run_id: UUID, db: Session = Depends(get_db),
            user: User = Depends(get_current_user)) -> dict[str, Any]:
    return {"run": svc.run_out(_run(db, cluster_id, run_id), is_admin=command_trace.is_admin_user(user))}


@router.post("/clusters/{cluster_id}/runs/{run_id}/cancel")
def cancel_run(cluster_id: UUID, run_id: UUID, request: Request, db: Session = Depends(get_db),
               user: User = Depends(require_operator)) -> dict[str, Any]:
    """중지 요청 — 실행하는 쪽이 1초 안에 읽고 접속·프로세스를 끊는다. 이미 끝난 실행이면 그 상태를 돌려준다."""
    run = _run(db, cluster_id, run_id)
    SCH.cancel(db, run)
    audit_logger.record(db, action="inspector.cancel", actor=user, target_type="cluster", target_id=str(cluster_id),
                        details={"run_id": str(run_id), "seq": run.seq}, request=request)
    return {"status": run.status}


# ── GitLab ────────────────────────────────────────────────────────────────────

@contextmanager
def _git_errors() -> Iterator[None]:
    try:
        yield
    except git_compare.StaleError as e:
        raise HTTPException(status_code=409, detail=str(e)) from None
    except git_compare.RejectedError as e:
        raise HTTPException(status_code=422, detail=str(e)) from None
    except GL.GitLabError as e:
        raise HTTPException(status_code=502, detail=str(e)) from None


@router.get("/clusters/{cluster_id}/git")
async def git_status(cluster_id: UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)) -> dict[str, Any]:
    """클러스터 브랜치와 지금 설정의 비교. GitLab 오류도 200 과 ``status``·``detail`` 로 돌려준다."""
    return await git_import.status(db, _cluster(db, cluster_id), user)


class GitPick(BaseModel):
    path: str = Field(max_length=200)
    rev: str = Field(max_length=64)


class GitRequestBody(BaseModel):
    title: str = Field(min_length=1, max_length=200, pattern=r"\S")
    note: str = Field(default="", max_length=2000)
    head: Optional[str] = Field(default=None, max_length=64)
    files: list[GitPick] = Field(min_length=1, max_length=1000)


@router.post("/clusters/{cluster_id}/git/requests")
async def create_git_request(cluster_id: UUID, body: GitRequestBody, request: Request, db: Session = Depends(get_db),
                             user: User = Depends(require_operator)) -> dict[str, Any]:
    """고른 변경으로 MR 을 만든다 — 클러스터 브랜치가 없으면 기본 브랜치에서 만든다."""
    with _git_errors():
        out = await git_export.create_request(
            db, _cluster(db, cluster_id), username=user.username, title=body.title, note=body.note, head=body.head,
            revs={f.path: f.rev for f in body.files})
    audit_logger.record(db, action="inspector.git.request", actor=user, target_type="cluster", target_id=str(cluster_id),
                        details=out, request=request)
    return out


class GitApplyBody(BaseModel):
    head: str = Field(max_length=64)
    files: list[GitPick] = Field(min_length=1, max_length=1000)


@router.post("/clusters/{cluster_id}/git/apply")
async def apply_git(cluster_id: UUID, body: GitApplyBody, request: Request, db: Session = Depends(get_db),
                    user: User = Depends(require_operator)) -> dict[str, Any]:
    """고른 변경을 GitLab 값으로 맞춘다 — 이 클러스터에만. 하나라도 검사에 걸리면 아무것도 바꾸지 않는다."""
    with _git_errors():
        out = await git_import.apply(db, _cluster(db, cluster_id), user, head=body.head, revs={f.path: f.rev for f in body.files})
    audit_logger.record(db, action="inspector.git.apply", actor=user, target_type="cluster", target_id=str(cluster_id),
                        details={**out, "paths": [f.path for f in body.files][:100]}, request=request)
    return out


@router.get("/clusters/{cluster_id}/git/versions")
async def git_versions_list(cluster_id: UUID, db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    with _git_errors():
        return await git_versions.versions(db, _cluster(db, cluster_id))


@router.get("/clusters/{cluster_id}/git/versions/{sha}")
async def git_version_changes(cluster_id: UUID, sha: str, against: Literal["prev", "head"] = "prev", db: Session = Depends(get_db),
                              _: User = Depends(get_current_user)) -> dict[str, Any]:
    with _git_errors():
        return await git_versions.version_changes(db, _cluster(db, cluster_id), sha, against)


class GitRollbackBody(BaseModel):
    title: str = Field(min_length=1, max_length=200, pattern=r"\S")
    note: str = Field(default="", max_length=2000)
    head: str = Field(max_length=64)


@router.post("/clusters/{cluster_id}/git/versions/{sha}/rollback")
async def rollback_git(cluster_id: UUID, sha: str, body: GitRollbackBody, request: Request, db: Session = Depends(get_db),
                       user: User = Depends(require_operator)) -> dict[str, Any]:
    """옛 버전 내용으로 돌아가는 MR. 병합한 뒤 가져오기에서 적용해야 PEP 가 바뀐다."""
    with _git_errors():
        out = await git_versions.rollback(db, _cluster(db, cluster_id), sha, username=user.username, title=body.title, note=body.note,
                                          head=body.head)
    audit_logger.record(db, action="inspector.git.rollback", actor=user, target_type="cluster", target_id=str(cluster_id),
                        details={**out, "version": sha[:8]}, request=request)
    return out


# ── 정기 실행 ─────────────────────────────────────────────────────────────────

@router.get("/summary")
def summary(db: Session = Depends(get_db), scope: ClusterScope = Depends(get_cluster_scope)) -> list[dict[str, Any]]:
    """볼 수 있는 클러스터별 점검 상태 — 클러스터 아이콘·「점검」 칸의 원천."""
    return [health.check_summary(db, cid) for (cid,) in db.query(Cluster.id) if scope.visible(cid)]


@router.get("/schedules")
def list_schedules(db: Session = Depends(get_db), scope: ClusterScope = Depends(get_cluster_scope)) -> dict[str, Any]:
    """볼 수 있는 모든 클러스터의 정기 실행 — 설정·다음 실행·최근 JOB."""
    clusters = [c for c in db.query(Cluster).order_by(Cluster.seq.asc(), Cluster.name.asc()) if scope.visible(c.id)]
    return {"timezone": SCH.timezone_name(), "items": SCH.list_out(db, clusters)}


class ScheduleBody(BaseModel):
    cron: str = Field(min_length=1, max_length=120)
    enabled: bool = True
    affects_status: bool = True
    # 비우면 저장된 접속 정보를 그대로 둔다.
    ssh: Optional[SshAuth] = None
    clear_ssh: bool = False


def _schedule(db: Session, cluster_id: UUID, group_key: str) -> InspectorSchedule:
    sch = db.query(InspectorSchedule).filter(InspectorSchedule.cluster_id == cluster_id,
                                             InspectorSchedule.group_key == group_key).first()
    if sch is None:
        raise HTTPException(status_code=404, detail="정기 실행을 찾을 수 없습니다.")
    return sch


@router.put("/clusters/{cluster_id}/schedules/{group_key}")
def put_schedule(cluster_id: UUID, group_key: str, body: ScheduleBody, request: Request, db: Session = Depends(get_db),
                 user: User = Depends(require_operator)) -> dict[str, Any]:
    cluster = _cluster(db, cluster_id)
    group = next((g for g in OV.cluster_groups(db, cluster_id) if g.key == group_key), None)
    if group is None:
        raise HTTPException(status_code=404, detail="그룹을 찾을 수 없습니다.")
    cron = " ".join(body.cron.split())
    try:
        SCH.validate_cron(cron)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from None
    creds = _creds(body.ssh)
    sch = SCH.save(db, cluster_id, group_key, cron=cron, enabled=body.enabled, affects_status=body.affects_status, by=user.username)
    if creds or body.clear_ssh:
        sch.encrypted_password = encrypt(creds.password) if creds else None
        sch.encrypted_private_key = encrypt(creds.private_key) if creds else None
        sch.ssh_username = creds.username if creds else None
        sch.ssh_port = creds.port if creds else 22
        sch.use_sudo = creds.use_sudo if creds else True
    db.commit()
    recompute(db, cluster_id)
    audit_logger.record(db, action="inspector.schedule.update", actor=user, target_type="cluster",
                        target_id=str(cluster_id), request=request,
                        details={"group": group_key, "cron": cron, "enabled": body.enabled,
                                 "ssh": "changed" if creds else "cleared" if body.clear_ssh else "kept"})
    return {"schedule": SCH.schedule_out(db, sch, cluster, group, OV.cluster_items(db, cluster_id))}


@router.delete("/clusters/{cluster_id}/schedules/{group_key}")
def delete_schedule(cluster_id: UUID, group_key: str, request: Request, db: Session = Depends(get_db),
                    user: User = Depends(require_operator)) -> dict[str, Any]:
    """정기 실행만 지운다 — 실행 이력은 남는다."""
    db.delete(_schedule(db, cluster_id, group_key))
    db.commit()
    recompute(db, cluster_id)
    audit_logger.record(db, action="inspector.schedule.delete", actor=user, target_type="cluster",
                        target_id=str(cluster_id), details={"group": group_key}, request=request)
    return {"ok": True}


@router.post("/clusters/{cluster_id}/schedules/{group_key}/run")
def run_schedule(cluster_id: UUID, group_key: str, request: Request, db: Session = Depends(get_db),
                 user: User = Depends(require_operator)) -> dict[str, Any]:
    """저장된 설정으로 지금 한 번 — 정기 실행과 같은 작업자·접속 정보를 쓴다."""
    try:
        run = SCH.enqueue(db, _schedule(db, cluster_id, group_key), trigger="job", requested_by=user.username)
    except svc.InspectorError as e:
        raise _http(e) from None
    audit_logger.record(db, action="inspector.schedule.run", actor=user, target_type="cluster",
                        target_id=str(cluster_id), details={"group": group_key, "seq": run.seq}, request=request)
    return {"run": svc.run_out(run, is_admin=False, detail=False)}


class AdvanceRequest(BaseModel):
    ack_warns: bool = False
    note: Optional[str] = Field(default=None, max_length=500)


@router.post("/clusters/{cluster_id}/advance")
def advance(cluster_id: UUID, body: AdvanceRequest, request: Request, db: Session = Depends(get_db),
            user: User = Depends(require_operator)) -> dict[str, Any]:
    """다음 DAY 로 전환 — 현재 DAY 그룹의 실패 심각도 항목이 모두 통과해야 한다(경고는 확인)."""
    cluster = _cluster(db, cluster_id)
    try:
        st = svc.advance(db, cluster, user.username, ack_warns=body.ack_warns, note=body.note)
    except svc.InspectorError as e:
        raise _http(e) from None
    audit_logger.record(db, action="inspector.advance", actor=user, target_type="cluster", target_id=str(cluster_id),
                        details={"to": st["stage"], "ack_warns": body.ack_warns}, request=request)
    return {"state": st}
