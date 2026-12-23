"""MCP 접속 토큰 — 원문은 발급 때 한 번만 보여 주고 SHA-256 해시만 저장한다.

토큰은 발급한 사용자의 역할·클러스터 접근 범위를 그대로 따르고, 실행 도구는 ``can_write`` 토큰만 쓴다. 설정은 AppSetting ``mcp.settings``.
"""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, String, text
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base


class McpToken(Base):
    __tablename__ = "mcp_tokens"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String(64), nullable=False)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    token_hash = Column(String(64), nullable=False, unique=True)
    prefix = Column(String(16), nullable=False)
    can_write = Column(Boolean, nullable=False, default=False, server_default=text("false"))
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    expires_at = Column(DateTime, nullable=True)
    last_used_at = Column(DateTime, nullable=True)
