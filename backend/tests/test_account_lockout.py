"""계정 잠금 — 5회 실패 잠금 · 등록 IP 예외 · 메일 6자리 인증번호 해제 · 관리자 해제 · 정책 설정.

실제 Postgres + TestClient. 요청 IP 는 X-Forwarded-For 로 바꾼다(테스트마다 다른 IP 라 IP 단위 제한에 걸리지 않음).
메일 발송은 `_send_code_mail` 을 바꿔 끼워 보낸 번호를 잡는다.
"""
import os
import uuid

import pytest

os.environ.setdefault(
    "DATABASE_URL",
    "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test",
)

from fastapi.testclient import TestClient  # noqa: E402

from app.auth.security import create_access_token, hash_password  # noqa: E402
from app.database import Base, SessionLocal, engine  # noqa: E402
from app.main import _ensure_pgvector_extension, _run_migrations, app  # noqa: E402
from app.models.app_setting import AppSetting  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services import account_lockout  # noqa: E402

PASSWORD = "pw-correct-1234"
REG = object()  # 기본값 표식 — 사용자마다 다른 등록 IP(IP 단위 제한 카운터가 테스트끼리 섞이지 않게)


@pytest.fixture(scope="module", autouse=True)
def _ensure_schema():
    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    _run_migrations()
    yield


@pytest.fixture(autouse=True)
def _default_policy():
    s = SessionLocal()
    try:
        s.query(AppSetting).filter(AppSetting.key == account_lockout.SETTINGS_KEY).delete()
        s.commit()
    finally:
        s.close()
    yield


@pytest.fixture
def db():
    session = SessionLocal()
    try:
        yield session
    finally:
        session.rollback()
        session.close()


@pytest.fixture
def client():
    return TestClient(app)


@pytest.fixture
def sent(monkeypatch):
    box: list[str] = []

    def fake_send(db, user, code, ttl):  # noqa: ARG001
        box.append(code)
        return True, None

    monkeypatch.setattr(account_lockout, "_send_code_mail", fake_send)
    return box


def _ip() -> str:
    n = uuid.uuid4().int
    return f"198.{n % 250}.{(n >> 8) % 250}.{(n >> 16) % 250 + 1}"


def _make_user(db, *, role: str = "operator", email: str | None = "lock.tester@company.co.kr",
               ip=REG) -> User:
    name = f"lk-{uuid.uuid4().hex[:10]}"
    if ip is REG:
        ip = _ip()
    user = User(username=name, hashed_password=hash_password(PASSWORD), role=role, display_name="Lock Tester",
                is_active=True, email=email, ip=ip, employee_id=name)
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def _login(client, username, password, ip):
    return client.post("/api/v1/auth/login", json={"username": username, "password": password},
                       headers={"X-Forwarded-For": ip})


def _lock(client, user, ip):
    for _ in range(4):
        r = _login(client, user.username, "wrong", ip)
        assert r.status_code == 401
    r = _login(client, user.username, "wrong", ip)
    assert r.status_code == 423
    return r


def test_five_failures_lock_and_block_correct_password(client, db):
    user = _make_user(db)
    ip = _ip()
    r = _login(client, user.username, "wrong", ip)
    assert r.status_code == 401
    assert "4회 더 틀리면" in r.json()["detail"]
    for _ in range(3):
        assert _login(client, user.username, "wrong", ip).status_code == 401
    r = _login(client, user.username, "wrong", ip)
    assert r.status_code == 423
    body = r.json()["detail"]
    assert body["code"] == "account_locked"
    assert body["can_email"] is True
    assert body["email_masked"].startswith("lo***@")
    # 잠긴 뒤에는 맞는 비밀번호도 거부
    assert _login(client, user.username, PASSWORD, ip).status_code == 423
    db.refresh(user)
    assert user.locked_at is not None and user.locked_ip == ip and user.failed_login_count == 5


def test_registered_ip_never_locks(client, db):
    user = _make_user(db)
    for _ in range(7):
        r = _login(client, user.username, "wrong", user.ip)
        assert r.status_code == 401
    db.refresh(user)
    assert user.locked_at is None and (user.failed_login_count or 0) == 0
    assert _login(client, user.username, PASSWORD, user.ip).status_code == 200


def test_registered_ip_can_login_while_locked_and_clears_lock(client, db):
    user = _make_user(db)
    _lock(client, user, _ip())
    r = _login(client, user.username, PASSWORD, user.ip)
    assert r.status_code == 200
    db.refresh(user)
    assert user.locked_at is None and user.failed_login_count == 0


def test_same_ip_exempt_off_locks_registered_ip(client, db):
    s = SessionLocal()
    account_lockout.set_policy(s, {"same_ip_exempt": False})
    s.close()
    user = _make_user(db)
    _lock(client, user, user.ip)


def test_success_resets_counter(client, db):
    user = _make_user(db)
    ip = _ip()
    for _ in range(3):
        _login(client, user.username, "wrong", ip)
    assert _login(client, user.username, PASSWORD, ip).status_code == 200
    db.refresh(user)
    assert user.failed_login_count == 0


def test_email_code_unlock_flow(client, db, sent):
    user = _make_user(db)
    ip = _ip()
    _lock(client, user, ip)
    hdr = {"X-Forwarded-For": ip}
    r = client.post("/api/v1/auth/unlock/request", json={"username": user.username}, headers=hdr)
    assert r.status_code == 200, r.text
    assert r.json()["email_masked"].startswith("lo***@")
    assert len(sent) == 1 and len(sent[0]) == 6 and sent[0].isdigit()
    # 재발송 간격
    r = client.post("/api/v1/auth/unlock/request", json={"username": user.username}, headers=hdr)
    assert r.status_code == 429
    db.refresh(user)
    assert user.unlock_code_hash and sent[0] not in user.unlock_code_hash  # 번호 자체는 저장하지 않는다
    wrong = "000000" if sent[0] != "000000" else "111111"
    r = client.post("/api/v1/auth/unlock/verify", json={"username": user.username, "code": wrong}, headers=hdr)
    assert r.status_code == 400 and "남은 시도 4회" in r.json()["detail"]
    r = client.post("/api/v1/auth/unlock/verify", json={"username": user.username, "code": sent[0]}, headers=hdr)
    assert r.status_code == 200 and r.json()["unlocked"] is True
    db.refresh(user)
    assert user.locked_at is None and user.unlock_code_hash is None
    assert _login(client, user.username, PASSWORD, ip).status_code == 200


def test_code_invalidated_after_max_attempts(client, db, sent):
    user = _make_user(db)
    ip = _ip()
    _lock(client, user, ip)
    hdr = {"X-Forwarded-For": ip}
    client.post("/api/v1/auth/unlock/request", json={"username": user.username}, headers=hdr)
    wrong = "000000" if sent[0] != "000000" else "111111"
    for _ in range(4):
        client.post("/api/v1/auth/unlock/verify", json={"username": user.username, "code": wrong}, headers=hdr)
    r = client.post("/api/v1/auth/unlock/verify", json={"username": user.username, "code": wrong}, headers=hdr)
    assert "무효" in r.json()["detail"]
    r = client.post("/api/v1/auth/unlock/verify", json={"username": user.username, "code": sent[0]}, headers=hdr)
    assert r.status_code == 400
    db.refresh(user)
    assert user.locked_at is not None


def test_unlock_request_rejects_unlocked_or_unknown(client, db, sent):
    user = _make_user(db)
    hdr = {"X-Forwarded-For": _ip()}
    assert client.post("/api/v1/auth/unlock/request", json={"username": user.username}, headers=hdr).status_code == 400
    assert client.post("/api/v1/auth/unlock/request", json={"username": "nobody-x"}, headers=hdr).status_code == 400
    assert sent == []


def test_no_email_cannot_request_code(client, db, sent):
    user = _make_user(db, email=None)
    ip = _ip()
    r = _lock(client, user, ip)
    assert r.json()["detail"]["can_email"] is False
    r = client.post("/api/v1/auth/unlock/request", json={"username": user.username}, headers={"X-Forwarded-For": ip})
    assert r.status_code == 400 and sent == []


def test_admin_unlock(client, db):
    admin = _make_user(db, role="admin", ip=None)
    user = _make_user(db)
    _lock(client, user, _ip())
    token = create_access_token(subject=admin.username, role="admin")
    hdr = {"Authorization": f"Bearer {token}"}
    rows = client.get("/api/v1/ui-settings/assignees", headers=hdr).json()["data"]
    row = next(a for a in rows if a.get("id") == user.id)
    assert row["lockedAt"] and row["failedLoginCount"] == 5
    r = client.post(f"/api/v1/auth/users/{user.id}/unlock", headers=hdr)
    assert r.status_code == 200
    db.refresh(user)
    assert user.locked_at is None and user.failed_login_count == 0
    # viewer/operator 는 못 푼다
    op = create_access_token(subject=user.username, role="operator")
    assert client.post(f"/api/v1/auth/users/{user.id}/unlock",
                       headers={"Authorization": f"Bearer {op}"}).status_code == 403


def test_policy_settings_roundtrip_and_disable(client, db):
    admin = _make_user(db, role="admin", ip=None)
    hdr = {"Authorization": f"Bearer {create_access_token(subject=admin.username, role='admin')}"}
    r = client.get("/api/v1/auth/lockout/settings", headers=hdr)
    assert r.status_code == 200 and r.json()["max_failures"] == 5
    r = client.put("/api/v1/auth/lockout/settings", json={"max_failures": 3, "code_ttl_minutes": 999}, headers=hdr)
    assert r.json()["max_failures"] == 3 and r.json()["code_ttl_minutes"] == 60  # 상한으로 자름
    user = _make_user(db)
    ip = _ip()
    for _ in range(2):
        assert _login(client, user.username, "wrong", ip).status_code == 401
    assert _login(client, user.username, "wrong", ip).status_code == 423
    # 끄면 잠긴 계정도 비밀번호로 들어온다
    client.put("/api/v1/auth/lockout/settings", json={"enabled": False}, headers=hdr)
    assert _login(client, user.username, PASSWORD, ip).status_code == 200


def test_mask_email():
    assert account_lockout.mask_email("kisu.kim@company.co.kr") == "ki***@company.co.kr"
    assert account_lockout.mask_email("ab@x.io") == "a***@x.io"
    assert account_lockout.mask_email(None) is None
    assert account_lockout.mask_email("nomail") is None
