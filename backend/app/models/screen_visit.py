import uuid
from datetime import datetime

from sqlalchemy import Column, DateTime, String

from app.database import Base


class ScreenVisit(Base):
    """화면 방문 한 번 = 한 행. v2 에서 무엇을 남기고 지울지 정하는 사용량 근거(docs/03-analysis/v2-reset-2026-12.md)."""
    __tablename__ = "screen_visits"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id = Column(String(36), nullable=False, index=True)
    screen = Column(String(200), nullable=False, index=True)  # NAV_MAP 의 대표 경로(상세 화면은 목록 경로로 묶임)
    visited_at = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)
