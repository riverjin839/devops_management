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
- extras(2·3단계): ``{"uid","conds","checks","notes","filter","hrows","hcols","print","charts"}`` — ``normalize_extras``.
  범위는 ``"A1:C10"`` 문자열. 셀 주소를 객체 키로 쓰지 않는다(axios 키 변환이 ``B3`` → ``_b3`` 로 바꾼다).

  - conds: ``[{"range","kind":"cell|scale|bar|text|dup","op","a","b","fill","color","lo","mid","hi","bar"}]``
  - checks: ``[{"range","kind":"list","items":[...],"source":"A1:A9","strict":true}]``
  - notes: ``[{"r","c","text","author","at"}]``
  - filter: ``{"range":"A1:F99","rules":[{"col":2,"values":[...]}],"sort":{"col":2,"asc":true}}`` 또는 null
  - hrows / hcols: 숨긴 행·열 번호 목록. print: 인쇄 영역 ``"A1:F20"`` 또는 null
  - charts: ``[{"id","kind":"bar|line|pie","range","title","r","c","w","h","original"}]``
    — ``original`` = 가져온 파일에 있던 차트(내보낼 때 원본 그림을 되살린다).
- 문서 names: ``[{"name","ref"}]`` (이름 정의).
"""
from __future__ import annotations

import re
from typing import Any

MAX_ROWS = 1_048_576
MAX_COLS = 16_384
MAX_TABS = 50
MAX_CELLS_PER_TAB = 1_000_000
MAX_UPLOAD_BYTES = 20 * 1024 * 1024
MAX_VERSIONS = 50
# 틀 고정 한도(행·열 각각 0 <= n < MAX_FREEZE) — 화면 frontend/src/components/sheets/store.ts MAX_FREEZE 와 같다.
MAX_FREEZE = 1000

_STYLE_KEYS = {
    "bold", "italic", "underline", "strike", "color", "size", "font", "fill",
    "h", "v", "wrap", "indent", "fmt", "border",
}
_BORDER_SIDES = ("top", "right", "bottom", "left")
MAX_CONDS = 200
MAX_CHECKS = 500
MAX_NOTES = 5000
MAX_CHARTS = 50
MAX_NAMES = 500
_RANGE_RE = re.compile(r"^\$?[A-Z]{1,3}\$?[0-9]{1,7}(:\$?[A-Z]{1,3}\$?[0-9]{1,7})?$")
_COLOR_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")
_NAME_RE = re.compile(r"^[A-Za-z_\\\u3131-\uD7A3][A-Za-z0-9_.\u3131-\uD7A3]{0,254}$")
COND_KINDS = {"cell", "scale", "bar", "text", "dup"}
COND_OPS = {"gt", "lt", "ge", "le", "eq", "ne", "between", "notbetween"}
CHART_KINDS = {"bar", "col", "line", "pie", "area", "scatter"}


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
        "rows": fr.get("rows") if isinstance(fr.get("rows"), int) and 0 <= fr.get("rows") < MAX_FREEZE else 0,
        "cols": fr.get("cols") if isinstance(fr.get("cols"), int) and 0 <= fr.get("cols") < MAX_FREEZE else 0,
    }
    return {
        "name": name,
        "hidden": bool(raw.get("hidden")),
        "extras": normalize_extras(raw.get("extras"), name),
        "cells": cells,
        "styles": styles,
        "col_widths": _dim("col_widths", MAX_COLS),
        "row_heights": _dim("row_heights", MAX_ROWS),
        "merges": merges,
        "freeze": freeze,
    }


def _str(v: Any, n: int) -> str:
    return v.strip()[:n] if isinstance(v, str) else ""


def _range(v: Any, name: str, what: str) -> str:
    s = _str(v, 40).upper().replace("$", "")
    if not _RANGE_RE.match(s):
        raise SheetFormatError(f"[{name}] {what} 범위가 잘못됐습니다: {v!r}")
    return s


def _color(v: Any) -> str | None:
    return v.upper() if isinstance(v, str) and _COLOR_RE.match(v) else None


def _scalar(v: Any) -> Any:
    if isinstance(v, (str, int, float, bool)) and not (isinstance(v, str) and len(v) > 500):
        return v
    return None


def normalize_extras(raw: Any, name: str = "Sheet") -> dict:
    """탭 extras 검증 — 모르는 키는 버리고, 범위·색·개수 한도를 확인한다."""
    if raw is None:
        return {}
    if not isinstance(raw, dict):
        raise SheetFormatError(f"[{name}] extras 가 객체가 아닙니다")
    out: dict = {}
    uid = _str(raw.get("uid"), 40)
    if uid:
        out["uid"] = uid

    conds = []
    for i, c in enumerate(raw.get("conds") or []):
        if not isinstance(c, dict):
            continue
        kind = c.get("kind")
        if kind not in COND_KINDS:
            raise SheetFormatError(f"[{name}] 조건부 서식 {i + 1} 종류가 잘못됐습니다: {kind!r}")
        rule: dict = {"range": _range(c.get("range"), name, f"조건부 서식 {i + 1}"), "kind": kind}
        if kind == "cell":
            if c.get("op") not in COND_OPS:
                raise SheetFormatError(f"[{name}] 조건부 서식 {i + 1} 비교가 잘못됐습니다: {c.get('op')!r}")
            rule["op"] = c["op"]
        for k in ("a", "b"):
            if c.get(k) not in (None, ""):
                rule[k] = _str(str(c[k]), 255)
        for k in ("fill", "color", "lo", "mid", "hi", "bar"):
            col = _color(c.get(k))
            if col:
                rule[k] = col
        conds.append(rule)
    if len(conds) > MAX_CONDS:
        raise SheetFormatError(f"[{name}] 조건부 서식 {len(conds):,}개 — 시트당 {MAX_CONDS}개까지")
    if conds:
        out["conds"] = conds

    checks = []
    for i, c in enumerate(raw.get("checks") or []):
        if not isinstance(c, dict):
            continue
        items = [str(x)[:255] for x in (c.get("items") or []) if _scalar(x) is not None][:1000]
        src = _str(c.get("source"), 80)
        if not items and not src:
            raise SheetFormatError(f"[{name}] 데이터 유효성 {i + 1} 에 목록 항목이 없습니다")
        rule = {"range": _range(c.get("range"), name, f"데이터 유효성 {i + 1}"), "kind": "list", "items": items,
                "strict": c.get("strict") is not False}
        if src:
            rule["source"] = src
        checks.append(rule)
    if len(checks) > MAX_CHECKS:
        raise SheetFormatError(f"[{name}] 데이터 유효성 {len(checks):,}개 — 시트당 {MAX_CHECKS}개까지")
    if checks:
        out["checks"] = checks

    notes = []
    seen: set[tuple[int, int]] = set()
    for n in raw.get("notes") or []:
        if not isinstance(n, dict) or not _str(n.get("text"), 1):
            continue
        r = _int(n.get("r"), 0, MAX_ROWS, f"[{name}] 메모 행")
        c = _int(n.get("c"), 0, MAX_COLS, f"[{name}] 메모 열")
        if (r, c) in seen:
            continue
        seen.add((r, c))
        notes.append({"r": r, "c": c, "text": _str(n.get("text"), 4000), "author": _str(n.get("author"), 100),
                      "at": _str(n.get("at"), 40)})
    if len(notes) > MAX_NOTES:
        raise SheetFormatError(f"[{name}] 메모 {len(notes):,}개 — 시트당 {MAX_NOTES:,}개까지")
    if notes:
        out["notes"] = notes

    f = raw.get("filter")
    if isinstance(f, dict) and f.get("range"):
        rules = []
        for rl in f.get("rules") or []:
            if isinstance(rl, dict) and isinstance(rl.get("col"), int) and 0 <= rl["col"] < MAX_COLS:
                vals = [_scalar(x) for x in (rl.get("values") or [])][:5000]
                rules.append({"col": rl["col"], "values": [v for v in vals if v is not None] if vals else []})
        flt: dict = {"range": _range(f.get("range"), name, "자동 필터"), "rules": rules}
        so = f.get("sort")
        if isinstance(so, dict) and isinstance(so.get("col"), int):
            flt["sort"] = {"col": so["col"], "asc": so.get("asc") is not False}
        out["filter"] = flt

    for key, hi in (("hrows", MAX_ROWS), ("hcols", MAX_COLS)):
        vals = sorted({v for v in (raw.get(key) or []) if isinstance(v, int) and not isinstance(v, bool) and 0 <= v < hi})
        if len(vals) > 100_000:
            raise SheetFormatError(f"[{name}] 숨긴 {'행' if key == 'hrows' else '열'}이 너무 많습니다")
        if vals:
            out[key] = vals

    if raw.get("print"):
        out["print"] = _range(raw.get("print"), name, "인쇄 영역")

    charts = []
    for i, ch in enumerate(raw.get("charts") or []):
        if not isinstance(ch, dict):
            continue
        kind = ch.get("kind")
        if kind not in CHART_KINDS:
            raise SheetFormatError(f"[{name}] 차트 {i + 1} 종류가 잘못됐습니다: {kind!r}")
        def _num(k: str, lo: int, hi: int, dflt: int) -> int:
            v = ch.get(k)
            return int(v) if isinstance(v, (int, float)) and not isinstance(v, bool) and lo <= v < hi else dflt
        chart = {"id": _str(ch.get("id"), 40) or f"c{i + 1}", "kind": kind,
                 "range": _range(ch.get("range"), name, f"차트 {i + 1}") if ch.get("range") else "",
                 "title": _str(ch.get("title"), 200), "r": _num("r", 0, MAX_ROWS, 0), "c": _num("c", 0, MAX_COLS, 0),
                 "w": _num("w", 80, 4000, 480), "h": _num("h", 60, 4000, 288)}
        if ch.get("original"):
            chart["original"] = True
        charts.append(chart)
    if len(charts) > MAX_CHARTS:
        raise SheetFormatError(f"[{name}] 차트 {len(charts):,}개 — 시트당 {MAX_CHARTS}개까지")
    if charts:
        out["charts"] = charts
    return out


def normalize_names(raw: Any) -> list[dict]:
    """이름 정의 검증 — ``[{"name","ref"}]``. 이름은 Excel 규칙(글자·_ 로 시작, 셀 주소 모양 금지)."""
    if raw is None:
        return []
    if not isinstance(raw, list):
        raise SheetFormatError("이름 정의가 목록이 아닙니다")
    out: list[dict] = []
    seen: set[str] = set()
    for n in raw:
        if not isinstance(n, dict):
            continue
        nm = _str(n.get("name"), 255)
        ref = _str(n.get("ref"), 500)
        if not nm or not ref:
            continue
        if not _NAME_RE.match(nm) or _RANGE_RE.match(nm.upper()) or nm.upper() in ("TRUE", "FALSE", "R", "C"):
            raise SheetFormatError(f"이름 '{nm}' 은(는) 쓸 수 없습니다 — 글자·_ 로 시작하고 셀 주소 모양이 아니어야 합니다")
        if nm.lower() in seen:
            raise SheetFormatError(f"이름 '{nm}' 이(가) 겹칩니다")
        seen.add(nm.lower())
        out.append({"name": nm, "ref": ref.lstrip("=")})
    if len(out) > MAX_NAMES:
        raise SheetFormatError(f"이름 정의 {len(out):,}개 — 문서당 {MAX_NAMES}개까지")
    return out


def normalize_tabs(raw_tabs: Any) -> list[dict]:
    if not isinstance(raw_tabs, list) or not raw_tabs:
        raise SheetFormatError("시트가 하나 이상 있어야 합니다")
    if len(raw_tabs) > MAX_TABS:
        raise SheetFormatError(f"시트 {len(raw_tabs):,}개 — 문서당 한도 {MAX_TABS}개를 넘습니다")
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
            "merges": [], "freeze": {"rows": 0, "cols": 0}, "extras": {}}
