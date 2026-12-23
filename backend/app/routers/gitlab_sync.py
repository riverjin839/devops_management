"""GitLab 동기화 라우터 — 메트릭·점검 항목·그룹·정기 실행을 클러스터 브랜치와 비교·MR·가져오기·롤백(D-321).

내보내기·롤백 MR·항목/그룹 가져오기는 operator, 메트릭·Python 코드 가져오기와 긴급 적용·설정·브랜치 만들기는 admin.
경로의 ``cluster_id`` 는 마운트 의존성(``enforce_cluster_access``)이 read/operate 를 판정한다.
"""
from __future__ import annotations

from typing import Any, Callable, Literal, Optional, TypeVar
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth.deps import get_cluster_scope, get_current_user, require_admin, require_operator
from app.database import get_db
from app.models.cluster import Cluster
from app.models.user import User
from app.services import audit_logger
from app.services.cluster_access import ClusterScope, require_cluster_access
from app.services.gitlab_sync import service as svc
from app.services.gitlab_sync import settings as ST
from app.services.gitlab_sync.client import Gitlab, GitlabError

router = APIRouter(prefix="/gitlab-sync", tags=["GitLab Sync"])
T = TypeVar("T")


def connect(cfg: dict[str, Any]) -> Gitlab:
    return Gitlab(cfg)


def _cluster(db: Session, cluster_id: UUID) -> Cluster:
    c = db.get(Cluster, cluster_id)
    if c is None:
        raise HTTPException(status_code=404, detail="클러스터를 찾을 수 없습니다")
    return c


def _do(db: Session, cluster_id: UUID, fn: Callable[[Gitlab, dict[str, Any], Cluster], T]) -> T:
    cluster, cfg = _cluster(db, cluster_id), ST.get_settings(db)
    try:
        with connect(cfg) as gl:
            return fn(gl, cfg, cluster)
    except GitlabError as exc:
        db.rollback()
        raise HTTPException(status_code=exc.status, detail=exc.message) from exc


def _view(db: Session, cluster_id: UUID, fn: Callable[[Gitlab, dict[str, Any], Cluster], dict[str, Any]]) -> dict[str, Any]:
    """조회 — GitLab 이 멈춰도 화면은 뜬다."""
    try:
        return {"error": None, **_do(db, cluster_id, fn)}
    except HTTPException as exc:
        if exc.status_code == 404:
            raise
        return {"error": exc.detail, "head": None, "rows": []}


def _audit(db: Session, request: Request, user: User, action: str, cluster_id: Any, details: dict[str, Any]) -> None:
    audit_logger.record(db, action=f"gitlab_sync.{action}", actor=user, target_type="cluster" if cluster_id else "app_setting",
                        target_id=str(cluster_id or ST.SETTINGS_KEY), details=details, request=request)


# ── 설정 ─────────────────────────────────────────────────────────────────────

class SettingsInput(BaseModel):
    url: str = Field(default="", max_length=300)
    project: str = Field(default="", max_length=300)
    token: Optional[str] = Field(default=None, max_length=500)      # 비우면 저장된 토큰을 그대로 둔다
    verify_tls: bool = True
    ca_cert: str = Field(default="", max_length=100_000)
    branch: str = Field(max_length=100)
    work_branch: str = Field(max_length=100)
    targets: list[Literal["metrics", "items", "groups", "schedules"]]
    approvals: int = Field(ge=0, le=10)
    interval_min: int = Field(ge=1, le=1440)
    auto_import: bool = False


@router.get("/settings")
def get_settings(db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    return ST.public(ST.get_settings(db))


@router.put("/settings")
def put_settings(body: SettingsInput, request: Request, db: Session = Depends(get_db), user: User = Depends(require_admin)) -> dict[str, Any]:
    try:
        cfg = ST.set_settings(db, body.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    _audit(db, request, user, "settings.update", None, {**body.model_dump(exclude={"token", "ca_cert"}), "token": "changed" if body.token else "kept"})
    return ST.public(cfg)


@router.post("/settings/test")
def test_connection(db: Session = Depends(get_db), _: User = Depends(require_admin)) -> dict[str, Any]:
    """저장된 설정으로 연결 확인 — 프로젝트·역할·토큰 만료일."""
    cfg = ST.get_settings(db)
    try:
        with connect(cfg) as gl:
            info, expires = gl.info(), gl.token_expiry()
    except GitlabError as exc:
        return {"ok": False, "detail": exc.message, "expires_at": None}
    ST.set_settings(db, {"token_expires_at": expires})
    access = info.get("permissions") or {}
    level = max((access.get(k) or {}).get("access_level", 0) for k in ("project_access", "group_access"))
    weak = "" if level >= 40 else " — 토큰 역할이 Maintainer 가 아니라 보호 브랜치를 만들 수 없습니다"
    return {"ok": not weak, "detail": f"{info['path_with_namespace']}{weak}", "expires_at": expires}


# ── 전체 클러스터 ─────────────────────────────────────────────────────────────

@router.get("/overview")
def overview(db: Session = Depends(get_db), scope: ClusterScope = Depends(get_cluster_scope)) -> dict[str, Any]:
    clusters = [c for c in db.query(Cluster).order_by(Cluster.seq.asc(), Cluster.name.asc()) if scope.visible(c.id)]
    return {"rows": svc.overview(db, clusters)}


class BulkInput(BaseModel):
    cluster_ids: list[UUID] = Field(min_length=1, max_length=200)
    title: str = Field(default="", max_length=200)


@router.post("/export")
def export_many(body: BulkInput, request: Request, db: Session = Depends(get_db), user: User = Depends(require_operator)) -> dict[str, Any]:
    """고른 클러스터마다 내보낼 변경 전부로 MR 하나씩. 한 클러스터의 실패가 나머지를 막지 않는다."""
    for cid in body.cluster_ids:
        require_cluster_access(db, user, cid, "operate")
    out = []
    for cid in body.cluster_ids:
        name = _cluster(db, cid).name
        try:
            mr = _do(db, cid, lambda gl, cfg, c: svc.export_mr(db, gl, cfg, c, None, body.title, user.username))
            _audit(db, request, user, "export", cid, {"iid": mr["iid"], "count": mr["count"], "bulk": True})
            out.append({"cluster_id": str(cid), "name": name, "iid": mr["iid"], "error": None})
        except HTTPException as exc:
            out.append({"cluster_id": str(cid), "name": name, "iid": None, "error": exc.detail})
    return {"rows": out}


# ── 클러스터 ─────────────────────────────────────────────────────────────────

@router.post("/clusters/{cluster_id}/branch")
def create_branch(cluster_id: UUID, request: Request, db: Session = Depends(get_db), user: User = Depends(require_admin)) -> dict[str, Any]:
    out = _do(db, cluster_id, lambda gl, cfg, c: svc.create_branch(db, gl, cfg, c, user.username))
    _audit(db, request, user, "branch.create", cluster_id, out)
    return out


@router.delete("/clusters/{cluster_id}/branch", status_code=204)
def unlink(cluster_id: UUID, request: Request, db: Session = Depends(get_db), user: User = Depends(require_admin)):
    """PEP 의 연결만 끊는다 — GitLab 브랜치는 지우지 않는다."""
    svc.unlink(db, _cluster(db, cluster_id).id)
    _audit(db, request, user, "branch.unlink", cluster_id, {})


@router.get("/clusters/{cluster_id}/changes")
def changes(cluster_id: UUID, db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    return _view(db, cluster_id, lambda gl, cfg, c: svc.changes(db, gl, cfg, c))


class PathsInput(BaseModel):
    paths: list[str] = Field(min_length=1, max_length=2000)
    head: str = Field(max_length=40)      # 비교를 본 시점의 커밋 — 그새 바뀌었으면 거절한다
    title: str = Field(default="", max_length=200)


@router.post("/clusters/{cluster_id}/export")
def export_mr(cluster_id: UUID, body: PathsInput, request: Request, db: Session = Depends(get_db),
              user: User = Depends(require_operator)) -> dict[str, Any]:
    out = _do(db, cluster_id, lambda gl, cfg, c: svc.export_mr(db, gl, cfg, c, body.paths, body.title, user.username, body.head))
    _audit(db, request, user, "export", cluster_id, {"iid": out["iid"], "paths": body.paths[:200]})
    return out


@router.post("/clusters/{cluster_id}/import")
def import_git(cluster_id: UUID, body: PathsInput, request: Request, db: Session = Depends(get_db),
               user: User = Depends(require_operator)) -> dict[str, Any]:
    out = _do(db, cluster_id, lambda gl, cfg, c: svc.import_git(db, gl, cfg, c, body.paths, user.username, is_admin=user.role == "admin", head=body.head))
    _audit(db, request, user, "import", cluster_id, {"head": body.head, "paths": body.paths[:200]})
    return out


@router.post("/clusters/{cluster_id}/keep")
def keep_pep(cluster_id: UUID, body: PathsInput, request: Request, db: Session = Depends(get_db),
             user: User = Depends(require_operator)) -> dict[str, Any]:
    out = _do(db, cluster_id, lambda gl, cfg, c: svc.keep_pep(db, gl, cfg, c, body.paths, body.head))
    _audit(db, request, user, "keep", cluster_id, {"head": body.head, "paths": body.paths[:200]})
    return out


@router.get("/clusters/{cluster_id}/merge-requests")
def merge_requests(cluster_id: UUID, db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    return _view(db, cluster_id, lambda gl, cfg, c: svc.merge_requests(db, gl, cfg, c))


@router.get("/clusters/{cluster_id}/versions")
def versions(cluster_id: UUID, db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    return _view(db, cluster_id, lambda gl, cfg, c: svc.versions(db, gl, cfg, c))


@router.get("/clusters/{cluster_id}/versions/{sha}")
def version_detail(cluster_id: UUID, sha: str, db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    return _view(db, cluster_id, lambda gl, cfg, c: svc.version_detail(db, gl, cfg, c, sha))


class RollbackInput(BaseModel):
    sha: str = Field(min_length=40, max_length=40)
    head: str = Field(max_length=40)
    emergency: bool = False


@router.post("/clusters/{cluster_id}/rollback")
def rollback(cluster_id: UUID, body: RollbackInput, request: Request, db: Session = Depends(get_db),
             user: User = Depends(require_operator)) -> dict[str, Any]:
    if body.emergency and user.role != "admin":
        raise HTTPException(status_code=403, detail="긴급 적용은 관리자만 할 수 있습니다")
    out = _do(db, cluster_id, lambda gl, cfg, c: svc.rollback(db, gl, cfg, c, body.sha, user.username, emergency=body.emergency, head=body.head))
    _audit(db, request, user, "emergency" if body.emergency else "rollback", cluster_id, {"sha": body.sha, **out})
    return out
