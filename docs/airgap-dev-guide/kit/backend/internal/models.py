import uuid
from datetime import datetime

from sqlalchemy import Column, DateTime, String, Text
from sqlalchemy.dialects.postgresql import UUID

from internal.core import Base


class AssetNote(Base):
    __tablename__ = "int_asset_notes"  # 사내 테이블은 int_ 로 시작한다

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    # 코어 행은 FK 대신 값으로만 가리킨다 — 외부 업데이트가 코어 테이블을 바꾸거나 지워도 막지 않게.
    cluster_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    title = Column(String(200), nullable=False)
    body = Column(Text, nullable=False, default="")
    author = Column(String(128), nullable=False)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
