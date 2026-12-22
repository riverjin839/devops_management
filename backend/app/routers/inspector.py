"""K8S 인스펙터 라우터 — 점검 항목·그룹·실행기 설정 편집과 클러스터별 실행(SSE)·결과·단계 전환.

- 항목·그룹 편집은 operator 이상. Python 사용자 코드(``spec.source``)를 넣거나 고치는 것은 admin 만.
- 실행기 설정은 admin. 실행·시험 실행은 operator(조회 전용 명령만 나간다 — 저장·실행 전에 같은 검사).
- 경로의 ``cluster_id`` 는 마운트 의존성(``enforce_cluster_access``)이 read/operate 를 판정한다.
- SSH 접속 정보는 실행 요청에만 — 실행 기록·감사·로그에 남기지 않는다.
"""
from __future__ import annotations

import re
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth.deps import get_current_user, require_admin, require_operator
from app.database import get_db
from app.models.cluster import Cluster
from app.models.inspector import InspectorGroup, InspectorItem, InspectorResult, InspectorRun
from app.models.user import User
from app.routers.node_inspector import SshAuth, _creds
from app.services import audit_logger, command_trace, run_control
from app.services.inspector import catalog as CAT
from app.services.inspector import evaluate as EV
from app.services.inspector import executors as EX
from app.services.inspector import service as svc
from app.services.inspector import settings as ST
from app.services.sse import Emit, stream_async_job

router = APIRouter(prefix="/inspector", tags=["K8S Inspector"])

_KEY_RE = r"^[a-z0-9][a-z0-9._-]*$"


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
            "builtins": sorted(PROBES), "py_imports": sorted(EX.PY_IMPORTS),
            "ansible_modules": sorted(EX.ANSIBLE_MODULES)}


@router.get("/items")
def list_items(db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    items = CAT.load_items(db)
    return {"items": [CAT.item_out(it) for it in items],
            "groups": [CAT.group_out(g, items) for g in CAT.load_groups(db)]}


class ItemBody(BaseModel):
    key: Optional[str] = Field(default=None, max_length=64, pattern=_KEY_RE)
    title: str = Field(min_length=1, max_length=200)
    area: str = Field(max_length=16)
    executor: str = Field(max_length=16)
    spec: dict[str, Any] = Field(default_factory=dict)
    target: str = Field(default="node", max_length=8)
    node_glob: Optional[str] = Field(default=None, max_length=500)
    parse: str = Field(default="first_line", max_length=24)
    parse_arg: Optional[str] = Field(default=None, max_length=300)
    op: str = Field(default="eq", max_length=16)
    expected: Optional[str] = Field(default=None, max_length=500)
    severity: str = Field(default="fail", max_length=8)
    groups: list[str] = Field(default_factory=list, max_length=20)
    hint: str = Field(default="", max_length=500)
    remediation: Optional[str] = Field(default=None, max_length=4000)
    enabled: bool = True


def _clean_spec(executor: str, spec: dict[str, Any]) -> dict[str, Any]:
    keep = {"bash": ("command",), "ansible": ("tasks",), "python": ("builtin", "params", "source"),
            "k8s_api": ("path", "name_path")}[executor]
    out = {k: spec[k] for k in keep if spec.get(k) not in (None, "")}
    for k in ("command", "tasks", "source"):
        if k in out:
            out[k] = str(out[k])[:20000]
    return out


def validate_item(db: Session, body: ItemBody) -> list[str]:
    errs: list[str] = []
    if body.area not in CAT.AREAS:
        errs.append(f"영역은 {', '.join(CAT.AREAS)} 중 하나")
    if body.executor not in CAT.EXECUTOR_LABEL:
        errs.append(f"실행기는 {', '.join(CAT.EXECUTOR_LABEL)} 중 하나")
        return errs
    if body.target not in CAT.TARGETS:
        errs.append("대상은 node 또는 cluster")
    if body.executor == "k8s_api" and body.target != "cluster":
        errs.append("K8S API 항목은 클러스터 대상")
    if body.executor in ("bash", "ansible") and body.target != "node":
        errs.append(f"{CAT.EXECUTOR_LABEL[body.executor]} 항목은 노드 대상")
    if body.severity not in CAT.SEVERITIES:
        errs.append("심각도는 fail 또는 warn")
    errs += EX.validate_spec(body.executor, _clean_spec(body.executor, body.spec))
    builtin = body.executor == "python" and body.spec.get("builtin")
    if not builtin:
        if body.parse not in EV.PARSES:
            errs.append(f"알 수 없는 해석 방식 {body.parse}")
        elif body.parse in EV.ARG_PARSES and not (body.parse_arg or "").strip():
            errs.append(f"{EV.PARSES[body.parse]} 인자가 비어 있음")
        if body.op not in EV.OPS:
            errs.append(f"알 수 없는 연산자 {body.op}")
        elif body.op not in EV.NO_EXPECTED_OPS and (body.expected is None or body.expected == ""):
            errs.append("기준값이 비어 있음")
        if body.parse == "regex" and body.parse_arg:
            try:
                re.compile(body.parse_arg)
            except re.error as e:
                errs.append(f"정규식 오류: {e}")
    known = {g.key for g in CAT.load_groups(db)}
    unknown = [g for g in body.groups if g not in known]
    if unknown:
        errs.append(f"알 수 없는 그룹: {', '.join(unknown[:5])}")
    return errs


def _python_source_guard(user: User, body: ItemBody, prev: Optional[InspectorItem]) -> None:
    src = body.spec.get("source") if body.executor == "python" else None
    before = (prev.spec or {}).get("source") if prev is not None and prev.executor == "python" else None
    if (src or before) and src != before and user.role != "admin":
        raise HTTPException(status_code=403, detail="Python 코드 항목은 관리자만 고칠 수 있습니다.")


class ValidateRequest(BaseModel):
    items: list[ItemBody] = Field(max_length=500)


@router.post("/items/validate")
def validate_items(body: ValidateRequest, db: Session = Depends(get_db),
                   _: User = Depends(get_current_user)) -> dict[str, Any]:
    """파일 가져오기·편집기 미리 검사 — 저장하지 않는다. 행마다 오류 목록."""
    have = {k for (k,) in db.query(InspectorItem.key).all()}
    return {"items": [{"index": i, "key": b.key, "exists": bool(b.key and b.key in have),
                       "errors": validate_item(db, b)} for i, b in enumerate(body.items)]}


def _slug(title: str, have: set[str]) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:40] or "item"
    key, n = f"custom.{base}", 2
    while key in have:
        key, n = f"custom.{base}-{n}", n + 1
    return key


def _apply(it: InspectorItem, body: ItemBody, user: User) -> None:
    data = body.model_dump(exclude={"key"})
    data["spec"] = _clean_spec(body.executor, body.spec)
    data["groups"] = list(dict.fromkeys(body.groups))
    data["node_glob"] = (body.node_glob or "").strip() or None
    for k, v in data.items():
        setattr(it, k, v)
    it.updated_by = user.username


@router.post("/items")
def create_item(body: ItemBody, request: Request, db: Session = Depends(get_db),
                user: User = Depends(require_operator)) -> dict[str, Any]:
    _python_source_guard(user, body, None)
    errs = validate_item(db, body)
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
    errs = validate_item(db, body)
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
    errors = []
    for i, b in enumerate(body.items):
        prev = by_key.get(b.key or "")
        _python_source_guard(user, b, prev)
        errs = validate_item(db, b)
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


def _set_members(db: Session, group_key: str, item_keys: list[str]) -> None:
    want = set(item_keys)
    for it in db.query(InspectorItem).all():
        groups = list(it.groups or [])
        if it.key in want and group_key not in groups:
            it.groups = groups + [group_key]
        elif it.key not in want and group_key in groups:
            it.groups = [g for g in groups if g != group_key]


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
        _set_members(db, key, body.item_keys)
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
    g.name = body.name.strip()
    g.hint = body.hint
    if body.item_keys is not None:
        _set_members(db, key, body.item_keys)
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
    _set_members(db, key, [])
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
        pool = svc.resolve(db, body.group_keys, body.item_keys)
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
    draft["spec"] = _clean_spec(body.item.executor, body.item.spec) if body.item.executor in CAT.EXECUTOR_LABEL else {}
    creds = _creds(body.ssh)
    try:
        return {"result": await asyncio.to_thread(svc.test_item, db, cluster, draft, creds)}
    except svc.InspectorError as e:
        raise _http(e) from None


@router.get("/clusters/{cluster_id}/runs")
def list_runs(cluster_id: UUID, limit: int = Query(default=30, ge=1, le=200), db: Session = Depends(get_db),
              _: User = Depends(get_current_user)) -> dict[str, Any]:
    _cluster(db, cluster_id)
    run_control.close_stale(db, InspectorRun, cluster_id)
    db.commit()
    rows = (db.query(InspectorRun).filter(InspectorRun.cluster_id == cluster_id)
            .order_by(InspectorRun.started_at.desc()).limit(limit).all())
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
    run_control.request_cancel(db, InspectorRun, run)
    audit_logger.record(db, action="inspector.cancel", actor=user, target_type="cluster", target_id=str(cluster_id),
                        details={"run_id": str(run_id), "seq": run.seq}, request=request)
    return {"status": run.status}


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
