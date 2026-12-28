"""D-264 사내 토큰 SSO — 가짜 IAM 검증 API(httpx.MockTransport)로 전체 흐름을 태운다.

state·handoff 저장소는 프로세스 메모리 폴백으로 고정하고 로그인 레이트리밋은 끈다(test_auth_oidc 와 같음).
"""
import json
import os
import uuid
from urllib.parse import parse_qs, urlparse

import httpx
import pytest

os.environ.setdefault(
    "DATABASE_URL",
    "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test",
)

from fastapi.testclient import TestClient  # noqa: E402

from app.auth.security import create_access_token, decode_access_token  # noqa: E402
from app.database import Base, SessionLocal, engine  # noqa: E402
from app.main import _ensure_pgvector_extension, _run_migrations, app  # noqa: E402
from app.models.app_setting import AppSetting  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services import login_rate_limiter  # noqa: E402
from app.services import oidc_service as store  # noqa: E402
from app.services import token_sso_service as sso  # noqa: E402

LOGIN_URL = "https://amdev.corp.test/sso/am/login.jsp?app=x"
VERIFY_URL = "https://iam.corp.test/agentless/verifyToken.jsp"
CLIENT_ID = "PEP-ACL-01"
SERVICE_KEY = "svc-key-never-leak"
AMTOKEN = "am-token-" + "x" * 40


@pytest.fixture(scope="module", autouse=True)
def _ensure_schema():
    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    _run_migrations()
    yield


@pytest.fixture
def db():
    session = SessionLocal()
    try:
        yield session
    finally:
        session.rollback()
        session.close()


class FakeIam:
    def __init__(self) -> None:
        self.employee_id = f"E{uuid.uuid4().hex[:8]}"
        self.status = 200
        self.body: dict | None = None
        self.requests: list[httpx.Request] = []

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if str(request.url) != VERIFY_URL:
            return httpx.Response(404)
        payload = json.loads(request.content or b"{}")
        if self.body is not None:
            return httpx.Response(self.status, json=self.body)
        if payload.get("amToken") != AMTOKEN:
            return httpx.Response(200, json={"resultCode": "F", "message": "invalid token"})
        return httpx.Response(self.status, json={
            "resultCode": "S",
            "data": {"employeeId": self.employee_id, "name": "홍길동", "mail": "hong@corp.test",
                     "refreshToken": "jwt." + "y" * 60},
        })


@pytest.fixture
def iam(monkeypatch):
    fake = FakeIam()
    monkeypatch.setattr(sso, "_transport", httpx.MockTransport(fake.handler))
    monkeypatch.setattr(store, "_redis_client", False)
    monkeypatch.setattr(store, "_memory", store._MemoryStore())
    monkeypatch.setattr(login_rate_limiter, "check_login_allowed", lambda ip, u: (True, None))
    monkeypatch.setattr(login_rate_limiter, "record_failure", lambda ip, u: None)
    monkeypatch.setattr(login_rate_limiter, "record_success", lambda ip, u: None)
    return fake


def _write_cfg(db, **over):
    cfg = dict(sso.DEFAULTS)
    cfg.update({
        "enabled": True, "login_url": LOGIN_URL, "verify_url": VERIFY_URL, "client_id": CLIENT_ID,
        "service_key_encrypted": sso.secret_box.encrypt(SERVICE_KEY), "service_key_header": "X-Service-Key",
        "success_path": "resultCode", "success_values": "S",
        "username_path": "data.employeeId", "display_name_path": "data.name", "email_path": "data.mail",
    })
    cfg.update(over)
    row = db.query(AppSetting).filter(AppSetting.key == sso.SETTING_KEY).first()
    if row is None:
        db.add(AppSetting(key=sso.SETTING_KEY, value=cfg))
    else:
        row.value = cfg
    db.commit()


@pytest.fixture
def sso_cfg(db):
    row = db.query(AppSetting).filter(AppSetting.key == sso.SETTING_KEY).first()
    original = dict(row.value) if row is not None else None
    _write_cfg(db)
    yield lambda **over: _write_cfg(db, **over)
    row = db.query(AppSetting).filter(AppSetting.key == sso.SETTING_KEY).first()
    if original is None:
        if row is not None:
            db.delete(row)
    else:
        row.value = original
    db.commit()


@pytest.fixture
def client():
    return TestClient(app, follow_redirects=False)


@pytest.fixture
def cleanup_users(db):
    names: list[str] = []
    yield names
    db.query(User).filter(User.username.in_(names)).delete(synchronize_session=False)
    db.commit()


def _make_user(db, username: str, *, role: str = "operator", active: bool = True):
    u = User(username=username, hashed_password=None, role=role, display_name=None, is_active=active)
    db.add(u)
    db.commit()
    db.refresh(u)
    return u


def _start(client, return_to: str = "/tasks-mgmt?x=1") -> dict:
    r = client.get("/api/v1/auth/token-sso/login", params={"return_to": return_to})
    assert r.status_code == 302, r.text
    loc = urlparse(r.headers["location"])
    assert f"{loc.scheme}://{loc.netloc}{loc.path}" == LOGIN_URL.split("?")[0]
    return {k: v[0] for k, v in parse_qs(loc.query).items()}


def _callback(client, *, token: str | None = AMTOKEN) -> dict:
    if token is not None:
        client.cookies.set("AMTOKEN", token)
    r = client.get("/api/v1/auth/token-sso/callback", params={"login": ""}, headers={"X-Forwarded-For": "10.1.2.3"})
    assert r.status_code == 302, r.text
    loc = urlparse(r.headers["location"])
    assert loc.path == "/auth/callback"
    return {k: v[0] for k, v in parse_qs(loc.query).items()}


def _audit_reasons(db, username: str) -> list:
    rows = db.query(AuditLog).filter(AuditLog.actor_username == username).all()
    return [(r.action, (r.details or {}).get("reason")) for r in rows]


def test_public_config(client, sso_cfg):
    assert client.get("/api/v1/auth/token-sso/config").json() == {
        "enabled": True, "display_name": "사내 SSO", "auto_redirect": False,
    }
    sso_cfg(auto_redirect=True)
    assert client.get("/api/v1/auth/token-sso/config").json()["auto_redirect"] is True
    sso_cfg(enabled=False, auto_redirect=True)
    body = client.get("/api/v1/auth/token-sso/config").json()
    assert body["enabled"] is False and body["auto_redirect"] is False


def test_disabled_flow(client, iam, sso_cfg):
    sso_cfg(enabled=False)
    r = client.get("/api/v1/auth/token-sso/login")
    assert r.status_code == 302 and "error=disabled" in r.headers["location"]
    assert client.post("/api/v1/auth/token-sso/exchange", json={"code": "x" * 20}).status_code == 404


def test_login_redirect_keeps_query_and_adds_return(client, iam, sso_cfg):
    q = _start(client)
    assert q["app"] == "x"
    assert q["returnUrl"].endswith("/api/v1/auth/token-sso/callback")
    sso_cfg(return_param="")
    q = _start(client)
    assert "returnUrl" not in q


def test_full_flow_existing_user(client, iam, sso_cfg, db, cleanup_users):
    user = _make_user(db, iam.employee_id)
    cleanup_users.append(user.username)
    _start(client)
    q = _callback(client)
    assert q["via"] == "token-sso" and "code" in q
    req = iam.requests[-1]
    body = json.loads(req.content)
    assert body == {"amToken": AMTOKEN, "clientIp": "10.1.2.3", "iamAclSystemId": CLIENT_ID}
    assert req.headers["X-Service-Key"] == SERVICE_KEY
    r = client.post("/api/v1/auth/token-sso/exchange", json={"code": q["code"]})
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["return_to"] == "/tasks-mgmt?x=1"
    assert decode_access_token(data["access_token"])["sub"] == user.username
    db.refresh(user)
    assert user.display_name == "홍길동" and user.email == "hong@corp.test"
    # handoff 는 1회용
    assert client.post("/api/v1/auth/token-sso/exchange", json={"code": q["code"]}).status_code == 400


def test_auto_provision(client, iam, sso_cfg, db, cleanup_users):
    sso_cfg(auto_provision=True, default_role="operator")
    cleanup_users.append(iam.employee_id)
    _start(client)
    q = _callback(client)
    assert "code" in q
    user = db.query(User).filter(User.username == iam.employee_id).one()
    assert user.role == "operator" and user.hashed_password is None and user.employee_id == iam.employee_id


def test_unknown_user_rejected(client, iam, sso_cfg, db):
    _start(client)
    assert _callback(client)["error"] == "user_not_found"
    assert ("login.failure", "user_not_found") in _audit_reasons(db, iam.employee_id)


def test_inactive_user_rejected(client, iam, sso_cfg, db, cleanup_users):
    cleanup_users.append(_make_user(db, iam.employee_id, active=False).username)
    _start(client)
    assert _callback(client)["error"] == "user_inactive"


def test_callback_without_start_is_rejected(client, iam, sso_cfg):
    assert _callback(client)["error"] == "state_invalid"
    assert iam.requests == []


def test_binding_is_one_time(client, iam, sso_cfg, db, cleanup_users):
    cleanup_users.append(_make_user(db, iam.employee_id).username)
    _start(client)
    bind = client.cookies.get("pep_token_sso_bind")
    assert "code" in _callback(client)
    client.cookies.set("pep_token_sso_bind", bind)
    assert _callback(client)["error"] == "state_invalid"


def test_token_cookie_missing(client, iam, sso_cfg):
    _start(client)
    assert _callback(client, token=None)["error"] == "token_missing"
    assert iam.requests == []


def test_invalid_token_rejected(client, iam, sso_cfg):
    _start(client)
    assert _callback(client, token="forged")["error"] == "verify_rejected"


def test_http_error_and_non_json(client, iam, sso_cfg):
    iam.status, iam.body = 500, {"error": "x"}
    _start(client)
    assert _callback(client)["error"] == "verify_rejected"

    def text_handler(request):
        return httpx.Response(200, text="<html>ok</html>", headers={"content-type": "text/html"})

    sso._transport = httpx.MockTransport(text_handler)
    _start(client)
    assert _callback(client)["error"] == "verify_failed"


def test_unreachable_is_structured(client, iam, sso_cfg, monkeypatch):
    def boom(request):
        raise httpx.ConnectError("down")

    monkeypatch.setattr(sso, "_transport", httpx.MockTransport(boom))
    _start(client)
    assert _callback(client)["error"] == "verify_failed"


def test_username_path_missing(client, iam, sso_cfg):
    sso_cfg(username_path="data.nope")
    _start(client)
    assert _callback(client)["error"] == "claim_missing"


def test_success_path_optional(client, iam, sso_cfg, db, cleanup_users):
    cleanup_users.append(_make_user(db, iam.employee_id).username)
    sso_cfg(success_path="")
    _start(client)
    assert "code" in _callback(client)


def test_render_body_placeholders():
    out = sso.render_body(
        {"t": "{token}", "n": {"ip": "{client_ip}", "sm": "{cookie:SMSESSION}"}, "k": 1, "l": ["{client_id}"]},
        {"token": "T", "client_ip": "1.2.3.4", "client_id": "C", "service_key": ""},
        {"SMSESSION": "S"},
    )
    assert out == {"t": "T", "n": {"ip": "1.2.3.4", "sm": "S"}, "k": 1, "l": ["C"]}


def test_form_body(monkeypatch):
    seen: list[httpx.Request] = []

    def handler(request):
        seen.append(request)
        return httpx.Response(200, json={"employeeId": "E1"})

    monkeypatch.setattr(sso, "_transport", httpx.MockTransport(handler))
    cfg = {**sso.DEFAULTS, "verify_url": VERIFY_URL, "body_format": "form", "client_id": "C"}
    assert sso.verify_token(cfg, token="T", client_ip="1.1.1.1", cookies={})["username"] == "E1"
    assert parse_qs(seen[0].content.decode()) == {"amToken": ["T"], "clientIp": ["1.1.1.1"], "iamAclSystemId": ["C"]}


def _admin_headers(db, cleanup_users):
    name = f"adm-{uuid.uuid4().hex[:6]}"
    cleanup_users.append(_make_user(db, name, role="admin").username)
    return {"Authorization": f"Bearer {create_access_token(subject=name, role='admin')}"}


def test_admin_settings_roundtrip(client, iam, sso_cfg, db, cleanup_users):
    h = _admin_headers(db, cleanup_users)
    r = client.get("/api/v1/auth/token-sso/settings", headers=h)
    assert r.status_code == 200
    body = r.json()
    assert body["has_service_key"] is True and SERVICE_KEY not in r.text
    assert body["callback_url"].endswith("/api/v1/auth/token-sso/callback")
    assert json.loads(body["request_template"])["amToken"] == "{token}"

    r = client.put("/api/v1/auth/token-sso/settings", headers=h, json={
        "request_template": '{"tok": "{token}", "sm": "{cookie:SMSESSION}"}', "clear_service_key": True,
        "auto_redirect": True,
    })
    assert r.status_code == 200, r.text
    assert r.json()["has_service_key"] is False and r.json()["auto_redirect"] is True

    for bad in ({"request_template": "[1]"}, {"request_template": '{"a": "b"}'}, {"request_template": "{x"},
                {"token_cookie": "a b"}, {"body_format": "xml"}, {"timeout_seconds": 0},
                {"login_url": "ftp://x"}, {"enabled": True, "verify_url": ""}):
        r = client.put("/api/v1/auth/token-sso/settings", headers=h, json=bad)
        assert r.status_code == 400, bad
    audit = db.query(AuditLog).filter(AuditLog.action == "settings.token_sso.update").all()
    assert audit and all(SERVICE_KEY not in json.dumps(a.details) for a in audit)


def test_settings_require_admin(client, sso_cfg, db, cleanup_users):
    name = f"op-{uuid.uuid4().hex[:6]}"
    cleanup_users.append(_make_user(db, name, role="operator").username)
    h = {"Authorization": f"Bearer {create_access_token(subject=name, role='operator')}"}
    assert client.get("/api/v1/auth/token-sso/settings", headers=h).status_code == 403
    assert client.put("/api/v1/auth/token-sso/settings", headers=h, json={}).status_code == 403
    assert client.post("/api/v1/auth/token-sso/settings/test", headers=h, json={}).status_code == 403


def test_connection_check_uses_browser_cookie_and_masks(client, iam, sso_cfg, db, cleanup_users):
    h = _admin_headers(db, cleanup_users)
    r = client.post("/api/v1/auth/token-sso/settings/test", headers=h, json={})
    assert r.json()["ok"] is False and r.json()["steps"][0]["name"] == "token"

    client.cookies.set("AMTOKEN", AMTOKEN)
    r = client.post("/api/v1/auth/token-sso/settings/test", headers=h, json={})
    out = r.json()
    assert out["ok"] is True and out["username"] == iam.employee_id
    preview = json.loads(out["response_preview"])
    assert preview["data"]["employeeId"] == iam.employee_id
    assert "가림" in preview["data"]["refreshToken"]
    assert AMTOKEN not in r.text and SERVICE_KEY not in r.text

    r = client.post("/api/v1/auth/token-sso/settings/test", headers=h, json={"token": "forged"})
    out = r.json()
    assert out["ok"] is False and out["steps"][-1]["name"] == "judge"
    assert json.loads(out["response_preview"]) == {"resultCode": "F", "message": "invalid token"}
