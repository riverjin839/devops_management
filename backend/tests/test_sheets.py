"""시트(Excel 호환 표 문서) — xlsx 왕복·저장 충돌·버전·가져오기 보고서 회귀 테스트.

- xlsx 가져오기 → 내보내기 → openpyxl 로 다시 읽어 값·수식·서식·병합·열 너비·틀 고정이 유지되는지(왕복 골든).
- PEP 가 표현하지 못하는 것(조건부 서식·데이터 유효성·메모)은 호환 경고로 남는다.
- 저장은 base_version 낙관적 잠금 — 어긋나면 409(누가 먼저 저장했는지 사유).
- 저장마다 직전 내용이 버전으로 남고 되돌릴 수 있다.
실제 DB 로 검증한다.
"""
import io
import os
import uuid

import pytest
from openpyxl import Workbook, load_workbook
from openpyxl.comments import Comment
from openpyxl.formatting.rule import CellIsRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.datavalidation import DataValidation

os.environ["DATABASE_URL"] = os.environ.get(
    "DATABASE_URL",
    "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test",
)
os.environ["REDIS_URL"] = os.environ.get("REDIS_URL", "redis://localhost:6379/0")

from app.database import Base, SessionLocal, engine  # noqa: E402
from app.main import _ensure_pgvector_extension, _run_migrations  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.sheet import SheetDoc  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.spreadsheet.model import SheetFormatError, normalize_tabs  # noqa: E402
from app.services.spreadsheet.xlsx_io import export_csv, export_xlsx, import_csv, import_xlsx  # noqa: E402

XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def _sample_xlsx() -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "요약"
    ws["A1"] = "항목"
    ws["B1"] = "금액"
    ws["A1"].font = Font(bold=True, color="FFFF0000", size=14)
    ws["A1"].fill = PatternFill(fill_type="solid", fgColor="FFFFFF00")
    ws["A1"].alignment = Alignment(horizontal="center", wrap_text=True)
    ws["B2"] = 1200
    ws["B3"] = 3400.5
    ws["B3"].number_format = "#,##0.00"
    ws["B3"].border = Border(bottom=Side(style="double", color="FF0000FF"))
    ws["B4"] = "=SUM(B2:B3)"
    ws["C1"] = "=상세!A1*2"
    ws.merge_cells("D1:E2")
    ws["D1"] = "병합"
    ws.column_dimensions["A"].width = 20
    ws.row_dimensions[1].height = 30
    ws.freeze_panes = "B2"
    ws["A5"].comment = Comment("메모", "me")
    ws.conditional_formatting.add("B2:B3", CellIsRule(operator="greaterThan", formula=["1000"], fill=PatternFill(fill_type="solid", fgColor="FFFF0000")))
    dv = DataValidation(type="list", formula1='"a,b"')
    ws.add_data_validation(dv)
    dv.add("F1")
    det = wb.create_sheet("상세")
    det["A1"] = 21
    hid = wb.create_sheet("숨김")
    hid.sheet_state = "hidden"
    hid["A1"] = True
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


# ── 서비스(순수) ─────────────────────────────────────────────────────────────
def test_import_xlsx_reads_values_formulas_styles_and_layout():
    out = import_xlsx(_sample_xlsx())
    names = [t["name"] for t in out["tabs"]]
    assert names == ["요약", "상세", "숨김"]
    summary = out["tabs"][0]
    cells = {(c["r"], c["c"]): c for c in summary["cells"]}
    assert cells[(0, 0)]["v"] == "항목"
    st = summary["styles"][cells[(0, 0)]["s"]]
    assert st["bold"] is True and st["color"] == "#FF0000" and st["fill"] == "#FFFF00"
    assert st["size"] == 14.0 and st["h"] == "center" and st["wrap"] is True
    assert cells[(3, 1)]["f"] == "SUM(B2:B3)"
    assert cells[(0, 2)]["f"] == "상세!A1*2"
    assert summary["styles"][cells[(2, 1)]["s"]]["fmt"] == "#,##0.00"
    assert summary["styles"][cells[(2, 1)]["s"]]["border"]["bottom"] == {"style": "double", "color": "#0000FF"}
    assert {"r": 0, "c": 3, "rs": 2, "cs": 2} in summary["merges"]
    assert summary["col_widths"]["0"] == 145.0
    assert summary["row_heights"]["0"] == 40.0
    assert summary["freeze"] == {"rows": 1, "cols": 1}
    assert out["tabs"][2]["hidden"] is True
    kinds = {w["kind"] for w in out["warnings"]}
    assert {"conditional_format", "data_validation", "comment"} <= kinds


def test_xlsx_round_trip_keeps_values_formulas_styles():
    tabs = import_xlsx(_sample_xlsx())["tabs"]
    wb = load_workbook(io.BytesIO(export_xlsx(tabs)))
    assert wb.sheetnames == ["요약", "상세", "숨김"]
    ws = wb["요약"]
    assert ws["A1"].value == "항목"
    assert ws["A1"].font.b is True and ws["A1"].font.color.rgb == "FFFF0000"
    assert ws["A1"].fill.fgColor.rgb == "FFFFFF00"
    assert ws["B4"].value == "=SUM(B2:B3)"
    assert ws["C1"].value == "=상세!A1*2"
    assert ws["B3"].number_format == "#,##0.00"
    assert ws["B3"].border.bottom.style == "double"
    assert "D1:E2" in {str(r) for r in ws.merged_cells.ranges}
    assert abs(ws.column_dimensions["A"].width - 20) < 0.01
    assert abs(ws.row_dimensions[1].height - 30) < 0.01
    assert ws.freeze_panes == "B2"
    assert wb["숨김"].sheet_state == "hidden"
    assert wb["숨김"]["A1"].value is True
    # 재가져오기도 같은 결과(멱등)
    again = import_xlsx(export_xlsx(tabs))["tabs"]
    assert [c for c in again[0]["cells"] if c.get("f")] == [c for c in tabs[0]["cells"] if c.get("f")]


def test_csv_import_and_export():
    out = import_csv("이름,값\nA,1\nB,2.5\nC,=B2+B3\nD,007\n".encode("utf-8"), "csv")
    cells = {(c["r"], c["c"]): c for c in out["tabs"][0]["cells"]}
    assert cells[(1, 1)]["v"] == 1 and cells[(2, 1)]["v"] == 2.5
    assert cells[(3, 1)]["f"] == "B2+B3"
    assert cells[(4, 1)]["v"] == "007"  # 앞자리 0 은 글자로
    tab = out["tabs"][0]
    tab["cells"].append({"r": 0, "c": 3, "v": True})
    text = export_csv(tab).decode("utf-8-sig")
    assert text.splitlines()[0] == "이름,값,,TRUE"


def test_normalize_rejects_bad_content_with_location():
    with pytest.raises(SheetFormatError, match="B2"):
        normalize_tabs([{"name": "S", "cells": [{"r": 1, "c": 1, "v": 1, "s": 5}], "styles": []}])
    with pytest.raises(SheetFormatError, match="겹칩니다"):
        normalize_tabs([{"name": "A"}, {"name": "a"}])
    with pytest.raises(SheetFormatError, match="숨길"):
        normalize_tabs([{"name": "A", "hidden": True}])


# ── API ─────────────────────────────────────────────────────────────────────
@pytest.fixture(scope="module")
def _schema():
    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    _run_migrations()


@pytest.fixture
def db(_schema):
    session = SessionLocal()
    yield session
    session.close()


@pytest.fixture
def world(db):
    tag = uuid.uuid4().hex[:8]
    user = User(username=f"sheet-{tag}", hashed_password="x", role="operator")
    db.add(user)
    db.commit()
    yield {"tag": tag, "user": user}
    db.rollback()
    db.query(SheetDoc).filter(SheetDoc.title.like(f"%{tag}%")).delete(synchronize_session=False)
    db.query(AuditLog).filter(AuditLog.actor_user_id == user.id).delete(synchronize_session=False)
    db.query(User).filter(User.id == user.id).delete(synchronize_session=False)
    db.commit()


@pytest.fixture
def client(world):
    from fastapi.testclient import TestClient

    from app.auth.deps import get_current_user
    from app.main import app

    app.dependency_overrides[get_current_user] = lambda: world["user"]
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.pop(get_current_user, None)


def test_create_save_conflict_and_restore(client, world):
    r = client.post("/api/v1/sheets", json={"title": f"예산 {world['tag']}"})
    assert r.status_code == 201, r.text
    doc = r.json()
    assert doc["version"] == 1 and doc["tabs"][0]["name"] == "Sheet1"
    sid = doc["id"]

    tabs = [{"name": "Sheet1", "cells": [{"r": 0, "c": 0, "v": 3}, {"r": 1, "c": 0, "f": "A1*2", "v": 6}],
             "styles": [], "col_widths": {"0": 120}}]
    r = client.put(f"/api/v1/sheets/{sid}/content", json={"base_version": 1, "tabs": tabs})
    assert r.status_code == 200, r.text
    assert r.json()["version"] == 2

    # 옛 버전 기준으로 저장하면 409 + 누가 먼저 저장했는지
    r = client.put(f"/api/v1/sheets/{sid}/content", json={"base_version": 1, "tabs": tabs})
    assert r.status_code == 409
    assert world["user"].username in r.json()["detail"]

    # 잘못된 내용은 위치를 담은 422
    bad = [{"name": "Sheet1", "cells": [{"r": 0, "c": 0, "v": 1, "s": 9}], "styles": []}]
    r = client.put(f"/api/v1/sheets/{sid}/content", json={"base_version": 2, "tabs": bad})
    assert r.status_code == 422 and "A1" in r.json()["detail"]

    r = client.get(f"/api/v1/sheets/{sid}")
    assert r.json()["tabs"][0]["cells"][1]["f"] == "A1*2"
    assert r.json()["tabs"][0]["col_widths"] == {"0": 120.0}

    versions = client.get(f"/api/v1/sheets/{sid}/versions").json()
    assert [v["version"] for v in versions] == [1]
    r = client.post(f"/api/v1/sheets/{sid}/versions/1/restore")
    assert r.status_code == 200, r.text
    assert r.json()["version"] == 3 and r.json()["tabs"][0]["cells"] == []

    listed = client.get("/api/v1/sheets", params={"q": world["tag"]}).json()
    assert [d["id"] for d in listed] == [sid]
    assert listed[0]["tab_count"] == 1

    assert client.delete(f"/api/v1/sheets/{sid}").status_code == 204


def test_import_dry_run_then_create_and_export(client, world):
    files = {"file": ("budget.xlsx", _sample_xlsx(), XLSX)}
    r = client.post("/api/v1/sheets/import", files=files, data={"dry_run": "true"})
    assert r.status_code == 200, r.text
    rep = r.json()["report"]
    assert [s["name"] for s in rep["sheets"]] == ["요약", "상세", "숨김"]
    assert any(w["kind"] == "conditional_format" for w in rep["warnings"])

    r = client.post("/api/v1/sheets/import", files={"file": ("budget.xlsx", _sample_xlsx(), XLSX)},
                    data={"dry_run": "false", "title": f"가져온 {world['tag']}"})
    assert r.status_code == 200, r.text
    doc = r.json()["doc"]
    assert doc["source"] == "xlsx" and doc["compat_warnings"]

    r = client.get(f"/api/v1/sheets/{doc['id']}/export", params={"format": "xlsx"})
    assert r.status_code == 200
    assert "filename*=UTF-8''" in r.headers["content-disposition"]
    wb = load_workbook(io.BytesIO(r.content))
    assert wb["요약"]["B4"].value == "=SUM(B2:B3)"

    r = client.get(f"/api/v1/sheets/{doc['id']}/export", params={"format": "csv"})
    assert r.status_code == 200 and r.content.startswith(b"\xef\xbb\xbf")


def test_import_rejects_unsupported_files_with_reason(client):
    r = client.post("/api/v1/sheets/import", files={"file": ("old.xls", b"\xd0\xcf\x11\xe0", "application/vnd.ms-excel")},
                    data={"dry_run": "true"})
    assert r.status_code == 415 and ".xlsx" in r.json()["detail"]
    r = client.post("/api/v1/sheets/import", files={"file": ("broken.xlsx", b"not a zip", XLSX)},
                    data={"dry_run": "true"})
    assert r.status_code == 422 and "broken.xlsx" in r.json()["detail"]
