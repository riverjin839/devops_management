"""K8S 신규 구축을 준비하는 라우터 — 설치할 서버, 접속 확인, 실행 클러스터, 역할·API 주소·인벤토리 추천(D-351·D-352).

``routers/cluster_build.py`` 와 같은 ``/cluster-build`` 아래에 있고, 여기서는 클러스터나 Git 을 바꾸지 않는다.
"""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from typing import Any, Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field, IPvAnyAddress
from sqlalchemy.orm import Session

from app.auth.deps import get_cluster_scope, get_current_user, require_admin, require_operator
from app.database import get_db
from app.models.cluster_build import ClusterBuildProbe, ClusterBuildRun
from app.models.user import User
from app.routers.cluster_build import _HOST, HostInput, _audit, _http
from app.routers.node_inspector import SshAuth, _creds
from app.services.cluster_access import ClusterScope
from app.services.cluster_build import BuildError, probe, servers
from app.services.cluster_build import kubespray as KS
from app.services.cluster_build import inventory as INV
from app.services.cluster_build import plan as PLAN
from app.services.cluster_build import repos as RP
from app.services.cluster_build import runs as R
from app.services.cluster_build import settings as ST
from app.services.cluster_build import versions as V

router = APIRouter(prefix="/cluster-build", tags=["Cluster Build"])


# ── 실행 클러스터 ─────────────────────────────────────────────────────────────

@router.get("/runners")
def list_runners(db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> list[dict[str, Any]]:
    """구축할 때 고를 수 있는 실행 클러스터와 지금 도는 작업 수."""
    cfg = ST.get_settings(db)
    busy = [(r.runner or {"cluster_id": cfg["default_runner"]})["cluster_id"] for r in db.query(ClusterBuildRun).filter(ClusterBuildRun.status.in_(R.ACTIVE))]
    return [{"cluster_id": r["cluster_id"], "name": ST.runner_name(db, r["cluster_id"]), "namespace": r["namespace"], "ready": r["ready"],
             "preferred": r["cluster_id"] == cfg["default_runner"], "busy": busy.count(r["cluster_id"]), "max_parallel": r["max_parallel"]} for r in cfg["runners"]]


class ProbeInput(BaseModel):
    kind: Literal["prepare", "ssh"]
    runner: str = Field(max_length=36)
    hosts: list[IPvAnyAddress] = Field(default_factory=list, max_length=INV.MAX_HOSTS)
    port: int = Field(default=22, ge=1, le=65535)


@router.post("/probes", status_code=202)
def start_probe(body: ProbeInput, request: Request, db: Session = Depends(get_db), user: User = Depends(require_operator)) -> dict[str, Any]:
    """실행 클러스터에 확인 Job 을 띄운다 — 준비 확인(관리자)이나 설치할 노드의 SSH 포트 확인."""
    if body.kind == "prepare" and user.role != "admin":
        raise HTTPException(status_code=403, detail="준비 확인은 관리자만 할 수 있습니다")
    if (body.kind == "ssh") != bool(body.hosts):
        raise HTTPException(status_code=422, detail="확인할 서버를 고르세요")
    cfg = ST.get_settings(db)
    targets = [f"[{h}]:{body.port}" if h.version == 6 else f"{h}:{body.port}" for h in body.hosts]
    try:
        p = probe.start(db, cfg, ST.runner(cfg, body.runner), body.kind, targets, user.username, str(request.base_url))
    except BuildError as e:
        db.rollback()
        raise _http(e) from e
    _audit(db, request, user, f"probe.{body.kind}", body.runner or None, {"hosts": len(targets)})
    return probe.out(p)


@router.get("/probes/{probe_id}")
def get_probe(probe_id: UUID, db: Session = Depends(get_db), _: User = Depends(require_operator)) -> dict[str, Any]:
    p = db.get(ClusterBuildProbe, probe_id)
    if p is None:
        raise HTTPException(status_code=404, detail="확인 기록이 없습니다")
    return probe.out(probe.refresh(db, p))


# ── 설치할 서버 ───────────────────────────────────────────────────────────────

@router.get("/servers")
def list_servers(db: Session = Depends(get_db), _: User = Depends(require_operator), scope: ClusterScope = Depends(get_cluster_scope)) -> list[dict[str, Any]]:
    return servers.catalog(db, scope.visible)


class LoginInput(BaseModel):
    hosts: list[HostInput] = Field(min_length=1, max_length=40)     # 화면이 나눠 보내 진행을 보인다
    ssh: SshAuth


@router.post("/servers/check")
def check_servers(body: LoginInput, request: Request, db: Session = Depends(get_db), user: User = Depends(require_operator)) -> list[dict[str, Any]]:
    """PEP 에서 서버에 로그인해 관리자 권한과 사양을 읽는다."""
    creds = _creds(body.ssh)
    _audit(db, request, user, "servers.check", None, {"hosts": [h.name for h in body.hosts], "ssh_user": body.ssh.username})
    return servers.login([h.model_dump() for h in body.hosts], creds)


# ── 추천과 검사 ───────────────────────────────────────────────────────────────

class RoleHost(BaseModel):
    name: str = Field(max_length=253, pattern=_HOST)
    rack: Optional[str] = Field(default=None, max_length=100)
    cpu: Optional[int] = None
    memory_gb: Optional[int] = None


class RolesInput(BaseModel):
    hosts: list[RoleHost] = Field(min_length=1, max_length=INV.MAX_HOSTS)


@router.post("/plan/roles")
def plan_roles(body: RolesInput, db: Session = Depends(get_db), _: User = Depends(require_operator)) -> dict[str, Any]:
    cfg = ST.get_settings(db)
    return {"control_plane": PLAN.pick_control_planes([h.model_dump() for h in body.hosts], cfg["cp_min_cpu"], cfg["cp_min_memory_gb"])}


class ApiInput(BaseModel):
    control_plane: list[HostInput] = Field(min_length=1, max_length=9)
    taken: list[IPvAnyAddress] = Field(default_factory=list, max_length=INV.MAX_HOSTS)
    vip: Optional[IPvAnyAddress] = None                             # 직접 넣은 가상 IP


@router.post("/plan/api")
def plan_api(body: ApiInput, db: Session = Depends(get_db), _: User = Depends(require_operator)) -> dict[str, Any]:
    try:
        return PLAN.api_options(db, [h.model_dump() for h in body.control_plane], {str(i) for i in body.taken}, str(body.vip) if body.vip else None)
    except ValueError as e:
        raise HTTPException(status_code=422, detail="IP 를 읽을 수 없습니다") from e


class ApiChoice(BaseModel):
    mode: Literal["vip", "lb", "cp"]
    address: str = Field(max_length=60, pattern=r"^\d{1,3}(\.\d{1,3}){3}(:\d{1,5})?$")


class Pin(BaseModel):
    name: str = Field(max_length=30)
    version: str = Field(max_length=32)


def _pins(rows: list[Pin]) -> dict[str, str]:
    return {r.name: r.version for r in rows}


class DraftInput(BaseModel):
    kubespray_version: str = Field(max_length=32, pattern=r"^v\d+\.\d+\.\d+$")
    k8s_version: str = Field(max_length=32, pattern=r"^v?\d+\.\d+\.\d+$")
    network_plugin: str = Field(max_length=32, pattern=r"^[a-z0-9-]+$")
    control_plane: list[HostInput] = Field(min_length=1, max_length=9)
    workers: list[HostInput] = Field(default_factory=list, max_length=INV.MAX_HOSTS)
    api: Optional[ApiChoice] = None
    pins: list[Pin] = Field(default_factory=list, max_length=10)


@router.post("/plan/draft")
def plan_draft(body: DraftInput, db: Session = Depends(get_db), _: User = Depends(require_operator)) -> dict[str, str]:
    """고른 노드로 만든 인벤토리와 extra vars."""
    host = lambda rows: [h.model_dump() for h in rows]  # noqa: E731
    try:
        extra = [*RP.extra_rows(ST.get_settings(db), body.network_plugin), *KS.pin_rows(_pins(body.pins))]
    except BuildError as e:
        raise _http(e) from e
    return PLAN.draft(body.kubespray_version, body.k8s_version, body.network_plugin, host(body.control_plane), host(body.workers), body.api.model_dump() if body.api else None,
                      extra)


class PlanCheckInput(BaseModel):
    inventory: str = Field(max_length=1_000_000)
    extra_vars: str = Field(max_length=200_000)
    kubespray_version: str = Field(max_length=32)
    runner: Optional[str] = Field(default=None, max_length=36)
    cluster_id: Optional[UUID] = None                               # 이미 등록한 클러스터면 자기 노드와는 비교하지 않는다
    # 원문을 고치고 검사한다 — 추천 넣기(변수), 역할 바꾸기(호스트 → 컨트롤 플레인인지)
    apply: list[str] = Field(default_factory=list, max_length=10)
    roles: dict[str, bool] = Field(default_factory=dict, max_length=100)


@router.post("/plan/check")
def plan_check(body: PlanCheckInput, db: Session = Depends(get_db), _: User = Depends(require_operator)) -> dict[str, Any]:
    cfg, inv, extra = ST.get_settings(db), body.inventory, body.extra_vars

    def look() -> dict[str, Any]:
        return PLAN.check(db, cfg, {"inventory.ini": inv, "extravars.yml": extra}, "inventory.ini", "extravars.yml", kubespray=body.kubespray_version, cluster_id=body.cluster_id)
    try:
        for host, cp in body.roles.items():
            inv = INV.set_worker_or_cp(inv, host, cp)
        found = look()
        if todo := [r for r in found["recommend"] if r["key"] in body.apply]:
            for r in todo:
                extra = INV.set_var(extra, r["key"], r["value"])
            found = look()
        memory = ST.runner(cfg, body.runner)["memory_limit"]
    except INV.ConfigError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    except BuildError as e:
        raise _http(e) from e
    return {**found, "inventory": inv, "extra_vars": extra, "forks": cfg["forks"] or PLAN.forks(len(found["nodes"]), memory)}


# ── 저장소·버전 ───────────────────────────────────────────────────────────────

@router.post("/repos/discover")
def discover_repos(db: Session = Depends(get_db), _: User = Depends(require_admin)) -> list[dict[str, str]]:
    """저장한 Nexus 에서 원본마다 맞는 프록시 주소를 찾는다. 저장은 화면에서 한다."""
    try:
        return [{"origin": o, "address": a} for o, a in RP.discover(ST.get_settings(db)).items()]
    except BuildError as e:
        raise _http(e) from e


@router.post("/repos/check")
def check_repos(db: Session = Depends(get_db), _: User = Depends(require_admin)) -> list[dict[str, Any]]:
    """저장한 설정의 주소에서 원본마다 하나씩 받아 본다(PEP 에서)."""
    return RP.check_origins(ST.get_settings(db))


@router.get("/releases")
def new_releases(fresh: bool = False, db: Session = Depends(get_db), _: User = Depends(require_operator)) -> dict[str, Any]:
    """버전 표보다 새 Kubespray 릴리스. 읽지 못해도 화면은 떠야 해서 사유를 값으로 준다."""
    try:
        return {"items": KS.new_releases(ST.get_settings(db), fresh=fresh), "error": None}
    except BuildError as e:
        return {"items": [], "error": e.message}


@router.get("/components")
def get_components(kubespray: str = Query(max_length=32), k8s: str = Query(default="", max_length=32), db: Session = Depends(get_db),
                   _: User = Depends(get_current_user)) -> dict[str, Any]:
    """이 Kubespray·K8S 로 설치되는 컴포넌트 버전과, 고정할 수 있는 버전."""
    try:
        raw = KS.load(ST.get_settings(db), kubespray)
        supported = KS.k8s_versions(raw)
        if not supported:
            raise BuildError(502, f"{kubespray} 의 K8S 버전을 읽을 수 없음")
        want = V.parse(k8s)
        use = V.clean(k8s) if want and any(V.parse(x)[:2] == want[:2] for x in supported) else supported[0]
        return {"kubespray": kubespray, "k8s": use, "k8s_versions": supported, "components": KS.components(raw, use), "pins": KS.pin_options(raw, use)}
    except BuildError as e:
        raise _http(e) from e


class FilesCheckInput(BaseModel):
    kubespray_version: str = Field(max_length=32)
    k8s_version: str = Field(max_length=32, pattern=r"^v?\d+\.\d+\.\d+$")
    network_plugin: str = Field(max_length=32, pattern=r"^[a-z0-9-]+$")
    pins: list[Pin] = Field(default_factory=list, max_length=10)


@router.post("/files/check")
def check_files(body: FilesCheckInput, db: Session = Depends(get_db), _: User = Depends(require_operator)) -> list[dict[str, Any]]:
    """설치할 때 내려받는 주요 파일·이미지가 지금 저장소에서 받아지는지(PEP 에서)."""
    cfg = ST.get_settings(db)
    try:
        KS.pin_rows(_pins(body.pins))
        items = KS.artifacts(cfg, KS.load(cfg, body.kubespray_version), body.k8s_version, body.network_plugin, _pins(body.pins))
    except BuildError as e:
        raise _http(e) from e
    with RP.client(cfg) as http, ThreadPoolExecutor(max_workers=8) as pool:
        def look(a: dict[str, str]) -> dict[str, Any]:
            if RP.via_mirror(cfg, a["kind"]):
                return {**a, "ok": None, "error": None}
            error = RP.probe_ref(cfg, http, a["kind"], a["ref"])
            return {**a, "ok": not error, "error": error}
        return list(pool.map(look, items))
