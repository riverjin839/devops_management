"""코어(app.*) 접점 — 사내 코드는 app.* 를 직접 import 하지 않고 여기서만 가져온다.

외부 업데이트로 코어 이름·위치가 바뀌면 이 파일 하나만 고친다.
"""
from fastapi import Depends

from app.auth.deps import get_current_user, require_admin, require_operator
from app.celery_app import celery_app
from app.config import settings
from app.database import Base, SessionLocal, get_db
from app.models.user import User

AUTH = [Depends(get_current_user)]

__all__ = [
    "AUTH", "Base", "SessionLocal", "User", "celery_app", "get_current_user",
    "get_db", "require_admin", "require_operator", "settings",
]
