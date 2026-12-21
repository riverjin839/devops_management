"""문서 허브 고도화 — 설정·템플릿(D-289)·버전·댓글(D-290)·작업 기록(D-291)·AI 정리(D-292)·연동(D-293)."""
from __future__ import annotations

import logging
from datetime import datetime, timedelta
from typing import List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import Response
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.auth.deps import get_current_user, get_tenant_scope, require_admin, require_operator
from app.database import get_db
from app.models.app_setting import AppSetting
from app.models.doc_hub import DocProposal, DocTemplate, WorkGuideComment, WorkGuideVersion
from app.models.project import Project
from app.models.user import User
from app.models.work_guide import WorkGuide
from app.models.work_item import WorkItem
from app.models.work_item_comment import WorkItemComment
from app.schemas.doc_hub import (
    DocHubSettings, DocTemplateIn, DocTemplateOut, GuideCommentIn, GuideCommentOut, GuideVersionOut,
    GuideVersionRow, ImportResult, NotifyResult, ProposalApproveIn, ProposalIn, ProposalOut,
    WorkRecordRow, WorkToGuideIn,
)
from app.services import doc_hub as svc
from app.services.guide_access import can_see, filter_visible
from app.services.tenant_scope import TenantScope, work_item_visibility, work_item_visible

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/doc-hub", tags=["doc-hub"])

SETTINGS_KEY = "doc_hub"
MAX_IMPORT_BYTES = 30 * 1024 * 1024


def load_settings(db: Session) -> DocHubSettings:
    row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    data = row.value if row and isinstance(row.value, dict) else {}
    try:
        return DocHubSettings(**data)
    except Exception:  # noqa: BLE001 — 저장값이 깨져도 화면은 기본값으로 뜬다
        logger.warning("doc_hub settings invalid — defaults used")
        return DocHubSettings()


def _guide(db: Session, scope: TenantScope, guide_id: UUID) -> WorkGuide:
    g = db.query(WorkGuide).filter(WorkGuide.id == guide_id).first()
    if g is None or not can_see(scope, g):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "문서를 찾을 수 없습니다.")
    return g


# ── 설정 ──────────────────────────────────────────────────────

@router.get("/settings", response_model=DocHubSettings)
def get_settings(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    return load_settings(db)


@router.put("/settings", response_model=DocHubSettings)
def put_settings(payload: DocHubSettings, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    value = payload.model_dump(mode="json")
    if row:
        row.value = value
    else:
        db.add(AppSetting(key=SETTINGS_KEY, value=value))
    db.commit()
    return payload


# ── 템플릿(D-289) ─────────────────────────────────────────────

def _template(db: Session, tpl_id: UUID) -> DocTemplate:
    t = db.query(DocTemplate).filter(DocTemplate.id == tpl_id).first()
    if t is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "템플릿을 찾을 수 없습니다.")
    return t


@router.get("/templates", response_model=List[DocTemplateOut])
def list_templates(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    return db.query(DocTemplate).order_by(DocTemplate.use_count.desc(), DocTemplate.name).all()


@router.post("/templates", response_model=DocTemplateOut, status_code=status.HTTP_201_CREATED)
def create_template(payload: DocTemplateIn, db: Session = Depends(get_db), user: User = Depends(require_operator)):
    t = DocTemplate(**payload.model_dump(), created_by=user.username, updated_by=user.username)
    db.add(t)
    db.commit()
    db.refresh(t)
    return t


@router.put("/templates/{tpl_id}", response_model=DocTemplateOut)
def update_template(tpl_id: UUID, payload: DocTemplateIn, db: Session = Depends(get_db),
                    user: User = Depends(require_operator)):
    t = _template(db, tpl_id)
    for k, v in payload.model_dump().items():
        setattr(t, k, v)
    t.updated_by = user.username
    db.commit()
    db.refresh(t)
    return t


@router.delete("/templates/{tpl_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_template(tpl_id: UUID, db: Session = Depends(get_db), _: User = Depends(require_operator)):
    db.delete(_template(db, tpl_id))
    db.commit()


@router.post("/templates/{tpl_id}/use", status_code=status.HTTP_204_NO_CONTENT)
def use_template(tpl_id: UUID, db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    db.query(DocTemplate).filter(DocTemplate.id == tpl_id) \
        .update({DocTemplate.use_count: DocTemplate.use_count + 1}, synchronize_session=False)
    db.commit()


# ── 버전·댓글(D-290) ──────────────────────────────────────────

@router.get("/guides/{guide_id}/versions", response_model=List[GuideVersionRow])
def list_versions(guide_id: UUID, db: Session = Depends(get_db), scope: TenantScope = Depends(get_tenant_scope)):
    _guide(db, scope, guide_id)
    return (db.query(WorkGuideVersion).filter(WorkGuideVersion.guide_id == guide_id)
            .order_by(WorkGuideVersion.version.desc()).all())


def _version(db: Session, guide_id: UUID, version_id: UUID) -> WorkGuideVersion:
    v = db.query(WorkGuideVersion).filter(WorkGuideVersion.id == version_id,
                                          WorkGuideVersion.guide_id == guide_id).first()
    if v is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "버전을 찾을 수 없습니다.")
    return v


@router.get("/guides/{guide_id}/versions/{version_id}", response_model=GuideVersionOut)
def get_version(guide_id: UUID, version_id: UUID, db: Session = Depends(get_db),
                scope: TenantScope = Depends(get_tenant_scope)):
    _guide(db, scope, guide_id)
    return _version(db, guide_id, version_id)


@router.post("/guides/{guide_id}/versions/{version_id}/restore", response_model=GuideVersionRow)
def restore_version(guide_id: UUID, version_id: UUID, db: Session = Depends(get_db),
                    scope: TenantScope = Depends(get_tenant_scope), _: User = Depends(require_operator)):
    """선택 버전으로 되돌린다 — 지금 상태도 스냅샷으로 남기므로 되돌리기를 다시 되돌릴 수 있다."""
    g = _guide(db, scope, guide_id)
    v = _version(db, guide_id, version_id)
    svc.snapshot_version(db, g, scope.username)
    g.title, g.content = v.title, v.content
    if g.confluence_page_id:
        g.confluence_sync_status = "modified"
    db.commit()
    return v


@router.get("/guides/{guide_id}/comments", response_model=List[GuideCommentOut])
def list_comments(guide_id: UUID, db: Session = Depends(get_db), scope: TenantScope = Depends(get_tenant_scope)):
    _guide(db, scope, guide_id)
    return (db.query(WorkGuideComment).filter(WorkGuideComment.guide_id == guide_id)
            .order_by(WorkGuideComment.created_at).all())


@router.post("/guides/{guide_id}/comments", response_model=GuideCommentOut, status_code=status.HTTP_201_CREATED)
def add_comment(guide_id: UUID, payload: GuideCommentIn, db: Session = Depends(get_db),
                scope: TenantScope = Depends(get_tenant_scope)):
    _guide(db, scope, guide_id)
    c = WorkGuideComment(guide_id=guide_id, author=scope.username, body=payload.body.strip())
    db.add(c)
    db.commit()
    db.refresh(c)
    return c


@router.delete("/comments/{comment_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_comment(comment_id: UUID, db: Session = Depends(get_db), scope: TenantScope = Depends(get_tenant_scope)):
    c = db.query(WorkGuideComment).filter(WorkGuideComment.id == comment_id).first()
    if c is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "댓글을 찾을 수 없습니다.")
    _guide(db, scope, c.guide_id)
    if not scope.is_admin and c.author != scope.username:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "댓글은 쓴 사람이나 관리자만 지울 수 있습니다.")
    db.delete(c)
    db.commit()


# ── 작업·장애 기록 → 문서(D-291) ──────────────────────────────

WORK_TYPES = ("task", "issue")


@router.get("/work", response_model=List[WorkRecordRow])
def list_work(type: str = Query("task"), service: Optional[str] = None, days: int = Query(90, ge=1, le=730),
              db: Session = Depends(get_db), scope: TenantScope = Depends(get_tenant_scope)):
    if type not in WORK_TYPES:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"type 은 {', '.join(WORK_TYPES)} 중 하나입니다.")
    since = datetime.utcnow() - timedelta(days=days)
    q = work_item_visibility(scope, db.query(WorkItem), db).filter(WorkItem.type == type,
                                                                     WorkItem.started_at >= since)
    if service:
        q = q.filter(WorkItem.service == service)
    items = q.order_by(WorkItem.started_at.desc()).limit(500).all()
    ids = [i.id for i in items]
    counts = dict(db.query(WorkItemComment.work_item_id, func.count()).filter(
        WorkItemComment.work_item_id.in_(ids)).group_by(WorkItemComment.work_item_id).all()) if ids else {}
    guides = dict(filter_visible(scope, db.query(WorkGuide.work_item_id, WorkGuide.id))
                  .filter(WorkGuide.work_item_id.in_(ids)).all()) if ids else {}
    return [WorkRecordRow(id=i.id, type=i.type, title=i.title or (i.content or "")[:80], service=i.service,
                          assignee=i.assignee, status=i.kanban_status, started_at=i.started_at,
                          closed_at=i.closed_at, comment_count=counts.get(i.id, 0), guide_id=guides.get(i.id))
            for i in items]


@router.post("/work/{item_id}/to-guide", status_code=status.HTTP_201_CREATED)
def work_to_guide(item_id: UUID, payload: WorkToGuideIn, db: Session = Depends(get_db),
                  scope: TenantScope = Depends(get_tenant_scope)) -> dict:
    """업무·장애 기록(본문·조치·댓글 경과)을 문서 한 장으로 옮긴다. 이미 정리한 업무면 그 문서를 돌려준다."""
    item = db.query(WorkItem).filter(WorkItem.id == item_id).first()
    if item is None or not work_item_visible(scope, db, item):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "업무를 찾을 수 없습니다.")
    existing = filter_visible(scope, db.query(WorkGuide)).filter(WorkGuide.work_item_id == item_id).first()
    if existing:
        return {"id": str(existing.id), "created": False, "notify": None}
    comments = (db.query(WorkItemComment).filter(WorkItemComment.work_item_id == item_id)
                .order_by(WorkItemComment.created_at).all())
    tenant_id = item.tenant_id
    if tenant_id is None and item.project_id is not None:
        # 항목이 공유(NULL)여도 테넌트 프로젝트 소속이면 문서도 그 테넌트로 묶는다 — 아니면 문서가 전체 공개된다.
        tenant_id = db.query(Project.tenant_id).filter(Project.id == item.project_id).scalar()
    g = WorkGuide(title=(item.title or item.content[:80] or "업무 기록")[:200],
                  content=svc.work_item_html(item, comments),
                  doc_type="incident" if item.type == "issue" else "history",
                  service_key=item.service, parent_id=payload.parent_id, work_item_id=item.id,
                  created_by=scope.username, author=item.assignee, status="active", tenant_id=tenant_id)
    db.add(g)
    db.commit()
    db.refresh(g)
    reason = None
    if item.type == "issue":
        reason = svc.notify(db, "incident", f"[장애 대응 기록] {g.title}",
                            f"{item.assignee} · {item.service or '-'} · 문서: /documents/guide/{g.id}")
    return {"id": str(g.id), "created": True, "notify": reason}


# ── AI 정리 제안(D-292) ───────────────────────────────────────

def _visible_proposals(db: Session, scope: TenantScope, rows: list[DocProposal]) -> list[DocProposal]:
    """초안에는 원본 본문이 들어 있다 — 원본을 하나라도 못 보는 사람(나만 보기·다른 테넌트)에게는 숨긴다."""
    if scope.is_admin:
        return rows
    wanted = {UUID(i) for p in rows for i in p.source_ids}
    seen = {g.id for g in filter_visible(scope, db.query(WorkGuide.id)).filter(WorkGuide.id.in_(wanted))} if wanted else set()
    return [p for p in rows if all(UUID(i) in seen for i in p.source_ids)]


def _proposal(db: Session, scope: TenantScope, pid: UUID) -> DocProposal:
    p = db.query(DocProposal).filter(DocProposal.id == pid).first()
    if p is None or not _visible_proposals(db, scope, [p]):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "제안을 찾을 수 없습니다.")
    return p


@router.get("/proposals", response_model=List[ProposalOut])
def list_proposals(status_: Optional[str] = Query(None, alias="status"), db: Session = Depends(get_db),
                   scope: TenantScope = Depends(get_tenant_scope)):
    q = db.query(DocProposal)
    if status_:
        q = q.filter(DocProposal.status == status_)
    return _visible_proposals(db, scope, q.order_by(DocProposal.created_at.desc()).limit(200).all())


@router.post("/proposals", response_model=ProposalOut, status_code=status.HTTP_201_CREATED)
async def create_proposal(payload: ProposalIn, db: Session = Depends(get_db),
                          scope: TenantScope = Depends(get_tenant_scope), _: User = Depends(require_operator)):
    return await svc.generate_proposal(db, scope, payload.kind, payload.source_ids, payload.title.strip())


@router.post("/proposals/{pid}/approve", response_model=ProposalOut)
def approve_proposal(pid: UUID, payload: ProposalApproveIn, db: Session = Depends(get_db),
                     scope: TenantScope = Depends(get_tenant_scope), _: User = Depends(require_operator)):
    p = _proposal(db, scope, pid)
    if p.status != "pending":
        raise HTTPException(status.HTTP_409_CONFLICT, f"이미 처리된 제안입니다 ({p.status}).")
    # 초안에는 원본 본문이 들어 있다 — 원본보다 넓게 공개되지 않게 원본의 범위를 물려받는다.
    sources = db.query(WorkGuide.tenant_id, WorkGuide.visibility).filter(
        WorkGuide.id.in_([UUID(i) for i in p.source_ids])).all() if p.source_ids else []
    tenants = {t for t, _ in sources}
    narrow = len(tenants) > 1 or any(v == "private" for _, v in sources)
    g = WorkGuide(title=(payload.title or p.title)[:200], content=payload.content or p.content or "",
                  doc_type={"incident": "incident", "sop": "sop"}.get(p.kind, "etc"),
                  service_key=payload.service_key, parent_id=payload.parent_id,
                  created_by=scope.username, author=scope.username, status="active",
                  tags="AI 정리", tenant_id=next(iter(tenants)) if len(tenants) == 1 else None,
                  visibility="private" if narrow else "shared")
    db.add(g)
    db.flush()
    p.status, p.guide_id, p.reviewed_by, p.reviewed_at = "approved", g.id, scope.username, datetime.utcnow()
    db.commit()
    db.refresh(p)
    svc.notify(db, "approve", f"[새 문서] {g.title}", f"AI 정리 승인 · {scope.username} · /documents/guide/{g.id}")
    return p


@router.post("/proposals/{pid}/reject", response_model=ProposalOut)
def reject_proposal(pid: UUID, db: Session = Depends(get_db), scope: TenantScope = Depends(get_tenant_scope),
                    _: User = Depends(require_operator)):
    p = _proposal(db, scope, pid)
    if p.status not in ("pending", "failed"):
        raise HTTPException(status.HTTP_409_CONFLICT, f"이미 처리된 제안입니다 ({p.status}).")
    p.status, p.reviewed_by, p.reviewed_at = "rejected", scope.username, datetime.utcnow()
    db.commit()
    db.refresh(p)
    return p


# ── 연동(D-293) ───────────────────────────────────────────────

@router.get("/export")
def export_docs(root_id: Optional[UUID] = None, db: Session = Depends(get_db),
                scope: TenantScope = Depends(get_tenant_scope)):
    if root_id:
        _guide(db, scope, root_id)
    data = svc.export_zip(db, scope, root_id)
    name = f"pep-docs-{datetime.utcnow():%Y%m%d-%H%M}.zip"
    return Response(content=data, media_type="application/zip",
                    headers={"Content-Disposition": f'attachment; filename="{name}"'})


@router.post("/import", response_model=ImportResult)
async def import_docs(file: UploadFile = File(...), parent_id: Optional[UUID] = Form(None),
                      db: Session = Depends(get_db), scope: TenantScope = Depends(get_tenant_scope),
                      _: User = Depends(require_operator)):
    if parent_id:
        _guide(db, scope, parent_id)
    data = await file.read(MAX_IMPORT_BYTES + 1)
    if len(data) > MAX_IMPORT_BYTES:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "zip 이 30MB 를 넘습니다.")
    try:
        return svc.import_zip(db, scope, data, parent_id)
    except ValueError as e:
        db.rollback()
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(e)) from e


@router.post("/guides/{guide_id}/share", response_model=NotifyResult)
def share_guide(guide_id: UUID, db: Session = Depends(get_db), scope: TenantScope = Depends(get_tenant_scope),
                _: User = Depends(require_operator)):
    """문서 링크를 사내 메신저 채널로 보낸다."""
    g = _guide(db, scope, guide_id)
    reason = svc.notify(db, "share", f"[문서 공유] {g.title}", f"{scope.username} · /documents/guide/{g.id}")
    return NotifyResult(sent=reason is None, reason=reason)
