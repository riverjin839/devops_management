"""K8S 리소스 변경 이력·관계 — 클러스터 화면 「변경」 뷰와 상세 서랍 「관계」「변경」 탭.

경로의 ``cluster_id`` 는 마운트 의존성(``enforce_cluster_access``)이 read(GET)/operate(POST·PUT)를 판정한다.
설정 저장은 admin. 수집은 Celery(``collect_k8s_changes_one``) — 「지금 수집」은 큐에 넣기만 한다.
"""
from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from kubernetes import client as k8s
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.auth.deps import get_current_user, require_admin, require_operator
from app.database import get_db
from app.models import Cluster
from app.models.k8s_change import K8sResourceChange
from app.models.user import User
from app.services import audit_logger
from app.services.cluster_access import has_cluster_access
from app.services.k8s_changes import collect as C
from app.services.k8s_changes import compare as X
from app.services.k8s_changes import relations as R
from app.services.k8s_client_pool import K8sClientError, get_api_client

router = APIRouter(tags=["k8s-changes"])

_MAX_ROWS = 500


def _cluster(db: Session, cluster_id: UUID) -> Cluster:
    c = db.query(Cluster).filter(Cluster.id == cluster_id).first()
    if c is None:
        raise HTTPException(status_code=404, detail="클러스터를 찾을 수 없습니다.")
    return c


def _row(c: K8sResourceChange, with_diff: bool) -> dict[str, Any]:
    out = {
        "id": str(c.id), "kind": c.kind, "namespace": c.namespace, "name": c.name, "action": c.action,
        "summary": c.summary, "manager": c.manager, "detected_at": c.detected_at.isoformat() + "Z",
        "diff_count": len(c.diff or []),
    }
    if with_diff:
        out["diff"] = c.diff or []
    return out


def _warning_events(cluster: Cluster, since: datetime, namespaces: list[str]) -> dict[str, Any]:
    """경고 이벤트(라이브 LIST) — 실패해도 변경 목록은 그대로 보이게 사유만 돌려준다(fail-safe)."""
    try:
        v1 = k8s.CoreV1Api(get_api_client(cluster))
        resp = v1.list_event_for_all_namespaces(field_selector="type=Warning", limit=1000,
                                                 _preload_content=False, _request_timeout=(5, 20))
        items = json.loads(resp.data).get("items") or []
    except Exception as exc:  # noqa: BLE001
        return {"items": [], "error": f"경고 이벤트 조회 실패: {str(exc)[:200]}"}
    out = []
    for ev in items:
        ts = ev.get("lastTimestamp") or ev.get("eventTime") or (ev.get("metadata") or {}).get("creationTimestamp")
        if not ts:
            continue
        at = datetime.fromisoformat(ts.replace("Z", "+00:00")).replace(tzinfo=None)
        obj = ev.get("involvedObject") or {}
        ns = obj.get("namespace") or ""
        if at < since or (namespaces and ns not in namespaces):
            continue
        out.append({"kind": obj.get("kind") or "", "namespace": ns, "name": obj.get("name") or "",
                    "reason": ev.get("reason") or "", "message": (ev.get("message") or "")[:500],
                    "count": ev.get("count") or 1, "at": at.isoformat() + "Z"})
    out.sort(key=lambda e: e["at"], reverse=True)
    return {"items": out[:_MAX_ROWS], "error": None}


@router.get("/k8s/{cluster_id}/changes")
def list_changes(
    cluster_id: UUID,
    hours: int = Query(24, ge=1, le=24 * 400),
    namespace: Optional[str] = Query(None, description="쉼표로 여러 개"),
    kind: Optional[str] = Query(None, description="쉼표로 여러 개"),
    q: Optional[str] = Query(None, max_length=200),
    events: bool = False,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    cluster = _cluster(db, cluster_id)
    since = datetime.utcnow() - timedelta(hours=hours)
    nss = [s for s in (namespace or "").split(",") if s]
    kinds = [s for s in (kind or "").split(",") if s]
    qry = db.query(K8sResourceChange).filter(K8sResourceChange.cluster_id == cluster.id,
                                             K8sResourceChange.detected_at >= since)
    if nss:
        qry = qry.filter(K8sResourceChange.namespace.in_(nss))
    if kinds:
        qry = qry.filter(K8sResourceChange.kind.in_(kinds))
    if q:
        qry = qry.filter(K8sResourceChange.name.ilike(f"%{q}%"))
    rows = qry.order_by(K8sResourceChange.detected_at.desc()).limit(_MAX_ROWS + 1).all()
    last_run = C.get_state(db).get(str(cluster.id))
    body: dict[str, Any] = {
        "items": [_row(r, True) for r in rows[:_MAX_ROWS]],
        "truncated": len(rows) > _MAX_ROWS,
        "last_collected_at": datetime.fromtimestamp(last_run, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ") if last_run else None,
        "watching": C.watched(C.get_settings(db), cluster),
    }
    if events:
        ev = _warning_events(cluster, since, nss)
        body["events"], body["events_error"] = ev["items"], ev["error"]
    return body


@router.get("/k8s/{cluster_id}/changes/{kind}/{namespace}/{name}")
def resource_changes(cluster_id: UUID, kind: str, namespace: str, name: str, limit: int = Query(50, ge=1, le=200),
                     db: Session = Depends(get_db)) -> dict[str, Any]:
    ns = "" if namespace in ("-", "_cluster") else namespace
    rows = (db.query(K8sResourceChange)
            .filter(K8sResourceChange.cluster_id == cluster_id, K8sResourceChange.kind == kind,
                    K8sResourceChange.namespace == ns, K8sResourceChange.name == name)
            .order_by(K8sResourceChange.detected_at.desc()).limit(limit).all())
    return {"items": [_row(r, True) for r in rows], "watched": kind in C.get_settings(db)["kinds"]}


@router.get("/k8s/{cluster_id}/resources/{kind}/{namespace}/{name}/relations")
def resource_relations(cluster_id: UUID, kind: str, namespace: str, name: str,
                       db: Session = Depends(get_db)) -> dict[str, Any]:
    if kind not in R.SUPPORTED:
        return {"groups": [], "supported": False}
    cluster = _cluster(db, cluster_id)
    try:
        groups = R.load(get_api_client(cluster), kind, namespace, name)
    except K8sClientError as exc:
        raise HTTPException(status_code=502, detail=str(exc)[:300]) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"관계 조회 실패: {str(exc)[:300]}") from exc
    return {"groups": groups, "supported": True}


@router.get("/k8s/{cluster_id}/resources/{kind}/{namespace}/{name}/compare")
def resource_compare(cluster_id: UUID, kind: str, namespace: str, name: str,
                     db: Session = Depends(get_db), user: User = Depends(get_current_user)) -> dict[str, Any]:
    """다른 클러스터의 같은 리소스와 비교. 볼 권한이 없는 클러스터는 빼고, 클러스터별 실패는 그 행에만 남긴다."""
    if kind not in X.SUPPORTED:
        return {"supported": False, "items": [], "ignored": X.ENV_PATHS_LABEL}
    base_cluster = _cluster(db, cluster_id)
    others = [c for c in db.query(Cluster).order_by(Cluster.name).all()
              if c.id != base_cluster.id and (c.kubeconfig_content or c.kubeconfig_path)
              and has_cluster_access(db, user, c.id, "read")]
    truncated = len(others) > X.MAX_TARGETS
    others = others[:X.MAX_TARGETS]
    try:
        base = X.read_normalized(get_api_client(base_cluster), kind, namespace, name)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"기준 리소스 조회 실패: {str(exc)[:300]}") from exc
    if base is None:
        raise HTTPException(status_code=404, detail=f"{kind}/{namespace}/{name} 이(가) 이 클러스터에 없습니다.")
    results = X.compare(base, {str(c.id): (lambda c=c: X.read_normalized(get_api_client(c), kind, namespace, name))
                               for c in others})
    items = [{"cluster_id": str(c.id), "cluster_name": c.name, **results[str(c.id)]} for c in others]
    return {"supported": True, "items": items, "truncated": truncated, "ignored": X.ENV_PATHS_LABEL}


@router.post("/k8s/{cluster_id}/changes/collect", status_code=202)
def collect_now(cluster_id: UUID, db: Session = Depends(get_db), user: User = Depends(require_operator)) -> dict[str, Any]:
    from app.celery_app import collect_k8s_changes_one

    cluster = _cluster(db, cluster_id)
    try:
        collect_k8s_changes_one.delay(str(cluster.id))
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=503, detail=f"작업 큐에 넣지 못했습니다: {str(exc)[:200]}") from exc
    audit_logger.record(db, action="k8s_changes.collect", actor=user, target_type="cluster", target_id=str(cluster.id),
                        details={"cluster": cluster.name})
    return {"queued": True}


@router.get("/k8s-changes/settings")
def get_settings(db: Session = Depends(get_db)) -> dict[str, Any]:
    return {**C.get_settings(db), "available_kinds": list(C.KINDS)}


class SettingsPatch(BaseModel):
    enabled: Optional[bool] = None
    interval_min: Optional[int] = None
    kinds: Optional[list[str]] = None
    exclude_namespaces: Optional[list[str]] = None
    cluster_ids: Optional[list[str]] = None
    max_objects_per_kind: Optional[int] = None
    retention_days: Optional[int] = None


@router.put("/k8s-changes/settings")
def put_settings(body: SettingsPatch, db: Session = Depends(get_db), user: User = Depends(require_admin)) -> dict[str, Any]:
    saved = C.set_settings(db, body.model_dump(exclude_none=True))
    audit_logger.record(db, action="k8s_changes.settings", actor=user, target_type="app_setting", target_id=C.SETTINGS_KEY,
                        details=saved)
    return {**saved, "available_kinds": list(C.KINDS)}
