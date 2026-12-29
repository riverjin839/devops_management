"""K8S 구축 라우터 — 등록, 구성(Git), 작업(신규 구축·노드 추가·업그레이드·노드 삭제), 이력, 설정.

등록·작업은 operator, 점검 실패를 예외로 넘기는 것과 설정은 admin. 경로의 ``cluster_id`` 는 마운트 의존성이 read/operate 를 판정한다.
설치 Job 의 보고는 ``report_router``(설치 1건에만 쓰는 토큰)가 받는다. SSH 접속 정보와 Vault 비밀번호는 저장하지 않는다.
"""
from __future__ import annotations

import json
import posixpath
from typing import Any, Callable, Literal, Optional, TypeVar
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException, Query, Request
from pydantic import BaseModel, Field, SecretStr
from sqlalchemy.orm import Session

from app.auth.deps import get_cluster_scope, get_current_user, require_admin, require_operator
from app.database import SessionLocal, get_db
from app.models.cluster import Cluster
from app.models.cluster_build import ClusterBuild, ClusterBuildRun
from app.models.user import User
from app.routers.node_inspector import SshAuth, _creds
from app.services import audit_logger
from app.services.cluster_access import ClusterScope
from app.services.cluster_build import BuildError, job, source
from app.services.cluster_build import inventory as INV
from app.services.cluster_build import runs as R
from app.services.cluster_build import settings as ST
from app.services.cluster_build import versions as V
from app.services.gitlab_sync.client import Gitlab, GitlabError
from app.services.inspector import cluster_build as CHECKS
from app.services.inspector import service as INS

router = APIRouter(prefix="/cluster-build", tags=["Cluster Build"])
report_router = APIRouter(prefix="/cluster-build-report", tags=["Cluster Build"])
T = TypeVar("T")

_HOST = r"^[a-z0-9]([-a-z0-9.]{0,251}[a-z0-9])?$"
_IP = r"^[0-9a-fA-F.:]{3,45}$"


def _http(e: BuildError | GitlabError) -> HTTPException:
    return HTTPException(status_code=e.status, detail=e.message)


def _git(db: Session, b: Optional[ClusterBuild], fn: Callable[[Gitlab, dict[str, Any]], T]) -> T:
    """``b`` 의 프로젝트로 접속한다. 비우면 설정의 연결 그대로."""
    cfg = ST.get_settings(db)
    try:
        if b is not None:
            cfg = source.for_build(cfg, b)
        with source.connect(cfg) as gl:
            return fn(gl, cfg)
    except (BuildError, GitlabError) as e:
        db.rollback()
        raise _http(e) from e


def _build(db: Session, cluster_id: UUID) -> tuple[ClusterBuild, Cluster]:
    b = db.get(ClusterBuild, cluster_id)
    if b is None:
        raise HTTPException(status_code=404, detail="구축에 등록하지 않은 클러스터입니다")
    return b, db.get(Cluster, cluster_id)


def _run(db: Session, cluster_id: UUID, run_id: UUID) -> ClusterBuildRun:
    run = db.get(ClusterBuildRun, run_id)
    if run is None or run.cluster_id != cluster_id:
        raise HTTPException(status_code=404, detail="작업을 찾을 수 없습니다")
    return run


def _audit(db: Session, request: Request, user: User, action: str, cluster_id: Any, details: dict[str, Any]) -> None:
    audit_logger.record(db, action=f"cluster_build.{action}", actor=user, target_type="cluster" if cluster_id else "app_setting",
                        target_id=str(cluster_id or ST.SETTINGS_KEY), details=details, request=request)


# ── 설정 ─────────────────────────────────────────────────────────────────────

class VersionRow(BaseModel):
    kubespray: str = Field(max_length=32)
    k8s_min: str = Field(max_length=32)
    k8s_max: str = Field(max_length=32)


class SettingsInput(BaseModel):
    url: str = Field(default="", max_length=300)
    project: str = Field(default="", max_length=300)
    group: str = Field(default="", max_length=300)
    token: Optional[str] = Field(default=None, max_length=500)      # 비우면 저장된 토큰을 그대로 둔다
    verify_tls: bool = True
    ca_cert: str = Field(default="", max_length=100_000)
    branch: str = Field(max_length=100)
    work_branch: str = Field(max_length=100)
    inventory_path: str = Field(max_length=300)
    extra_vars_path: str = Field(default="", max_length=300)
    approvals: int = Field(ge=0, le=10)
    check_ttl_min: int = Field(ge=5, le=10080)
    after_wait_min: int = Field(ge=0, le=120)
    versions: list[VersionRow] = Field(max_length=50)
    image: str = Field(max_length=300)
    reporter_image: str = Field(default="", max_length=300)
    image_pull_secret: str = Field(default="", max_length=253)
    runner_cluster_id: str = Field(default="", max_length=36)
    namespace: str = Field(max_length=63)
    report_url: str = Field(default="", max_length=300)
    cpu_request: str = Field(max_length=20)
    memory_request: str = Field(max_length=20)
    memory_limit: str = Field(max_length=20)
    node_selector: str = Field(default="", max_length=1000)
    timeout_min: int = Field(ge=30, le=1440)
    max_parallel: int = Field(ge=1, le=10)
    log_keep_days: int = Field(ge=30, le=3650)


@router.get("/settings")
def get_settings(db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    return ST.public(ST.get_settings(db))


@router.put("/settings")
def put_settings(body: SettingsInput, request: Request, db: Session = Depends(get_db), user: User = Depends(require_admin)) -> dict[str, Any]:
    patch = body.model_dump()
    try:
        cfg = ST.set_settings(db, patch)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    _audit(db, request, user, "settings", None, {"url": cfg["url"], "project": cfg["project"], "group": cfg["group"], "token_changed": bool(body.token)})
    return ST.public(cfg)


@router.post("/settings/test")
def test_settings(db: Session = Depends(get_db), _: User = Depends(require_admin)) -> dict[str, Any]:
    """저장된 값으로 GitLab 과 설치 Job 을 띄울 클러스터에 접속해 본다."""
    out: dict[str, Any] = {}
    cfg = ST.get_settings(db)
    def check(gl: Gitlab, _cfg: dict[str, Any]) -> str:
        found = [gl.info()["path_with_namespace"]] if cfg["project"] else []
        if cfg["group"]:
            found.append(f"{cfg['group']} 그룹 프로젝트 {len(gl.group_projects(cfg['group']))}개")
        return " · ".join(found)
    try:
        out["gitlab"] = {"ok": True, "message": _git(db, None, check)}
    except HTTPException as e:
        out["gitlab"] = {"ok": False, "message": e.detail}
    try:
        from kubernetes import client as k8s

        ask = k8s.V1SelfSubjectAccessReview(spec=k8s.V1SelfSubjectAccessReviewSpec(
            resource_attributes=k8s.V1ResourceAttributes(namespace=cfg["namespace"], verb="create", group="batch", resource="jobs")))
        ok = k8s.AuthorizationV1Api(job.api_client(db, cfg)).create_self_subject_access_review(ask).status.allowed
        out["runner"] = {"ok": bool(ok), "message": f"{cfg['namespace']} 에 Job 을 만들 {'수 있음' if ok else '권한 없음'}"}
    except BuildError as e:
        out["runner"] = {"ok": False, "message": e.message}
    except Exception as e:  # noqa: BLE001
        out["runner"] = {"ok": False, "message": f"접속할 수 없음 — {str(e)[:200]}"}
    return out


@router.get("/projects")
def list_projects(db: Session = Depends(get_db), _: User = Depends(require_operator)) -> list[str]:
    """설정의 그룹에 있는 프로젝트 — 등록할 때 고른다."""
    group = ST.get_settings(db)["group"]
    return _git(db, None, lambda gl, _c: gl.group_projects(group)) if group else []


def _check_project(db: Session, project: str) -> None:
    """토큰이 닿는 아무 프로젝트나 쓰지 못하게 — 설정의 그룹에 있는 것만 받는다."""
    if project not in list_projects(db):
        raise HTTPException(status_code=422, detail=f"설정의 GitLab 그룹에 없는 프로젝트입니다 — {project}")


# ── 전체 클러스터·등록 ───────────────────────────────────────────────────────

def _summary(db: Session, b: ClusterBuild, cluster: Cluster, last: Optional[ClusterBuildRun]) -> dict[str, Any]:
    return {"cluster_id": str(b.cluster_id), "name": cluster.name, "project": b.project or "", "branch": b.branch, "inventory_path": b.inventory_path, "extra_vars_path": b.extra_vars_path,
            "kubespray_version": b.kubespray_version, "preparing": b.preparing, "created_by": b.created_by,
            "last_run": R.run_out(db, last, detail=False) if last else None}


@router.get("/clusters")
def list_builds(db: Session = Depends(get_db), scope: ClusterScope = Depends(get_cluster_scope)) -> dict[str, Any]:
    rows = [(b, c) for b, c in db.query(ClusterBuild, Cluster).join(Cluster, Cluster.id == ClusterBuild.cluster_id).order_by(Cluster.seq, Cluster.name)
            if scope.visible(c.id)]
    last = {r.cluster_id: r for r in db.query(ClusterBuildRun).distinct(ClusterBuildRun.cluster_id)
            .order_by(ClusterBuildRun.cluster_id, ClusterBuildRun.seq.desc()) if r.cluster_id}
    have = {b.cluster_id for b, _ in rows}
    return {"items": [_summary(db, b, c, last.get(c.id)) for b, c in rows],
            "unregistered": [{"id": str(c.id), "name": c.name} for c in db.query(Cluster).order_by(Cluster.seq, Cluster.name) if scope.visible(c.id) and c.id not in have]}


class RegisterInput(BaseModel):
    cluster_id: Optional[UUID] = None                               # 기존 클러스터. 비우면 새로 구축할 클러스터
    name: Optional[str] = Field(default=None, max_length=100, pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]*$")
    api_endpoint: Optional[str] = Field(default=None, max_length=255)
    project: str = Field(default="", max_length=300)               # 비우면 설정의 프로젝트
    branch: Optional[str] = Field(default=None, max_length=200, pattern=r"^[A-Za-z0-9][A-Za-z0-9._/-]*$")
    inventory_path: Optional[str] = Field(default=None, max_length=300)
    extra_vars_path: Optional[str] = Field(default=None, max_length=300)
    kubespray_version: str = Field(max_length=32, pattern=r"^v\d+\.\d+\.\d+$")


@router.post("/clusters", status_code=201)
def register(body: RegisterInput, request: Request, db: Session = Depends(get_db), user: User = Depends(require_operator),
             scope: ClusterScope = Depends(get_cluster_scope)) -> dict[str, Any]:
    from app.models.cluster import StatusEnum

    cfg = ST.get_settings(db)
    if body.cluster_id:
        cluster = db.get(Cluster, body.cluster_id)
        if cluster is None or not scope.visible(cluster.id):
            raise HTTPException(status_code=404, detail="클러스터를 찾을 수 없습니다")
    elif not body.name or not body.api_endpoint:
        raise HTTPException(status_code=422, detail="클러스터 이름과 API 주소를 넣으세요")
    name = cluster.name if body.cluster_id else body.name
    if body.project:
        _check_project(db, body.project)
    elif not cfg["project"]:
        raise HTTPException(status_code=422, detail="GitLab 프로젝트를 고르세요")
    b = ClusterBuild(project=body.project or None, branch=body.branch or source.fill(cfg["branch"], name), inventory_path=body.inventory_path or source.fill(cfg["inventory_path"], name),
                     extra_vars_path=(source.fill(cfg["extra_vars_path"], name) if body.extra_vars_path is None else body.extra_vars_path) or None,
                     kubespray_version=body.kubespray_version, preparing=not body.cluster_id, created_by=user.username)
    try:
        for p, label in ((b.inventory_path, "인벤토리"), (b.extra_vars_path, "extra vars")):
            if p:
                ST.check_path(p, label)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    if not body.cluster_id:
        from app.routers.clusters import create_cluster
        from app.schemas.cluster import ClusterCreate

        cluster = create_cluster(ClusterCreate(name=name, api_endpoint=body.api_endpoint, skip_connectivity_check=True), request, db, user)
        cluster.status = StatusEnum.pending
    if db.get(ClusterBuild, cluster.id):
        raise HTTPException(status_code=409, detail="이미 등록한 클러스터입니다")
    b.cluster_id = cluster.id
    db.add(b)
    db.commit()
    _audit(db, request, user, "register", cluster.id, {"name": cluster.name, "project": b.project, "branch": b.branch, "new": b.preparing})
    return _summary(db, b, cluster, None)


class BuildPatch(BaseModel):
    project: str = Field(default="", max_length=300)
    branch: str = Field(max_length=200, pattern=r"^[A-Za-z0-9][A-Za-z0-9._/-]*$")
    inventory_path: str = Field(max_length=300)
    extra_vars_path: str = Field(default="", max_length=300)
    kubespray_version: str = Field(max_length=32, pattern=r"^v\d+\.\d+\.\d+$")


@router.put("/clusters/{cluster_id}")
def update_build(cluster_id: UUID, body: BuildPatch, request: Request, db: Session = Depends(get_db), user: User = Depends(require_operator)) -> dict[str, Any]:
    b, cluster = _build(db, cluster_id)
    if cur := R.open_run(db, cluster_id):
        raise HTTPException(status_code=409, detail=f"작업 #{cur.seq} 이 끝나지 않았습니다")
    try:
        ST.check_path(body.inventory_path, "인벤토리")
        if body.extra_vars_path:
            ST.check_path(body.extra_vars_path, "extra vars")
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    if body.project and body.project != b.project:
        _check_project(db, body.project)
    elif not body.project and not ST.get_settings(db)["project"]:
        raise HTTPException(status_code=422, detail="GitLab 프로젝트를 고르세요")
    b.project = body.project or None
    b.branch, b.inventory_path, b.extra_vars_path, b.kubespray_version = body.branch, body.inventory_path, body.extra_vars_path or None, body.kubespray_version
    db.commit()
    _audit(db, request, user, "update", cluster_id, body.model_dump())
    return _summary(db, b, cluster, None)


@router.delete("/clusters/{cluster_id}", status_code=204, response_model=None)
def unregister(cluster_id: UUID, request: Request, db: Session = Depends(get_db), user: User = Depends(require_admin)) -> None:
    """구축 등록만 지운다 — Git 파일, 클러스터, 작업 이력은 그대로다."""
    b, _ = _build(db, cluster_id)
    if (cur := R.open_run(db, cluster_id)) and cur.status in R.ACTIVE:
        raise HTTPException(status_code=409, detail=f"작업 #{cur.seq} 이 실행 중입니다")
    db.delete(b)
    db.commit()
    _audit(db, request, user, "unregister", cluster_id, {"branch": b.branch})


# ── 구성 ─────────────────────────────────────────────────────────────────────

MAIN_VARS = ("kube_version", "kube_network_plugin", "container_manager", "kube_pods_subnet", "kube_service_addresses", "kube_proxy_mode", "cluster_name")


def _text(v: Any) -> str:
    """화면의 값 한 칸. 딕셔너리로 보내면 프론트의 키 변환이 변수 이름을 바꾼다."""
    return v if isinstance(v, str) else json.dumps(v, ensure_ascii=False, default=str)


def _conf_out(conf: INV.Config) -> dict[str, Any]:
    secret = {n for _f, n in conf.secrets}
    rows = [{"name": k, "value": INV.MASKED if k in secret else _text(INV.masked(k, v)), "source": conf.sources[k], "main": k in MAIN_VARS} for k, v in conf.vars.items()]
    order = {k: i for i, k in enumerate(MAIN_VARS)}
    return {"sha": conf.sha, "files": conf.files, "vars": sorted(rows, key=lambda r: (order.get(r["name"], 99), r["name"])),
            "hosts": [{"name": h, "address": n["internal_ip"], "node_ip": n["node_ip"], "roles": n["roles"]} for h, n in conf.nodes().items()],
            "issues": [{"text": f"평문 비밀값 — {name}", "file": f} for f, name in conf.secrets]
                      + [{"text": "설치할 때 생긴 파일", "file": p} for p in conf.leaked]}


@router.get("/clusters/{cluster_id}")
def get_build(cluster_id: UUID, db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    b, cluster = _build(db, cluster_id)
    cfg = ST.get_settings(db)
    cur = R.open_run(db, cluster_id)
    return {**_summary(db, b, cluster, None), "current_run_id": str(cur.id) if cur else None, "approvals": cfg["approvals"],
            "versions": cfg["versions"]}


@router.get("/clusters/{cluster_id}/config")
def get_config(cluster_id: UUID, ref: Optional[str] = Query(default=None, pattern=r"^[0-9a-f]{40}$"), db: Session = Depends(get_db),
               _: User = Depends(get_current_user)) -> dict[str, Any]:
    b, _c = _build(db, cluster_id)

    def read(gl: Gitlab, _cfg: dict[str, Any]) -> dict[str, Any]:
        # 링크는 GitLab 이 알려 주는 주소로 — 설정에 프로젝트 ID 를 넣어도 깨지지 않는다
        base = {"project_url": gl.info().get("web_url"), "mrs": source.open_mrs(gl, b.branch)}
        try:
            conf, _t = source.load(gl, b, ref)
        except source.NoConfig as e:
            return {**base, "missing": e.message, "sha": None, "files": [], "vars": [], "hosts": [], "issues": []}
        return {**base, "missing": None, **_conf_out(conf)}
    return _git(db, b, read)


@router.get("/clusters/{cluster_id}/commits")
def get_commits(cluster_id: UUID, db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> list[dict[str, Any]]:
    b, _c = _build(db, cluster_id)
    rows = _git(db, b, lambda gl, _cfg: gl.commits(b.branch, pages=1))
    runs = {r.commit_sha: r.seq for r in db.query(ClusterBuildRun).filter(ClusterBuildRun.cluster_id == cluster_id, ClusterBuildRun.commit_sha.isnot(None))}
    return [{"sha": r["id"], "title": r["title"], "author": r.get("author_name"), "at": r.get("committed_date"), "run_seq": runs.get(r["id"])} for r in rows[:100]]


def _flat(conf: INV.Config) -> dict[str, str]:
    out = {f"[호스트] {h}": f"{n['internal_ip']} · {', '.join(n['roles'])}" for h, n in conf.nodes().items()}
    secret = {n.split(".")[0] for _f, n in conf.secrets}
    return out | {k: INV.MASKED if k in secret else _text(INV.masked(k, v)) for k, v in conf.vars.items()}


@router.get("/clusters/{cluster_id}/diff")
def diff(cluster_id: UUID, base: Optional[str] = Query(default=None, pattern=r"^[0-9a-f]{40}$"), head: Optional[str] = Query(default=None, pattern=r"^[0-9a-f]{40}$"),
         other: Optional[UUID] = None, db: Session = Depends(get_db), scope: ClusterScope = Depends(get_cluster_scope)) -> dict[str, Any]:
    """두 커밋, 또는 다른 클러스터(``other``)의 지금 구성과 비교. 비밀값은 가린다."""
    b, _c = _build(db, cluster_id)
    left = b
    if other:
        if not scope.visible(other):
            raise HTTPException(status_code=404, detail="클러스터를 찾을 수 없습니다")
        left, _o = _build(db, other)
    elif not base:
        raise HTTPException(status_code=422, detail="비교할 커밋이나 클러스터를 고르세요")

    def read(gl: Gitlab, _cfg: dict[str, Any]) -> dict[str, Any]:
        new = source.load(gl, b, head)[0]
        old = _git(db, left, lambda lg, _c: source.load(lg, left, base)[0])
        a, z = _flat(old), _flat(new)
        return {"base": old.sha, "head": new.sha,
                "rows": [{"name": k, "before": a.get(k), "after": z.get(k)} for k in sorted({*a, *z}) if a.get(k) != z.get(k)]}
    return _git(db, b, read)


@router.get("/clusters/{cluster_id}/conform")
def conform(cluster_id: UUID, db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    """Git 구성과 실제 클러스터 비교 — 저장하지 않는다. 점검 기록은 인스펙터의 「구성 대조」 항목이 남긴다."""
    from app.services.inspector.executors import K8sGetError
    from app.services.lifecycle.probes import Ctx

    _b, cluster = _build(db, cluster_id)
    item = next((i for i in INS.CAT.cluster_view(db, cluster_id).items if i.key == "build.conform"), None)
    params = (item.spec.get("params") if item else None) or {}
    try:
        ctx = CHECKS.Build(Ctx(db, cluster))
        rows = CHECKS.compare(ctx, params.get("variables") or "", params.get("extra") or "")
        return {"sha": ctx.conf().sha, "rows": rows}
    except (BuildError, GitlabError) as e:
        raise _http(e) from e
    except K8sGetError as e:
        raise HTTPException(status_code=502, detail=str(e)) from e


class HostInput(BaseModel):
    name: str = Field(max_length=253, pattern=_HOST)
    address: str = Field(max_length=45, pattern=_IP)


class FilesInput(BaseModel):
    control_plane: list[HostInput] = Field(min_length=1, max_length=9)
    workers: list[HostInput] = Field(default_factory=list, max_length=500)
    k8s_version: str = Field(max_length=32)
    network_plugin: str = Field(default="calico", max_length=32, pattern=r"^[a-z0-9-]+$")
    pods_subnet: str = Field(default="10.233.64.0/18", max_length=100, pattern=r"^[0-9a-fA-F.:/,]+$")
    service_subnet: str = Field(default="10.233.0.0/18", max_length=100, pattern=r"^[0-9a-fA-F.:/,]+$")


@router.post("/clusters/{cluster_id}/files", status_code=201)
def create_files(cluster_id: UUID, body: FilesInput, request: Request, db: Session = Depends(get_db), user: User = Depends(require_operator)) -> dict[str, Any]:
    """구성이 없는 클러스터 — 인벤토리와 extra vars 견본을 MR 로 올린다. 브랜치가 없으면 기본 브랜치에서 만든다."""
    b, cluster = _build(db, cluster_id)
    names = [h.name for h in (*body.control_plane, *body.workers)]
    if len(set(names)) != len(names):
        raise HTTPException(status_code=422, detail="호스트 이름이 겹칩니다")
    if len(body.control_plane) % 2 == 0:
        raise HTTPException(status_code=422, detail="컨트롤 플레인은 홀수여야 합니다 — etcd 가 함께 올라갑니다")
    line = lambda h: f"{h.name} ansible_host={h.address}"  # noqa: E731
    inv = source.SAMPLE_INVENTORY.format(cp="\n".join(map(line, body.control_plane)), workers="\n".join(map(line, body.workers or body.control_plane)))
    # Kubespray v2.27 까지는 앞에 v 를 붙인다
    ver = V.clean(body.k8s_version)
    if (V.parse(b.kubespray_version) or (9, 9, 9)) < (2, 28, 0):
        ver = "v" + ver
    extra = f"kube_version: \"{ver}\"\nkube_network_plugin: {body.network_plugin}\nkube_pods_subnet: {body.pods_subnet}\nkube_service_addresses: {body.service_subnet}\n"
    target = b.extra_vars_path or posixpath.join(posixpath.dirname(b.inventory_path), "group_vars/k8s_cluster/k8s-cluster.yml")
    out = _git(db, b, lambda gl, cfg: source.first_mr(gl, cfg, b, cluster.name, {b.inventory_path: inv, target: extra}, user.username))
    _audit(db, request, user, "create_files", cluster_id, {"branch": b.branch, "iid": out["iid"]})
    return out


class EditInput(BaseModel):
    """화면에서 고칠 수 있는 것 — 워커 더하기·지우기와 변수 1개. 나머지는 GitLab 에서 고친다."""
    head: Optional[str] = Field(default=None, pattern=r"^[0-9a-f]{40}$")
    add_nodes: list[HostInput] = Field(default_factory=list, max_length=R.MAX_ADD)
    remove_node: Optional[str] = Field(default=None, max_length=253, pattern=_HOST)
    variable: Optional[str] = Field(default=None, max_length=100, pattern=r"^[A-Za-z_]\w*$")
    value: Optional[str] = Field(default=None, max_length=2000)


@router.post("/clusters/{cluster_id}/edits", status_code=201)
def edit(cluster_id: UUID, body: EditInput, request: Request, db: Session = Depends(get_db), user: User = Depends(require_operator)) -> dict[str, Any]:
    import yaml

    b, cluster = _build(db, cluster_id)
    if sum(map(bool, (body.add_nodes, body.remove_node, body.variable))) != 1:
        raise HTTPException(status_code=422, detail="한 번에 한 가지만 고칩니다")
    if (body.add_nodes or body.remove_node) and b.inventory_path.endswith((".yml", ".yaml")):
        raise HTTPException(status_code=422, detail="YAML 인벤토리의 노드는 GitLab 에서 고치세요")

    def go(gl: Gitlab, cfg: dict[str, Any]) -> dict[str, Any]:
        conf, _t = source.load(gl, b)
        nodes = conf.nodes()
        if body.add_nodes:
            if dup := [h.name for h in body.add_nodes if h.name in nodes]:
                raise BuildError(409, f"이미 인벤토리에 있음 — {', '.join(dup)}")
            title = f"{cluster.name}: 워커 추가 {', '.join(h.name for h in body.add_nodes)}"
            change = lambda t: {b.inventory_path: INV.edit_ini_hosts(t[b.inventory_path], add={h.name: h.address for h in body.add_nodes})}  # noqa: E731
        elif body.remove_node:
            if body.remove_node not in nodes:
                raise BuildError(404, f"인벤토리에 없음 — {body.remove_node}")
            if nodes[body.remove_node]["roles"] != [INV.NODE]:
                raise BuildError(422, "워커만 지울 수 있습니다 — 컨트롤 플레인·etcd 는 PEP 에서 하지 않습니다")
            title = f"{cluster.name}: 워커 삭제 {body.remove_node}"
            change = lambda t: {b.inventory_path: INV.edit_ini_hosts(t[b.inventory_path], remove=body.remove_node)}  # noqa: E731
        else:
            if INV.is_plain_secret(body.variable, body.value or ""):
                raise BuildError(422, "비밀값은 화면에서 고칠 수 없습니다 — ansible-vault 로 암호화해 GitLab 에 올리세요")
            try:
                parsed = yaml.safe_load(body.value or "")
            except yaml.YAMLError as e:
                raise BuildError(422, "값이 YAML 형식이 아닙니다") from e
            if isinstance(parsed, float) or (body.variable == "kube_version" and not isinstance(parsed, str)):
                parsed = str(body.value)  # 1.34 같은 버전이 숫자로 바뀌지 않게
            text = yaml.safe_dump(parsed, default_flow_style=True, allow_unicode=True, width=10_000).removesuffix("...\n").strip()
            path = conf.sources.get(body.variable) or b.extra_vars_path
            if not path or path == b.inventory_path:
                raise BuildError(422, f"{body.variable} 은 인벤토리에 있어 GitLab 에서 고쳐야 합니다" if path else "extra vars 파일이 없습니다")
            title = f"{cluster.name}: {body.variable} = {text[:60]}"
            change = lambda t: {path: INV.set_var(t.get(path, ""), body.variable, text)}  # noqa: E731
        return source.propose(gl, cfg, b, cluster.name, title, user.username, change, body.head)

    out = _git(db, b, go)
    _audit(db, request, user, "edit", cluster_id, {"iid": out["iid"], "paths": out["paths"]})
    return out


# ── 작업 ─────────────────────────────────────────────────────────────────────

class RunInput(BaseModel):
    kind: Literal["install", "add_node", "upgrade", "remove_node"]
    nodes: list[str] = Field(default_factory=list, max_length=R.MAX_ADD)
    kubespray_version: Optional[str] = Field(default=None, max_length=32)
    k8s_version: Optional[str] = Field(default=None, max_length=32)
    serial: int = Field(default=1, ge=1, le=50)
    ungraceful: bool = False                                        # 꺼진 서버 삭제
    note: Optional[str] = Field(default=None, max_length=2000)


@router.get("/clusters/{cluster_id}/runs")
def list_runs(cluster_id: UUID, limit: int = Query(default=50, ge=1, le=200), offset: int = Query(default=0, ge=0), db: Session = Depends(get_db),
              _: User = Depends(get_current_user)) -> dict[str, Any]:
    q = db.query(ClusterBuildRun).filter(ClusterBuildRun.cluster_id == cluster_id)
    return {"total": q.count(), "items": [R.run_out(db, r, detail=False) for r in q.order_by(ClusterBuildRun.seq.desc()).offset(offset).limit(limit)]}


@router.get("/clusters/{cluster_id}/upgrade-path")
def upgrade_path(cluster_id: UUID, db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    b, cluster = _build(db, cluster_id)
    try:
        now = R.real_version(db, cluster)
    except BuildError as e:
        raise _http(e) from e
    return {"kubespray": b.kubespray_version, "k8s": now, "steps": V.path(ST.get_settings(db)["versions"], b.kubespray_version, now)}


@router.post("/clusters/{cluster_id}/runs", status_code=201)
def create_run(cluster_id: UUID, body: RunInput, request: Request, db: Session = Depends(get_db), user: User = Depends(require_operator)) -> dict[str, Any]:
    b, cluster = _build(db, cluster_id)
    try:
        run = R.create(db, b, cluster, body.kind, body.model_dump(), user.username, body.note)
    except BuildError as e:
        db.rollback()
        raise _http(e) from e
    _audit(db, request, user, "run.create", cluster_id, {"seq": run.seq, "kind": run.kind, "params": run.params})
    return R.run_out(db, run)


@router.get("/clusters/{cluster_id}/runs/{run_id}")
def get_run(cluster_id: UUID, run_id: UUID, db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    run = _run(db, cluster_id, run_id)
    if run.status in ("check", "post") and (run.precheck if run.status == "check" else run.postcheck):
        R.settle(db, run)
    return R.run_out(db, run)


@router.get("/clusters/{cluster_id}/runs/{run_id}/config-state")
def config_state(cluster_id: UUID, run_id: UUID, db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    b, _c = _build(db, cluster_id)
    run = _run(db, cluster_id, run_id)
    return _git(db, b, lambda gl, _cfg: R.config_state(gl, b, run))


class CheckInput(BaseModel):
    ssh: SshAuth


def _finish_check(run_id: UUID, ins_id: UUID, creds: Any) -> None:
    with SessionLocal() as db:
        INS.run_sync(db, ins_id, creds, lambda _ev: None)
        R.settle(db, db.get(ClusterBuildRun, run_id))


@router.post("/clusters/{cluster_id}/runs/{run_id}/check", status_code=202)
def check(cluster_id: UUID, run_id: UUID, body: CheckInput, request: Request, tasks: BackgroundTasks, db: Session = Depends(get_db),
          user: User = Depends(require_operator)) -> dict[str, Any]:
    b, cluster = _build(db, cluster_id)
    run, creds = _run(db, cluster_id, run_id), _creds(body.ssh)
    ins = _git(db, b, lambda gl, _cfg: R.begin_check(db, gl, b, cluster, run, user.username))
    _audit(db, request, user, "run.check", cluster_id, {"seq": run.seq, "commit": run.commit_sha, "ssh_user": body.ssh.username})
    tasks.add_task(_finish_check, run.id, ins.id, creds)
    return R.run_out(db, run)


class WaiveInput(BaseModel):
    key: str = Field(max_length=64)
    reason: str = Field(min_length=2, max_length=500)


@router.post("/clusters/{cluster_id}/runs/{run_id}/waive")
def waive(cluster_id: UUID, run_id: UUID, body: WaiveInput, request: Request, db: Session = Depends(get_db), user: User = Depends(require_admin)) -> dict[str, Any]:
    run = _run(db, cluster_id, run_id)
    try:
        R.waive(db, run, body.key, body.reason, user.username)
    except BuildError as e:
        db.rollback()
        raise _http(e) from e
    _audit(db, request, user, "run.waive", cluster_id, {"seq": run.seq, **body.model_dump()})
    return R.run_out(db, run)


class StartInput(BaseModel):
    ssh: SshAuth
    vault_password: Optional[SecretStr] = Field(default=None, max_length=1024)
    confirm: str = Field(max_length=253)                            # 클러스터 이름. 노드 삭제는 노드 이름


@router.post("/clusters/{cluster_id}/runs/{run_id}/start", status_code=202)
def start(cluster_id: UUID, run_id: UUID, body: StartInput, request: Request, db: Session = Depends(get_db), user: User = Depends(require_operator)) -> dict[str, Any]:
    b, cluster = _build(db, cluster_id)
    run, creds = _run(db, cluster_id, run_id), _creds(body.ssh)
    want = run.params["nodes"][0] if run.kind == "remove_node" else cluster.name
    if body.confirm != want:
        raise HTTPException(status_code=422, detail=f"{want} 을(를) 그대로 입력하세요")
    vault = body.vault_password.get_secret_value() if body.vault_password else None

    def go(gl: Gitlab, cfg: dict[str, Any]) -> None:
        R.start(db, gl, cfg, b, cluster, run, user.username, creds, vault, cfg["report_url"] or str(request.base_url))
    _git(db, b, go)
    _audit(db, request, user, "run.start", cluster_id, {"seq": run.seq, "kind": run.kind, "commit": run.commit_sha, "attempt": run.attempt, "ssh_user": body.ssh.username})
    return R.run_out(db, run)


class ReasonInput(BaseModel):
    reason: str = Field(min_length=2, max_length=500)


@router.post("/clusters/{cluster_id}/runs/{run_id}/stop")
def stop(cluster_id: UUID, run_id: UUID, request: Request, db: Session = Depends(get_db), user: User = Depends(require_operator)) -> dict[str, Any]:
    run = _run(db, cluster_id, run_id)
    try:
        R.stop(db, run, user.username)
    except BuildError as e:
        db.rollback()
        raise _http(e) from e
    _audit(db, request, user, "run.stop", cluster_id, {"seq": run.seq})
    return R.run_out(db, run)


@router.post("/clusters/{cluster_id}/runs/{run_id}/close")
def close(cluster_id: UUID, run_id: UUID, body: ReasonInput, request: Request, db: Session = Depends(get_db), user: User = Depends(require_operator)) -> dict[str, Any]:
    run = _run(db, cluster_id, run_id)
    try:
        R.close(db, run, user.username, body.reason)
    except BuildError as e:
        db.rollback()
        raise _http(e) from e
    _audit(db, request, user, "run.close", cluster_id, {"seq": run.seq, "reason": body.reason})
    return R.run_out(db, run)


@router.post("/clusters/{cluster_id}/runs/{run_id}/recheck", status_code=202)
def recheck(cluster_id: UUID, run_id: UUID, request: Request, tasks: BackgroundTasks, db: Session = Depends(get_db), user: User = Depends(require_operator)) -> dict[str, Any]:
    run = _run(db, cluster_id, run_id)
    try:
        ins = R.recheck(db, run)
    except BuildError as e:
        db.rollback()
        raise _http(e) from e
    _audit(db, request, user, "run.recheck", cluster_id, {"seq": run.seq})
    if ins is not None:
        tasks.add_task(_finish_check, run.id, ins.id, None)
    return R.run_out(db, run)


@router.get("/clusters/{cluster_id}/runs/{run_id}/log")
def get_log(cluster_id: UUID, run_id: UUID, step: int = Query(ge=1), attempt: Optional[int] = Query(default=None, ge=1), after: int = Query(default=0, ge=0),
            db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    run = _run(db, cluster_id, run_id)
    return R.read_log(db, run, attempt or run.attempt, step, after, 3000)


# ── 설치 Job 의 보고 ─────────────────────────────────────────────────────────

class StepReport(BaseModel):
    no: int = Field(ge=1, le=10_000)
    title: str = Field(max_length=300)
    hosts: list[str] = Field(default_factory=list, max_length=20)
    status: Literal["running", "done", "failed"]
    started_at: str = Field(max_length=40)
    seconds: float = 0
    tasks: int = 0
    task: str = Field(default="", max_length=300)


class HostReport(BaseModel):
    host: str = Field(max_length=253)
    ok: int = 0
    changed: int = 0
    failed: int = 0
    unreachable: int = 0


class IssueReport(BaseModel):
    host: str = Field(max_length=253)
    step: int
    task: str = Field(max_length=300)
    message: str = Field(max_length=4000)


class ReportInput(BaseModel):
    seq: int = Field(ge=1)
    phase: Literal["running", "done", "failed"]
    steps: list[StepReport] = Field(max_length=10_000)
    hosts: list[HostReport] = Field(max_length=INV.MAX_HOSTS)
    issue: Optional[IssueReport] = None
    error: Optional[str] = Field(default=None, max_length=4000)


def _reporter(run_id: UUID, attempt: int, authorization: str = Header(default=""), db: Session = Depends(get_db)) -> ClusterBuildRun:
    try:
        return R.reporter_run(db, run_id, attempt, authorization.removeprefix("Bearer "))
    except BuildError as e:
        db.rollback()
        raise _http(e) from e


@report_router.post("/{run_id}/{attempt}")
def post_report(body: ReportInput, run: ClusterBuildRun = Depends(_reporter), db: Session = Depends(get_db)) -> dict[str, Any]:
    return R.report(db, run, body.model_dump())


async def _body(request: Request, limit: int) -> bytes:
    data = b""
    async for part in request.stream():
        data += part
        if len(data) > limit:
            raise HTTPException(status_code=413, detail="보고가 너무 큽니다")
    return data


async def _log_body(request: Request) -> bytes:
    return await _body(request, 8_000_000)


async def _text_body(request: Request) -> bytes:
    return await _body(request, 200_000)


@report_router.post("/{run_id}/{attempt}/log/{step}")
def post_log(step: int, at: int = Query(ge=0), lines: int = Query(ge=0), body: bytes = Depends(_log_body), run: ClusterBuildRun = Depends(_reporter),
             db: Session = Depends(get_db)) -> dict[str, int]:
    """단계 로그(gzip 조각). 조각을 이어 붙이면 그대로 gzip 파일이다."""
    return {"lines": R.append_log(db, run, step, at, lines, body)}


@report_router.post("/{run_id}/{attempt}/kubeconfig", status_code=204, response_model=None)
def post_kubeconfig(body: bytes = Depends(_text_body), run: ClusterBuildRun = Depends(_reporter), db: Session = Depends(get_db)) -> None:
    try:
        R.register_kubeconfig(db, run, body.decode("utf-8", "replace"))
    except BuildError as e:
        db.rollback()
        raise _http(e) from e
