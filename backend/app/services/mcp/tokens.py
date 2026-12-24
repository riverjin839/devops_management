"""MCP 토큰 발급·확인·폐기 — 원문은 발급 응답에만 있고 DB 에는 SHA-256 해시만 남는다."""
from __future__ import annotations

import hashlib
import secrets
from datetime import datetime, timedelta
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models.mcp_token import McpToken
from app.models.user import User

PREFIX = "pep_mcp_"
_TOUCH_EVERY = timedelta(minutes=1)


def _hash(raw: str) -> str:
    return hashlib.sha256(raw.encode()).hexdigest()


def issue(db: Session, user: User, name: str, days: int, can_write: bool = False) -> tuple[McpToken, str]:
    raw = PREFIX + secrets.token_urlsafe(32)
    tok = McpToken(name=name, user_id=user.id, token_hash=_hash(raw), prefix=raw[:14], can_write=can_write,
                   expires_at=datetime.utcnow() + timedelta(days=days))
    db.add(tok)
    db.commit()
    db.refresh(tok)
    return tok, raw


def verify(db: Session, raw: str) -> Optional[tuple[McpToken, User]]:
    """유효한 토큰이면 (토큰, 활성 사용자). 만료·비활성 사용자는 None. 마지막 사용 시각은 1분에 한 번만 쓴다."""
    if not raw.startswith(PREFIX):
        return None
    tok = db.query(McpToken).filter(McpToken.token_hash == _hash(raw)).first()
    if tok is None or (tok.expires_at and tok.expires_at < datetime.utcnow()):
        return None
    user = db.query(User).filter(User.id == tok.user_id).first()
    if user is None or not user.is_active:
        return None
    now = datetime.utcnow()
    if tok.last_used_at is None or now - tok.last_used_at > _TOUCH_EVERY:
        tok.last_used_at = now
        db.commit()
    return tok, user


def row(tok: McpToken, owner: str = "") -> dict[str, Any]:
    iso = lambda d: d.isoformat() + "Z" if d else None  # noqa: E731
    return {"id": str(tok.id), "name": tok.name, "owner": owner, "prefix": tok.prefix,
            "can_write": tok.can_write,
            "created_at": iso(tok.created_at), "expires_at": iso(tok.expires_at), "last_used_at": iso(tok.last_used_at)}
