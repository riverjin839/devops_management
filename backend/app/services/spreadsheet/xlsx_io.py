"""xlsx·csv ↔ 시트 탭 변환 (openpyxl — 이미 백엔드 의존성, 폐쇄망 추가 반입 없음).

가져오기: 값·수식(+Excel 이 저장해 둔 계산값)·글꼴·채우기·테두리·맞춤·표시 형식·병합·열 너비·행 높이·
틀 고정·숨긴 시트. PEP 가 표현하지 못하는 것(차트·그림·매크로·조건부 서식·데이터 유효성·메모·테마 색·
이름 정의·피벗)은 ``warnings`` 에 시트·종류·개수로 남긴다 — 화면이 가져오기 전에 보여 준다.

내보내기: 같은 항목을 그대로 되돌려 쓴다. openpyxl 은 수식의 캐시 값을 쓰지 못하므로 통합 문서에
「열 때 전체 다시 계산」을 켜 둔다(Excel 이 열자마자 계산한다).
"""
from __future__ import annotations

import csv
import datetime as _dt
import io
import re
from typing import Any

from openpyxl import Workbook, load_workbook
from openpyxl.cell.cell import MergedCell
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.utils.datetime import to_excel
from openpyxl.workbook.properties import CalcProperties
from openpyxl.worksheet.formula import ArrayFormula

from app.services.spreadsheet.model import (
    MAX_CELLS_PER_TAB, MAX_TABS, SheetFormatError, addr, empty_tab, normalize_tabs,
)

ERROR_VALUES = {"#NULL!", "#DIV/0!", "#VALUE!", "#REF!", "#NAME?", "#NUM!", "#N/A", "#GETTING_DATA", "#SPILL!", "#CALC!"}
_DEFAULT_FONT = ("Calibri", 11.0)
_BORDER_STYLES = {
    "thin", "medium", "thick", "dashed", "dotted", "double", "hair", "mediumDashed",
    "dashDot", "mediumDashDot", "dashDotDot", "mediumDashDotDot", "slantDashDot",
}


# ── 단위 변환 ────────────────────────────────────────────────────────────────
def _col_px(width_chars: float) -> float:
    return round(width_chars * 7 + 5, 1)


def _px_col(px: float) -> float:
    return round(max(px - 5, 0) / 7, 2)


def _row_px(points: float) -> float:
    return round(points * 4 / 3, 1)


def _px_row(px: float) -> float:
    return round(px * 3 / 4, 2)


def _rgb(color: Any) -> str | None:
    """openpyxl Color → ``#RRGGBB``. 테마·인덱스 색은 None(호출부가 경고로 센다)."""
    if color is None:
        return None
    if getattr(color, "type", None) == "rgb" and isinstance(color.rgb, str) and len(color.rgb) in (6, 8):
        return "#" + color.rgb[-6:].upper()
    return None


def _is_theme(color: Any) -> bool:
    return color is not None and getattr(color, "type", None) in ("theme", "indexed") and \
        not (getattr(color, "type", None) == "indexed" and color.indexed == 64)


# ── 가져오기 ────────────────────────────────────────────────────────────────
class _StyleTable:
    def __init__(self) -> None:
        self.styles: list[dict] = []
        self._index: dict[str, int] = {}

    def add(self, st: dict) -> int | None:
        if not st:
            return None
        key = repr(sorted((k, repr(v)) for k, v in st.items()))
        if key not in self._index:
            self._index[key] = len(self.styles)
            self.styles.append(st)
        return self._index[key]


def _cell_style(cell, theme_hits: list[int]) -> dict:
    st: dict = {}
    f = cell.font
    if f is not None:
        if f.b:
            st["bold"] = True
        if f.i:
            st["italic"] = True
        if f.u and f.u != "none":
            st["underline"] = True
        if f.strike:
            st["strike"] = True
        c = _rgb(f.color)
        if c and c != "#000000":
            st["color"] = c
        elif _is_theme(f.color) and f.color.type == "theme" and f.color.theme not in (1,):
            theme_hits[0] += 1
        if f.sz and float(f.sz) != _DEFAULT_FONT[1]:
            st["size"] = float(f.sz)
        if f.name and f.name not in (_DEFAULT_FONT[0], "맑은 고딕", "Malgun Gothic"):
            st["font"] = f.name
    fill = cell.fill
    if fill is not None and getattr(fill, "fill_type", None) == "solid":
        c = _rgb(fill.fgColor)
        if c:
            st["fill"] = c
        elif _is_theme(fill.fgColor):
            theme_hits[0] += 1
    al = cell.alignment
    if al is not None:
        if al.horizontal in ("left", "center", "right"):
            st["h"] = al.horizontal
        elif al.horizontal == "centerContinuous":
            st["h"] = "center"
        if al.vertical in ("top", "center", "bottom"):
            st["v"] = "middle" if al.vertical == "center" else al.vertical
        if al.wrap_text:
            st["wrap"] = True
        if al.indent:
            st["indent"] = int(al.indent)
    fmt = cell.number_format
    if fmt and fmt != "General":
        st["fmt"] = fmt
    b = cell.border
    if b is not None:
        border = {}
        for side in ("top", "right", "bottom", "left"):
            s = getattr(b, side, None)
            if s is not None and s.style in _BORDER_STYLES:
                border[side] = {"style": s.style, "color": _rgb(s.color) or "#000000"}
        if border:
            st["border"] = border
    return st


def _value(v: Any) -> tuple[Any, bool]:
    """openpyxl 값 → (JSON 값, 오류값 여부). 날짜는 Excel 일련번호."""
    if isinstance(v, bool):
        return v, False
    if isinstance(v, (int, float)):
        return v, False
    if isinstance(v, (_dt.datetime, _dt.date, _dt.time)):
        try:
            return to_excel(v), False
        except Exception:  # noqa: BLE001 — 범위 밖 날짜는 글자로 둔다
            return str(v), False
    if isinstance(v, _dt.timedelta):
        return v.total_seconds() / 86400, False
    if v is None:
        return None, False
    s = str(v)
    return s, s in ERROR_VALUES


def _warn(out: list[dict], sheet: str | None, kind: str, count: int, detail: str) -> None:
    if count:
        out.append({"sheet": sheet, "kind": kind, "count": count, "detail": detail})


def import_xlsx(data: bytes) -> dict:
    """xlsx/xlsm 바이트 → ``{"tabs": [...], "warnings": [...], "stats": {...}}``."""
    try:
        wb = load_workbook(io.BytesIO(data), data_only=False, keep_vba=False)
        wbv = load_workbook(io.BytesIO(data), data_only=True, read_only=False)
    except Exception as e:  # noqa: BLE001 — 사유를 그대로 돌려준다
        raise SheetFormatError(f"xlsx 파일을 읽지 못했습니다 — {type(e).__name__}: {e}") from e

    warnings: list[dict] = []
    tabs: list[dict] = []
    stats = {"cells": 0, "formulas": 0, "merges": 0}
    worksheets = wb.worksheets
    skipped = [s.title for s in wb.chartsheets] if hasattr(wb, "chartsheets") else []
    _warn(warnings, None, "chartsheet", len(skipped), f"차트 시트 {', '.join(skipped)} — 가져오지 않음")
    if len(worksheets) > MAX_TABS:
        _warn(warnings, None, "too_many_sheets", len(worksheets) - MAX_TABS, f"시트 {MAX_TABS}개 초과분은 버림")
        worksheets = worksheets[:MAX_TABS]
    try:
        names = list(wb.defined_names.keys())  # openpyxl ≥3.1
    except Exception:  # noqa: BLE001
        names = []
    _warn(warnings, None, "defined_names", len(names), "이름 정의 — 수식에서 이름을 쓰면 #NAME? 로 보일 수 있음")

    for ws in worksheets:
        name = ws.title[:31]
        wsv = wbv[ws.title]
        table = _StyleTable()
        theme_hits = [0]
        cells: list[dict] = []
        comments = 0
        formulas = 0
        for (row, col), cell in sorted(ws._cells.items()):  # noqa: SLF001 — 희소 순회
            if isinstance(cell, MergedCell):
                continue
            raw = cell.value
            st = table.add(_cell_style(cell, theme_hits))
            out: dict = {"r": row - 1, "c": col - 1}
            if isinstance(raw, ArrayFormula):
                raw = "=" + (raw.text or "").lstrip("=")
            if isinstance(raw, str) and raw.startswith("=") and len(raw) > 1:
                out["f"] = raw[1:]
                formulas += 1
                cached, is_err = _value(wsv.cell(row=row, column=col).value)
            else:
                cached, is_err = _value(raw)
            if cached is not None:
                out["v"] = cached
            if is_err:
                out["t"] = "e"
            if st is not None:
                out["s"] = st
            if cell.comment is not None:
                comments += 1
            if len(out) > 2:
                cells.append(out)
            if len(cells) > MAX_CELLS_PER_TAB:
                raise SheetFormatError(f"[{name}] 셀이 {MAX_CELLS_PER_TAB:,}개를 넘습니다 — 시트를 나눠 주세요")

        col_widths = {}
        for letter, dim in ws.column_dimensions.items():
            if dim.width and dim.min and dim.max:
                for c in range(dim.min, min(dim.max, dim.min + 200) + 1):
                    col_widths[str(c - 1)] = _col_px(dim.width)
            elif dim.width:
                from openpyxl.utils import column_index_from_string
                col_widths[str(column_index_from_string(letter) - 1)] = _col_px(dim.width)
        row_heights = {str(r - 1): _row_px(d.height) for r, d in ws.row_dimensions.items() if d.height}
        merges = [
            {"r": m.min_row - 1, "c": m.min_col - 1, "rs": m.max_row - m.min_row + 1, "cs": m.max_col - m.min_col + 1}
            for m in ws.merged_cells.ranges
        ]
        freeze = {"rows": 0, "cols": 0}
        if ws.freeze_panes:
            fc = ws[ws.freeze_panes] if isinstance(ws.freeze_panes, str) else ws.freeze_panes
            freeze = {"rows": max(fc.row - 1, 0), "cols": max(fc.column - 1, 0)}

        _warn(warnings, name, "chart", len(getattr(ws, "_charts", [])), "차트 — 가져오지 않음")
        _warn(warnings, name, "image", len(getattr(ws, "_images", [])), "그림 — 가져오지 않음")
        _warn(warnings, name, "pivot", len(getattr(ws, "_pivots", [])), "피벗 표 — 값만 가져옴")
        cf = sum(len(r.rules) for r in ws.conditional_formatting) if ws.conditional_formatting else 0
        _warn(warnings, name, "conditional_format", cf, "조건부 서식 — 가져오지 않음")
        dv = len(ws.data_validations.dataValidation) if ws.data_validations else 0
        _warn(warnings, name, "data_validation", dv, "데이터 유효성(목록) — 가져오지 않음")
        _warn(warnings, name, "comment", comments, "메모 — 가져오지 않음")
        _warn(warnings, name, "theme_color", theme_hits[0], "테마 색 — 기본색으로 보임")
        if ws.auto_filter and ws.auto_filter.ref:
            _warn(warnings, name, "auto_filter", 1, f"자동 필터 {ws.auto_filter.ref} — 필터 상태는 가져오지 않음")

        stats["cells"] += len(cells)
        stats["formulas"] += formulas
        stats["merges"] += len(merges)
        tabs.append({
            "name": name,
            "hidden": ws.sheet_state != "visible",
            "cells": cells,
            "styles": table.styles,
            "col_widths": col_widths,
            "row_heights": row_heights,
            "merges": merges,
            "freeze": freeze,
        })
    if getattr(wb, "vba_archive", None) is not None or data[:4] == b"PK\x03\x04" and b"vbaProject.bin" in data:
        _warn(warnings, None, "macro", 1, "VBA 매크로 — 보안상 가져오지도 실행하지도 않음")
    if not tabs:
        raise SheetFormatError("워크시트가 없는 파일입니다")
    if all(t["hidden"] for t in tabs):
        tabs[0]["hidden"] = False
    return {"tabs": normalize_tabs(tabs), "warnings": warnings, "stats": stats}


_NUM_RE = re.compile(r"^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$")


def import_csv(data: bytes, name: str = "Sheet1") -> dict:
    text = None
    for enc in ("utf-8-sig", "cp949", "latin-1"):
        try:
            text = data.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    if text is None:  # latin-1 은 실패하지 않지만 형식상
        raise SheetFormatError("CSV 인코딩을 알 수 없습니다")
    try:
        dialect = csv.Sniffer().sniff(text[:4096], delimiters=",;\t")
    except csv.Error:
        dialect = csv.excel
    cells = []
    formulas = 0
    for r, row in enumerate(csv.reader(io.StringIO(text), dialect)):
        for c, raw in enumerate(row):
            if raw == "":
                continue
            cell: dict = {"r": r, "c": c}
            s = raw.strip()
            if s.startswith("=") and len(s) > 1:
                cell["f"] = s[1:]
                formulas += 1
            elif _NUM_RE.match(s.replace(",", "")) and not (len(s) > 1 and s.startswith("0") and not s.startswith("0.")):
                n = float(s.replace(",", ""))
                cell["v"] = int(n) if n.is_integer() and "." not in s else n
            elif s.upper() in ("TRUE", "FALSE"):
                cell["v"] = s.upper() == "TRUE"
            else:
                cell["v"] = raw
            cells.append(cell)
            if len(cells) > MAX_CELLS_PER_TAB:
                raise SheetFormatError(f"셀이 {MAX_CELLS_PER_TAB:,}개를 넘습니다")
    tab = empty_tab(name[:31] or "Sheet1")
    tab["cells"] = cells
    return {"tabs": normalize_tabs([tab]), "warnings": [], "stats": {"cells": len(cells), "formulas": formulas, "merges": 0}}


# ── 내보내기 ────────────────────────────────────────────────────────────────
_INVALID_TITLE = re.compile(r"[\\/*?:\[\]]")


def _hex(c: str | None) -> str | None:
    if not c or not isinstance(c, str) or not re.fullmatch(r"#?[0-9A-Fa-f]{6}", c):
        return None
    return "FF" + c.lstrip("#").upper()


def _apply_style(cell, st: dict) -> None:
    color = _hex(st.get("color"))
    if any(k in st for k in ("bold", "italic", "underline", "strike", "color", "size", "font")):
        cell.font = Font(
            name=st.get("font") or _DEFAULT_FONT[0], size=st.get("size") or _DEFAULT_FONT[1],
            bold=bool(st.get("bold")), italic=bool(st.get("italic")),
            underline="single" if st.get("underline") else None, strike=bool(st.get("strike")),
            color=color,
        )
    fill = _hex(st.get("fill"))
    if fill:
        cell.fill = PatternFill(fill_type="solid", fgColor=fill, bgColor=fill)
    if any(k in st for k in ("h", "v", "wrap", "indent")):
        v = st.get("v")
        cell.alignment = Alignment(
            horizontal=st.get("h"), vertical="center" if v == "middle" else v,
            wrap_text=bool(st.get("wrap")), indent=int(st.get("indent") or 0),
        )
    if st.get("fmt"):
        cell.number_format = st["fmt"]
    b = st.get("border")
    if isinstance(b, dict) and b:
        def side(k: str) -> Side:
            s = b.get(k)
            if not isinstance(s, dict) or s.get("style") not in _BORDER_STYLES:
                return Side()
            return Side(style=s["style"], color=_hex(s.get("color")) or "FF000000")
        cell.border = Border(top=side("top"), right=side("right"), bottom=side("bottom"), left=side("left"))


def export_xlsx(tabs: list[dict]) -> bytes:
    wb = Workbook()
    wb.remove(wb.active)
    used: set[str] = set()
    for i, tab in enumerate(tabs):
        title = _INVALID_TITLE.sub("_", tab.get("name") or f"Sheet{i + 1}")[:31] or f"Sheet{i + 1}"
        base, n = title, 2
        while title.lower() in used:
            title = f"{base[:28]}({n})"
            n += 1
        used.add(title.lower())
        ws = wb.create_sheet(title)
        if tab.get("hidden"):
            ws.sheet_state = "hidden"
        styles = tab.get("styles") or []
        for cell in tab.get("cells") or []:
            r, c = cell["r"] + 1, cell["c"] + 1
            target = ws.cell(row=r, column=c)
            if cell.get("f"):
                target.value = "=" + cell["f"]
            else:
                v = cell.get("v")
                if isinstance(v, str) and v.startswith("="):
                    target.value = v
                    target.data_type = "s"
                else:
                    target.value = v
            s = cell.get("s")
            if isinstance(s, int) and 0 <= s < len(styles):
                _apply_style(target, styles[s])
        for k, px in (tab.get("col_widths") or {}).items():
            ws.column_dimensions[get_column_letter(int(k) + 1)].width = _px_col(px)
        for k, px in (tab.get("row_heights") or {}).items():
            ws.row_dimensions[int(k) + 1].height = _px_row(px)
        for m in tab.get("merges") or []:
            ws.merge_cells(start_row=m["r"] + 1, start_column=m["c"] + 1,
                           end_row=m["r"] + m["rs"], end_column=m["c"] + m["cs"])
        fr = tab.get("freeze") or {}
        if fr.get("rows") or fr.get("cols"):
            ws.freeze_panes = addr(fr.get("rows") or 0, fr.get("cols") or 0)
    if not wb.worksheets:
        wb.create_sheet("Sheet1")
    if all(ws.sheet_state != "visible" for ws in wb.worksheets):
        wb.worksheets[0].sheet_state = "visible"
    wb.calculation = CalcProperties(fullCalcOnLoad=True)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def export_csv(tab: dict) -> bytes:
    """한 시트를 CSV(UTF-8 BOM — Excel 이 한글을 바로 연다)로. 수식은 저장된 계산값을 쓴다."""
    grid: dict[int, dict[int, Any]] = {}
    max_c = -1
    for cell in tab.get("cells") or []:
        v = cell.get("v")
        if v is None:
            continue
        grid.setdefault(cell["r"], {})[cell["c"]] = v
        max_c = max(max_c, cell["c"])
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\r\n")
    for r in range(max(grid) + 1 if grid else 0):
        row = grid.get(r, {})
        out = []
        for c in range(max_c + 1):
            v = row.get(c)
            if isinstance(v, bool):
                out.append("TRUE" if v else "FALSE")
            elif isinstance(v, float) and v.is_integer():
                out.append(str(int(v)))
            else:
                out.append("" if v is None else str(v))
        w.writerow(out)
    return ("﻿" + buf.getvalue()).encode("utf-8")
