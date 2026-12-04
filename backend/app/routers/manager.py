"""DevOps Manager 홈(`/manager`) — 여러 클러스터 상태를 한 화면에.

- ``GET /manager/overview``           클러스터별 K8S 서비스·노드 OS·점검·알람 집계(읽기 전용, 새 수집 없음)
- ``GET /manager/charts?range=1h``    클러스터별 차트 시계열(Prometheus 범위 질의, 연동 꺼진 클러스터는 offline)
- ``GET /manager/settings``           차트 정의(AppSetting ``manager.charts``)
- ``PUT /manager/settings``           차트 정의 저장(admin, 감사) — 범위별(cluster·app·os)

앱 서비스(네임스페이스 단위, ``manager_app_services``):
- ``GET  /manager/apps?cluster_id=`` · ``GET /manager/apps/{id}``(상세: 리소스·이벤트·알람) · ``.../charts``
- ``GET  /manager/clusters/{cid}/namespaces`` · ``.../app-candidates?namespace=&selector=``(등록 대화상자)
- ``POST/PUT/DELETE /manager/apps[/{id}]`` (operator + 클러스터 operate, 감사)
- ``POST /manager/apps/{id}/restart/stream`` · ``.../scale/stream`` — SSE 실행 로그(관리자는 kubectl 동등 명령 줄)

노드 OS 서비스(``manager_os_services``):
- ``GET /manager/clusters/{cid}/os`` (노드별 OS·커널·런타임·파라미터·인스펙터 판정 + 최근 OS 변경) · ``.../os/charts``
- ``PUT /manager/clusters/{cid}/os`` 기준·담당자 저장(operator + 클러스터 operate, 감사)

볼 수 없는 클러스터(사용자 지정·테넌트)는 빠진다 — ``get_cluster_scope``.
"""
from __future__ import annotations

import asyncio
import re
from typing import Any, Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth.deps import get_cluster_scope, get_current_user, require_admin, require_operator
from app.database import get_db
from app.models.cluster import Cluster
from app.models.manager_service import ManagerAppService, ManagerOsService
from app.models.user import User
from app.services import audit_logger
from app.services import manager_apps as A
from app.services import manager_overview as M
from app.services.cluster_access import require_cluster_access
from app.services.sse import log_evt, step_evt, stream_async_job

router = APIRouter(prefix="/manager", tags=["manager"])


@router.get("/overview")
def get_overview(db: Session = Depends(get_db), scope=Depends(get_cluster_scope)) -> dict[str, Any]:
    return M.overview(db, scope.visible)


@router.get("/charts")
async def get_charts(
    range: str = Query("1h"),
    db: Session = Depends(get_db),
    scope=Depends(get_cluster_scope),
) -> dict[str, Any]:
    try:
        return await M.charts(db, scope.visible, range)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


class ChartDef(BaseModel):
    key: str = Field(default="", max_length=40)
    title: str = Field(min_length=1, max_length=60)
    unit: str = Field(default="", max_length=16)
    max: Optional[float] = None
    promql: str = Field(min_length=1, max_length=2000)


class ChartSettings(BaseModel):
    charts: Optional[list[ChartDef]] = Field(default=None, max_length=M.MAX_CHARTS)
    app_charts: Optional[list[ChartDef]] = Field(default=None, max_length=M.MAX_CHARTS)
    os_charts: Optional[list[ChartDef]] = Field(default=None, max_length=M.MAX_CHARTS)


def _settings_body(db: Session) -> dict[str, Any]:
    return {"charts": M.get_charts(db), "defaults": M.DEFAULT_CHARTS,
            "app_charts": M.get_charts(db, "app"), "app_defaults": M.DEFAULT_APP_CHARTS,
            "os_charts": M.get_charts(db, "os"), "os_defaults": M.DEFAULT_OS_CHARTS}


@router.get("/settings")
def read_settings(db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    return _settings_body(db)


@router.put("/settings")
def write_settings(
    body: ChartSettings,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(require_admin),
) -> dict[str, Any]:
    changed: dict[str, list[str]] = {}
    try:
        for scope, items in (("cluster", body.charts), ("app", body.app_charts), ("os", body.os_charts)):
            if items is not None:
                changed[scope] = [c["key"] for c in M.set_charts(db, [c.model_dump() for c in items], scope)]
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    audit_logger.record(db, action="manager.settings.update", actor=user, target_type="app_setting",
                        target_id=M.CHARTS_KEY, details=changed, request=request)
    return _settings_body(db)


# ── 공통 ─────────────────────────────────────────────────────────────────────

def _cluster(db: Session, cluster_id: UUID, user: User, level: str = "read") -> Cluster:
    c = db.query(Cluster).filter(Cluster.id == cluster_id).first()
    if c is None:
        raise HTTPException(status_code=404, detail="클러스터를 찾을 수 없습니다.")
    require_cluster_access(db, user, c.id, level)
    return c


def _need_kubeconfig(c: Cluster) -> None:
    if not A.has_kubeconfig(c):
        raise HTTPException(status_code=422, detail="kubeconfig 가 등록되지 않은 클러스터입니다.")


def _app(db: Session, app_id: UUID, user: User, level: str = "read") -> tuple[ManagerAppService, Cluster]:
    a = db.query(ManagerAppService).filter(ManagerAppService.id == app_id).first()
    if a is None:
        raise HTTPException(status_code=404, detail="앱 서비스를 찾을 수 없습니다.")
    return a, _cluster(db, a.cluster_id, user, level)


def _k8s_error(e: Exception) -> HTTPException:
    msg = str(e)
    code = 504 if "timed out" in msg.lower() or "timeout" in msg.lower() else 502
    return HTTPException(status_code=code, detail=f"K8S 조회 실패: {msg[:200]}")


# ── 앱 서비스 ────────────────────────────────────────────────────────────────

_NAME_RE = re.compile(r"^[\w.\- 가-힣]+$")


class ResourceRef(BaseModel):
    kind: Literal["deployments", "statefulsets", "daemonsets", "cronjobs", "services", "ingresses", "configmaps"]
    name: str = Field(min_length=1, max_length=253)


class AppBody(BaseModel):
    cluster_id: UUID
    namespace: str = Field(min_length=1, max_length=253)
    name: str = Field(min_length=1, max_length=120)
    selector_mode: Literal["label", "pick"] = "label"
    label_selector: Optional[str] = Field(default=None, max_length=500)
    resources: list[ResourceRef] = Field(default_factory=list, max_length=200)
    health_policy: Literal["all", "half"] = "all"
    owner: Optional[str] = Field(default=None, max_length=128)
    description: Optional[str] = Field(default=None, max_length=2000)


def _validate_app(body: AppBody) -> None:
    if not _NAME_RE.match(body.name.strip()):
        raise HTTPException(status_code=422, detail="서비스 이름에는 글자·숫자·공백·. _ - 만 쓸 수 있습니다.")
    if body.selector_mode == "label":
        try:
            A.parse_selector(body.label_selector or "")
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
    elif not body.resources:
        raise HTTPException(status_code=422, detail="대상 리소스를 하나 이상 고르세요.")


def _apply(a: ManagerAppService, body: AppBody) -> None:
    a.namespace = body.namespace.strip()
    a.name = body.name.strip()
    a.selector_mode = body.selector_mode
    a.label_selector = (body.label_selector or "").strip() or None if body.selector_mode == "label" else None
    a.resources = [r.model_dump() for r in body.resources] if body.selector_mode == "pick" else []
    a.health_policy = body.health_policy
    a.owner = (body.owner or "").strip() or None
    a.description = (body.description or "").strip() or None


@router.get("/apps")
def list_apps(cluster_id: Optional[UUID] = None, db: Session = Depends(get_db),
              scope=Depends(get_cluster_scope)) -> dict[str, Any]:
    q = db.query(ManagerAppService)
    if cluster_id:
        q = q.filter(ManagerAppService.cluster_id == cluster_id)
    rows = [a for a in q.order_by(ManagerAppService.namespace, ManagerAppService.name).all() if scope.visible(a.cluster_id)]
    return {"items": [A.app_dict(a) for a in rows]}


@router.get("/clusters/{cluster_id}/namespaces")
def namespaces(cluster_id: UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)) -> dict[str, Any]:
    c = _cluster(db, cluster_id, user)
    _need_kubeconfig(c)
    try:
        return {"items": A.list_namespaces(c)}
    except Exception as e:  # noqa: BLE001
        raise _k8s_error(e) from e


@router.get("/clusters/{cluster_id}/app-candidates")
def app_candidates(cluster_id: UUID, namespace: str = Query(..., min_length=1), selector: Optional[str] = None,
                   db: Session = Depends(get_db), user: User = Depends(get_current_user)) -> dict[str, Any]:
    c = _cluster(db, cluster_id, user)
    _need_kubeconfig(c)
    try:
        return A.candidates(c, namespace, selector)
    except Exception as e:  # noqa: BLE001
        raise _k8s_error(e) from e


@router.post("/apps", status_code=201)
def create_app(body: AppBody, request: Request, db: Session = Depends(get_db),
               user: User = Depends(require_operator)) -> dict[str, Any]:
    c = _cluster(db, body.cluster_id, user, "operate")
    _validate_app(body)
    if db.query(ManagerAppService).filter(ManagerAppService.cluster_id == c.id,
                                          ManagerAppService.name == body.name.strip()).first():
        raise HTTPException(status_code=409, detail=f"{c.name} 에 같은 이름의 앱 서비스가 있습니다.")
    a = ManagerAppService(cluster_id=c.id, created_by=user.username)
    _apply(a, body)
    db.add(a)
    db.commit()
    db.refresh(a)
    M.invalidate(c.id)
    audit_logger.record(db, action="manager.app.create", actor=user, target_type="manager_app", target_id=str(a.id),
                        details={"cluster": c.name, "namespace": a.namespace, "name": a.name}, request=request)
    return A.app_dict(a)


@router.put("/apps/{app_id}")
def update_app(app_id: UUID, body: AppBody, request: Request, db: Session = Depends(get_db),
               user: User = Depends(require_operator)) -> dict[str, Any]:
    a, c = _app(db, app_id, user, "operate")
    if body.cluster_id != a.cluster_id:
        raise HTTPException(status_code=422, detail="클러스터는 바꿀 수 없습니다 — 새로 등록하세요.")
    _validate_app(body)
    dup = db.query(ManagerAppService).filter(ManagerAppService.cluster_id == c.id, ManagerAppService.id != a.id,
                                             ManagerAppService.name == body.name.strip()).first()
    if dup:
        raise HTTPException(status_code=409, detail=f"{c.name} 에 같은 이름의 앱 서비스가 있습니다.")
    _apply(a, body)
    db.commit()
    db.refresh(a)
    M.invalidate(c.id)
    audit_logger.record(db, action="manager.app.update", actor=user, target_type="manager_app", target_id=str(a.id),
                        details={"cluster": c.name, "namespace": a.namespace, "name": a.name}, request=request)
    return A.app_dict(a)


@router.delete("/apps/{app_id}")
def delete_app(app_id: UUID, request: Request, db: Session = Depends(get_db),
               user: User = Depends(require_operator)) -> dict[str, Any]:
    a, c = _app(db, app_id, user, "operate")
    info = {"cluster": c.name, "namespace": a.namespace, "name": a.name}
    db.delete(a)
    db.commit()
    M.invalidate(c.id)
    audit_logger.record(db, action="manager.app.delete", actor=user, target_type="manager_app", target_id=str(app_id),
                        details=info, request=request)
    return {"ok": True}


@router.get("/apps/{app_id}")
def get_app(app_id: UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)) -> dict[str, Any]:
    a, c = _app(db, app_id, user)
    if not A.has_kubeconfig(c):
        return {"app": A.app_dict(a), "cluster": {"id": str(c.id), "name": c.name},
                "status": A.evaluate_app(a, None, [], "kubeconfig 미등록 — K8S 조회 불가"),
                "resources": [], "events": [], "alerts": []}
    return A.app_detail(db, c, a)


@router.get("/apps/{app_id}/charts")
async def app_charts(app_id: UUID, range: str = Query("1h"), db: Session = Depends(get_db),
                     user: User = Depends(get_current_user)) -> dict[str, Any]:
    a, c = _app(db, app_id, user)
    names: list[str] = []
    if A.has_kubeconfig(c):
        try:
            fetched = await asyncio.to_thread(A.fetch_namespace, c, a.namespace)
            mine = A.select_resources(a, fetched)
            names = [w["name"] for k in A.WORKLOAD_KINDS for w in mine.get(k, [])]
        except Exception:  # noqa: BLE001 — 차트는 이름을 못 얻으면 빈 정규식으로(빈 차트)
            names = []
    pods = "(" + "|".join(re.escape(n) for n in names) + ")-.*" if names else "^$"
    try:
        return await M.scoped_charts(db, c, "app", range, a.name, {"$ns": a.namespace, "$pods": pods})
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


class RestartBody(BaseModel):
    targets: Optional[list[ResourceRef]] = None   # 비우면 앱의 재시작 가능한 워크로드 전부
    wait: bool = True


class ScaleBody(BaseModel):
    kind: Literal["deployments", "statefulsets"]
    name: str = Field(min_length=1, max_length=253)
    replicas: int = Field(ge=0, le=500)
    wait: bool = True


def _app_workloads(c: Cluster, a: ManagerAppService) -> list[dict[str, Any]]:
    mine = A.select_resources(a, A.fetch_namespace(c, a.namespace))
    return [w for k in A.WORKLOAD_KINDS for w in mine.get(k, [])]


@router.post("/apps/{app_id}/restart/stream")
async def restart_app(app_id: UUID, body: RestartBody, request: Request, db: Session = Depends(get_db),
                      user: User = Depends(require_operator)):
    a, c = _app(db, app_id, user, "operate")
    _need_kubeconfig(c)
    app_id_s, ns, name, cid, actor = str(a.id), a.namespace, a.name, c.id, user.username
    want = {(t.kind, t.name) for t in body.targets} if body.targets else None

    async def job(sdb: Session, emit) -> dict[str, Any]:
        cl = sdb.query(Cluster).filter(Cluster.id == cid).first()
        app = sdb.query(ManagerAppService).filter(ManagerAppService.id == app_id_s).first()
        step_evt(emit, "resolve", "대상 워크로드 확인", "running")
        workloads = await asyncio.to_thread(_app_workloads, cl, app)
        targets = [(w["kind"], w["name"]) for w in workloads
                   if w["kind"] in A.RESTARTABLE and (want is None or (w["kind"], w["name"]) in want)]
        if not targets:
            step_evt(emit, "resolve", "대상 워크로드 확인", "failed")
            raise HTTPException(status_code=422, detail="재시작할 수 있는 워크로드(Deployment·StatefulSet·DaemonSet)가 없습니다.")
        log_evt(emit, "info", f"{cl.name} / {ns} — 재시작 대상 {len(targets)}개: " + ", ".join(n for _, n in targets))
        step_evt(emit, "resolve", "대상 워크로드 확인", "done")
        step_evt(emit, "restart", "rollout restart", "running")
        done, failed = [], []
        for kind, wname in targets:
            try:
                await asyncio.to_thread(A.restart_workload, cl, kind, ns, wname)
                log_evt(emit, "info", f"{A.KIND_LABEL[kind]} {wname} 재시작 요청")
                done.append(wname)
            except Exception as exc:  # noqa: BLE001
                log_evt(emit, "error", f"{A.KIND_LABEL[kind]} {wname} 재시작 실패: {str(exc)[:200]}")
                failed.append(wname)
        step_evt(emit, "restart", "rollout restart", "failed" if failed else "done")
        ready = None
        if body.wait and done:
            step_evt(emit, "wait", "Ready 대기", "running")
            ready = await asyncio.to_thread(A.wait_rollout, cl, ns, [t for t in targets if t[1] in done],
                                            lambda lv, m: log_evt(emit, lv, m))
            step_evt(emit, "wait", "Ready 대기", "done" if ready else "failed")
        M.invalidate(cid)
        audit_logger.record(sdb, action="manager.app.restart", actor_username=actor,
                            status="failure" if failed else "success", target_type="manager_app", target_id=app_id_s,
                            details={"cluster": cl.name, "namespace": ns, "app": name, "done": done, "failed": failed},
                            request=request)
        return {"ok": not failed, "restarted": done, "failed": failed, "ready": ready}

    return stream_async_job(job, name=f"manager-app-restart-{app_id_s}")


@router.post("/apps/{app_id}/scale/stream")
async def scale_app(app_id: UUID, body: ScaleBody, request: Request, db: Session = Depends(get_db),
                    user: User = Depends(require_operator)):
    a, c = _app(db, app_id, user, "operate")
    _need_kubeconfig(c)
    app_id_s, ns, name, cid, actor = str(a.id), a.namespace, a.name, c.id, user.username

    async def job(sdb: Session, emit) -> dict[str, Any]:
        cl = sdb.query(Cluster).filter(Cluster.id == cid).first()
        app = sdb.query(ManagerAppService).filter(ManagerAppService.id == app_id_s).first()
        step_evt(emit, "resolve", "대상 워크로드 확인", "running")
        workloads = await asyncio.to_thread(_app_workloads, cl, app)
        w = next((x for x in workloads if x["kind"] == body.kind and x["name"] == body.name), None)
        if w is None:
            step_evt(emit, "resolve", "대상 워크로드 확인", "failed")
            raise HTTPException(status_code=422, detail=f"{body.name} 은 이 앱 서비스의 워크로드가 아닙니다.")
        log_evt(emit, "info", f"{A.KIND_LABEL[body.kind]} {body.name} 레플리카 {w.get('desired')} → {body.replicas}")
        step_evt(emit, "resolve", "대상 워크로드 확인", "done")
        step_evt(emit, "scale", "스케일", "running")
        try:
            await asyncio.to_thread(A.scale_workload, cl, body.kind, ns, body.name, body.replicas)
        except Exception as exc:  # noqa: BLE001
            step_evt(emit, "scale", "스케일", "failed")
            audit_logger.record(sdb, action="manager.app.scale", actor_username=actor, status="failure",
                                target_type="manager_app", target_id=app_id_s,
                                details={"cluster": cl.name, "namespace": ns, "workload": body.name,
                                         "replicas": body.replicas, "error": str(exc)[:200]}, request=request)
            raise HTTPException(status_code=502, detail=f"스케일 실패: {str(exc)[:200]}") from exc
        step_evt(emit, "scale", "스케일", "done")
        ready = None
        if body.wait:
            step_evt(emit, "wait", "Ready 대기", "running")
            ready = await asyncio.to_thread(A.wait_rollout, cl, ns, [(body.kind, body.name)],
                                            lambda lv, m: log_evt(emit, lv, m))
            step_evt(emit, "wait", "Ready 대기", "done" if ready else "failed")
        M.invalidate(cid)
        audit_logger.record(sdb, action="manager.app.scale", actor_username=actor, target_type="manager_app",
                            target_id=app_id_s, details={"cluster": cl.name, "namespace": ns, "app": name,
                                                         "workload": body.name, "replicas": body.replicas},
                            request=request)
        return {"ok": True, "workload": body.name, "replicas": body.replicas, "ready": ready}

    return stream_async_job(job, name=f"manager-app-scale-{app_id_s}")


# ── 노드 OS 서비스 ───────────────────────────────────────────────────────────

class OsBody(BaseModel):
    baseline_os: Optional[str] = Field(default=None, max_length=200)
    baseline_kernel: Optional[str] = Field(default=None, max_length=120)
    baseline_runtime: Optional[str] = Field(default=None, max_length=120)
    owner: Optional[str] = Field(default=None, max_length=128)
    description: Optional[str] = Field(default=None, max_length=2000)


@router.get("/clusters/{cluster_id}/os")
def get_os(cluster_id: UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)) -> dict[str, Any]:
    return A.os_detail(db, _cluster(db, cluster_id, user))


@router.put("/clusters/{cluster_id}/os")
def put_os(cluster_id: UUID, body: OsBody, request: Request, db: Session = Depends(get_db),
           user: User = Depends(require_operator)) -> dict[str, Any]:
    c = _cluster(db, cluster_id, user, "operate")
    row = A.os_settings(db, c.id)
    if row is None:
        row = ManagerOsService(cluster_id=c.id)
        db.add(row)
    for f in ("baseline_os", "baseline_kernel", "baseline_runtime", "owner", "description"):
        setattr(row, f, (getattr(body, f) or "").strip() or None)
    row.updated_by = user.username
    db.commit()
    db.refresh(row)
    M.invalidate(c.id)
    audit_logger.record(db, action="manager.os.update", actor=user, target_type="manager_os", target_id=str(c.id),
                        details={"cluster": c.name, **body.model_dump()}, request=request)
    return A.os_settings_dict(row)


@router.get("/clusters/{cluster_id}/os/charts")
async def os_charts(cluster_id: UUID, range: str = Query("1h"), db: Session = Depends(get_db),
                    user: User = Depends(get_current_user)) -> dict[str, Any]:
    c = _cluster(db, cluster_id, user)
    try:
        return await M.scoped_charts(db, c, "os", range, c.name, {})
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
