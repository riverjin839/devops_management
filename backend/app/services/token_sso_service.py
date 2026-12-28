"""사내 토큰 SSO 로그인 — SSO 로그인 페이지 → 브라우저 쿠키 토큰 → 사내 IAM 검증 API (D-264).

표준(OIDC/SAML)이 아닌 사내 통합로그인용이다. 흐름:
1. PEP 가 SSO 로그인 페이지(``login_url``)로 보낸다. 복귀 주소는 ``return_param`` 이름의 query 로 싣는다.
2. SSO 인증 후 브라우저에 토큰 쿠키(``token_cookie``, 예: AMTOKEN)가 상위 도메인으로 설정된 채 PEP 콜백으로 돌아온다.
3. PEP 백엔드가 쿠키를 직접 읽어 IAM 검증 API(``verify_url``)에 POST 하고, 응답에서 사번 등을 꺼낸다.

설치마다 다른 값(주소·쿠키 이름·요청 본문·응답 필드 경로·성공 판정)은 전부 Settings ▸ 접근 제어 화면의
``AppSetting`` ``auth.token_sso`` 에서 고친다(UI-First). 요청 본문은 JSON 템플릿이고 문자열 값 안의
``{token}``·``{client_ip}``·``{client_id}``·``{service_key}``·``{cookie:이름}`` 을 바꿔 넣는다.

보안 요점
- 토큰 쿠키는 브라우저 → PEP 백엔드로만 흐르고 FE 가 만지지 않는다. 로그·감사·응답에 토큰을 넣지 않는다.
- 로그인은 PEP 가 시작한 것만 받는다 — 시작할 때 심은 HttpOnly 바인딩 쿠키를 콜백에서 1회 소비한다.
  (SSO 가 복귀 URL 의 query 를 보존하는지 모르므로 state 를 URL 에 싣지 않는다.)
- service key 는 ``secret_box`` 암호문으로만 저장하고 조회 응답에는 ``has_service_key`` 만 싣는다.
- 외부 호출은 타임아웃을 두고 예외를 ``TokenSsoError`` 로 감싼다(HTTP 500 을 올리지 않는다).
"""
from __future__ import annotations

import json
import logging
import os
import re
import time
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

import httpx
from sqlalchemy.orm import Session

from app.models.app_setting import AppSetting
from app.services import secret_box
from app.services.sso_accounts import PROVISION_ROLES

logger = logging.getLogger("k8s_monitor.token_sso")

SETTING_KEY = "auth.token_sso"

DEFAULT_TEMPLATE: dict[str, Any] = {
    "amToken": "{token}",
    "clientIp": "{client_ip}",
    "iamAclSystemId": "{client_id}",
}

DEFAULTS: dict[str, Any] = {
    "enabled": False,
    "auto_redirect": False,
    "display_name": "사내 SSO",
    "login_url": "",
    "return_param": "returnUrl",
    "token_cookie": "AMTOKEN",
    "verify_url": "",
    "body_format": "json",
    "request_template": DEFAULT_TEMPLATE,
    "client_id": "",
    "service_key_encrypted": None,
    "service_key_header": "",
    "success_path": "",
    "success_values": "",
    "username_path": "employeeId",
    "display_name_path": "",
    "email_path": "",
    "auto_provision": False,
    "default_role": "viewer",
    "public_base_url": "",
    "ca_bundle": "",
    "timeout_seconds": 10,
}

BODY_FORMATS = ("json", "form")

# 프론트가 사람 문구로 바꾸는 사유 코드(``/auth/callback?error=``).
ERROR_CODES = (
    "disabled",
    "rate_limited",
    "state_invalid",
    "token_missing",
    "verify_failed",
    "verify_rejected",
    "claim_missing",
    "user_not_found",
    "user_inactive",
    "provision_failed",
)

_COOKIE_NAME_RE = re.compile(r"^[A-Za-z0-9_.\-]{1,64}$")
_HEADER_NAME_RE = re.compile(r"^[A-Za-z0-9\-]{0,64}$")
_COOKIE_PLACEHOLDER_RE = re.compile(r"\{cookie:([A-Za-z0-9_.\-]{1,64})\}")


class TokenSsoError(Exception):
    """사유 코드(``code``)와 운영자용 설명(``detail`` — 토큰·키 미포함)을 함께 든다."""

    def __init__(self, code: str, detail: str = "") -> None:
        super().__init__(detail or code)
        self.code = code if code in ERROR_CODES else "verify_failed"
        self.detail = detail


# ── 설정 ─────────────────────────────────────────────────────────────────


def load_config(db: Session) -> dict[str, Any]:
    row = db.query(AppSetting).filter(AppSetting.key == SETTING_KEY).first()
    cfg = dict(DEFAULTS)
    if row is not None and isinstance(row.value, dict):
        for k in DEFAULTS:
            if k in row.value:
                cfg[k] = row.value[k]
    return cfg


def is_ready(cfg: dict[str, Any]) -> bool:
    """로그인 버튼을 띄워도 되는 상태 — 켜져 있고 로그인·검증 주소와 사번 경로가 있다."""
    return bool(cfg.get("enabled")) and all(
        str(cfg.get(k) or "").strip() for k in ("login_url", "verify_url", "token_cookie", "username_path")
    )


def public_view(cfg: dict[str, Any]) -> dict[str, Any]:
    ready = is_ready(cfg)
    return {
        "enabled": ready,
        "display_name": str(cfg.get("display_name") or DEFAULTS["display_name"]),
        "auto_redirect": ready and bool(cfg.get("auto_redirect")),
    }


def admin_view(cfg: dict[str, Any]) -> dict[str, Any]:
    out = {k: v for k, v in cfg.items() if k != "service_key_encrypted"}
    out["has_service_key"] = bool(cfg.get("service_key_encrypted"))
    out["request_template"] = json.dumps(cfg.get("request_template") or {}, ensure_ascii=False, indent=2)
    return out


def _validate_url(value: str, field: str, *, allow_query: bool) -> str:
    v = (value or "").strip()
    if not v:
        return ""
    p = urlparse(v)
    if p.scheme not in ("http", "https") or not p.netloc:
        raise ValueError(f"{field} 는 http(s):// 로 시작하는 주소여야 합니다.")
    if p.fragment or (p.query and not allow_query):
        raise ValueError(f"{field} 에는 {'fragment' if allow_query else 'query·fragment'} 를 넣을 수 없습니다.")
    return v if allow_query else v.rstrip("/")


def _parse_template(raw: Any) -> dict[str, Any]:
    if isinstance(raw, str):
        try:
            raw = json.loads(raw) if raw.strip() else {}
        except ValueError as exc:
            raise ValueError(f"요청 본문 템플릿이 JSON 이 아닙니다: {exc}")
    if not isinstance(raw, dict):
        raise ValueError("요청 본문 템플릿은 JSON 객체({...})여야 합니다.")
    if "{token}" not in json.dumps(raw):
        raise ValueError("요청 본문 템플릿에 {token} 자리가 없습니다.")
    return raw


def save_config(db: Session, patch: dict[str, Any]) -> tuple[dict[str, Any], list[str]]:
    """``patch`` 의 키만 바꿔 저장한다. (새 설정, 바뀐 필드 이름 목록 — 감사 로그용, 값 미포함).

    ``service_key``: 문자열이 오면 교체(암호화), ``clear_service_key=True`` 면 삭제, 없으면 유지.
    잘못된 값은 ``ValueError``(사람 문구)로 거절한다.
    """
    cfg = load_config(db)
    changed: list[str] = []

    def _set(key: str, value: Any) -> None:
        if cfg.get(key) != value:
            cfg[key] = value
            changed.append(key)

    for key in ("enabled", "auto_redirect", "auto_provision"):
        if patch.get(key) is not None:
            _set(key, bool(patch[key]))
    if patch.get("display_name") is not None:
        _set("display_name", str(patch["display_name"]).strip()[:64] or DEFAULTS["display_name"])
    if patch.get("login_url") is not None:
        _set("login_url", _validate_url(str(patch["login_url"]), "로그인 URL", allow_query=True))
    if patch.get("verify_url") is not None:
        _set("verify_url", _validate_url(str(patch["verify_url"]), "검증 URL", allow_query=True))
    if patch.get("public_base_url") is not None:
        _set("public_base_url", _validate_url(str(patch["public_base_url"]), "공개 주소", allow_query=False))
    if patch.get("return_param") is not None:
        v = str(patch["return_param"]).strip()
        if v and not _COOKIE_NAME_RE.match(v):
            raise ValueError("복귀 파라미터 이름에는 영문·숫자·_ . - 만 쓸 수 있습니다.")
        _set("return_param", v)
    if patch.get("token_cookie") is not None:
        v = str(patch["token_cookie"]).strip()
        if not _COOKIE_NAME_RE.match(v):
            raise ValueError("토큰 쿠키 이름에는 영문·숫자·_ . - 만 쓸 수 있습니다.")
        _set("token_cookie", v)
    if patch.get("body_format") is not None:
        v = str(patch["body_format"]).strip()
        if v not in BODY_FORMATS:
            raise ValueError("요청 형식은 json 또는 form 만 고를 수 있습니다.")
        _set("body_format", v)
    if patch.get("request_template") is not None:
        _set("request_template", _parse_template(patch["request_template"]))
    if patch.get("client_id") is not None:
        _set("client_id", str(patch["client_id"]).strip()[:255])
    if patch.get("service_key_header") is not None:
        v = str(patch["service_key_header"]).strip()
        if not _HEADER_NAME_RE.match(v):
            raise ValueError("service key 헤더 이름에는 영문·숫자·- 만 쓸 수 있습니다.")
        _set("service_key_header", v)
    for key in ("success_path", "success_values", "username_path", "display_name_path", "email_path"):
        if patch.get(key) is not None:
            _set(key, str(patch[key]).strip()[:255])
    if patch.get("default_role") is not None:
        role = str(patch["default_role"]).strip()
        if role not in PROVISION_ROLES:
            raise ValueError("자동 생성 계정의 기본 역할은 viewer 또는 operator 만 고를 수 있습니다.")
        _set("default_role", role)
    if patch.get("ca_bundle") is not None:
        _set("ca_bundle", str(patch["ca_bundle"]).strip()[:512])
    if patch.get("timeout_seconds") is not None:
        t = int(patch["timeout_seconds"])
        if not 1 <= t <= 60:
            raise ValueError("타임아웃은 1~60초 사이여야 합니다.")
        _set("timeout_seconds", t)

    if patch.get("clear_service_key"):
        if cfg.get("service_key_encrypted"):
            cfg["service_key_encrypted"] = None
            changed.append("service_key")
    elif isinstance(patch.get("service_key"), str) and patch["service_key"].strip():
        cfg["service_key_encrypted"] = secret_box.encrypt(patch["service_key"].strip())
        changed.append("service_key")

    if cfg.get("enabled") and not is_ready(cfg):
        raise ValueError("SSO 를 켜려면 로그인 URL·검증 URL·토큰 쿠키·사번 경로를 먼저 입력하세요.")

    row = db.query(AppSetting).filter(AppSetting.key == SETTING_KEY).first()
    if row is None:
        db.add(AppSetting(key=SETTING_KEY, value=cfg))
    else:
        row.value = cfg
    db.commit()
    return cfg, changed


def service_key(cfg: dict[str, Any]) -> str:
    try:
        return secret_box.decrypt(cfg.get("service_key_encrypted")) or ""
    except ValueError:
        logger.warning("token_sso: service key 복호화 실패 — SECRET_KEY 가 바뀌었을 수 있다(다시 저장 필요)")
        return ""


# ── SSO 로그인 페이지 주소 ─────────────────────────────────────────────────


def login_redirect_url(cfg: dict[str, Any], callback_url: str) -> str:
    """``login_url`` 에 복귀 주소를 붙인다. 복귀 파라미터 이름이 비어 있으면 그대로(IAM 에 등록된 복귀 주소)."""
    url = str(cfg["login_url"])
    param = str(cfg.get("return_param") or "").strip()
    if not param:
        return url
    p = urlparse(url)
    query = [(k, v) for k, v in parse_qsl(p.query, keep_blank_values=True) if k != param]
    query.append((param, callback_url))
    return urlunparse(p._replace(query=urlencode(query)))


# ── IAM 검증 호출 (fail-safe) ─────────────────────────────────────────────

# 테스트가 httpx.MockTransport 를 끼운다.
_transport: httpx.BaseTransport | None = None


def _tls_verify(cfg: dict[str, Any]) -> str | bool:
    path = str(cfg.get("ca_bundle") or "").strip()
    if not path:
        return True
    if not os.path.isfile(path):
        raise TokenSsoError("verify_failed", f"CA 번들 파일 없음: {path}")
    return path


def render_body(template: dict[str, Any], values: dict[str, str], cookies: dict[str, str]) -> dict[str, Any]:
    """템플릿 문자열 값 안의 자리표시자를 바꾼다(키는 그대로). 숫자·불리언 등은 손대지 않는다."""

    def sub(v: Any) -> Any:
        if isinstance(v, str):
            for k, val in values.items():
                v = v.replace("{" + k + "}", val)
            return _COOKIE_PLACEHOLDER_RE.sub(lambda m: cookies.get(m.group(1), ""), v)
        if isinstance(v, dict):
            return {k: sub(x) for k, x in v.items()}
        if isinstance(v, list):
            return [sub(x) for x in v]
        return v

    return sub(template)


def get_path(data: Any, path: str) -> Any:
    """``a.b.0.c`` 점 경로로 값을 꺼낸다. 없으면 None."""
    cur = data
    for part in [p for p in (path or "").split(".") if p]:
        if isinstance(cur, dict):
            cur = cur.get(part)
        elif isinstance(cur, list) and part.isdigit() and int(part) < len(cur):
            cur = cur[int(part)]
        else:
            return None
    return cur


def path_str(data: Any, path: str) -> str | None:
    if not path:
        return None
    v = get_path(data, path)
    if isinstance(v, (str, int)) and not isinstance(v, bool):
        s = str(v).strip()
        return s or None
    return None


def call_verify(cfg: dict[str, Any], *, token: str, client_ip: str,
                cookies: dict[str, str]) -> tuple[int, Any, float]:
    """검증 API 를 부른다. (HTTP 상태, JSON 본문, 걸린 ms). 연결·JSON 오류는 ``TokenSsoError``."""
    values = {
        "token": token,
        "client_ip": client_ip,
        "client_id": str(cfg.get("client_id") or ""),
        "service_key": service_key(cfg),
    }
    body = render_body(cfg.get("request_template") or DEFAULT_TEMPLATE, values, cookies)
    headers = {"Accept": "application/json"}
    header_name = str(cfg.get("service_key_header") or "").strip()
    if header_name and values["service_key"]:
        headers[header_name] = values["service_key"]
    timeout = float(cfg.get("timeout_seconds") or DEFAULTS["timeout_seconds"])
    verify = _tls_verify(cfg)
    t0 = time.perf_counter()
    try:
        with httpx.Client(timeout=timeout, transport=_transport, verify=verify, follow_redirects=False) as c:
            if cfg.get("body_format") == "form":
                form = {k: v if isinstance(v, str) else json.dumps(v) for k, v in body.items()}
                r = c.post(cfg["verify_url"], data=form, headers=headers)
            else:
                r = c.post(cfg["verify_url"], json=body, headers=headers)
    except httpx.TimeoutException:
        raise TokenSsoError("verify_failed", f"검증 API 응답 시간 초과({timeout:,.0f}초)")
    except httpx.HTTPError as exc:
        raise TokenSsoError("verify_failed", f"검증 API 연결 실패: {type(exc).__name__}")
    elapsed = (time.perf_counter() - t0) * 1000
    try:
        data = r.json()
    except ValueError:
        ctype = r.headers.get("content-type", "?")
        raise TokenSsoError("verify_failed", f"검증 API 응답이 JSON 이 아님(HTTP {r.status_code}, {ctype})")
    return r.status_code, data, elapsed


def judge(cfg: dict[str, Any], status_code: int, data: Any) -> dict[str, str | None]:
    """응답에서 사용자 정보를 꺼낸다. 거절이면 ``TokenSsoError``."""
    if status_code != 200:
        raise TokenSsoError("verify_rejected", f"검증 API HTTP {status_code}")
    success_path = str(cfg.get("success_path") or "").strip()
    if success_path:
        accepted = [v.strip().lower() for v in str(cfg.get("success_values") or "").split(",") if v.strip()]
        actual = get_path(data, success_path)
        actual_s = str(actual).strip().lower() if actual is not None else ""
        ok = actual_s in accepted if accepted else actual_s not in ("", "false", "0", "none", "null")
        if not ok:
            raise TokenSsoError("verify_rejected", f"성공 판정 실패: {success_path}={str(actual)[:40]!r}")
    username = path_str(data, str(cfg.get("username_path") or ""))
    if not username or len(username) > 64:
        raise TokenSsoError("claim_missing", f"응답에 사번 경로 '{cfg.get('username_path')}' 값이 없거나 64자를 넘음")
    return {
        "username": username,
        "display_name": path_str(data, str(cfg.get("display_name_path") or "")),
        "email": path_str(data, str(cfg.get("email_path") or "")),
    }


def verify_token(cfg: dict[str, Any], *, token: str, client_ip: str, cookies: dict[str, str]) -> dict[str, str | None]:
    status_code, data, _ = call_verify(cfg, token=token, client_ip=client_ip, cookies=cookies)
    return judge(cfg, status_code, data)


# ── 연결 확인 (Settings "연결 확인") ─────────────────────────────────────────

_SENSITIVE_KEY_RE = re.compile(r"token|jwt|secret|key|password|passwd|session|cookie", re.I)


def mask_preview(data: Any) -> Any:
    """응답 구조를 보여 주되 토큰 같은 값은 가린다 — 민감해 보이는 키의 값, 32자 넘는 문자열."""

    def m(v: Any, key: str = "") -> Any:
        if isinstance(v, dict):
            return {k: m(x, str(k)) for k, x in v.items()}
        if isinstance(v, list):
            return [m(x, key) for x in v[:20]]
        if isinstance(v, str):
            if (key and _SENSITIVE_KEY_RE.search(key)) or len(v) > 32:
                return f"…({len(v):,}자 가림)"
            return v
        return v

    return m(data)


def check_connection(cfg: dict[str, Any], *, token: str, client_ip: str, cookies: dict[str, str]) -> dict[str, Any]:
    """실제 토큰으로 검증 API 를 불러 본다. 예외 없이 단계별 결과와 가린 응답 미리보기를 돌려준다."""
    steps: list[dict[str, Any]] = []
    out: dict[str, Any] = {"ok": False, "steps": steps, "response_preview": None, "username": None}
    if not str(cfg.get("verify_url") or "").strip():
        steps.append({"name": "config", "ok": False, "detail": "검증 URL 이 비어 있음"})
        return out
    if not token:
        steps.append({"name": "token", "ok": False,
                      "detail": f"토큰 없음 — 이 브라우저에 {cfg.get('token_cookie')} 쿠키가 없고 직접 입력한 값도 없음"})
        return out
    steps.append({"name": "token", "ok": True, "detail": f"{len(token):,}자"})
    try:
        status_code, data, elapsed = call_verify(cfg, token=token, client_ip=client_ip, cookies=cookies)
    except TokenSsoError as exc:
        steps.append({"name": "verify", "ok": False, "detail": exc.detail})
        return out
    # 문자열로 싣는다 — 프론트 응답 변환이 키를 camelCase 로 바꾸면 운영자가 경로를 잘못 적는다.
    out["response_preview"] = json.dumps(mask_preview(data), ensure_ascii=False, indent=2)
    steps.append({"name": "verify", "ok": status_code == 200, "detail": f"HTTP {status_code} · {int(elapsed):,}ms"})
    try:
        ident = judge(cfg, status_code, data)
    except TokenSsoError as exc:
        steps.append({"name": "judge", "ok": False, "detail": exc.detail})
        return out
    out["username"] = ident["username"]
    steps.append({"name": "judge", "ok": True, "detail": f"사번 {ident['username']}"})
    out["ok"] = True
    return out
