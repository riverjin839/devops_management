"""Helm 릴리스 — 목록·리비전·values·리비전 비교(읽기)와 롤백(쓰기).

읽기는 helm 바이너리 없이 릴리스 저장소를 K8S API 로 읽는다(``services/helm_releases.py``).
롤백만 helm CLI 를 쓴다 — 리비전 번호·훅·저장소 갱신을 helm 과 같게 하려면 helm 이 해야 한다.
helm 이 없으면 롤백만 503 이고 나머지는 그대로 동작한다.
"""
from __future__ import annotations

import os
import shutil
import subprocess
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth.deps import require_operator
from app.database import get_db
from app.models import Cluster, User
from app.services import audit_logger
from app.services import helm_releases as H
from app.services.k8s_client_pool import K8sClientError, get_api_client
from app.services.kubeconfig import ensure_kubeconfig_file

router = APIRouter(prefix="/k8s", tags=["k8s-helm"])

_ROLLBACK_TIMEOUT = 120


def _require_cluster(cluster_id: UUID, db: Session) -> Cluster:
    c = db.query(Cluster).filter(Cluster.id == cluster_id).first()
    if c is None:
        raise HTTPException(status_code=404, detail="Cluster not found")
    return c


def _read(cluster: Cluster, fn: Any, *args: Any) -> Any:
    try:
        return fn(get_api_client(cluster), *args)
    except K8sClientError as exc:
        raise HTTPException(status_code=502, detail=str(exc)[:300]) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"helm 릴리스 조회 실패: {str(exc)[:300]}") from exc


def _history(cluster: Cluster, namespace: str, name: str) -> list[dict[str, Any]]:
    revs = _read(cluster, H.history, namespace, name)
    if not revs:
        raise HTTPException(status_code=404, detail=f"helm 릴리스 {namespace}/{name} 이(가) 없습니다.")
    return revs


def _revision(revs: list[dict[str, Any]], revision: int | None) -> dict[str, Any]:
    if revision is None:
        return revs[0]
    for r in revs:
        if r.get("version") == revision:
            return r
    raise HTTPException(status_code=404, detail=f"리비전 {revision} 이(가) 없습니다(보관된 리비전만 볼 수 있습니다).")


@router.get("/{cluster_id}/helm/releases")
def list_helm_releases(cluster_id: UUID, namespace: str | None = None, db: Session = Depends(get_db)):
    items = _read(_require_cluster(cluster_id, db), H.list_releases, namespace)
    return {"count": len(items), "items": items}


@router.get("/{cluster_id}/helm/releases/{namespace}/{name}/history")
def helm_release_history(cluster_id: UUID, namespace: str, name: str, db: Session = Depends(get_db)):
    items = [H.summary(r) for r in _history(_require_cluster(cluster_id, db), namespace, name)]
    return {"count": len(items), "items": items}


@router.get("/{cluster_id}/helm/releases/{namespace}/{name}/values")
def helm_release_values(cluster_id: UUID, namespace: str, name: str, revision: int | None = None,
                        db: Session = Depends(get_db)):
    """사용자 지정 values(YAML). ``revision`` 을 주지 않으면 최신 리비전."""
    rel = _revision(_history(_require_cluster(cluster_id, db), namespace, name), revision)
    return {"name": name, "namespace": namespace, "revision": rel.get("version"), "yaml": H.values_yaml(rel)}


@router.get("/{cluster_id}/helm/releases/{namespace}/{name}/diff")
def helm_release_diff(cluster_id: UUID, namespace: str, name: str,
                      from_rev: int = Query(..., alias="from"), to_rev: int = Query(..., alias="to"),
                      db: Session = Depends(get_db)):
    revs = _history(_require_cluster(cluster_id, db), namespace, name)
    return H.diff_revisions(_revision(revs, from_rev), _revision(revs, to_rev))


class RollbackBody(BaseModel):
    revision: int = Field(..., ge=1)


@router.post("/{cluster_id}/helm/releases/{namespace}/{name}/rollback")
def helm_release_rollback(cluster_id: UUID, namespace: str, name: str, body: RollbackBody,
                          db: Session = Depends(get_db), user: User = Depends(require_operator)):
    cluster = _require_cluster(cluster_id, db)
    revs = _history(cluster, namespace, name)
    _revision(revs, body.revision)
    current = revs[0].get("version")
    if body.revision == current:
        raise HTTPException(status_code=409, detail=f"리비전 {current} 이(가) 이미 현재 리비전입니다.")
    helm_bin = shutil.which("helm")
    if not helm_bin:
        raise HTTPException(status_code=503, detail="백엔드 이미지에 helm 이 없어 롤백할 수 없습니다(이미지 빌드 HELM_VERSION·HELM_MIRROR_URL).")
    kc = ensure_kubeconfig_file(cluster)
    if not kc or not os.path.exists(kc):
        raise HTTPException(status_code=422, detail="kubeconfig 가 등록되지 않은 클러스터입니다.")
    cmd = [helm_bin, "rollback", name, str(body.revision), "-n", namespace, "--kubeconfig", kc]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=_ROLLBACK_TIMEOUT)
    except subprocess.TimeoutExpired as exc:
        raise HTTPException(status_code=504, detail=f"helm rollback 이 {_ROLLBACK_TIMEOUT}초 안에 끝나지 않았습니다.") from exc
    ok = proc.returncode == 0
    audit_logger.record(db, action="helm.rollback", actor=user, target_type="helm_release",
                        target_id=f"{cluster.name}/{namespace}/{name}",
                        details={"from": current, "to": body.revision, "ok": ok,
                                 "error": None if ok else (proc.stderr or proc.stdout)[:500]})
    if not ok:
        raise HTTPException(status_code=502, detail=f"helm rollback 실패: {(proc.stderr or proc.stdout).strip()[:300]}")
    return {"ok": True, "from": current, "to": body.revision, "output": proc.stdout.strip()[:2000]}
