import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from internal.core import User, get_db, require_operator
from internal.models import AssetNote

router = APIRouter(prefix="/asset-notes", tags=["internal"])


class AssetNoteIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    body: str = ""
    cluster_id: uuid.UUID | None = None


class AssetNoteOut(AssetNoteIn):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    author: str
    created_at: datetime


@router.get("", response_model=list[AssetNoteOut])
def list_notes(
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
):
    return db.query(AssetNote).order_by(AssetNote.created_at.desc()).offset(offset).limit(limit).all()


@router.post("", response_model=AssetNoteOut, status_code=status.HTTP_201_CREATED)
def create_note(payload: AssetNoteIn, db: Session = Depends(get_db), user: User = Depends(require_operator)):
    note = AssetNote(**payload.model_dump(), author=user.username)
    db.add(note)
    db.commit()
    db.refresh(note)
    return note


@router.delete("/{note_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_note(note_id: uuid.UUID, db: Session = Depends(get_db), _: User = Depends(require_operator)):
    note = db.get(AssetNote, note_id)
    if note is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "자산 메모를 찾을 수 없습니다.")
    db.delete(note)
    db.commit()
