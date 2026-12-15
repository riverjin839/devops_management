"""시트(Excel 호환 표 문서) — `/sheets`.

문서(``SheetDoc``) 1 → 시트 탭(``SheetTab``) N. 셀은 행 테이블로 쪼개지 않고 탭 단위 JSONB 로 둔다
(Excel 파일과 같은 문서 단위 저장 — 백업·버전 스냅샷이 단순하다). 셀 JSON 형식은
``services/spreadsheet/model.py`` 가 원천이다.

저장할 때마다 문서 ``version`` 이 1 오르고 직전 내용이 ``SheetVersion`` 스냅샷으로 남는다
(낙관적 잠금 — 다른 사람이 먼저 저장했으면 409).
"""
import uuid
from datetime import datetime

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, LargeBinary, String
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import relationship

from app.database import Base


class SheetDoc(Base):
    __tablename__ = "sheet_docs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    # NULL = 전체 공유, 값이 있으면 그 테넌트 멤버·admin 만 (services/tenant_scope.py).
    tenant_id = Column(UUID(as_uuid=True), ForeignKey("tenants.id", ondelete="RESTRICT"), nullable=True, index=True)
    title = Column(String(200), nullable=False)
    # pep = 화면에서 새로 만든 문서 | xlsx | csv = 가져온 문서
    source = Column(String(10), nullable=False, default="pep")
    source_filename = Column(String(255), nullable=True)
    owner = Column(String(100), nullable=True)
    updated_by = Column(String(100), nullable=True)
    version = Column(Integer, nullable=False, default=1)
    # 가져오기 때 PEP 가 표현하지 못해 빠진 것(차트·매크로·조건부 서식 …) — [{sheet, kind, count, detail}]
    compat_warnings = Column(JSONB, nullable=False, default=list)
    # 이름 정의 — [{"name":"세율","ref":"요약!$B$2"}] (Excel 통합 문서 범위 이름)
    names = Column(JSONB, nullable=False, default=list)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    tabs = relationship(
        "SheetTab", back_populates="doc", cascade="all, delete-orphan", order_by="SheetTab.position",
    )


class SheetTab(Base):
    __tablename__ = "sheet_tabs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    doc_id = Column(UUID(as_uuid=True), ForeignKey("sheet_docs.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(31), nullable=False)          # Excel 시트 이름 한도 31자
    position = Column(Integer, nullable=False, default=0)
    hidden = Column(Boolean, nullable=False, default=False)
    # 희소 셀 목록 — [{"r":0,"c":0,"v":..,"f":"SUM(A1:A3)","s":3}] (0-based, f 는 '=' 없이)
    cells = Column(JSONB, nullable=False, default=list)
    # 스타일 표 — 셀은 번호(s)만 든다
    styles = Column(JSONB, nullable=False, default=list)
    col_widths = Column(JSONB, nullable=False, default=dict)   # {"0": 120} px
    row_heights = Column(JSONB, nullable=False, default=dict)  # {"0": 24} px
    merges = Column(JSONB, nullable=False, default=list)       # [{"r":0,"c":0,"rs":2,"cs":3}]
    freeze = Column(JSONB, nullable=False, default=dict)       # {"rows":1,"cols":0}
    # 2·3단계 속성 — 조건부 서식·데이터 유효성·메모·자동 필터·숨긴 행/열·인쇄 영역·차트·탭 uid.
    # 형식은 services/spreadsheet/model.py ``normalize_extras`` 가 원천이다.
    extras = Column(JSONB, nullable=False, default=dict)

    doc = relationship("SheetDoc", back_populates="tabs")


class SheetVersion(Base):
    """저장 직전 내용 스냅샷 — 「버전」에서 되돌리기. 보관 개수는 ``services/spreadsheet/model.py`` ``MAX_VERSIONS``."""

    __tablename__ = "sheet_versions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    doc_id = Column(UUID(as_uuid=True), ForeignKey("sheet_docs.id", ondelete="CASCADE"), nullable=False, index=True)
    version = Column(Integer, nullable=False)
    title = Column(String(200), nullable=False)
    snapshot = Column(JSONB, nullable=False)   # {"tabs": [...]}
    author = Column(String(100), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class SheetOriginalPart(Base):
    """가져온 xlsx 원본 — PEP 가 그리지 못하는 부분(차트·그림·VBA)을 내보낼 때 되살리려고 보관한다.

    문서당 1행(마지막 가져오기). 바이너리라 백업 기본 내보내기에서 뺀다(``backup_service`` ``LOG_TABLES``).
    VBA 는 보관·복원만 하고 실행하지 않는다.
    """

    __tablename__ = "sheet_original_parts"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    doc_id = Column(UUID(as_uuid=True), ForeignKey("sheet_docs.id", ondelete="CASCADE"), nullable=False,
                    unique=True, index=True)
    filename = Column(String(255), nullable=True)
    data = Column(LargeBinary, nullable=False)
    size = Column(Integer, nullable=False, default=0)
    # 보관한 부분 요약 — {"sheets": {"요약": ["chart", "image"]}, "vba": true}
    parts = Column(JSONB, nullable=False, default=dict)
    created_at = Column(DateTime, default=datetime.utcnow)
