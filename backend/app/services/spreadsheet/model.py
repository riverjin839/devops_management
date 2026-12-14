"""시트 셀 JSON 형식 — 백엔드·프론트(`frontend/src/components/sheets/model.ts`) 공용 규약.

탭 = {name, hidden, cells, styles, col_widths, row_heights, merges, freeze}

- cells: ``[{"r":0,"c":0,"v":값,"f":"SUM(A1:A3)","s":3,"t":"e"}]`` — 0-based 행·열.
  ``v`` 는 값(수식이면 브라우저가 계산한 값 = Excel 의 캐시 값), ``f`` 는 '=' 를 뺀 수식, ``s`` 는 styles 번호,
  ``t`` 는 오류값일 때만 ``"e"``(``v`` 가 ``#DIV/0!`` 같은 Excel 오류 표기).
  날짜는 Excel 처럼 일련번호(1900 기준) + 날짜 표시 형식으로 둔다.
- styles: ``[{"bold":true,"italic":..,"underline":..,"strike":..,"color":"#RRGGBB","size":11,"font":"Calibri",
  "fill":"#RRGGBB","h":"left|center|right","v":"top|middle|bottom","wrap":true,"indent":1,"fmt":"#,##0.00",
  "border":{"top":{"style":"thin","color":"#000000"},...}}]``
  키는 소문자 한 단어만 쓴다 — 프론트 axios 의 camel↔snake 키 변환에 걸리지 않게.
- col_widths / row_heights: ``{"0": 120}`` px. merges: ``[{"r","c","rs","cs"}]``. freeze: ``{"rows","cols"}``.
"""
from __future__ import annotations

from typing import Any

MAX_ROWS = 1_048_576
MAX_COLS = 16_384
MAX_TABS = 50
MAX_CELLS_PER_TAB = 1_000_000
MAX_UPLOAD_BYTES = 20 * 1024 * 1024
MAX_VERSIONS = 50

_STYLE_KEYS = {
    "bold", "italic", "underline", "strike", "color", "size", "font", "fill",
    "h", "v", "wrap", "indent", "fmt", "border",
}
_BORDER_SIDES = ("top", "right", "bottom", "left")


class SheetFormatError(ValueError):
    """잘못된 시트 내용 — 라우터가 422 로 사유를 그대로 돌려준다."""


def _int(v: Any, lo: int, hi: int, what: str) -> int:
    if isinstance(v, bool) or not isinstance(v, int) or v < lo or v >= hi:
        raise SheetFormatError(f"{what} 값이 범위를 벗어났습니다: {v!r}")
    return v


def col_name(c: int) -> str:
    s = ""
    c += 1
    while c:
        c, rem = divmod(c - 1, 26)
        s = chr(65 + rem) + s
    return s


def addr(r: int, c: int) -> str:
    return f"{col_name(c)}{r + 1}"


def _clean_style(st: Any, idx: int) -> dict:
    if not isinstance(st, dict):
        raise SheetFormatError(f"스타일 {idx} 가 객체가 아닙니다")
    out = {k: v for k, v in st.items() if k in _STYLE_KEYS and v not in (None, False, "")}
    b = out.get("border")
    if b is not None:
        if not isinstance(b, dict):
            raise SheetFormatError(f"스타일 {idx} 의 border 가 객체가 아닙니다")
        out["border"] = {k: v for k, v in b.items() if k in _BORDER_SIDES and isinstance(v, dict)}
        if not out["border"]:
            out.pop("border")
    return out


def normalize_tab(raw: Any, index: int) -> dict:
    """화면·가져오기에서 온 탭 하나를 검증·정리한다. 잘못되면 ``SheetFormatError``(사유에 시트·셀 위치)."""
    if not isinstance(raw, dict):
        raise SheetFormatError(f"{index + 1}번째 시트가 객체가 아닙니다")
    name = str(raw.get("name") or "").strip()[:31] or f"Sheet{index + 1}"
    styles_in = raw.get("styles") or []
    if not isinstance(styles_in, list):
        raise SheetFormatError(f"[{name}] styles 가 목록이 아닙니다")
    styles = [_clean_style(s, i) for i, s in enumerate(styles_in)]

    cells_in = raw.get("cells") or []
    if not isinstance(cells_in, list):
        raise SheetFormatError(f"[{name}] cells 가 목록이 아닙니다")
    if len(cells_in) > MAX_CELLS_PER_TAB:
        raise SheetFormatError(f"[{name}] 셀 {len(cells_in):,}개 — 시트당 한도 {MAX_CELLS_PER_TAB:,}개를 넘습니다")
    cells: list[dict] = []
    seen: set[tuple[int, int]] = set()
    for cell in cells_in:
        if not isinstance(cell, dict):
            raise SheetFormatError(f"[{name}] 셀 항목이 객체가 아닙니다")
        r = _int(cell.get("r"), 0, MAX_ROWS, f"[{name}] 행")
        c = _int(cell.get("c"), 0, MAX_COLS, f"[{name}] 열")
        if (r, c) in seen:
            raise SheetFormatError(f"[{name}] {addr(r, c)} 셀이 두 번 들어 있습니다")
        seen.add((r, c))
        out: dict = {"r": r, "c": c}
        v = cell.get("v")
        if v is not None:
            if not isinstance(v, (str, int, float, bool)):
                raise SheetFormatError(f"[{name}] {addr(r, c)} 값 형식이 잘못됐습니다")
            out["v"] = v
        f = cell.get("f")
        if f:
            if not isinstance(f, str):
                raise SheetFormatError(f"[{name}] {addr(r, c)} 수식이 문자열이 아닙니다")
            out["f"] = f[1:] if f.startswith("=") else f
        s = cell.get("s")
        if s is not None:
            out["s"] = _int(s, 0, max(len(styles), 1), f"[{name}] {addr(r, c)} 스타일 번호")
            if out["s"] >= len(styles):
                raise SheetFormatError(f"[{name}] {addr(r, c)} 스타일 번호 {s} 가 스타일 표에 없습니다")
        if cell.get("t") == "e":
            out["t"] = "e"
        if len(out) > 2:
            cells.append(out)

    def _dim(key: str, hi: int) -> dict:
        d = raw.get(key) or {}
        if not isinstance(d, dict):
            raise SheetFormatError(f"[{name}] {key} 가 객체가 아닙니다")
        res = {}
        for k, v in d.items():
            try:
                i = int(k)
            except (TypeError, ValueError):
                raise SheetFormatError(f"[{name}] {key} 키가 숫자가 아닙니다: {k!r}") from None
            if 0 <= i < hi and isinstance(v, (int, float)) and not isinstance(v, bool) and 0 <= v <= 2000:
                res[str(i)] = round(float(v), 1)
        return res

    merges = []
    for m in raw.get("merges") or []:
        if not isinstance(m, dict):
            continue
        r = _int(m.get("r"), 0, MAX_ROWS, f"[{name}] 병합 행")
        c = _int(m.get("c"), 0, MAX_COLS, f"[{name}] 병합 열")
        rs = _int(m.get("rs", 1), 1, MAX_ROWS, f"[{name}] 병합 행 수")
        cs = _int(m.get("cs", 1), 1, MAX_COLS, f"[{name}] 병합 열 수")
        if rs > 1 or cs > 1:
            merges.append({"r": r, "c": c, "rs": rs, "cs": cs})

    fr = raw.get("freeze") or {}
    freeze = {
        "rows": fr.get("rows") if isinstance(fr.get("rows"), int) and 0 <= fr.get("rows") < 1000 else 0,
        "cols": fr.get("cols") if isinstance(fr.get("cols"), int) and 0 <= fr.get("cols") < 1000 else 0,
    }
    return {
        "name": name,
        "hidden": bool(raw.get("hidden")),
        "cells": cells,
        "styles": styles,
        "col_widths": _dim("col_widths", MAX_COLS),
        "row_heights": _dim("row_heights", MAX_ROWS),
        "merges": merges,
        "freeze": freeze,
    }


def normalize_tabs(raw_tabs: Any) -> list[dict]:
    if not isinstance(raw_tabs, list) or not raw_tabs:
        raise SheetFormatError("시트가 하나 이상 있어야 합니다")
    if len(raw_tabs) > MAX_TABS:
        raise SheetFormatError(f"시트 {len(raw_tabs)}개 — 문서당 한도 {MAX_TABS}개를 넘습니다")
    tabs = [normalize_tab(t, i) for i, t in enumerate(raw_tabs)]
    names = [t["name"].lower() for t in tabs]
    dup = next((n for n in names if names.count(n) > 1), None)
    if dup:
        raise SheetFormatError(f"시트 이름 '{dup}' 이(가) 겹칩니다")
    if all(t["hidden"] for t in tabs):
        raise SheetFormatError("모든 시트를 숨길 수는 없습니다")
    return tabs


def empty_tab(name: str = "Sheet1") -> dict:
    return {"name": name, "hidden": False, "cells": [], "styles": [], "col_widths": {}, "row_heights": {},
            "merges": [], "freeze": {"rows": 0, "cols": 0}}
