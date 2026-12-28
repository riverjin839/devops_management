"""클라이언트 IP 판정(`services/client_ip.py`) — X-Forwarded-For 를 신뢰 프록시 단계 수만큼 오른쪽에서 읽는다.

예전의 "첫 번째 값" 은 요청자가 헤더로 바꿀 수 있어 IP 단위 횟수 제한·계정 잠금 등록 IP 예외·감사 로그 IP 를
속일 수 있었다(PR #1014 Codex 리뷰). 실제 Postgres + TestClient.
"""
import os
import uuid
from types import SimpleNamespace

import pytest

os.environ.setdefault("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test")

from fastapi.testclient import TestClient  # noqa: E402

from app.auth.security import create_access_token  # noqa: E402
from app.database import Base, SessionLocal, engine  # noqa: E402
from app.main import _ensure_pgvector_extension, _run_migrations, app  # noqa: E402
from app.models.app_setting import AppSetting  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.signup_request import SignupRequest  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services import audit_logger, client_ip, login_rate_limiter  # noqa: E402
from app.services import signup_service as signup  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _schema():
    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    _run_migrations()


@pytest.fixture(autouse=True)
def _restore_setting():
    db = SessionLocal()
    row = db.query(AppSetting).filter(AppSetting.key == client_ip.SETTING_KEY).first()
    saved = dict(row.value) if row else None
    client_ip.invalidate_cache()
    yield
    row = db.query(AppSetting).filter(AppSetting.key == client_ip.SETTING_KEY).first()
    if saved is None:
        if row is not None:
            db.delete(row)
    else:
        row.value = saved
    db.commit()
    db.close()
    client_ip.invalidate_cache()


def _req(xff: list[str] | None, peer: str = "10.9.9.9"):
    headers = {}
    if xff is not None:
        headers["x-forwarded-for"] = ", ".join(xff)
    return SimpleNamespace(headers=headers, client=SimpleNamespace(host=peer))


# ── 판정 규칙 ────────────────────────────────────────────────────────────


@pytest.mark.parametrize("chain,hops,expected", [
    (None, 1, "10.9.9.9"),                               # 헤더 없음 → 접속 IP
    (["1.1.1.1"], 0, "10.9.9.9"),                        # 0 단계 → 헤더 무시
    (["1.1.1.1"], 1, "1.1.1.1"),                         # nginx 하나
    (["6.6.6.6", "1.1.1.1"], 1, "1.1.1.1"),              # 요청자가 넣은 6.6.6.6 은 버린다
    (["6.6.6.6", "1.1.1.1", "172.16.0.2"], 2, "1.1.1.1"),  # LB(172.16.0.2) 뒤 nginx
    (["1.1.1.1"], 3, "1.1.1.1"),                         # 값이 단계 수보다 적으면 가장 왼쪽
])
def test_pick(chain, hops, expected):
    assert client_ip.resolve(_req(chain), hops=hops) == expected


def test_multiple_header_lines_are_joined():
    class Headers(dict):
        def getlist(self, k):
            return ["6.6.6.6", "1.1.1.1, 172.16.0.2"] if k == "x-forwarded-for" else []

    req = SimpleNamespace(headers=Headers(), client=SimpleNamespace(host="10.9.9.9"))
    assert client_ip.forwarded_chain(req) == ["6.6.6.6", "1.1.1.1", "172.16.0.2"]
    assert client_ip.resolve(req, hops=1) == "172.16.0.2"


def test_default_is_one_hop_and_setting_applies():
    db = SessionLocal()
    db.query(AppSetting).filter(AppSetting.key == client_ip.SETTING_KEY).delete()
    db.commit()
    client_ip.invalidate_cache()
    assert client_ip.trusted_hops() == 1
    client_ip.save_hops(db, 0)
    assert client_ip.trusted_hops() == 0
    assert login_rate_limiter.client_ip(_req(["6.6.6.6", "1.1.1.1"])) == "10.9.9.9"
    with pytest.raises(ValueError):
        client_ip.save_hops(db, 9)
    db.close()


def test_audit_log_ip_uses_same_rule():
    ip, _ = audit_logger._extract_client(_req(["6.6.6.6", "1.1.1.1"]))
    assert ip == "1.1.1.1"


# ── 스푸핑으로 가입 신청 IP 제한을 피하지 못한다 ─────────────────────────


def test_rotating_spoofed_header_hits_signup_limit(monkeypatch):
    counters: dict[str, int] = {}

    def fake_incr(key, max_count, window):  # noqa: ARG001
        counters[key] = counters.get(key, 0) + 1
        return counters[key] <= max_count, counters[key]

    monkeypatch.setattr(login_rate_limiter, "incr_window", fake_incr)
    db = SessionLocal()
    signup.save_config(db, {"enabled": True})
    client = TestClient(app)
    codes = []
    try:
        for i in range(signup.IP_MAX_SUBMITS + 1):
            # 매번 다른 가짜 값을 앞에 넣어도 nginx 가 붙인 실제 IP(맨 뒤)는 같다.
            hdr = {"X-Forwarded-For": f"203.0.113.{i}, 198.51.100.7"}
            r = client.post("/api/v1/auth/signup", headers=hdr, json={
                "username": f"ip-{uuid.uuid4().hex[:8]}", "password": "Signup-pass-2026",
                "display_name": "아이피", "email": "ip@corp.example",
            })
            codes.append(r.status_code)
        assert codes[-1] == 429, codes
        assert list(counters) == ["signup:ip:198.51.100.7"]
    finally:
        db.query(SignupRequest).filter(SignupRequest.username.like("ip-%")).delete(synchronize_session=False)
        db.query(AppSetting).filter(AppSetting.key == signup.SETTING_KEY).delete()
        db.commit()
        db.close()


# ── 관리자 설정 API ──────────────────────────────────────────────────────


@pytest.fixture
def admin():
    db = SessionLocal()
    u = User(username=f"cip-admin-{uuid.uuid4().hex[:8]}", hashed_password="x", role="admin", is_active=True)
    v = User(username=f"cip-viewer-{uuid.uuid4().hex[:8]}", hashed_password="x", role="viewer", is_active=True)
    db.add_all([u, v])
    db.commit()
    yield u, v
    db.query(AuditLog).filter(AuditLog.actor_username == u.username).delete(synchronize_session=False)
    db.query(User).filter(User.id.in_([u.id, v.id])).delete(synchronize_session=False)
    db.commit()
    db.close()


def _h(user: User) -> dict:
    return {"Authorization": f"Bearer {create_access_token(subject=user.username, role=user.role)}"}


def test_settings_api_diagnoses_and_saves(admin):
    a, v = admin
    client = TestClient(app)
    hdr = {**_h(a), "X-Forwarded-For": "6.6.6.6, 1.1.1.1"}
    assert client.get("/api/v1/auth/client-ip/settings", headers=_h(v)).status_code == 403
    r = client.get("/api/v1/auth/client-ip/settings", headers=hdr)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["trusted_proxy_hops"] == 1 and body["resolved_ip"] == "1.1.1.1"
    assert body["forwarded_for"] == ["6.6.6.6", "1.1.1.1"]
    peer = body["peer_ip"]  # TestClient 버전에 따라 "testclient" 또는 "unknown"
    assert {c["hops"]: c["ip"] for c in body["candidates"]}[2] == "6.6.6.6"
    assert client.put("/api/v1/auth/client-ip/settings", headers=hdr, json={"trusted_proxy_hops": 7}).status_code == 422
    r = client.put("/api/v1/auth/client-ip/settings", headers=hdr, json={"trusted_proxy_hops": 0})
    assert r.status_code == 200 and r.json()["resolved_ip"] == peer
    db = SessionLocal()
    assert db.query(AuditLog).filter(AuditLog.action == "settings.client_ip.update",
                                     AuditLog.actor_username == a.username).count() == 1
    db.close()
