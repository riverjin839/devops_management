"""사용 매뉴얼 편집본 — 기본 내용은 프론트가 갖고, 화면에서 고친 매뉴얼만 app_settings 에 저장한다.

모두 읽고, 저장·되돌리기는 operator 이상. HTML 은 프론트 `RichContent` 가 렌더할 때 정화한다.
"""
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Path, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth.deps import require_operator
from app.database import get_db
from app.models.app_setting import AppSetting
from app.models.user import User

router = APIRouter(prefix="/manuals", tags=["manuals"])

_PREFIX = "manual:"
_KEY = Path(..., pattern=r"^[a-z0-9-]{1,80}$")
# 붙여넣은 이미지(data URL)까지 포함한 한 매뉴얼의 상한
_MAX_HTML = 8_000_000


class ManualSectionIn(BaseModel):
    id: str = Field(..., min_length=1, max_length=80)
    title: str = Field(..., min_length=1, max_length=200)
    html: str = ""


class ManualIn(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    summary: str = Field("", max_length=500)
    sections: list[ManualSectionIn] = Field(..., max_length=100)
    #: 편집을 시작할 때 본 저장 시각(기본 내용을 고치는 중이면 None) — 다르면 409
    base_updated_at: str | None = None


def _row(db: Session, key: str) -> AppSetting | None:
    return db.query(AppSetting).filter(AppSetting.key == _PREFIX + key).first()


@router.get("")
def list_manuals(db: Session = Depends(get_db)) -> dict[str, dict]:
    rows = db.query(AppSetting).filter(AppSetting.key.like(f"{_PREFIX}%")).all()
    return {r.key[len(_PREFIX):]: r.value for r in rows}


@router.put("/{key}")
def save_manual(payload: ManualIn, key: str = _KEY, db: Session = Depends(get_db),
                actor: User = Depends(require_operator)) -> dict:
    if sum(len(s.html) for s in payload.sections) > _MAX_HTML:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                            detail="매뉴얼이 8MB 를 넘습니다. 이미지를 줄여 주세요.")
    row = _row(db, key)
    current = row.value.get("updated_at") if row else None
    if current != payload.base_updated_at:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT,
                            detail="다른 사람이 먼저 저장했습니다. 내용을 복사해 두고 새로고침해 주세요.")
    value = {
        **payload.model_dump(exclude={"base_updated_at"}),
        "updated_at": datetime.utcnow().isoformat(),
        "updated_by": actor.display_name or actor.username,
    }
    if row:
        row.value = value
    else:
        db.add(AppSetting(key=_PREFIX + key, value=value))
    db.commit()
    return value


@router.delete("/{key}", status_code=status.HTTP_204_NO_CONTENT)
def reset_manual(key: str = _KEY, db: Session = Depends(get_db), actor: User = Depends(require_operator)):
    """편집본을 지워 기본 내용으로 되돌린다."""
    row = _row(db, key)
    if row:
        db.delete(row)
        db.commit()
