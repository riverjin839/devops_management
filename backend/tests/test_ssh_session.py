"""세션 SSH 계정 보관(D-304) — 실제 Redis·Postgres + TestClient, SSH 접속만 가짜."""
import json
import time
import uuid

import paramiko
import pytest
import redis
from fastapi.testclient import TestClient

from app.auth.security import create_access_token, decode_access_token, hash_password
from app.config import settings
from app.database import Base, SessionLocal, engine
from app.main import _ensure_pgvector_extension, _run_migrations, app
from app.models.cluster import Cluster
from app.models.management_server import ManagementServer
from app.models.user import User
from app.schemas.playbook import PlaybookRunRequest
from app.services import ssh_runner, ssh_session
from app.services.ssh_session import SENTINEL

SECRET = "S3cret-node-pw"
OPEN = "/api/v1/auth/ssh-session"
TEST = "/api/v1/node-ssh/test"

rds = redis.Redis.from_url(settings.redis_url)
try:
    rds.ping()
except redis.RedisError:
    pytest.skip("Redis 필요", allow_module_level=True)


@pytest.fixture(scope="module", autouse=True)
def _schema():
    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    _run_migrations()


@pytest.fixture
def db():
    s = SessionLocal()
    yield s
    s.rollback()
    s.close()


@pytest.fixture
def token(db):
    u = User(username=f"ssh-{uuid.uuid4().hex[:10]}", hashed_password=hash_password("pw-1234"),
             role="operator", display_name="t", is_active=True)
    db.add(u)
    db.commit()
    yield create_access_token(subject=u.username, role="operator")
    db.query(User).filter(User.id == u.id).delete()
    db.commit()


@pytest.fixture
def registered(db):
    host = f"reg-{uuid.uuid4().hex[:8]}"
    db.add(ManagementServer(name=host, host=host))
    db.commit()
    yield host
    db.query(ManagementServer).filter(ManagementServer.name == host).delete()
    db.commit()


@pytest.fixture
def client(token):
    c = TestClient(app)
    c.headers["Authorization"] = f"Bearer {token}"
    assert c.post(OPEN).json() == {"username": None}
    return c


@pytest.fixture
def ssh(monkeypatch):
    """접속 시도를 (host, password) 로 기록하고 SECRET 이 아니면 인증 실패시킨다."""
    calls = []

    def connect(self, **kw):
        calls.append((kw["hostname"], kw.get("password")))
        if kw.get("password") != SECRET:
            raise paramiko.AuthenticationException("Authentication failed.")

    monkeypatch.setattr(paramiko.SSHClient, "connect", connect)
    return calls


def _try(client, host, password, username="root"):
    r = client.post(TEST, json={"host": host, "username": username, "password": password})
    assert r.status_code == 200, r.text
    return r.json()


def _sid(client):
    return decode_access_token(client.headers["Authorization"][7:])["sid"]


def _raw(client, kind="cred"):
    return rds.get(f"pep:ssh_session:{_sid(client)}:{kind}")


def test_success_is_kept_encrypted_and_reused(client, ssh, registered):
    assert _try(client, "10.9.9.1", SECRET)["status"] == "ok"
    assert client.post(OPEN).json() == {"username": "root"}
    raw = _raw(client)
    assert SECRET.encode() not in raw and b"root" not in raw
    assert _try(client, registered, SENTINEL)["status"] == "ok"
    assert ssh[-1] == (registered, SECRET)
    # 성공했던 서버는 등록돼 있지 않아도 다시 쓸 수 있다
    assert _try(client, "10.9.9.1", SENTINEL)["status"] == "ok"


def test_collected_cluster_nodes_are_registered(client, ssh, db):
    c = Cluster(name=f"reg-{uuid.uuid4().hex[:8]}", api_endpoint="https://x:6443",
                node_ips=json.dumps([{"name": "reg-node-1", "ip": "10.66.0.1", "ips": ["10.66.0.1", "127.0.0.1"]}]))
    db.add(c)
    db.commit()
    try:
        _try(client, "10.9.9.1", SECRET)
        assert _try(client, "10.66.0.1", SENTINEL)["status"] == "ok"
        assert _try(client, "127.0.0.1", SENTINEL)["status"] != "ok"
    finally:
        db.delete(c)
        db.commit()


def test_failed_password_is_not_kept(client, ssh):
    assert _try(client, "10.9.9.1", "wrong")["status"] == "auth_error"
    assert _raw(client) is None


def test_first_account_wins(client, ssh):
    _try(client, "10.9.9.1", SECRET)
    _try(client, "10.9.9.2", SECRET, username="admin")
    assert client.post(OPEN).json() == {"username": "root"}


def test_unregistered_host_and_other_user_refused_without_connecting(client, ssh, registered):
    _try(client, "10.9.9.1", SECRET)
    n = len(ssh)
    assert "등록되지 않은" in _try(client, "evil.example", SENTINEL)["error"]
    assert "사용자가 다름" in _try(client, registered, SENTINEL, username="admin")["error"]
    assert len(ssh) == n


def test_rejected_host_is_not_retried(client, ssh, registered, monkeypatch):
    _try(client, "10.9.9.1", SECRET)
    accept = paramiko.SSHClient.connect

    def reject(self, **kw):
        ssh.append((kw["hostname"], "rejected"))
        raise paramiko.AuthenticationException("no")

    monkeypatch.setattr(paramiko.SSHClient, "connect", reject)
    assert _try(client, registered, SENTINEL)["status"] == "auth_error"
    n = len(ssh)
    assert "거부된 적" in _try(client, registered, SENTINEL)["error"]
    assert len(ssh) == n
    monkeypatch.setattr(paramiko.SSHClient, "connect", accept)
    assert _try(client, registered, SECRET)["status"] == "ok"  # 같은 계정을 직접 넣어 성공하면 풀린다
    assert _try(client, registered, SENTINEL)["status"] == "ok"


def test_cookie_or_token_alone_is_useless(client, ssh, token):
    _try(client, "10.9.9.1", SECRET)
    other = TestClient(app, headers={"Authorization": f"Bearer {token}"})
    assert "직접 입력" in _try(other, "10.9.9.1", SENTINEL)["error"]
    assert other.post(OPEN).json() == {"username": None}
    assert other.post(OPEN).json() == {"username": None}  # 새로 받은 다른 키로도 풀리지 않는다
    client.headers["Authorization"] = "Bearer " + create_access_token(
        subject=decode_access_token(token)["sub"], role="operator")
    assert client.post(OPEN).json() == {"username": None}


def test_lost_key_cookie_can_be_replaced(client, ssh):
    """브라우저를 껐다 켜면 키 쿠키만 사라진다 — 풀 수 없는 옛 암호문이 새 보관을 막으면 안 된다."""
    _try(client, "10.9.9.1", SECRET)
    client.cookies.clear()
    assert client.post(OPEN).json() == {"username": None}
    _try(client, "10.9.9.1", SECRET, username="ops")
    assert client.post(OPEN).json() == {"username": "ops"}


def test_logout_discards_and_blocks_late_save(client, ssh):
    _try(client, "10.9.9.1", SECRET)
    r = client.post("/api/v1/auth/logout")
    assert r.status_code == 204 and "Max-Age=0" in r.headers["set-cookie"]
    assert _raw(client) is None
    # 로그아웃 뒤에 끝난 접속이 다시 보관하지 못한다
    late = ssh_session.EnteredPassword(SECRET)
    late.session = ssh_session.SshSession(_sid(client), "x", int(time.time()) + 60, b"k" * 32)
    ssh_session.auth_succeeded(late, "root", ["10.9.9.1"])
    assert _raw(client) is None


def test_refresh_keeps_and_password_change_discards(client, ssh):
    _try(client, "10.9.9.1", SECRET)
    sid = _sid(client)
    client.headers["Authorization"] = "Bearer " + client.post("/api/v1/auth/refresh").json()["access_token"]
    assert _sid(client) == sid
    assert client.post(OPEN).json() == {"username": "root"}
    r = client.post("/api/v1/auth/me/password", json={"current_password": "pw-1234", "new_password": "pw-5678-new"})
    assert r.status_code == 200, r.text
    assert _raw(client) is None


def test_forget(client, ssh):
    _try(client, "10.9.9.1", SECRET)
    assert client.delete(OPEN).status_code == 204
    assert client.post(OPEN).json() == {"username": None}


def test_cookie_flags():
    db = SessionLocal()
    name = f"ssh-{uuid.uuid4().hex[:10]}"
    db.add(User(username=name, hashed_password="x", role="operator", display_name="t", is_active=True))
    db.commit()
    try:
        h = {"Authorization": "Bearer " + create_access_token(subject=name, role="operator")}
        plain = TestClient(app).post(OPEN, headers=h).headers["set-cookie"]
        tls = TestClient(app).post(OPEN, headers={**h, "Origin": "https://pep"}).headers["set-cookie"]
    finally:
        db.query(User).filter(User.username == name).delete()
        db.commit()
        db.close()
    assert "HttpOnly" in plain and "SameSite=strict" in plain and "Secure" not in plain
    assert "Secure" in tls


def test_saved_job_credentials_are_never_captured(client, ssh):
    """DB 에서 푼 비밀번호는 평범한 str — 요청 안에서 접속에 성공해도 세션에 들어가지 않는다."""
    ssh_runner.test_connection(ssh_runner.SSHTarget(host="10.9.9.1", password=SECRET))
    ssh_session.auth_succeeded(SECRET, "root", ["10.9.9.1"])
    assert _raw(client) is None


def test_marker_survives_model_dump_and_lost_marker_fails_closed():
    body = PlaybookRunRequest(ssh_username="root", ssh_password=SENTINEL)
    assert isinstance(body.model_dump()["ssh_password"], ssh_session.SessionPassword)
    assert SECRET not in json.dumps(body.model_dump())
    with pytest.raises(ssh_session.SessionCredentialError):
        ssh_session.reveal(SENTINEL, "root", "10.9.9.1")


def test_websocket_init_uses_kept_account(client, ssh, registered, monkeypatch):
    _try(client, "10.9.9.1", SECRET)
    monkeypatch.setattr(paramiko.SSHClient, "invoke_shell", lambda self, **kw: (_ for _ in ()).throw(OSError("stop")))
    with client.websocket_connect(f"/api/v1/node-ssh/session?token={client.headers['Authorization'][7:]}") as ws:
        ws.send_text(json.dumps({"type": "init", "host": registered, "username": "root", "password": SENTINEL}))
        ws.receive_text()
        assert "stop" in ws.receive_text()
    assert ssh[-1] == (registered, SECRET)
