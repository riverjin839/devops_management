"""문서 허브 고도화 — 설정·템플릿·버전·댓글·AI 정리·작업·내보내기(`docs/02-design/documents-hub`)."""
from __future__ import annotations

import logging

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.auth.deps import get_current_user, require_admin
from app.database import get_db
from app.models.app_setting import AppSetting
from app.models.user import User
from app.schemas.doc_hub import DocHubSettings

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/doc-hub", tags=["doc-hub"])

SETTINGS_KEY = "doc_hub"


def load_settings(db: Session) -> DocHubSettings:
    row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    data = row.value if row and isinstance(row.value, dict) else {}
    try:
        return DocHubSettings(**data)
    except Exception:  # noqa: BLE001 — 저장값이 깨져도 화면은 기본값으로 뜬다
        logger.warning("doc_hub settings invalid — defaults used")
        return DocHubSettings()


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
