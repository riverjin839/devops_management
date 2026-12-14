"""시트(Excel 호환 표 문서) API — `/sheets`.

- 저장은 문서 전체(탭 목록)를 ``base_version`` 과 함께 보낸다 — 다른 사람이 먼저 저장했으면 409.
  저장 직전 내용은 ``sheet_versions`` 에 남아 「버전」에서 되돌릴 수 있다.
- xlsx·csv 가져오기는 ``dry_run`` 으로 먼저 호환 보고서(빠지는 것 목록)를 보여 주고, 확인 후 만든다.
- 실행 로그 화면은 없다(CLAUDE.md riverjin839 요청) — 실패는 구체적 사유(시트·셀 위치)를 담은 4xx detail 로 돌려주고
  화면이 오류 토스트로 띄운다.
"""
from __future__ import annotations

import io
import os
import re
from datetime import datetime
from typing import Any, Literal, Optional
from urllib.parse import quote
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import func
from sqlalchemy.orm import Session
from typing_extensions import Annotated

from app.auth.deps import get_current_user, get_tenant_scope, require_operator
from app.database import get_db
from app.models.sheet import SheetDoc, SheetTab, SheetVersion
from app.models.user import User
from app.services import audit_logger
from app.services.spreadsheet.model import (
    MAX_UPLOAD_BYTES, MAX_VERSIONS, SheetFormatError, empty_tab, normalize_tabs,
)
from app.services.spreadsheet.xlsx_io import export_csv, export_xlsx, import_csv, import_xlsx
from app.services.tenant_scope import TenantScope

router = APIRouter(prefix="/sheets", tags=["sheets"])

Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]


class SheetCreate(BaseModel):
    title: Title
    tenant_id: Optional[UUID] = None


class SheetUpdate(BaseModel):
    title: Optional[Title] = None
    tenant_id: Optional[UUID] = None


class SheetContent(BaseModel):
    base_version: int = Field(ge=1)
    tabs: list[dict[str, Any]]


# ── 공용 ─────────────────────────────────────────────────────────────────────
def _who(user: User) -> str:
    return getattr(user, "username", None) or str(user.id)


def _get(db: Session, doc_id: UUID, scope: TenantScope, *, lock: bool = False) -> SheetDoc:
    q = db.query(SheetDoc).filter(SheetDoc.id == doc_id)
    if lock:
        q = q.with_for_update()
    d = q.first()
    if not d or not scope.visible(d.tenant_id):
        raise HTTPException(status_code=404, detail="시트 문서를 찾을 수 없습니다")
    return d


def _tab_dict(t: SheetTab) -> dict:
    return {
        "id": str(t.id), "name": t.name, "position": t.position, "hidden": t.hidden,
        "cells": t.cells or [], "styles": t.styles or [], "col_widths": t.col_widths or {},
        "row_heights": t.row_heights or {}, "merges": t.merges or [], "freeze": t.freeze or {"rows": 0, "cols": 0},
    }


def _summary(d: SheetDoc, cell_count: int | None = None, tab_count: int | None = None) -> dict:
    return {
        "id": str(d.id), "title": d.title, "tenant_id": str(d.tenant_id) if d.tenant_id else None,
        "source": d.source, "source_filename": d.source_filename, "owner": d.owner, "updated_by": d.updated_by,
        "version": d.version, "compat_warnings": d.compat_warnings or [],
        "created_at": d.created_at.isoformat() if d.created_at else None,
        "updated_at": d.updated_at.isoformat() if d.updated_at else None,
        "tab_count": tab_count if tab_count is not None else len(d.tabs),
        "cell_count": cell_count if cell_count is not None else sum(len(t.cells or []) for t in d.tabs),
    }


def _full(d: SheetDoc) -> dict:
    out = _summary(d)
    out["tabs"] = [_tab_dict(t) for t in d.tabs]
    return out


def _replace_tabs(db: Session, d: SheetDoc, tabs: list[dict]) -> None:
    for t in list(d.tabs):
        db.delete(t)
    db.flush()
    d.tabs = [
        SheetTab(name=t["name"], position=i, hidden=t["hidden"], cells=t["cells"], styles=t["styles"],
                 col_widths=t["col_widths"], row_heights=t["row_heights"], merges=t["merges"], freeze=t["freeze"])
        for i, t in enumerate(tabs)
    ]


def _snapshot(db: Session, d: SheetDoc, author: str) -> None:
    """현재 내용을 버전으로 남기고 오래된 버전을 정리한다."""
    db.add(SheetVersion(
        doc_id=d.id, version=d.version, title=d.title, author=d.updated_by or author,
        snapshot={"tabs": [{k: v for k, v in _tab_dict(t).items() if k not in ("id", "position")} for t in d.tabs]},
    ))
    db.flush()
    keep = [v for (v,) in db.query(SheetVersion.id).filter(SheetVersion.doc_id == d.id)
            .order_by(SheetVersion.version.desc()).limit(MAX_VERSIONS).all()]
    if keep:
        db.query(SheetVersion).filter(SheetVersion.doc_id == d.id, SheetVersion.id.notin_(keep)) \
            .delete(synchronize_session=False)


def _normalize_or_422(tabs: Any) -> list[dict]:
    try:
        return normalize_tabs(tabs)
    except SheetFormatError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e


# ── 문서 ─────────────────────────────────────────────────────────────────────
@router.get("")
def list_sheets(
    q: Optional[str] = Query(None, max_length=200),
    db: Session = Depends(get_db),
    scope: TenantScope = Depends(get_tenant_scope),
):
    # 목록은 셀 본문을 읽지 않는다 — 개수만 DB 에서 센다.
    counts = dict(
        (doc_id, (n, cells))
        for doc_id, n, cells in db.query(
            SheetTab.doc_id, func.count(SheetTab.id), func.coalesce(func.sum(func.jsonb_array_length(SheetTab.cells)), 0),
        ).group_by(SheetTab.doc_id).all()
    )
    query = scope.apply(db.query(SheetDoc), SheetDoc.tenant_id)
    if q and q.strip():
        query = query.filter(SheetDoc.title.ilike(f"%{q.strip()}%"))
    docs = query.order_by(SheetDoc.updated_at.desc()).limit(500).all()
    return [_summary(d, cell_count=int(counts.get(d.id, (0, 0))[1]), tab_count=int(counts.get(d.id, (0, 0))[0]))
            for d in docs]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_sheet(payload: SheetCreate, request: Request, db: Session = Depends(get_db),
                 scope: TenantScope = Depends(get_tenant_scope), user: User = Depends(get_current_user)):
    scope.ensure_assignable(payload.tenant_id)
    d = SheetDoc(title=payload.title, tenant_id=payload.tenant_id, source="pep", owner=_who(user),
                 updated_by=_who(user), version=1, compat_warnings=[])
    db.add(d)
    db.flush()
    _replace_tabs(db, d, [empty_tab()])
    db.commit()
    db.refresh(d)
    audit_logger.record(db, action="sheet.create", actor=user, target_type="sheet", target_id=d.id,
                        details={"title": d.title}, request=request, tenant_id=d.tenant_id)
    return _full(d)


@router.get("/{doc_id}")
def get_sheet(doc_id: UUID, db: Session = Depends(get_db), scope: TenantScope = Depends(get_tenant_scope)):
    return _full(_get(db, doc_id, scope))


@router.patch("/{doc_id}")
def update_sheet(doc_id: UUID, payload: SheetUpdate, db: Session = Depends(get_db),
                 scope: TenantScope = Depends(get_tenant_scope), user: User = Depends(get_current_user)):
    d = _get(db, doc_id, scope)
    fields = payload.model_fields_set
    if "title" in fields:
        if payload.title is None:
            raise HTTPException(status_code=422, detail="제목은 비울 수 없습니다")
        d.title = payload.title
    if "tenant_id" in fields:
        scope.ensure_assignable(payload.tenant_id)
        d.tenant_id = payload.tenant_id
    d.updated_by = _who(user)
    db.commit()
    db.refresh(d)
    return _summary(d)


@router.delete("/{doc_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_sheet(doc_id: UUID, request: Request, db: Session = Depends(get_db),
                 scope: TenantScope = Depends(get_tenant_scope), user: User = Depends(require_operator)):
    d = _get(db, doc_id, scope)
    details = {"title": d.title, "tabs": len(d.tabs)}
    tenant_id = d.tenant_id
    db.delete(d)
    db.commit()
    audit_logger.record(db, action="sheet.delete", actor=user, target_type="sheet", target_id=doc_id,
                        details=details, request=request, tenant_id=tenant_id)


@router.put("/{doc_id}/content")
def save_content(doc_id: UUID, payload: SheetContent, db: Session = Depends(get_db),
                 scope: TenantScope = Depends(get_tenant_scope), user: User = Depends(get_current_user)):
    tabs = _normalize_or_422(payload.tabs)
    d = _get(db, doc_id, scope, lock=True)
    if d.version != payload.base_version:
        raise HTTPException(
            status_code=409,
            detail=f"{d.updated_by or '다른 사용자'} 님이 먼저 저장했습니다(현재 v{d.version}, 편집 기준 v{payload.base_version}) — 새로 불러온 뒤 다시 고쳐 주세요",
        )
    _snapshot(db, d, _who(user))
    _replace_tabs(db, d, tabs)
    d.version += 1
    d.updated_by = _who(user)
    d.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(d)
    return {"id": str(d.id), "version": d.version, "updated_at": d.updated_at.isoformat(), "updated_by": d.updated_by,
            "tabs": [{"id": str(t.id), "name": t.name} for t in d.tabs]}


# ── 가져오기 / 내보내기 ─────────────────────────────────────────────────────
def _parse_upload(filename: str, data: bytes) -> dict:
    ext = os.path.splitext(filename or "")[1].lower()
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail=f"파일 {len(data) / 1048576:.1f}MB — 한도 {MAX_UPLOAD_BYTES // 1048576}MB 를 넘습니다")
    if not data:
        raise HTTPException(status_code=422, detail="빈 파일입니다")
    try:
        if ext in (".xlsx", ".xlsm"):
            return import_xlsx(data)
        if ext in (".csv", ".tsv", ".txt"):
            return import_csv(data, os.path.splitext(os.path.basename(filename))[0][:31] or "Sheet1")
    except SheetFormatError as e:
        raise HTTPException(status_code=422, detail=f"{filename} — {e}") from e
    if ext == ".xls":
        raise HTTPException(status_code=415, detail="옛 Excel 형식(.xls)은 읽지 못합니다 — Excel 에서 .xlsx 로 다시 저장해 주세요")
    raise HTTPException(status_code=415, detail=f"지원하지 않는 형식({ext or '확장자 없음'}) — .xlsx·.xlsm·.csv 만 가져옵니다")


@router.post("/import")
async def import_sheet(
    request: Request,
    file: UploadFile = File(...),
    dry_run: bool = Form(True),
    title: Optional[str] = Form(None),
    tenant_id: Optional[UUID] = Form(None),
    target_id: Optional[UUID] = Form(None),
    db: Session = Depends(get_db),
    scope: TenantScope = Depends(get_tenant_scope),
    user: User = Depends(get_current_user),
):
    """``dry_run`` = 호환 보고서만. 아니면 새 문서를 만들거나(``target_id`` 없음) 기존 문서 내용을 바꾼다."""
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    parsed = _parse_upload(file.filename or "", data)
    report = {
        "filename": file.filename,
        "sheets": [{"name": t["name"], "hidden": t["hidden"], "cells": len(t["cells"]),
                    "formulas": sum(1 for c in t["cells"] if c.get("f")), "merges": len(t["merges"])}
                   for t in parsed["tabs"]],
        "warnings": parsed["warnings"],
        "stats": parsed["stats"],
    }
    if dry_run:
        return {"dry_run": True, "report": report}

    source = "csv" if (file.filename or "").lower().endswith((".csv", ".tsv", ".txt")) else "xlsx"
    if target_id:
        d = _get(db, target_id, scope, lock=True)
        _snapshot(db, d, _who(user))
        d.version += 1
    else:
        scope.ensure_assignable(tenant_id)
        name = (title or "").strip() or os.path.splitext(os.path.basename(file.filename or "가져온 시트"))[0]
        d = SheetDoc(title=name[:200] or "가져온 시트", tenant_id=tenant_id, owner=_who(user), version=1)
        db.add(d)
        db.flush()
    d.source = source
    d.source_filename = (file.filename or "")[:255]
    d.compat_warnings = parsed["warnings"]
    d.updated_by = _who(user)
    d.updated_at = datetime.utcnow()
    _replace_tabs(db, d, parsed["tabs"])
    db.commit()
    db.refresh(d)
    audit_logger.record(db, action="sheet.import", actor=user, target_type="sheet", target_id=d.id,
                        details={"title": d.title, "filename": file.filename, "replaced": bool(target_id),
                                 "cells": parsed["stats"]["cells"], "warnings": len(parsed["warnings"])},
                        request=request, tenant_id=d.tenant_id)
    return {"dry_run": False, "report": report, "doc": _full(d)}


_SAFE_NAME = re.compile(r'[\\/:*?"<>|\r\n]+')


@router.get("/{doc_id}/export")
def export_sheet(
    doc_id: UUID,
    request: Request,
    format: Literal["xlsx", "csv"] = Query("xlsx"),
    tab_id: Optional[UUID] = Query(None),
    db: Session = Depends(get_db),
    scope: TenantScope = Depends(get_tenant_scope),
    user: User = Depends(get_current_user),
):
    d = _get(db, doc_id, scope)
    tabs = [_tab_dict(t) for t in d.tabs]
    base = _SAFE_NAME.sub("_", d.title).strip() or "sheet"
    if format == "xlsx":
        body = export_xlsx(tabs)
        media = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        filename = f"{base}.xlsx"
    else:
        tab = next((t for t in tabs if tab_id and t["id"] == str(tab_id)), None) or (tabs[0] if tabs else empty_tab())
        body = export_csv(tab)
        media = "text/csv; charset=utf-8"
        filename = f"{base}-{tab['name']}.csv" if len(tabs) > 1 else f"{base}.csv"
    audit_logger.record(db, action="sheet.export", actor=user, target_type="sheet", target_id=d.id,
                        details={"title": d.title, "format": format}, request=request, tenant_id=d.tenant_id)
    return StreamingResponse(io.BytesIO(body), media_type=media, headers={
        "Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}",
        "Access-Control-Expose-Headers": "Content-Disposition",
    })


# ── 버전 ─────────────────────────────────────────────────────────────────────
@router.get("/{doc_id}/versions")
def list_versions(doc_id: UUID, db: Session = Depends(get_db), scope: TenantScope = Depends(get_tenant_scope)):
    _get(db, doc_id, scope)
    rows = db.query(SheetVersion.version, SheetVersion.title, SheetVersion.author, SheetVersion.created_at) \
        .filter(SheetVersion.doc_id == doc_id).order_by(SheetVersion.version.desc()).all()
    return [{"version": v, "title": t, "author": a, "created_at": c.isoformat() if c else None} for v, t, a, c in rows]


@router.post("/{doc_id}/versions/{version}/restore")
def restore_version(doc_id: UUID, version: int, request: Request, db: Session = Depends(get_db),
                    scope: TenantScope = Depends(get_tenant_scope), user: User = Depends(get_current_user)):
    d = _get(db, doc_id, scope, lock=True)
    v = db.query(SheetVersion).filter(SheetVersion.doc_id == doc_id, SheetVersion.version == version).first()
    if not v:
        raise HTTPException(status_code=404, detail=f"v{version} 이 보관돼 있지 않습니다(최근 {MAX_VERSIONS}개만 보관)")
    tabs = _normalize_or_422((v.snapshot or {}).get("tabs"))
    _snapshot(db, d, _who(user))
    _replace_tabs(db, d, tabs)
    d.version += 1
    d.updated_by = _who(user)
    d.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(d)
    audit_logger.record(db, action="sheet.restore", actor=user, target_type="sheet", target_id=d.id,
                        details={"title": d.title, "restored": version, "new_version": d.version},
                        request=request, tenant_id=d.tenant_id)
    return _full(d)
