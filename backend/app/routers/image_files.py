"""상세 서랍 「이미지 파일」 — 파드가 쓰는 이미지 안의 파일 목록·보기·받기.

이미지에는 비밀 값이 들어 있을 수 있고 파드의 imagePullSecret 으로 레지스트리를 읽으므로 operator 이상만 연다.
목록·보기는 POST 라 마운트 의존성(``enforce_cluster_access``)이 operate 를 판정한다.
"""
from __future__ import annotations

import asyncio
from typing import Any
from urllib.parse import quote
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth.deps import require_admin, require_operator
from app.database import get_db
from app.models import Cluster
from app.models.user import User
from app.services import audit_logger
from app.services.image_files import service as F
from app.services.image_files import settings as S
from app.services.image_files.registry import ImageFilesError
from app.services.k8s_client_pool import K8sClientError, get_api_client
from app.services.sse import Emit, progress_evt, stream_async_job

router = APIRouter(tags=["image-files"])


def _target(db: Session, cluster_id: UUID, namespace: str, pod: str) -> tuple[Cluster, Any, dict[str, Any]]:
    cluster = db.query(Cluster).filter(Cluster.id == cluster_id).first()
    if cluster is None:
        raise HTTPException(status_code=404, detail="클러스터를 찾을 수 없습니다.")
    try:
        api = get_api_client(cluster)
        return cluster, api, F.read_pod(api, namespace, pod)
    except K8sClientError as e:
        raise HTTPException(status_code=502, detail=str(e)[:300]) from e
    except ImageFilesError as e:
        raise HTTPException(status_code=e.status, detail=str(e)) from e


def _audit(db: Session, request: Request, user: User, action: str, cluster: Cluster, target: str, details: dict[str, Any]) -> None:
    audit_logger.record(db, action=action, actor=user, status="failure" if details.get("error") else "success", target_type="k8s",
                        target_id=target, details={"cluster_id": str(cluster.id), "cluster": cluster.name, **details}, request=request)


@router.get("/k8s/{cluster_id}/image-files/{namespace}/{pod}")
def list_containers(cluster_id: UUID, namespace: str, pod: str, db: Session = Depends(get_db),
                    _user: User = Depends(require_operator)) -> dict[str, Any]:
    _, _, obj = _target(db, cluster_id, namespace, pod)
    return {"containers": F.containers_of(obj)}


class ScanIn(BaseModel):
    container: str = Field(max_length=253)


@router.post("/k8s/{cluster_id}/image-files/{namespace}/{pod}/scan")
async def scan(cluster_id: UUID, namespace: str, pod: str, body: ScanIn, request: Request, db: Session = Depends(get_db),
               user: User = Depends(require_operator)):
    """이미지의 레이어를 끝까지 읽어 파일 목록을 만든다(SSE — 읽은 바이트를 progress 로 보낸다)."""
    cluster, api, obj = await asyncio.to_thread(_target, db, cluster_id, namespace, pod)
    cfg = S.get_settings(db)
    _audit(db, request, user, "k8s.image_files.list", cluster, f"pods/{namespace}/{pod}", {"container": body.container})

    async def job(_sdb: Session, emit: Emit) -> dict[str, Any]:
        sent = [-1]

        def on_progress(done: int, total: int) -> None:
            pct = done * 100 // total if total else 100
            if pct != sent[0]:
                sent[0] = pct
                progress_evt(emit, done, total)

        try:
            return await asyncio.to_thread(F.scan, api, cfg, obj, body.container, on_progress)
        except ImageFilesError as e:
            raise HTTPException(status_code=e.status, detail=str(e)) from e

    return stream_async_job(job, name="image-files-scan")


class ReadIn(BaseModel):
    container: str = Field(max_length=253)
    layer: str = Field(pattern=r"^sha256:[0-9a-f]{64}$")
    path: str = Field(min_length=1, max_length=4096)
    download: bool = False


@router.post("/k8s/{cluster_id}/image-files/{namespace}/{pod}/read")
def read(cluster_id: UUID, namespace: str, pod: str, body: ReadIn, request: Request, db: Session = Depends(get_db),
         user: User = Depends(require_operator)):
    """파일 하나. ``download`` 면 바이트 그대로, 아니면 앞 512 KB 를 글자로 돌려준다."""
    cluster, api, obj = _target(db, cluster_id, namespace, pod)
    cfg = S.get_settings(db)
    details: dict[str, Any] = {"container": body.container, "path": body.path}
    limit = cfg["max_file_mb"] * 1024 * 1024 if body.download else F.PREVIEW_BYTES
    try:
        data, size = F.read_file(api, cfg, obj, body.container, body.layer, body.path, limit)
        if body.download and size > limit:
            raise ImageFilesError(f"파일이 {size // 1024 ** 2:,} MB 로 상한 {cfg['max_file_mb']:,} MB 를 넘음 — 설정에서 늘릴 수 있음", 422)
    except ImageFilesError as e:
        details["error"] = str(e)
        raise HTTPException(status_code=e.status, detail=str(e)) from e
    finally:
        _audit(db, request, user, "k8s.image_files.download" if body.download else "k8s.image_files.view", cluster,
               f"pods/{namespace}/{pod}", details)
    if body.download:
        name = quote(body.path.rpartition("/")[2])
        return Response(data, media_type="application/octet-stream",
                        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{name}", "X-Content-Type-Options": "nosniff"})
    return {"text": F.as_text(data), "size": size, "truncated": size > len(data)}


class RegistryIn(BaseModel):
    host: str = Field(max_length=253)
    url: str = Field(default="", max_length=500)
    user: str = Field(default="", max_length=200)
    password: str = Field(default="", max_length=10_000)
    verify_tls: bool = True
    ca_cert: str = Field(default="", max_length=100_000)


class SettingsIn(BaseModel):
    max_image_mb: int = Field(ge=10, le=50_000)
    max_file_mb: int = Field(ge=1, le=500)
    registries: list[RegistryIn] = Field(max_length=50)


@router.get("/image-files/settings")
def get_settings(db: Session = Depends(get_db), _user: User = Depends(require_admin)) -> dict[str, Any]:
    return S.public(S.get_settings(db))


@router.put("/image-files/settings")
def put_settings(body: SettingsIn, request: Request, db: Session = Depends(get_db),
                 user: User = Depends(require_admin)) -> dict[str, Any]:
    try:
        value = S.set_settings(db, body.model_dump())
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    audit_logger.record(db, action="image_files.settings.update", actor=user, target_type="app_setting", target_id=S.SETTINGS_KEY,
                        details={"max_image_mb": body.max_image_mb, "max_file_mb": body.max_file_mb,
                                 "registries": [{"host": r["host"], "url": r["url"], "user": r["user"], "verify_tls": r["verify_tls"]}
                                                for r in value["registries"]]}, request=request)
    return S.public(value)
