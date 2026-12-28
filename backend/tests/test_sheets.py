"""시트(Excel 호환 표 문서) — xlsx 왕복·저장 충돌·버전·가져오기 보고서 회귀 테스트.

- xlsx 가져오기 → 내보내기 → openpyxl 로 다시 읽어 값·수식·서식·병합·열 너비·틀 고정이 유지되는지(왕복 골든).
- 조건부 서식·목록 유효성·메모·자동 필터·숨긴 행/열·인쇄 영역·이름 정의·차트는 가져오고 되돌려 쓴다(골든 고정 파일
  ``tests/fixtures/sheets/`` — 만드는 스크립트 ``make_fixtures.py``). 원본 차트·VBA 는 보관했다가 내보낼 때 되살린다.
- 저장은 base_version 낙관적 잠금 — 어긋나면 409(누가 먼저 저장했는지 사유).
- 저장마다 직전 내용이 버전으로 남고 되돌릴 수 있다.
실제 DB 로 검증한다.
"""
import io
import os
import uuid
import zipfile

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
from app.services.spreadsheet.model import SheetFormatError, normalize_names, normalize_tabs  # noqa: E402
from app.services.spreadsheet.xlsx_io import (  # noqa: E402
    export_csv, export_xlsx, export_xlsx_ext, import_csv, import_xlsx,
)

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
    ex = summary["extras"]
    assert ex["conds"][0]["kind"] == "cell" and ex["conds"][0]["op"] == "gt" and ex["conds"][0]["fill"] == "#FF0000"
    assert ex["checks"][0]["items"] == ["a", "b"] and ex["checks"][0]["range"] == "F1"
    assert ex["notes"][0]["text"] == "메모" and (ex["notes"][0]["r"], ex["notes"][0]["c"]) == (4, 0)
    assert not {w["kind"] for w in out["warnings"]} & {"conditional_format", "data_validation", "comment"}


def test_import_xlsx_warns_when_freeze_beyond_limit():
    wb = Workbook()
    ws = wb.active
    ws["A1"] = 1
    ws.freeze_panes = "C1201"  # 1200행 고정(한도 밖) · 2열 고정(한도 안)
    buf = io.BytesIO()
    wb.save(buf)
    out = import_xlsx(buf.getvalue())
    assert out["tabs"][0]["freeze"] == {"rows": 0, "cols": 2}
    w = [x for x in out["warnings"] if x["kind"] == "freeze"]
    assert len(w) == 1 and "C1201" in w[0]["detail"] and "행 1,200" in w[0]["detail"]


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
    assert rep["sheets"][0]["cells"] > 0 and rep["preserved"] is None

    r = client.post("/api/v1/sheets/import", files={"file": ("budget.xlsx", _sample_xlsx(), XLSX)},
                    data={"dry_run": "false", "title": f"가져온 {world['tag']}"})
    assert r.status_code == 200, r.text
    doc = r.json()["doc"]
    assert doc["source"] == "xlsx" and doc["original"] is None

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


# ── 2·3단계: 골든 고정 파일 왕복 · 원본 부분 되살리기 · 캐시 값 ─────────────────────────
FIXTURES = os.path.join(os.path.dirname(__file__), "fixtures", "sheets")


def _fixture(name: str) -> bytes:
    with open(os.path.join(FIXTURES, name), "rb") as f:
        return f.read()


def _strip_uid(tabs: list[dict]) -> list[dict]:
    return [{**t, "extras": {k: v for k, v in (t.get("extras") or {}).items() if k != "uid"}} for t in tabs]


def test_golden_features_round_trip_keeps_extras_and_names():
    src = import_xlsx(_fixture("features.xlsx"))
    ex = src["tabs"][0]["extras"]
    assert [c["kind"] for c in ex["conds"]] == ["cell", "scale", "bar"]
    assert ex["checks"][0] == {"range": "D2:D5", "kind": "list", "items": ["정상", "점검", "중단"], "strict": True}
    assert ex["notes"][0]["author"] == "운영팀"
    assert ex["filter"]["range"] == "A1:D5"
    assert ex["hrows"] == [5] and ex["hcols"] == [5] and ex["print"] == "A1:E7"
    assert ex["charts"][0]["kind"] == "col" and ex["charts"][0]["range"] == "A1:C5" and ex["charts"][0]["original"]
    assert src["names"] == [{"name": "분기합", "ref": "매출!$B$2:$C$5"}]
    # Excel 이 저장해 둔 수식 캐시 값을 읽는다
    cells = {(c["r"], c["c"]): c for c in src["tabs"][0]["cells"]}
    assert cells[(6, 1)] == {"r": 6, "c": 1, "f": "SUM(B2:B5)", "v": 335}
    assert cells[(2, 4)]["v"] == "감소"

    out, ext = export_xlsx_ext(src["tabs"], src["names"])
    assert ext == "xlsx"
    again = import_xlsx(out)
    assert _strip_uid(again["tabs"])[0]["extras"] == {
        **_strip_uid(src["tabs"])[0]["extras"],
        "charts": [{**again["tabs"][0]["extras"]["charts"][0]}],  # 차트는 새로 그려 크기 반올림만 다를 수 있다
    }
    assert again["tabs"][0]["extras"]["charts"][0]["range"] == "A1:C5"
    assert again["names"] == src["names"]
    assert [c for c in again["tabs"][0]["cells"] if c.get("f")] == [c for c in src["tabs"][0]["cells"] if c.get("f")]


def test_export_writes_cached_values_for_formulas():
    tabs = normalize_tabs([{"name": "S", "cells": [
        {"r": 0, "c": 0, "v": 2}, {"r": 1, "c": 0, "f": "A1*3", "v": 6}, {"r": 2, "c": 0, "f": '"a"&A1', "v": "a2"},
        {"r": 3, "c": 0, "f": "A1>1", "v": True}, {"r": 4, "c": 0, "f": "1/0", "v": "#DIV/0!", "t": "e"},
        {"r": 5, "c": 0, "f": "A1/4", "v": 0.5},
    ]}])
    wb = load_workbook(io.BytesIO(export_xlsx(tabs)), data_only=True)
    ws = wb["S"]
    assert [ws[f"A{i}"].value for i in range(2, 7)] == [6, "a2", True, "#DIV/0!", 0.5]
    # 수식도 그대로
    assert load_workbook(io.BytesIO(export_xlsx(tabs)))["S"]["A2"].value == "=A1*3"


def test_macro_and_original_chart_are_restored_not_executed():
    data = _fixture("macro.xlsm")
    src = import_xlsx(data)
    assert any(w["kind"] == "macro" for w in src["warnings"])
    assert src["parts"]["vba"] is True and list(src["parts"]["sheets"].values())[0]["charts"] == 1
    out, ext = export_xlsx_ext(src["tabs"], src["names"], data, src["parts"])
    assert ext == "xlsm"
    with zipfile.ZipFile(io.BytesIO(out)) as z:
        assert z.read("xl/vbaProject.bin") == zipfile.ZipFile(io.BytesIO(data)).read("xl/vbaProject.bin")
        assert "xl/charts/orig_chart1.xml" in z.namelist()
        assert "macroEnabled.main" in z.read("[Content_Types].xml").decode()
    wb = load_workbook(io.BytesIO(out), keep_vba=True)
    assert len(wb["매출"]._charts) == 1 and wb.vba_archive is not None

    # 원본 차트를 지우면(개수가 달라지면) 원본을 되살리지 않고 남은 차트만 새로 그린다
    tabs = [dict(t) for t in src["tabs"]]
    tabs[0] = {**tabs[0], "extras": {**tabs[0]["extras"], "charts": []}}
    out2, _ = export_xlsx_ext(tabs, src["names"], data, src["parts"])
    assert len(load_workbook(io.BytesIO(out2))["매출"]._charts) == 0


def test_new_chart_and_filter_are_written():
    tabs = normalize_tabs([{"name": "S", "cells": [
        {"r": 0, "c": 0, "v": "이름"}, {"r": 0, "c": 1, "v": "값"},
        {"r": 1, "c": 0, "v": "가"}, {"r": 1, "c": 1, "v": 1},
        {"r": 2, "c": 0, "v": "나"}, {"r": 2, "c": 1, "v": 2},
        {"r": 3, "c": 0, "v": "다"}, {"r": 3, "c": 1, "v": 3},
    ], "extras": {"filter": {"range": "A1:B4", "rules": [{"col": 0, "values": ["가", "다"]}]},
                  "charts": [{"id": "n1", "kind": "line", "range": "A1:B4", "title": "추이", "r": 0, "c": 3}]}}])
    wb = load_workbook(io.BytesIO(export_xlsx(tabs)))
    ws = wb["S"]
    assert ws.auto_filter.ref == "A1:B4"
    assert ws.row_dimensions[3].hidden is True and not ws.row_dimensions[2].hidden
    assert type(ws._charts[0]).__name__ == "LineChart"


def test_normalize_extras_and_names_reject_with_reason():
    with pytest.raises(SheetFormatError, match="조건부 서식 1 종류"):
        normalize_tabs([{"name": "S", "extras": {"conds": [{"range": "A1:A3", "kind": "nope"}]}}])
    with pytest.raises(SheetFormatError, match="범위가 잘못"):
        normalize_tabs([{"name": "S", "extras": {"checks": [{"range": "A1:", "items": ["a"]}]}}])
    with pytest.raises(SheetFormatError, match="셀 주소 모양"):
        normalize_names([{"name": "AB12", "ref": "S!A1"}])
    assert normalize_names([{"name": "세율", "ref": "=S!$A$1"}]) == [{"name": "세율", "ref": "S!$A$1"}]
    t = normalize_tabs([{"name": "S", "extras": {"hrows": [3, 1, 1, -2], "print": "$a$1:$c$9", "junk": 1}}])[0]
    assert t["extras"] == {"hrows": [1, 3], "print": "A1:C9"}


def test_extras_names_diff_and_original_via_api(client, world):
    sid = client.post("/api/v1/sheets", json={"title": f"확장 {world['tag']}"}).json()["id"]
    tabs = [{"name": "Sheet1", "cells": [{"r": 0, "c": 0, "v": 1}, {"r": 1, "c": 0, "v": "x"}],
             "extras": {"notes": [{"r": 0, "c": 0, "text": "확인 필요"}], "print": "A1:B2"}}]
    r = client.put(f"/api/v1/sheets/{sid}/content",
                   json={"base_version": 1, "tabs": tabs, "names": [{"name": "기준", "ref": "Sheet1!$A$1"}]})
    assert r.status_code == 200, r.text
    r = client.put(f"/api/v1/sheets/{sid}/content", json={"base_version": 2, "tabs": tabs, "names": [{"name": "A1", "ref": "x"}]})
    assert r.status_code == 422 and "A1" in r.json()["detail"]
    doc = client.get(f"/api/v1/sheets/{sid}").json()
    assert doc["names"] == [{"name": "기준", "ref": "Sheet1!$A$1"}]
    assert doc["tabs"][0]["extras"]["notes"][0]["text"] == "확인 필요"
    assert client.get(f"/api/v1/sheets/{sid}/version").json()["version"] == 2

    tabs2 = [{"name": "Sheet1", "cells": [{"r": 0, "c": 0, "v": 2}, {"r": 2, "c": 1, "f": "A1+1", "v": 3}]},
             {"name": "새 시트", "cells": []}]
    assert client.put(f"/api/v1/sheets/{sid}/content", json={"base_version": 2, "tabs": tabs2}).status_code == 200
    diff = client.get(f"/api/v1/sheets/{sid}/versions/2/diff").json()
    assert diff["from"] == 2 and diff["to"] == 3
    kinds = {(c["addr"], c["kind"]) for c in diff["changes"]}
    assert {("A1", "changed"), ("A2", "removed"), ("B3", "added")} <= kinds
    assert {"sheet": "새 시트", "kind": "added"} in diff["sheets"]
    assert client.get(f"/api/v1/sheets/{sid}/versions/99/diff").status_code == 404

    # 매크로 문서 가져오기 → 원본 보관 → xlsm 으로 내보내기
    files = {"file": ("macro.xlsm", _fixture("macro.xlsm"), "application/vnd.ms-excel.sheet.macroEnabled.12")}
    r = client.post("/api/v1/sheets/import", files=files, data={"dry_run": "false", "target_id": sid})
    assert r.status_code == 200, r.text
    doc = r.json()["doc"]
    assert doc["original"]["parts"]["vba"] is True and doc["names"][0]["name"] == "분기합"
    r = client.get(f"/api/v1/sheets/{sid}/export", params={"format": "xlsx"})
    assert r.status_code == 200 and ".xlsm" in r.headers["content-disposition"]
    assert "macroEnabled" in r.headers["content-type"]


def test_sources_and_prom_are_fail_safe(client):
    r = client.get("/api/v1/sheets/sources/clusters")
    assert r.status_code == 200 and r.json()["columns"][0] == "클러스터"
    r = client.get("/api/v1/sheets/sources/nodes")
    assert r.status_code == 200 and "호스트명" in r.json()["columns"]
    assert client.get("/api/v1/sheets/sources/pods").status_code == 404
    r = client.post("/api/v1/sheets/prom", json={"query": "up", "cluster": "없는-클러스터-xyz"})
    assert r.status_code == 200 and r.json()["value"] is None and "없는-클러스터-xyz" in r.json()["error"]


def test_collab_websocket_relays_between_peers(client, world):
    from app.auth.security import create_access_token

    sid = client.post("/api/v1/sheets", json={"title": f"협업 {world['tag']}"}).json()["id"]
    token = create_access_token(world["user"].username, role="operator")
    with client.websocket_connect(f"/api/v1/sheets/{sid}/collab?token={token}") as a, \
            client.websocket_connect(f"/api/v1/sheets/{sid}/collab?token={token}") as b:
        a.send_bytes(b"\x00hello")
        assert b.receive_bytes() == b"\x00hello"
        b.send_bytes(b"\x01aw")
        assert a.receive_bytes() == b"\x01aw"
    # 토큰 없으면 4401 로 닫는다
    with client.websocket_connect(f"/api/v1/sheets/{sid}/collab") as c:
        with pytest.raises(Exception):
            c.receive_bytes()
