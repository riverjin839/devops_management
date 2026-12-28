"""차트메이커 API — `/chart-maker`.

스펙 → 차트 데이터 변환은 화면(``chart-maker/src/resolve``)이 하고, 이 라우터는 두 가지만 맡는다.

1. **원본 조회(읽기 전용)** — 등록된 클러스터의 Prometheus(`/clusters/{id}/prom/*`)와 K8S 목록
   (`/clusters/{id}/k8s/{kind}`, 차트가 읽는 필드만), 지식 허브 운영 가이드(`/docs`).
   모두 클러스터 **읽기** 권한(``services/cluster_access.py``)을 먼저 확인한다. PEP 의 클러스터 권한은 클러스터 단위라
   읽기 권한이 있으면 네임스페이스 전체를 본다(스펙의 namespaces 는 범위 좁히기일 뿐 권한이 아니다).
2. **저장** — 스펙 JSON 과 버전 이력(``chart_maker_charts``·``chart_maker_versions``). 저장은 ``base_version`` 과 함께
   보내고 다른 사람이 먼저 저장했으면 409. 목록은 클러스터 가시 범위를 따른다(문서 차트는 모두에게).

Prometheus 라벨·K8S 객체 키는 그대로여야 하므로(화면 axios 의 camelCase 변환 대상이 아님) 화면은 이 응답을 문자열로
받아 직접 파싱한다 — ``frontend/src/services/api.ts`` ``chartMakerApi``.
"""
from __future__ import annotations

import json
from datetime import datetime
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth.deps import get_cluster_scope, get_current_user, get_tenant_scope, require_operator
from app.database import get_db
from app.models.chart_maker import ChartMakerChart, ChartMakerVersion
from app.models.cluster import Cluster
from app.models.node_metric import NodeMetricState
from app.models.user import User
from app.models.work_guide import WorkGuide
from app.services.guide_access import filter_visible
from app.services import audit_logger
from app.services.chart_maker import (
    KINDS, MAX_DOCS, ChartSourceError, guides_to_docs, list_k8s, prom_call, prometheus_url_for,
)
from app.services.cluster_access import ClusterScope, require_cluster_access
from app.services.node_metrics import query as node_query
from app.services.tenant_scope import TenantScope

router = APIRouter(prefix="/chart-maker", tags=["chart-maker"])

CHART_KINDS = ("gantt", "candlestick", "dualAxis", "residual", "horizon", "dendrogram", "arc", "chord", "cartogram")
MAX_VERSIONS = 100
MAX_SPEC_BYTES = 256 * 1024
# Prometheus 한 시계열 최대 포인트(11,000) — 화면도 같은 한도로 step 을 늘린다
MAX_POINTS = 11_000


class PromQuery(BaseModel):
    expr: str = Field(min_length=1, max_length=4000)
    time: Optional[float] = None           # 초 (Prometheus 와 같은 단위)


class PromRangeQuery(BaseModel):
    expr: str = Field(min_length=1, max_length=4000)
    start: float
    end: float
    step: float = Field(gt=0)


class SaveBody(BaseModel):
    spec: dict[str, Any]
    message: Optional[str] = Field(default=None, max_length=200)
    base_version: Optional[int] = Field(default=None, ge=1)


# ── 공용 ─────────────────────────────────────────────────────────────────────
def _who(user: User) -> str:
    return getattr(user, "username", None) or str(user.id)


def _cluster(db: Session, user: User, cluster_id: UUID) -> Cluster:
    require_cluster_access(db, user, cluster_id, "read")
    c = db.query(Cluster).filter(Cluster.id == cluster_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="클러스터를 찾을 수 없습니다")
    return c


def _source_error(e: ChartSourceError) -> HTTPException:
    return HTTPException(status_code=e.status, detail=e.message)


def _raw(obj: Any, status_code: int = 200):
    """키를 그대로 두는 응답 — FastAPI 기본 직렬화와 같지만 의도를 드러내려고 분리."""
    from fastapi.responses import JSONResponse

    return JSONResponse(content=obj, status_code=status_code)


def _uses_cluster(spec: dict) -> bool:
    """문서만 쓰는 차트(아크 · 문서 유사도 덴드로그램)는 클러스터가 필요 없다."""
    if spec.get("chart") == "arc":
        return False
    if spec.get("chart") == "dendrogram" and (spec.get("source") or {}).get("kind") == "documents":
        return False
    return True


def _check_spec(db: Session, user: User, spec: dict) -> Optional[UUID]:
    """저장 전 최소 검사 — 형식 전체 검증은 화면(zod)이 한다. 반환: 스펙이 가리키는 클러스터 id."""
    if len(json.dumps(spec, ensure_ascii=False).encode()) > MAX_SPEC_BYTES:
        raise HTTPException(status_code=413, detail=f"스펙이 너무 큽니다 (최대 {MAX_SPEC_BYTES // 1024:,}KB)")
    if spec.get("chart") not in CHART_KINDS:
        raise HTTPException(status_code=422, detail=f"알 수 없는 차트 유형: {spec.get('chart')}")
    title = spec.get("title")
    if not isinstance(title, str) or not title.strip():
        raise HTTPException(status_code=422, detail="제목이 필요합니다")
    if not _uses_cluster(spec):
        return None
    name = spec.get("cluster")
    c = db.query(Cluster).filter(Cluster.name == name).first() if isinstance(name, str) else None
    if not c:
        raise HTTPException(status_code=422, detail=f"등록되지 않은 클러스터입니다: {name}")
    require_cluster_access(db, user, c.id, "read")
    return c.id


def _summary(c: ChartMakerChart, cluster_name: Optional[str] = None) -> dict:
    return {
        "id": str(c.id), "title": c.title, "chart": c.chart, "cluster_id": str(c.cluster_id) if c.cluster_id else None,
        "cluster_name": cluster_name, "version": c.version, "created_by": c.created_by, "updated_by": c.updated_by,
        "created_at": c.created_at.isoformat() if c.created_at else None,
        "updated_at": c.updated_at.isoformat() if c.updated_at else None,
    }


def _full(db: Session, c: ChartMakerChart) -> dict:
    name = db.query(Cluster.name).filter(Cluster.id == c.cluster_id).scalar() if c.cluster_id else None
    return {**_summary(c, name), "spec": c.spec, "versions": _versions(db, c.id)}


def _get(db: Session, chart_id: UUID, scope: ClusterScope, *, lock: bool = False) -> ChartMakerChart:
    q = db.query(ChartMakerChart).filter(ChartMakerChart.id == chart_id)
    if lock:
        q = q.with_for_update()
    c = q.first()
    if not c or not scope.visible(c.cluster_id):
        raise HTTPException(status_code=404, detail="차트를 찾을 수 없습니다")
    return c


def _versions(db: Session, chart_id: UUID) -> list[dict]:
    rows = (db.query(ChartMakerVersion).filter(ChartMakerVersion.chart_id == chart_id)
            .order_by(ChartMakerVersion.version.desc()).all())
    return [{"version": v.version, "message": v.message, "author": v.author,
             "created_at": v.created_at.isoformat() if v.created_at else None} for v in rows]


def _add_version(db: Session, c: ChartMakerChart, spec: dict, message: Optional[str], author: str) -> None:
    db.add(ChartMakerVersion(chart_id=c.id, version=c.version, spec=spec, message=message, author=author))
    db.flush()
    keep = [v for (v,) in db.query(ChartMakerVersion.id).filter(ChartMakerVersion.chart_id == c.id)
            .order_by(ChartMakerVersion.version.desc()).limit(MAX_VERSIONS).all()]
    if keep:
        db.query(ChartMakerVersion).filter(ChartMakerVersion.chart_id == c.id, ChartMakerVersion.id.notin_(keep)) \
            .delete(synchronize_session=False)


# ── 화면 설정 ────────────────────────────────────────────────────────────────
@router.get("/meta")
def meta(db: Session = Depends(get_db), scope: ClusterScope = Depends(get_cluster_scope),
         user: User = Depends(get_current_user)):
    clusters = scope.apply(db.query(Cluster), Cluster.id).order_by(Cluster.seq, Cluster.name).all()
    reporting = {cid for (cid,) in db.query(NodeMetricState.cluster_id).distinct()}
    return {
        "user": _who(user),
        "can_delete": user.role in ("admin", "operator"),
        "doc_sources": ["pep"],
        "clusters": [{"id": str(c.id), "name": c.name, "prometheus": bool(c.prometheus_enabled),
                      "kubeconfig": bool(c.kubeconfig_content or c.kubeconfig_path),
                      "node_metrics": c.id in reporting} for c in clusters],
    }


# ── 원본 조회 ────────────────────────────────────────────────────────────────
def _check_steps(body: PromRangeQuery) -> None:
    if body.end <= body.start:
        raise HTTPException(status_code=422, detail="end 는 start 보다 뒤여야 합니다")
    if (body.end - body.start) / body.step > MAX_POINTS:
        raise HTTPException(status_code=422, detail=f"기간 ÷ 간격이 {MAX_POINTS:,}점을 넘습니다 — 간격을 늘리세요")


@router.post("/clusters/{cluster_id}/node-metrics/query")
def node_metric_query(cluster_id: UUID, body: PromQuery, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    c = _cluster(db, user, cluster_id)
    try:
        return _raw(node_query.query_instant(db, c.id, body.expr, body.time))
    except node_query.QueryError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e


@router.post("/clusters/{cluster_id}/node-metrics/query_range")
def node_metric_query_range(cluster_id: UUID, body: PromRangeQuery, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    _check_steps(body)
    c = _cluster(db, user, cluster_id)
    try:
        return _raw(node_query.query_range(db, c.id, body.expr, body.start, body.end, body.step))
    except node_query.QueryError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e


@router.post("/clusters/{cluster_id}/prom/query")
def prom_query(cluster_id: UUID, body: PromQuery, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    c = _cluster(db, user, cluster_id)
    try:
        params = {"query": body.expr, **({"time": str(body.time)} if body.time else {})}
        return _raw(prom_call(prometheus_url_for(c), "api/v1/query", params))
    except ChartSourceError as e:
        raise _source_error(e) from e


@router.post("/clusters/{cluster_id}/prom/query_range")
def prom_query_range(cluster_id: UUID, body: PromRangeQuery, db: Session = Depends(get_db),
                     user: User = Depends(get_current_user)):
    _check_steps(body)
    c = _cluster(db, user, cluster_id)
    try:
        params = {"query": body.expr, "start": str(body.start), "end": str(body.end), "step": str(body.step)}
        return _raw(prom_call(prometheus_url_for(c), "api/v1/query_range", params))
    except ChartSourceError as e:
        raise _source_error(e) from e


@router.get("/clusters/{cluster_id}/k8s/{kind}")
def k8s_list(cluster_id: UUID, kind: str,
             namespaces: Optional[str] = Query(None, max_length=2000, description="쉼표 구분. 비우면 전체"),
             label_selector: Optional[str] = Query(None, max_length=500),
             db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    if kind not in KINDS:
        raise HTTPException(status_code=404, detail=f"지원하지 않는 종류: {kind}")
    c = _cluster(db, user, cluster_id)
    from app.services.k8s_client_pool import K8sClientError, get_api_client

    try:
        api = get_api_client(c)
    except K8sClientError as e:
        raise HTTPException(status_code=409, detail=f"클러스터 '{c.name}' kubeconfig 를 쓸 수 없습니다: {e}") from e
    ns = [n.strip() for n in (namespaces or "").split(",") if n.strip()]
    try:
        return _raw(list_k8s(api, kind, ns, label_selector=label_selector))
    except ChartSourceError as e:
        raise _source_error(e) from e


@router.get("/docs")
def docs(source: str = Query("pep"), scope_filter: Optional[str] = Query(None, alias="scope", max_length=100),
         db: Session = Depends(get_db), scope: TenantScope = Depends(get_tenant_scope)):
    """지식 허브 운영 가이드 → 문서 차트 입력(``ParsedDoc``). scope = 분류(category). 보관(archived) 문서는 뺀다."""
    if source != "pep":
        raise HTTPException(status_code=400, detail=f"PEP 화면에서는 문서 원천 'pep'(지식 허브)만 씁니다: {source}")
    q = filter_visible(scope, db.query(WorkGuide)).filter(
        (WorkGuide.status.is_(None)) | (WorkGuide.status != "archived"))
    if scope_filter:
        q = q.filter(WorkGuide.category == scope_filter)
    rows = q.order_by(WorkGuide.updated_at.desc()).limit(MAX_DOCS + 1).all()
    if len(rows) > MAX_DOCS:
        raise HTTPException(status_code=422, detail=f"문서가 {MAX_DOCS:,}건을 넘습니다 — 범위(분류)를 좁혀 주세요")
    return _raw({"docs": guides_to_docs(rows)})


# ── 저장된 차트 ──────────────────────────────────────────────────────────────
@router.get("/charts")
def list_charts(q: Optional[str] = Query(None, max_length=200), db: Session = Depends(get_db),
                scope: ClusterScope = Depends(get_cluster_scope)):
    query = scope.apply(db.query(ChartMakerChart, Cluster.name).outerjoin(Cluster, Cluster.id == ChartMakerChart.cluster_id),
                        ChartMakerChart.cluster_id, nullable=True)
    if q and q.strip():
        query = query.filter(ChartMakerChart.title.ilike(f"%{q.strip()}%"))
    rows = query.order_by(ChartMakerChart.updated_at.desc()).limit(500).all()
    return [_summary(c, name) for c, name in rows]


@router.post("/charts", status_code=status.HTTP_201_CREATED)
def create_chart(body: SaveBody, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    cid = _check_spec(db, user, body.spec)
    who = _who(user)
    c = ChartMakerChart(title=body.spec["title"].strip()[:200], chart=body.spec["chart"], cluster_id=cid, spec=body.spec,
                        version=1, created_by=who, updated_by=who)
    db.add(c)
    db.flush()
    _add_version(db, c, body.spec, body.message, who)
    db.commit()
    db.refresh(c)
    audit_logger.record(db, action="chart_maker.create", actor=user, target_type="chart_maker_chart", target_id=c.id,
                        details={"title": c.title, "chart": c.chart}, request=request)
    return _raw(_full(db, c), status.HTTP_201_CREATED)


@router.get("/charts/{chart_id}")
def get_chart(chart_id: UUID, db: Session = Depends(get_db), scope: ClusterScope = Depends(get_cluster_scope)):
    c = _get(db, chart_id, scope)
    return _raw(_full(db, c))


@router.get("/charts/{chart_id}/versions/{version}")
def get_version(chart_id: UUID, version: int, db: Session = Depends(get_db),
                scope: ClusterScope = Depends(get_cluster_scope)):
    _get(db, chart_id, scope)
    v = db.query(ChartMakerVersion).filter(ChartMakerVersion.chart_id == chart_id, ChartMakerVersion.version == version).first()
    if not v:
        raise HTTPException(status_code=404, detail=f"버전 {version} 이 없습니다 (최근 {MAX_VERSIONS}개만 보관)")
    return _raw({"version": v.version, "message": v.message, "author": v.author,
                 "created_at": v.created_at.isoformat() if v.created_at else None, "spec": v.spec})


@router.put("/charts/{chart_id}")
def update_chart(chart_id: UUID, body: SaveBody, db: Session = Depends(get_db),
                 scope: ClusterScope = Depends(get_cluster_scope), user: User = Depends(get_current_user)):
    if body.base_version is None:
        raise HTTPException(status_code=422, detail="base_version 이 필요합니다")
    c = _get(db, chart_id, scope, lock=True)
    if c.version != body.base_version:
        raise HTTPException(status_code=409, detail=(
            f"다른 사람이 먼저 저장했습니다 (지금 v{c.version}, 편집 시작 v{body.base_version}) — 새로 불러온 뒤 다시 저장하세요"))
    c.cluster_id = _check_spec(db, user, body.spec)
    who = _who(user)
    c.title = body.spec["title"].strip()[:200]
    c.chart = body.spec["chart"]
    c.spec = body.spec
    c.version = c.version + 1
    c.updated_by = who
    c.updated_at = datetime.utcnow()
    _add_version(db, c, body.spec, body.message, who)
    db.commit()
    db.refresh(c)
    return _raw(_full(db, c))


@router.delete("/charts/{chart_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_chart(chart_id: UUID, request: Request, db: Session = Depends(get_db),
                 scope: ClusterScope = Depends(get_cluster_scope), user: User = Depends(require_operator)):
    c = _get(db, chart_id, scope)
    details = {"title": c.title, "chart": c.chart, "version": c.version}
    db.delete(c)
    db.commit()
    audit_logger.record(db, action="chart_maker.delete", actor=user, target_type="chart_maker_chart", target_id=chart_id,
                        details=details, request=request)
