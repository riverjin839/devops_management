import uuid
from datetime import datetime

from sqlalchemy import Boolean, Column, DateTime, String, Text

from app.database import Base


class Notice(Base):
    """공지사항 — DevOps 홈의 롤링 공지와 `/notices` 목록. 쓰기는 operator 이상(라우터에서 검사)."""
    __tablename__ = "notices"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    kind = Column(String(10), nullable=False, default="안내")   # 안내 / 점검 / 장애
    title = Column(String(200), nullable=False)
    content = Column(Text, nullable=True)
    target = Column(String(60), nullable=True)                  # 대상 서비스(K8S·CICD·NEXUS…), 비우면 전체
    pinned = Column(Boolean, nullable=False, default=False)

    author = Column(String(100), nullable=True)                 # 표시명
    created_by = Column(String(100), nullable=True)             # username

    created_at = Column(DateTime, default=datetime.utcnow, index=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
