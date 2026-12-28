"""문서 허브 색인 — `/documents` 한 표의 데이터(`services/doc_index.py`)."""
from __future__ import annotations

from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.auth.deps import get_cluster_scope, get_tenant_scope
from app.database import get_db
from app.services import doc_index
from app.services.cluster_access import ClusterScope
from app.services.tenant_scope import TenantScope

router = APIRouter(prefix="/docs/index", tags=["doc-index"])


@router.get("")
def list_doc_index(
    q: Optional[str] = Query(None, max_length=200),
    kind: Optional[str] = Query(None, description="쉼표 구분 종류. 비우면 트렌드를 뺀 전체"),
    state: Optional[Literal["problem", "ok"]] = None,
    offset: int = Query(0, ge=0),
    limit: int = Query(200, ge=1, le=1000),
    db: Session = Depends(get_db),
    ts: TenantScope = Depends(get_tenant_scope),
    cs: ClusterScope = Depends(get_cluster_scope),
):
    kinds = tuple(k for k in (kind or "").split(",") if k) or doc_index.DEFAULT_KINDS
    unknown = [k for k in kinds if k not in doc_index.ADAPTERS]
    if unknown:
        raise HTTPException(status_code=422, detail=f"알 수 없는 문서 종류: {', '.join(unknown)}")
    rows = doc_index.collect(db, ts, cs, kinds=kinds, q=q)
    problems = sum(1 for r in rows if r["problem"])
    if state == "problem":
        rows = [r for r in rows if r["problem"]]
    elif state == "ok":
        rows = [r for r in rows if not r["problem"]]
    return {"items": rows[offset:offset + limit], "total": len(rows), "problems": problems}


@router.get("/summary")
def doc_index_summary(
    db: Session = Depends(get_db),
    ts: TenantScope = Depends(get_tenant_scope),
    cs: ClusterScope = Depends(get_cluster_scope),
):
    return doc_index.summary(db, ts, cs)


@router.get("/{kind}/{doc_id}")
def doc_detail(
    kind: str,
    doc_id: str,
    db: Session = Depends(get_db),
    ts: TenantScope = Depends(get_tenant_scope),
    cs: ClusterScope = Depends(get_cluster_scope),
):
    row = doc_index.detail(db, ts, cs, kind, doc_id)
    if row is None:
        raise HTTPException(status_code=404, detail="문서를 찾을 수 없습니다.")
    return row


@router.get("/{kind}/{doc_id}/related")
def doc_related(
    kind: str,
    doc_id: str,
    db: Session = Depends(get_db),
    ts: TenantScope = Depends(get_tenant_scope),
    cs: ClusterScope = Depends(get_cluster_scope),
):
    return {"items": doc_index.related(db, ts, cs, kind, doc_id)}
