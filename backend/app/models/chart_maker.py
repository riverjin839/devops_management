"""차트메이커 — `/chart-maker` 화면에서 저장한 차트(스펙)와 버전 이력.

스펙 형식(zod 스키마)의 원천은 저장소의 ``chart-maker/src/core/spec.ts`` 다. 백엔드는 스펙을 해석하지 않고
JSONB 로 보관하며, 목록·권한에 필요한 값(제목·차트 유형·클러스터)만 컬럼으로 뽑아 둔다.
저장할 때마다 ``version`` 이 1 오르고 그 스펙이 ``ChartMakerVersion`` 으로 남는다
(낙관적 잠금 — 다른 사람이 먼저 저장했으면 409).
"""
import uuid
from datetime import datetime

from sqlalchemy import Column, DateTime, ForeignKey, Integer, String
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base


class ChartMakerChart(Base):
    __tablename__ = "chart_maker_charts"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    title = Column(String(200), nullable=False)
    chart = Column(String(30), nullable=False)          # gantt | candlestick | … (스펙의 chart)
    # 스펙의 cluster(클러스터 이름)를 저장 시점에 해석한 값 — 목록 가시 범위(클러스터 읽기 권한) 판정용.
    # 문서만 쓰는 차트(아크·문서 덴드로그램)는 NULL.
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id", ondelete="SET NULL"), nullable=True, index=True)
    spec = Column(JSONB, nullable=False)
    version = Column(Integer, nullable=False, default=1)
    created_by = Column(String(100), nullable=True)
    updated_by = Column(String(100), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class ChartMakerVersion(Base):
    """버전별 스펙 — 「버전」 탭에서 비교·되돌리기. 차트당 최근 ``MAX_VERSIONS`` 개."""

    __tablename__ = "chart_maker_versions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    chart_id = Column(UUID(as_uuid=True), ForeignKey("chart_maker_charts.id", ondelete="CASCADE"), nullable=False, index=True)
    version = Column(Integer, nullable=False)
    spec = Column(JSONB, nullable=False)
    message = Column(String(200), nullable=True)
    author = Column(String(100), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
