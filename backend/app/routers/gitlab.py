"""GitLab 연동 설정 — 조회는 로그인 사용자, 저장·연결 확인은 관리자. 토큰은 저장 여부만 돌려준다."""
from __future__ import annotations

from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, SecretStr
from sqlalchemy.orm import Session

from app.auth.deps import get_current_user, require_admin
from app.database import get_db
from app.models.user import User
from app.services import audit_logger
from app.services import gitlab_service as GL

router = APIRouter(prefix="/gitlab", tags=["GitLab"])


class ConfigBody(BaseModel):
    enabled: Optional[bool] = None
    base_url: Optional[str] = Field(default=None, max_length=500)
    project: Optional[str] = Field(default=None, max_length=300)
    branch_pattern: Optional[str] = Field(default=None, max_length=120)
    work_prefix: Optional[str] = Field(default=None, max_length=80)
    path: Optional[str] = Field(default=None, max_length=200)
    verify_tls: Optional[bool] = None
    ca_cert_pem: Optional[str] = Field(default=None, max_length=65536)
    # 없으면 저장된 토큰을 그대로 두고, 빈 문자열이면 지운다.
    token: Optional[SecretStr] = Field(default=None, max_length=500)


@router.get("/config")
def get_config(db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    return GL.view(GL.load_config(db))


@router.put("/config")
def update_config(body: ConfigBody, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(require_admin)) -> dict[str, Any]:
    patch = body.model_dump()
    patch["token"] = body.token.get_secret_value() if body.token is not None else None
    try:
        cfg, changed = GL.save_config(db, patch)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from None
    audit_logger.record(db, action="settings.gitlab.update", actor=user, target_type="app_setting", target_id=GL.SETTINGS_KEY,
                        details={"changed": changed, "enabled": cfg["enabled"]}, request=request)
    return GL.view(cfg)


@router.post("/test")
async def test_connection(db: Session = Depends(get_db), _: User = Depends(require_admin)) -> dict[str, Any]:
    """저장된 설정으로 연결 확인 — 실패도 200 과 사유로 돌려준다."""
    return await GL.check_connection(GL.load_config(db))
