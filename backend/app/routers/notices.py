"""공지사항 — 인증 사용자는 모두 읽고, 작성·수정·삭제는 operator 이상."""
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.auth.deps import require_operator
from app.database import get_db
from app.models.notice import Notice
from app.models.user import User
from app.schemas.notice import NoticeCreate, NoticeResponse, NoticeUpdate

router = APIRouter(prefix="/notices", tags=["notices"])


def _get_or_404(db: Session, notice_id: str) -> Notice:
    row = db.query(Notice).filter(Notice.id == notice_id).first()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="공지를 찾을 수 없습니다.")
    return row


@router.get("", response_model=list[NoticeResponse])
def list_notices(
    kind: str | None = Query(default=None),
    q: str | None = Query(default=None, max_length=100),
    limit: int = Query(default=200, ge=1, le=500),
    db: Session = Depends(get_db),
):
    """고정 공지 먼저, 그다음 최신순."""
    query = db.query(Notice)
    if kind:
        query = query.filter(Notice.kind == kind)
    if q:
        query = query.filter(Notice.title.ilike(f"%{q.strip()}%"))
    return query.order_by(Notice.pinned.desc(), Notice.created_at.desc()).limit(limit).all()


@router.get("/{notice_id}", response_model=NoticeResponse)
def get_notice(notice_id: str, db: Session = Depends(get_db)):
    return _get_or_404(db, notice_id)


@router.post("", response_model=NoticeResponse, status_code=status.HTTP_201_CREATED)
def create_notice(payload: NoticeCreate, db: Session = Depends(get_db), actor: User = Depends(require_operator)):
    row = Notice(
        id=str(uuid4()),
        **payload.model_dump(),
        author=(actor.display_name or actor.username),
        created_by=actor.username,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


@router.put("/{notice_id}", response_model=NoticeResponse)
def update_notice(notice_id: str, payload: NoticeUpdate, db: Session = Depends(get_db),
                  actor: User = Depends(require_operator)):
    row = _get_or_404(db, notice_id)
    for key, value in payload.model_dump(exclude_unset=True).items():
        setattr(row, key, value)
    db.commit()
    db.refresh(row)
    return row


@router.delete("/{notice_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_notice(notice_id: str, db: Session = Depends(get_db), actor: User = Depends(require_operator)):
    db.delete(_get_or_404(db, notice_id))
    db.commit()
    return None
