"""로그인 세션 동안만 보관하는 SSH 계정 — 한 번 접속에 성공한 비밀번호를 다른 SSH 화면이 다시 묻지 않게 한다(D-304).

보관
- 사람이 요청 본문에 직접 넣은 비밀번호로 **SSH 인증에 성공했을 때만**, 세션마다 처음 성공한 계정 하나를 둔다.
  DB 에 저장된 자격증명(배치잡·Isilon·관리 도구)은 평범한 ``str`` 이라 여기로 들어오지 않는다.
- 값은 Redis 에 AES-256-GCM 암호문으로만 둔다. 키는 브라우저의 HttpOnly 쿠키(``COOKIE``)와 ``SECRET_KEY`` 를 합쳐
  만들고 쿠키 값은 서버에 남기지 않는다 — Redis 덤프(AOF 포함)와 ``SECRET_KEY`` 가 함께 새도 풀리지 않는다.
- TTL 은 토큰 만료와 같고(재발급 때 같이 연장), 로그아웃·비밀번호 변경은 즉시 지운다.

사용
- 화면은 비밀번호 대신 ``SENTINEL`` 을 보낸다. 요청 모델의 ``SshPassword`` 가 이를 ``SessionPassword`` 로 바꾸고,
  평문은 접속 직전(``ssh_runner._build_client``)과 Ansible 변수를 만들 때만 :func:`reveal` 로 꺼낸다.
  ``SessionPassword`` 의 문자열 값은 표식 그대로라, 표시를 잃어도 평문이 새지 않고 접속이 거부된다.
- 탈취된 로그인으로 아무 서버에나 비밀번호를 보내 빼내지 못하게, PEP 에 등록된 서버이거나 이 세션에서
  같은 계정으로 이미 인증에 성공한 서버에만 쓴다. 한 번 거부된 서버에는 다시 시도하지 않는다(계정 잠금 방지).
"""
from __future__ import annotations

import base64
import json
import logging
import secrets
import time
from contextvars import ContextVar
from dataclasses import dataclass, field
from typing import Annotated, Any, Iterable, Optional
from urllib.parse import parse_qs

import paramiko
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from pydantic import AfterValidator
from starlette.requests import HTTPConnection

from app.auth.security import decode_access_token, session_max_seconds
from app.config import settings
from app.services.login_rate_limiter import _get_client

logger = logging.getLogger("k8s_monitor.ssh_session")

COOKIE = "pep_ssh_key"
COOKIE_PATH = "/api"
# 프론트 `lib/sshSession.ts` 의 SESSION_SSH_PASSWORD 와 같은 값.
SENTINEL = "__pep_session_ssh__"

_scope: ContextVar[Optional[dict]] = ContextVar("pep_ssh_session_scope", default=None)


class SessionCredentialError(paramiko.AuthenticationException):
    """보관된 계정을 쓸 수 없음 — 호출부의 기존 인증 실패 처리(auth_error)를 그대로 탄다."""


@dataclass
class SshSession:
    sid: str
    subject: str
    expires_at: int
    key: bytes = field(repr=False)
    _registered: Optional[set[str]] = field(default=None, repr=False)

    def redis_key(self, kind: str) -> str:
        return _redis_key(self.sid, kind)

    @property
    def aad(self) -> bytes:
        return f"{self.sid}:{self.subject}".encode()

    def cipher(self) -> AESGCM:
        derived = HKDF(algorithm=hashes.SHA256(), length=32, salt=self.sid.encode(), info=b"pep-ssh-session-v1").derive(
            self.key + settings.secret_key.encode()
        )
        return AESGCM(derived)

    def is_registered(self, host: str) -> bool:
        if self._registered is None:
            self._registered = _registered_hosts()
        return bool(_host_keys(host) & self._registered)


class EnteredPassword(str):
    """사람이 이 요청에 직접 넣은 비밀번호 — 인증에 성공하면 세션에 보관할 수 있다."""

    session: SshSession


class SessionPassword(str):
    """「세션에 보관된 계정을 쓰라」는 표식. 평문은 :func:`reveal` 로만 나온다."""

    session: Optional[SshSession]


def _redis_key(sid: str, kind: str) -> str:
    return f"pep:ssh_session:{sid}:{kind}"


# ── 요청 → 세션 ──────────────────────────────────────────────────────────────


class SshSessionMiddleware:
    """지금 요청의 ASGI scope 만 걸어 둔다 — 토큰·쿠키는 SSH 비밀번호가 든 요청에서만 읽는다."""

    def __init__(self, app):  # noqa: ANN001
        self.app = app

    async def __call__(self, scope, receive, send):  # noqa: ANN001
        if scope["type"] not in ("http", "websocket"):
            await self.app(scope, receive, send)
            return
        token = _scope.set(scope)
        try:
            await self.app(scope, receive, send)
        finally:
            _scope.reset(token)


def new_key() -> str:
    return base64.urlsafe_b64encode(secrets.token_bytes(32)).decode()


def decode_key(cookie: Optional[str]) -> Optional[bytes]:
    try:
        raw = base64.urlsafe_b64decode((cookie or "").encode())
    except ValueError:
        return None
    return raw if len(raw) == 32 else None


def from_token(token: Optional[str], cookie: Optional[str]) -> Optional[SshSession]:
    key = decode_key(cookie)
    if key is None or not token:
        return None
    payload = decode_access_token(token) or {}
    if not payload.get("sid") or not payload.get("sub"):
        return None
    return SshSession(sid=payload["sid"], subject=payload["sub"], expires_at=int(payload["exp"]), key=key)


def current() -> Optional[SshSession]:
    scope = _scope.get()
    if scope is None:
        return None
    conn = HTTPConnection(scope)
    if scope["type"] == "websocket":
        token = (parse_qs(scope.get("query_string", b"").decode("latin-1")).get("token") or [None])[0]
    else:
        kind, _, token = conn.headers.get("authorization", "").partition(" ")
        if kind.lower() != "bearer":
            return None
    return from_token(token, conn.cookies.get(COOKIE))


def mark(value: Optional[str]) -> Optional[str]:
    """요청으로 들어온 SSH 비밀번호에 출처를 단다 — 직접 입력 / 보관된 계정."""
    if not value:
        return value
    session = current()
    if value == SENTINEL:
        stored = SessionPassword(value)
        stored.session = session
        return stored
    if session is None:
        return value
    entered = EnteredPassword(value)
    entered.session = session
    return entered


SshPassword = Annotated[str, AfterValidator(mark)]


# ── 서버 식별 ────────────────────────────────────────────────────────────────


def _host_keys(host: Any) -> set[str]:
    from app.services.cluster_access import _norm_ip, _norm_literal

    return {k for k in (_norm_literal(host), _norm_ip(host)) if k}


def _registered_hosts() -> set[str]:
    """PEP 에 등록된 서버 — 클러스터 노드 IP · 인프라 노드 · 관리 서버."""
    from app.database import SessionLocal
    from app.models.cluster import Cluster
    from app.models.infra_node import InfraNode
    from app.models.management_server import ManagementServer

    out: set[str] = set()
    db = SessionLocal()
    try:
        for (raw,) in db.query(Cluster.node_ips).filter(Cluster.node_ips.isnot(None)):
            try:
                ips = json.loads(raw)
            except (TypeError, ValueError):
                continue
            for ip in ips if isinstance(ips, list) else []:
                out |= _host_keys(ip)
        for ip, hostname in db.query(InfraNode.ip_address, InfraNode.hostname):
            out |= _host_keys(ip) | _host_keys(hostname)
        for (host,) in db.query(ManagementServer.host):
            out |= _host_keys(host)
    finally:
        db.close()
    return out


# ── 보관·사용·폐기 ───────────────────────────────────────────────────────────


def load(session: SshSession) -> Optional[dict[str, str]]:
    """보관된 ``{username, password}``. 없거나 풀 수 없으면 None."""
    client = _get_client()
    if not client:
        return None
    try:
        raw = client.get(session.redis_key("cred"))
    except Exception:  # noqa: BLE001 — Redis 장애는 「보관 없음」으로 본다(직접 입력은 계속 된다)
        return None
    if not raw:
        return None
    try:
        return json.loads(session.cipher().decrypt(raw[:12], raw[12:], session.aad))
    except (InvalidTag, ValueError):
        return None


def reveal(password: Optional[str], username: Optional[str], host: Optional[str]) -> Optional[str]:
    """실제로 쓸 비밀번호. 직접 입력한 값은 그대로, 보관된 계정은 규칙을 확인하고 복호화한다.

    ``host`` 가 None 이면 서버 확인을 건너뛴다(대상이 인벤토리 안에만 있는 Ansible 실행).
    """
    if password is None:
        return None
    if password != SENTINEL:
        return str(password)
    session = getattr(password, "session", None)
    cred = load(session) if session else None
    if cred is None:
        raise SessionCredentialError("보관된 SSH 계정이 없거나 만료됨 — 비밀번호를 직접 입력하세요")
    if cred["username"] != (username or "").strip():
        raise SessionCredentialError(f"보관된 SSH 계정({cred['username']})과 사용자가 다름 — 비밀번호를 직접 입력하세요")
    if host is not None:
        keys = _host_keys(host)
        if _any_member(session, "rejected", keys):
            raise SessionCredentialError("보관된 SSH 계정이 이 서버에서 거부된 적 있음 — 비밀번호를 직접 입력하세요")
        if not _any_member(session, "accepted", keys) and not session.is_registered(host):
            raise SessionCredentialError("PEP 에 등록되지 않은 서버 — 비밀번호를 직접 입력하세요")
    return cred["password"]


def _any_member(session: SshSession, kind: str, keys: set[str]) -> bool:
    client = _get_client()
    try:
        return any(client.sismember(session.redis_key(kind), k) for k in keys)
    except Exception as exc:  # noqa: BLE001 — 거부 이력을 못 보면 잠금 방지가 깨지므로 쓰지 않는다
        raise SessionCredentialError("SSH 계정 보관소(Redis)에 연결할 수 없음 — 비밀번호를 직접 입력하세요") from exc


def auth_failed(password: Optional[str], host: str) -> None:
    session = getattr(password, "session", None)
    if not isinstance(password, SessionPassword) or session is None:
        return
    try:
        _add_hosts(_get_client(), session, "rejected", _host_keys(host))
    except Exception:  # noqa: BLE001
        logger.warning("ssh_session: 거부 서버 기록 실패")


def auth_succeeded(password: Optional[str], username: Optional[str], hosts: Iterable[str]) -> None:
    """직접 입력한 비밀번호로 인증에 성공 — 처음이면 보관하고, 보관된 것과 같은 계정이면 서버만 기록한다."""
    if not isinstance(password, EnteredPassword):
        return
    session = password.session
    client = _get_client()
    ttl = session.expires_at - int(time.time())
    user = (username or "").strip()
    if not client or ttl <= 0 or not user:
        return
    try:
        nonce = secrets.token_bytes(12)
        plain = json.dumps({"username": user, "password": str(password)}).encode()
        blob = nonce + session.cipher().encrypt(nonce, plain, session.aad)
        # 브라우저를 껐다 켜면 키 쿠키가 새로 생긴다 — 이제 아무도 못 푸는 옛 암호문은 덮어쓴다.
        kept = load(session)
        if kept is None and client.set(session.redis_key("cred"), blob, ex=ttl):
            # 로그아웃은 closed 를 먼저 쓰고 지운다 — 저장 뒤에 확인하면 어느 순서로 겹쳐도 남지 않는다.
            if client.exists(session.redis_key("closed")):
                client.delete(session.redis_key("cred"))
                return
        elif kept != {"username": user, "password": str(password)}:
            return
        keys = set().union(*(_host_keys(h) for h in hosts))
        if keys:
            client.srem(session.redis_key("rejected"), *keys)
            _add_hosts(client, session, "accepted", keys)
    except Exception as exc:  # noqa: BLE001 — 보관 실패가 SSH 작업을 깨면 안 된다
        logger.warning("ssh_session: 보관 실패 — %s", type(exc).__name__)


def _add_hosts(client: Any, session: SshSession, kind: str, keys: set[str]) -> None:
    key = session.redis_key(kind)
    client.sadd(key, *keys)
    client.expire(key, session_max_seconds())


def extend(sid: str, expires_at: int) -> None:
    """토큰 재발급에 맞춰 보관 기한을 늘린다."""
    client = _get_client()
    if not client:
        return
    try:
        client.expireat(_redis_key(sid, "cred"), expires_at)
    except Exception:  # noqa: BLE001 — 못 늘리면 일찍 사라질 뿐이다
        pass


def forget(sid: str) -> None:
    """보관된 계정을 지운다. Redis 오류는 그대로 올린다 — 지우지 못한 것을 지웠다고 하지 않는다."""
    client = _get_client()
    client.delete(*(_redis_key(sid, k) for k in ("cred", "accepted", "rejected")))


def close(sid: str) -> None:
    """세션 종료 — 지우고, 아직 도는 작업이 다시 보관하지 못하게 막는다."""
    _get_client().set(_redis_key(sid, "closed"), b"1", ex=session_max_seconds())
    forget(sid)
