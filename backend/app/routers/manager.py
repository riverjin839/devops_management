"""DevOps Manager 홈(`/manager`) — 여러 클러스터 상태를 한 화면에.

- ``GET /manager/overview``           클러스터별 K8S 서비스·노드 OS·점검·알람 집계(읽기 전용, 새 수집 없음)
- ``GET /manager/charts?range=1h``    클러스터별 차트 시계열(Prometheus 범위 질의, 연동 꺼진 클러스터는 offline)
- ``GET /manager/settings``           차트 정의(AppSetting ``manager.charts``) — PromQL 또는 Grafana 공유 패널
- ``GET/PUT /manager/grafana/settings`` · ``POST /manager/grafana/inspect`` Grafana 연동(허용 호스트·토큰 암호화) · 공유 주소 분석 — admin
- ``PUT /manager/settings``           차트 정의 저장(admin, 감사) — 범위별(cluster·app·os)

앱 서비스(네임스페이스 단위, ``manager_app_services``):
- ``GET  /manager/apps?cluster_id=`` · ``GET /manager/apps/{id}``(상세: 리소스·이벤트·알람) · ``.../charts``
- ``GET  /manager/clusters/{cid}/namespaces`` · ``.../app-candidates?namespace=&selector=``(등록 대화상자)
- ``POST/PUT/DELETE /manager/apps[/{id}]`` (operator + 클러스터 operate, 감사)
- ``POST /manager/apps/{id}/restart/stream`` · ``.../scale/stream`` — SSE 실행 로그(관리자는 kubectl 동등 명령 줄)

노드 OS 서비스(``manager_os_services``):
- ``GET /manager/clusters/{cid}/os`` (노드별 OS·커널·런타임·파라미터·인스펙터 판정 + 최근 OS 변경) · ``.../os/charts``
- ``PUT /manager/clusters/{cid}/os`` 기준·담당자 저장(operator + 클러스터 operate, 감사)

DevOps 관리 서비스(JENKINS·ARGOCD·KEYCLOAK·NEXUS = 공통 서비스 인스턴스, ISILON NAS = Isilon 서버 — ``services/manager_devops.py``):
- ``GET /manager/devops`` 목록(상태·버전·열린 알람·24시간 변경·사용 클러스터) · ``GET /manager/devops/{kind}/{id}`` 상세
- ``POST/PUT/DELETE /manager/devops/{kind}[/{id}]`` (operator, 호스팅 클러스터 operate, 감사) · ``PUT /manager/devops/settings``(admin, 쿼터 임계치)
- ``POST /manager/devops/{kind}/{id}/collect/stream`` — 지금 수집 SSE 실행 로그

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
from app.services import manager_devops as D
from app.services import manager_grafana as G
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
    cluster_id: str | None = Query(None, description="한 클러스터만 — 클러스터 화면 상태 탭"),
    db: Session = Depends(get_db),
    scope=Depends(get_cluster_scope),
) -> dict[str, Any]:
    visible = scope.visible
    if cluster_id:
        visible = lambda cid: str(cid) == cluster_id and scope.visible(cid)  # noqa: E731
    try:
        return await M.charts(db, visible, range)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


class ChartDef(BaseModel):
    key: str = Field(default="", max_length=40)
    title: str = Field(min_length=1, max_length=60)
    unit: str = Field(default="", max_length=16)
    max: Optional[float] = None
    promql: str = Field(default="", max_length=2000)
    # Grafana 공유 패널 차트(홈 차트만) — 형식은 ``manager_grafana.clean_grafana``
    source: Literal["promql", "grafana"] = "promql"
    grafana: Optional[dict[str, Any]] = None
    follow_range: bool = True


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
                for c in items:
                    if c.source == "promql" and not c.promql.strip():
                        raise ValueError(f"{c.title}: PromQL 이 비어 있습니다.")
                    if c.source == "grafana" and scope != "cluster":
                        raise ValueError("Grafana 패널 차트는 홈 차트에만 둘 수 있습니다.")
                    if c.source == "grafana" and G.clean_grafana(c.grafana) is None:
                        raise ValueError(f"{c.title}: Grafana 패널 정보가 올바르지 않습니다.")
                    if c.source == "grafana" and not G.host_allowed(db, (c.grafana or {}).get("base", "")):
                        raise ValueError(f"{c.title}: 허용되지 않은 Grafana 호스트입니다.")
                changed[scope] = [c["key"] for c in M.set_charts(
                    db, [c.model_dump(exclude_none=True) for c in items], scope)]
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    audit_logger.record(db, action="manager.settings.update", actor=user, target_type="app_setting",
                        target_id=M.CHARTS_KEY, details=changed, request=request)
    return _settings_body(db)


# ── Grafana 공유 패널 연동 ──────────────────────────────────────────────────────

class GrafanaSettingsBody(BaseModel):
    hosts: list[str] = Field(default_factory=list, max_length=20)
    token: Optional[str] = Field(default=None, max_length=4000)  # None = 그대로, "" = 지움
    verify_tls: bool = True


class GrafanaInspectBody(BaseModel):
    url: str = Field(min_length=1, max_length=4000)


@router.get("/grafana/settings")
def read_grafana_settings(db: Session = Depends(get_db), _: User = Depends(require_admin)) -> dict[str, Any]:
    return G.get_settings(db)


@router.put("/grafana/settings")
def write_grafana_settings(body: GrafanaSettingsBody, request: Request, db: Session = Depends(get_db),
                           user: User = Depends(require_admin)) -> dict[str, Any]:
    try:
        out = G.set_settings(db, body.hosts, body.token, body.verify_tls)
    except G.GrafanaError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    M.clear_charts_cache()
    audit_logger.record(db, action="manager.grafana.update", actor=user, target_type="app_setting",
                        target_id=G.SETTINGS_KEY,
                        details={"hosts": out["hosts"], "verify_tls": out["verify_tls"],
                                 "token": "changed" if body.token is not None else "kept"}, request=request)
    return out


@router.post("/grafana/inspect")
async def inspect_grafana(body: GrafanaInspectBody, db: Session = Depends(get_db),
                          _: User = Depends(require_admin)) -> dict[str, Any]:
    """공유 주소를 읽고 패널을 분석 — 주소 형식 오류만 422, Grafana 호출 실패는 ``error`` 로."""
    try:
        return await G.inspect(db, body.url)
    except G.GrafanaError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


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


# ── DevOps 관리 서비스(JENKINS·ARGOCD·KEYCLOAK·NEXUS = 공통 서비스, ISILON NAS = Isilon 서버) ──

DevopsKind = Literal["jenkins", "argocd", "keycloak", "nexus", "isilon"]


def _devops_raise(exc: D.DevopsError) -> HTTPException:
    return HTTPException(status_code=exc.status, detail=exc.detail)


class DevopsSettingsBody(BaseModel):
    quota_warn: Optional[int] = Field(default=None, ge=1, le=100)
    quota_crit: Optional[int] = Field(default=None, ge=1, le=100)


class DevopsBody(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    description: Optional[str] = Field(default=None, max_length=2000)
    owner: Optional[str] = Field(default=None, max_length=120)
    cluster_ids: list[UUID] = Field(default_factory=list)          # 사용 클러스터
    # 공통 서비스(JENKINS·ARGOCD·KEYCLOAK·NEXUS)
    host_kind: Optional[str] = Field(default=None, pattern="^(k8s|podman|external)$")
    endpoint_url: Optional[str] = Field(default=None, max_length=512)
    tls_verify: bool = True
    cluster_id: Optional[UUID] = None                               # K8S 호스팅 클러스터
    namespace: Optional[str] = Field(default=None, max_length=253)
    workload_kind: Optional[str] = Field(default=None, pattern="^(Deployment|StatefulSet|DaemonSet)$")
    workload_name: Optional[str] = Field(default=None, max_length=253)
    ssh_host: Optional[str] = Field(default=None, max_length=255)
    ssh_port: Optional[int] = Field(default=22, ge=1, le=65535)
    container_name: Optional[str] = Field(default=None, max_length=253)
    ssh_username: Optional[str] = Field(default=None, max_length=255)
    ssh_secret: Optional[str] = Field(default=None, max_length=20000)
    watch_enabled: bool = True
    # ISILON
    host: Optional[str] = Field(default=None, max_length=255)
    port: Optional[int] = Field(default=22, ge=1, le=65535)
    # 접속 정보 — 앱 API 계정(공통) / SSH 계정(Isilon). 비우면 기존 값 유지(쓰기 전용)
    username: Optional[str] = Field(default=None, max_length=255)
    secret: Optional[str] = Field(default=None, max_length=20000)


def _devops_payload(kind: str, body: DevopsBody) -> dict[str, Any]:
    data = body.model_dump(exclude_unset=False)
    data["cluster_ids"] = [str(c) for c in body.cluster_ids]
    data["cluster_id"] = str(body.cluster_id) if body.cluster_id else None
    if kind != "isilon" and not body.host_kind:
        raise HTTPException(status_code=422, detail="호스팅 방식을 고르세요.")
    return data


def _devops_audit(kind: str, body: DevopsBody) -> dict[str, Any]:
    return {"kind": kind, "name": body.name, "host_kind": body.host_kind, "owner": body.owner,
            "clusters": [str(c) for c in body.cluster_ids], "secret_changed": bool(body.secret or body.ssh_secret)}


@router.get("/devops")
def list_devops(db: Session = Depends(get_db), scope=Depends(get_cluster_scope)) -> dict[str, Any]:
    return D.list_services(db, frozenset(scope.hidden))


@router.put("/devops/settings")
def put_devops_settings(body: DevopsSettingsBody, request: Request, db: Session = Depends(get_db),
                        user: User = Depends(require_admin)) -> dict[str, Any]:
    try:
        out = D.set_settings(db, body.model_dump())
    except D.DevopsError as exc:
        raise _devops_raise(exc) from exc
    audit_logger.record(db, action="manager.devops.settings", actor=user, target_type="app_setting",
                        target_id=D.SETTINGS_KEY, details=out, request=request)
    return out


@router.get("/devops/{kind}/{service_id}")
def get_devops(kind: DevopsKind, service_id: UUID, db: Session = Depends(get_db),
               scope=Depends(get_cluster_scope)) -> dict[str, Any]:
    try:
        return D.detail(db, kind, service_id, frozenset(scope.hidden))
    except D.DevopsError as exc:
        raise _devops_raise(exc) from exc


@router.post("/devops/{kind}", status_code=201)
def create_devops(kind: DevopsKind, body: DevopsBody, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(require_operator)) -> dict[str, Any]:
    if body.cluster_id:
        require_cluster_access(db, user, body.cluster_id, "operate")
    try:
        sid = D.save(db, kind, _devops_payload(kind, body), user.username)
    except D.DevopsError as exc:
        raise _devops_raise(exc) from exc
    audit_logger.record(db, action="manager.devops.create", actor=user, target_type="manager_devops", target_id=sid,
                        details=_devops_audit(kind, body), request=request)
    return {"id": sid, "kind": kind}


@router.put("/devops/{kind}/{service_id}")
def update_devops(kind: DevopsKind, service_id: UUID, body: DevopsBody, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(require_operator), scope=Depends(get_cluster_scope)) -> dict[str, Any]:
    try:
        if kind != "isilon":
            cur = D.get_common(db, service_id, frozenset(scope.hidden))
            for cid in {cur.cluster_id, body.cluster_id} - {None}:
                require_cluster_access(db, user, cid, "operate")
        sid = D.save(db, kind, _devops_payload(kind, body), user.username, service_id)
    except D.DevopsError as exc:
        raise _devops_raise(exc) from exc
    audit_logger.record(db, action="manager.devops.update", actor=user, target_type="manager_devops", target_id=sid,
                        details=_devops_audit(kind, body), request=request)
    return {"id": sid, "kind": kind}


@router.delete("/devops/{kind}/{service_id}")
def delete_devops(kind: DevopsKind, service_id: UUID, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(require_operator), scope=Depends(get_cluster_scope)) -> dict[str, Any]:
    try:
        if kind != "isilon":
            cur = D.get_common(db, service_id, frozenset(scope.hidden))
            if cur.cluster_id:
                require_cluster_access(db, user, cur.cluster_id, "operate")
        name = D.delete(db, kind, service_id, frozenset(scope.hidden))
    except D.DevopsError as exc:
        raise _devops_raise(exc) from exc
    audit_logger.record(db, action="manager.devops.delete", actor=user, target_type="manager_devops",
                        target_id=str(service_id), details={"kind": kind, "name": name}, request=request)
    return {"deleted": True}


@router.post("/devops/{kind}/{service_id}/collect/stream")
async def collect_devops(kind: DevopsKind, service_id: UUID, request: Request, db: Session = Depends(get_db),
                         user: User = Depends(require_operator), scope=Depends(get_cluster_scope)):
    """지금 수집 — SSE 실행 로그. 공통 서비스는 공통 서비스 수집(실행 이력 남음), Isilon 은 읽기 전용 isi 명령."""
    from app.models.common_service import CommonServiceInstance, CommonServiceRun
    from app.models.isilon_server import IsilonServer
    from app.services.common_services import service as S

    actor = user.username
    try:
        if kind == "isilon":
            srv = D.get_isilon(db, service_id)
            name = srv.name
        else:
            inst = D.get_common(db, service_id, frozenset(scope.hidden))
            if inst.cluster_id:
                require_cluster_access(db, user, inst.cluster_id, "read")
            name = inst.name
            run_id = S.start_run(db, inst, "collect", "manual", actor).id
    except D.DevopsError as exc:
        raise _devops_raise(exc) from exc
    except S.CommonServiceError as exc:
        raise HTTPException(status_code=exc.status, detail=exc.detail) from exc
    audit_logger.record(db, action="manager.devops.collect", actor=user, target_type="manager_devops",
                        target_id=str(service_id), details={"kind": kind, "name": name}, request=request)

    async def job(sdb: Session, emit) -> dict[str, Any]:
        loop = asyncio.get_running_loop()
        if kind == "isilon":
            step_evt(emit, "collect", "isi 명령 수집", "running")

            def work_isilon() -> dict[str, Any]:
                s = sdb.query(IsilonServer).filter(IsilonServer.id == service_id).one()
                return D.collect_isilon(sdb, s, lambda lv, m: log_evt(emit, lv, m))

            out = await loop.run_in_executor(None, work_isilon)
            step_evt(emit, "collect", "isi 명령 수집", "done" if out["connection_ok"] else "failed")
            return out
        emit({"type": "run", "run_id": str(run_id)})

        def work() -> dict[str, Any]:
            i = sdb.query(CommonServiceInstance).filter(CommonServiceInstance.id == service_id).one()
            r = sdb.query(CommonServiceRun).filter(CommonServiceRun.id == run_id).one()
            return S.run_collect(sdb, i, r, emit)

        return await loop.run_in_executor(None, work)

    return stream_async_job(job, name=f"manager-devops-collect-{service_id}")
