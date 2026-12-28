"""시트 왕복 골든 테스트용 xlsx 고정 파일을 만든다 — ``python tests/fixtures/sheets/make_fixtures.py``.

만든 파일은 저장소에 함께 둔다(테스트는 파일만 읽는다). 내용을 바꾸면 이 스크립트를 고쳐 다시 만든다.

- ``features.xlsx`` : 값·수식(캐시 값 포함)·서식·병합·틀 고정 + 조건부 서식(값·색조·데이터 막대)·목록 유효성·메모·
  자동 필터·숨긴 행/열·인쇄 영역·이름 정의 + 막대 차트 1개.
- ``macro.xlsm``    : 위와 같은 통합 문서에 (가짜) ``vbaProject.bin`` 을 넣은 매크로 문서 — 보관·복원만 검사한다.
"""
from __future__ import annotations

import io
import os
import re
import zipfile

from openpyxl import Workbook
from openpyxl.chart import BarChart, Reference
from openpyxl.comments import Comment
from openpyxl.formatting.rule import CellIsRule, ColorScaleRule, DataBarRule
from openpyxl.styles import Font, PatternFill
from openpyxl.workbook.defined_name import DefinedName
from openpyxl.worksheet.datavalidation import DataValidation

HERE = os.path.dirname(os.path.abspath(__file__))


def build() -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "매출"
    rows = [("지역", "1분기", "2분기", "상태"), ("서울", 120, 150, "정상"), ("부산", 80, 60, "점검"),
            ("대구", 95, 110, "정상"), ("광주", 40, 70, "중단")]
    for r in rows:
        ws.append(r)
    ws["A1"].font = Font(bold=True)
    ws["A7"] = "합계"
    ws["B7"] = "=SUM(B2:B5)"
    ws["C7"] = "=SUM(C2:C5)"
    ws["E2"] = "=B2+C2"
    ws["E3"] = '=IF(C3>B3,"증가","감소")'
    ws.freeze_panes = "A2"
    ws.conditional_formatting.add("B2:B5", CellIsRule(operator="greaterThan", formula=["100"],
                                                      fill=PatternFill(fill_type="solid", bgColor="FFFFC7CE")))
    ws.conditional_formatting.add("C2:C5", ColorScaleRule(start_type="min", start_color="FFF8696B",
                                                          end_type="max", end_color="FF63BE7B"))
    ws.conditional_formatting.add("E2:E5", DataBarRule(start_type="min", end_type="max", color="FF638EC6"))
    dv = DataValidation(type="list", formula1='"정상,점검,중단"', showErrorMessage=True)
    ws.add_data_validation(dv)
    dv.add("D2:D5")
    ws["A3"].comment = Comment("부산은 점검 중", "운영팀")
    ws.auto_filter.ref = "A1:D5"
    ws.column_dimensions["F"].hidden = True
    ws.row_dimensions[6].hidden = True
    ws.print_area = "A1:E7"
    wb.defined_names["분기합"] = DefinedName("분기합", attr_text="매출!$B$2:$C$5")
    chart = BarChart()
    chart.title = "분기 매출"
    chart.add_data(Reference(ws, min_col=2, min_row=1, max_col=3, max_row=5), titles_from_data=True)
    chart.set_categories(Reference(ws, min_col=1, min_row=2, max_row=5))
    ws.add_chart(chart, "G2")
    other = wb.create_sheet("참고")
    other["A1"] = "=매출!B7*2"
    buf = io.BytesIO()
    wb.save(buf)
    return fill_cache(buf.getvalue(), {"매출": {"B7": "335", "C7": "390", "E2": "270", "E3": ("str", "감소")},
                                       "참고": {"A1": "670"}})


def fill_cache(data: bytes, values: dict[str, dict]) -> bytes:
    """Excel 이 저장한 파일처럼 수식 캐시 값을 채운다(openpyxl 은 비워 쓴다)."""
    zin = zipfile.ZipFile(io.BytesIO(data))
    files = {n: zin.read(n) for n in zin.namelist()}
    for i, sheet in enumerate(values, start=1):
        p = f"xl/worksheets/sheet{i}.xml"
        xml = files[p].decode()
        for ref, v in values[sheet].items():
            t, body = v if isinstance(v, tuple) else ("", v)
            t_attr = f' t="{t}"' if t else ""
            xml = re.sub(rf'<c r="{ref}"([^>]*)><f>(.*?)</f><v ?/></c>', rf'<c r="{ref}"\1{t_attr}><f>\2</f><v>{body}</v></c>', xml)
        files[p] = xml.encode()
    return _zip(files)


def add_vba(data: bytes) -> bytes:
    zin = zipfile.ZipFile(io.BytesIO(data))
    files = {n: zin.read(n) for n in zin.namelist()}
    files["xl/vbaProject.bin"] = b"\xd0\xcf\x11\xe0PEP-TEST-VBA-NOT-EXECUTED"
    rels = files["xl/_rels/workbook.xml.rels"].decode()
    files["xl/_rels/workbook.xml.rels"] = rels.replace(
        "</Relationships>",
        '<Relationship Id="rIdVba" Type="http://schemas.microsoft.com/office/2006/relationships/vbaProject" '
        'Target="vbaProject.bin"/></Relationships>').encode()
    ct = files["[Content_Types].xml"].decode()
    ct = ct.replace("spreadsheetml.sheet.main+xml", "PLACEHOLDER")
    ct = ct.replace("application/vnd.openxmlformats-officedocument.PLACEHOLDER", "application/vnd.ms-excel.sheet.macroEnabled.main+xml")
    ct = ct.replace("</Types>", '<Default Extension="bin" ContentType="application/vnd.ms-office.vbaProject"/></Types>')
    files["[Content_Types].xml"] = ct.encode()
    return _zip(files)


def _zip(files: dict[str, bytes]) -> bytes:
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for n, b in files.items():
            info = zipfile.ZipInfo(n, date_time=(2026, 1, 1, 0, 0, 0))  # 고정 시각 — 다시 만들어도 같은 바이트
            info.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(info, b)
    return out.getvalue()


if __name__ == "__main__":
    base = build()
    with open(os.path.join(HERE, "features.xlsx"), "wb") as f:
        f.write(base)
    with open(os.path.join(HERE, "macro.xlsm"), "wb") as f:
        f.write(add_vba(base))
    print("written features.xlsx, macro.xlsm")
