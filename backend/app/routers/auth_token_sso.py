"""사내 토큰 SSO 로그인 진입점 — /auth/token-sso/* (D-264).

public 마운트(auth 와 같음). 로그인 흐름 엔드포인트는 인증 없이 열려 있고, 설정 조회·수정·연결
확인은 엔드포인트가 ``require_admin`` 을 직접 건다.

흐름
1. ``GET /auth/token-sso/config`` — 로그인 화면이 버튼을 띄울지·자동 진입할지.
2. ``GET /auth/token-sso/login?return_to=`` — 바인딩 쿠키를 심고 SSO 로그인 페이지로 302(복귀 = callback).
3. ``GET /auth/token-sso/callback`` — 바인딩 쿠키 1회 소비 → 토큰 쿠키를 IAM 검증 API 로 확인 → 사용자 매핑 →
   우리 JWT 를 1회용 handoff code(60초)에 넣고 ``/auth/callback?code=&via=token-sso`` 로 302.
   실패는 ``/auth/callback?error=<사유코드>``.
4. ``POST /auth/token-sso/exchange {code}`` — handoff code 를 TokenResponse(+return_to)로 바꾼다.
"""
from __future__ import annotations

import logging
from typing import Any
from urllib.parse import urlencode

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth.deps import require_admin
from app.auth.security import create_access_token
from app.database import get_db
from app.models.user import User
from app.routers.auth_oidc import OidcExchangeRequest, OidcExchangeResponse, _origin
from app.schemas.auth import UserOut
from app.services import audit_logger, login_rate_limiter
from app.services import oidc_service as store
from app.services import token_sso_service as sso
from app.services.sso_accounts import provision_user
from app.services.token_sso_service import TokenSsoError

logger = logging.getLogger("k8s_monitor.token_sso")

router = APIRouter(prefix="/auth/token-sso", tags=["auth"])

CALLBACK_PATH = "/api/v1/auth/token-sso/callback"
FRONTEND_CALLBACK_PATH = "/auth/callback"
BIND_COOKIE = "pep_token_sso_bind"
BIND_COOKIE_PATH = "/api/v1/auth/token-sso"


# ── 스키마 ───────────────────────────────────────────────────────────────


class TokenSsoPublicConfig(BaseModel):
    enabled: bool
    display_name: str
    auto_redirect: bool


class TokenSsoSettingsOut(BaseModel):
    enabled: bool
    auto_redirect: bool
    display_name: str
    login_url: str
    return_param: str
    token_cookie: str
    verify_url: str
    body_format: str
    request_template: str
    client_id: str
    has_service_key: bool
    service_key_header: str
    success_path: str
    success_values: str
    username_path: str
    display_name_path: str
    email_path: str
    auto_provision: bool
    default_role: str
    public_base_url: str
    ca_bundle: str
    timeout_seconds: int
    # SSO(IAM)에 등록할 복귀 주소 — 공개 주소(설정) 또는 이 요청 기준으로 계산.
    callback_url: str


class TokenSsoSettingsUpdate(BaseModel):
    enabled: bool | None = None
    auto_redirect: bool | None = None
    display_name: str | None = Field(None, max_length=64)
    login_url: str | None = Field(None, max_length=1024)
    return_param: str | None = Field(None, max_length=64)
    token_cookie: str | None = Field(None, max_length=64)
    verify_url: str | None = Field(None, max_length=1024)
    body_format: str | None = None
    request_template: str | None = Field(None, max_length=4096)
    client_id: str | None = Field(None, max_length=255)
    service_key: str | None = Field(None, max_length=2048)
    clear_service_key: bool | None = None
    service_key_header: str | None = Field(None, max_length=64)
    success_path: str | None = Field(None, max_length=255)
    success_values: str | None = Field(None, max_length=255)
    username_path: str | None = Field(None, max_length=255)
    display_name_path: str | None = Field(None, max_length=255)
    email_path: str | None = Field(None, max_length=255)
    auto_provision: bool | None = None
    default_role: str | None = None
    public_base_url: str | None = Field(None, max_length=512)
    ca_bundle: str | None = Field(None, max_length=512)
    timeout_seconds: int | None = None


class TokenSsoTestRequest(BaseModel):
    # 비우면 이 브라우저의 토큰 쿠키로 확인한다(관리자가 사내 SSO 에 로그인된 상태라면 그대로 쓰인다).
    token: str | None = Field(None, max_length=8192)


# ── 주소·응답 ─────────────────────────────────────────────────────────────


def _state_key(binding: str) -> str:
    # 저장소에는 쿠키 원문이 아니라 해시를 키로 둔다.
    return f"token_sso_state:{store.binding_hash(binding)}"


def _callback_url(request: Request, cfg: dict[str, Any]) -> str:
    return f"{_origin(request, cfg)}{CALLBACK_PATH}"


def _front_redirect(request: Request, cfg: dict[str, Any], **params: str) -> RedirectResponse:
    resp = RedirectResponse(
        f"{_origin(request, cfg)}{FRONTEND_CALLBACK_PATH}?{urlencode(params)}",
        status_code=status.HTTP_302_FOUND,
    )
    resp.headers["Cache-Control"] = "no-store"
    resp.headers["Referrer-Policy"] = "no-referrer"
    return resp


def _fail(request: Request, db: Session, cfg: dict[str, Any], exc: TokenSsoError, *,
          username: str | None = None, user: User | None = None) -> RedirectResponse:
    logger.info("token_sso login failure: %s — %s", exc.code, exc.detail)
    audit_logger.record(
        db,
        action="login.failure",
        actor=user,
        actor_username=username,
        status="failure",
        target_type="user",
        target_id=user.id if user else None,
        details={"method": "token_sso", "reason": exc.code, "detail": exc.detail[:300]},
        request=request,
    )
    resp = _front_redirect(request, cfg, error=exc.code)
    resp.delete_cookie(BIND_COOKIE, path=BIND_COOKIE_PATH)
    return resp


# ── 공개 엔드포인트 ────────────────────────────────────────────────────────


@router.get("/config", response_model=TokenSsoPublicConfig)
def public_config(db: Session = Depends(get_db)):
    return sso.public_view(sso.load_config(db))


@router.get("/login")
def start_login(
    request: Request,
    return_to: str | None = Query(None, max_length=512),
    db: Session = Depends(get_db),
):
    cfg = sso.load_config(db)
    if not sso.is_ready(cfg):
        return _front_redirect(request, cfg, error="disabled")
    ip = login_rate_limiter.client_ip(request)
    allowed, _ = login_rate_limiter.check_login_allowed(ip, "")
    if not allowed:
        return _front_redirect(request, cfg, error="rate_limited")
    callback_url = _callback_url(request, cfg)
    binding = store.random_token()
    store.store_put(_state_key(binding), {"return_to": store.safe_return_to(return_to)}, store.STATE_TTL_SECONDS)
    resp = RedirectResponse(sso.login_redirect_url(cfg, callback_url), status_code=status.HTTP_302_FOUND)
    resp.headers["Cache-Control"] = "no-store"
    resp.set_cookie(
        BIND_COOKIE,
        binding,
        max_age=store.STATE_TTL_SECONDS,
        path=BIND_COOKIE_PATH,
        httponly=True,
        samesite="lax",  # SSO → callback 은 최상위 GET 이동이라 Lax 로 전송된다
        secure=callback_url.startswith("https://"),
    )
    return resp


@router.get("/callback")
def callback(request: Request, db: Session = Depends(get_db)):
    cfg = sso.load_config(db)
    if not sso.is_ready(cfg):
        return _front_redirect(request, cfg, error="disabled")
    ip = login_rate_limiter.client_ip(request)
    allowed, _ = login_rate_limiter.check_login_allowed(ip, "")
    if not allowed:
        return _front_redirect(request, cfg, error="rate_limited")

    binding = request.cookies.get(BIND_COOKIE) or ""
    record = store.store_pop(_state_key(binding)) if binding else None
    if record is None:
        return _fail(request, db, cfg, TokenSsoError("state_invalid", "PEP 가 시작하지 않았거나 만료된 로그인"))
    token = request.cookies.get(str(cfg["token_cookie"])) or ""
    if not token:
        return _fail(request, db, cfg, TokenSsoError(
            "token_missing", f"{cfg['token_cookie']} 쿠키 없음 — PEP 주소가 SSO 쿠키 도메인 밖일 수 있음",
        ))
    try:
        ident = sso.verify_token(cfg, token=token, client_ip=ip, cookies=dict(request.cookies))
    except TokenSsoError as exc:
        return _fail(request, db, cfg, exc)

    username = str(ident["username"])
    user = db.query(User).filter(User.username == username).first()
    created = False
    if user is None:
        if not cfg.get("auto_provision"):
            login_rate_limiter.record_failure(ip, username)
            return _fail(request, db, cfg, TokenSsoError("user_not_found", "PEP 계정 없음(자동 생성 꺼짐)"),
                         username=username)
        user = provision_user(db, username=username, display_name=ident["display_name"], email=ident["email"],
                              role=str(cfg.get("default_role") or ""), method="token_sso")
        if user is None:
            return _fail(request, db, cfg, TokenSsoError("provision_failed", "계정 자동 생성 실패"), username=username)
        created = True
    if not user.is_active:
        login_rate_limiter.record_failure(ip, username)
        return _fail(request, db, cfg, TokenSsoError("user_inactive", "비활성 계정"), username=username, user=user)

    # 비어 있는 프로필만 IAM 값으로 채운다(운영자가 고친 값은 덮지 않는다).
    display_name, email = ident["display_name"], ident["email"]
    if not created and ((display_name and not user.display_name) or (email and not user.email)):
        user.display_name = user.display_name or display_name
        user.email = user.email or (email[:255] if email else None)
        db.commit()
        db.refresh(user)

    login_rate_limiter.record_success(ip, username)
    handoff = store.random_token()
    store.store_put(
        f"handoff:{handoff}",
        {
            "access_token": create_access_token(subject=user.username, role=user.role),
            "user_id": user.id,
            "return_to": record.get("return_to") or "/",
        },
        store.HANDOFF_TTL_SECONDS,
    )
    audit_logger.record(
        db,
        action="login.success",
        actor=user,
        status="success",
        target_type="user",
        target_id=user.id,
        details={"method": "token_sso", "provisioned": created},
        request=request,
    )
    resp = _front_redirect(request, cfg, code=handoff, via="token-sso")
    resp.delete_cookie(BIND_COOKIE, path=BIND_COOKIE_PATH)
    return resp


@router.post("/exchange", response_model=OidcExchangeResponse)
def exchange(payload: OidcExchangeRequest, db: Session = Depends(get_db)):
    if not sso.is_ready(sso.load_config(db)):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="사내 SSO 로그인이 꺼져 있습니다.")
    data = store.store_pop(f"handoff:{payload.code}")
    if not data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="로그인 확인 코드가 만료됐거나 이미 사용됐습니다. 다시 로그인하세요.",
        )
    user = db.query(User).filter(User.id == data.get("user_id")).first()
    if user is None or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="계정을 사용할 수 없습니다.")
    return OidcExchangeResponse(
        access_token=data["access_token"],
        user=UserOut.model_validate(user),
        return_to=store.safe_return_to(data.get("return_to")),
    )


# ── 관리자 설정 ───────────────────────────────────────────────────────────


def _settings_out(request: Request, cfg: dict[str, Any]) -> TokenSsoSettingsOut:
    return TokenSsoSettingsOut(**sso.admin_view(cfg), callback_url=_callback_url(request, cfg))


@router.get("/settings", response_model=TokenSsoSettingsOut)
def get_settings(request: Request, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    return _settings_out(request, sso.load_config(db))


@router.put("/settings", response_model=TokenSsoSettingsOut)
def update_settings(
    payload: TokenSsoSettingsUpdate,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_admin),
):
    try:
        cfg, changed = sso.save_config(db, payload.model_dump(exclude_unset=True))
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    audit_logger.record(
        db,
        action="settings.token_sso.update",
        actor=actor,
        status="success",
        target_type="app_setting",
        target_id=sso.SETTING_KEY,
        # 바뀐 필드 이름만 — 값(특히 service key)은 남기지 않는다.
        details={"changed": changed, "enabled": bool(cfg.get("enabled"))},
        request=request,
    )
    return _settings_out(request, cfg)


@router.post("/settings/test")
def test_settings(
    payload: TokenSsoTestRequest,
    request: Request,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    cfg = sso.load_config(db)
    token = (payload.token or "").strip() or request.cookies.get(str(cfg.get("token_cookie") or "")) or ""
    return sso.check_connection(
        cfg, token=token, client_ip=login_rate_limiter.client_ip(request), cookies=dict(request.cookies),
    )
