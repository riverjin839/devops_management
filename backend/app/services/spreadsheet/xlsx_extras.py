"""xlsx ↔ 탭 extras(조건부 서식·데이터 유효성·메모·자동 필터·숨긴 행/열·인쇄 영역·차트)·이름 정의.

형식 원천은 ``model.py`` ``normalize_extras``. 읽을 때 PEP 가 표현하지 못하는 규칙(수식형 조건부 서식,
목록 아닌 유효성 등)은 경고로 센다 — 가져오기 화면이 먼저 보여 준다.
"""
from __future__ import annotations

import re
from typing import Any

from openpyxl.chart import AreaChart, BarChart, LineChart, PieChart, Reference, ScatterChart
from openpyxl.comments import Comment
from openpyxl.formatting.rule import CellIsRule, ColorScaleRule, DataBarRule, Rule
from openpyxl.styles import Font, PatternFill
from openpyxl.styles.differential import DifferentialStyle
from openpyxl.utils import get_column_letter, range_boundaries
from openpyxl.worksheet.datavalidation import DataValidation

_OPS_IN = {
    "greaterThan": "gt", "lessThan": "lt", "greaterThanOrEqual": "ge", "lessThanOrEqual": "le",
    "equal": "eq", "notEqual": "ne", "between": "between", "notBetween": "notbetween",
}
_OPS_OUT = {v: k for k, v in _OPS_IN.items()}
_REF_RE = re.compile(r"^(?:'?(?P<sheet>(?:[^']|'')+?)'?!)?(?P<rng>\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?)$")


def _rgb(color: Any) -> str | None:
    if color is None:
        return None
    if getattr(color, "type", None) == "rgb" and isinstance(color.rgb, str) and len(color.rgb) in (6, 8):
        return "#" + color.rgb[-6:].upper()
    return None


def _hex(c: str | None) -> str | None:
    if not c or not re.fullmatch(r"#?[0-9A-Fa-f]{6}", c):
        return None
    return "FF" + c.lstrip("#").upper()


def _plain(rng: str) -> str:
    return rng.replace("$", "").upper()


def _warn(out: list[dict], sheet: str, kind: str, count: int, detail: str) -> None:
    if count:
        out.append({"sheet": sheet, "kind": kind, "count": count, "detail": detail})


def _formula_text(v: Any) -> str:
    s = str(v if v is not None else "")
    if len(s) >= 2 and s.startswith('"') and s.endswith('"'):
        return s[1:-1].replace('""', '"')
    return s


# ── 읽기 ────────────────────────────────────────────────────────────────────
def _read_conds(ws, name: str, warns: list[dict]) -> list[dict]:
    out: list[dict] = []
    skipped = 0
    for cf in ws.conditional_formatting:
        ranges = [_plain(str(r)) for r in getattr(cf.sqref, "ranges", [])] or [_plain(str(cf.sqref))]
        for rule in cf.rules:
            base: dict | None = None
            dxf = getattr(rule, "dxf", None)
            fill = color = None
            if dxf is not None:
                if dxf.fill is not None:
                    # Excel 은 조건부 서식 채우기를 bgColor 에 쓰지만 openpyxl 등은 fgColor 에 — 기본값(00000000)이 아닌 쪽
                    fill = next((_rgb(c) for c in (getattr(dxf.fill, "bgColor", None), getattr(dxf.fill, "fgColor", None))
                                 if _rgb(c) and getattr(c, "rgb", "") != "00000000"), None)
                if dxf.font is not None:
                    color = _rgb(dxf.font.color)
            if rule.type == "cellIs" and rule.operator in _OPS_IN:
                f = list(rule.formula or [])
                base = {"kind": "cell", "op": _OPS_IN[rule.operator], "a": _formula_text(f[0]) if f else ""}
                if len(f) > 1:
                    base["b"] = _formula_text(f[1])
            elif rule.type == "containsText" and rule.text:
                base = {"kind": "text", "a": rule.text}
            elif rule.type == "duplicateValues":
                base = {"kind": "dup"}
            elif rule.type == "colorScale" and rule.colorScale is not None:
                cols = [_rgb(c) for c in (rule.colorScale.color or [])]
                if len(cols) >= 2 and all(cols):
                    base = {"kind": "scale", "lo": cols[0], "hi": cols[-1]}
                    if len(cols) == 3:
                        base["mid"] = cols[1]
            elif rule.type == "dataBar" and rule.dataBar is not None:
                base = {"kind": "bar", "bar": _rgb(rule.dataBar.color) or "#638EC6"}
            if base is None:
                skipped += 1
                continue
            if fill:
                base["fill"] = fill
            if color:
                base["color"] = color
            for rg in ranges:
                if rg:
                    out.append({"range": rg, **base})
    _warn(warns, name, "conditional_format", skipped, "수식·상위 N 등 조건부 서식 — 가져오지 않음")
    return out


def _read_checks(ws, name: str, warns: list[dict]) -> list[dict]:
    out: list[dict] = []
    skipped = 0
    dvs = ws.data_validations.dataValidation if ws.data_validations else []
    for dv in dvs:
        if dv.type != "list" or not dv.formula1:
            skipped += 1
            continue
        f1 = str(dv.formula1)
        rule: dict = {"kind": "list", "items": [], "strict": bool(dv.showErrorMessage)}
        if f1.startswith('"'):
            rule["items"] = [x.strip() for x in _formula_text(f1).split(",") if x.strip()]
        else:
            rule["source"] = f1.lstrip("=")
        for rg in getattr(dv.sqref, "ranges", []):
            out.append({"range": _plain(str(rg)), **rule})
    _warn(warns, name, "data_validation", skipped, "목록 외 데이터 유효성(숫자·날짜·수식) — 가져오지 않음")
    return out


def _read_charts(ws, name: str, warns: list[dict]) -> list[dict]:
    out: list[dict] = []
    for i, ch in enumerate(getattr(ws, "_charts", [])):
        cls = type(ch).__name__
        kind = {"BarChart": "bar", "LineChart": "line", "PieChart": "pie", "AreaChart": "area",
                "ScatterChart": "scatter", "BarChart3D": "bar", "LineChart3D": "line", "PieChart3D": "pie",
                "DoughnutChart": "pie"}.get(cls)
        if kind == "bar" and getattr(ch, "type", "col") == "col":
            kind = "col"
        if kind is None:
            _warn(warns, name, "chart", 1, f"{cls} — 화면엔 안 보이고 내보낼 때 원본대로 되살림")
            continue
        r0 = c0 = 10**9
        r1 = c1 = -1
        for s in getattr(ch, "series", []) or []:
            for part in (getattr(s, "cat", None), getattr(s, "val", None), getattr(s, "xVal", None), getattr(s, "yVal", None)):
                ref = getattr(getattr(part, "numRef", None), "f", None) or getattr(getattr(part, "strRef", None), "f", None)
                m = _REF_RE.match(ref or "")
                if not m:
                    continue
                sheet = (m.group("sheet") or ws.title).replace("''", "'")
                if sheet != ws.title:
                    continue
                min_c, min_r, max_c, max_r = range_boundaries(m.group("rng").replace("$", ""))
                r0, c0, r1, c1 = min(r0, min_r), min(c0, min_c), max(r1, max_r), max(c1, max_c)
            tx = getattr(getattr(getattr(s, "tx", None), "strRef", None), "f", None)
            m = _REF_RE.match(tx or "")
            if m and (m.group("sheet") or ws.title).replace("''", "'") == ws.title:
                min_c, min_r, _, _ = range_boundaries(m.group("rng").replace("$", ""))
                r0, c0 = min(r0, min_r), min(c0, min_c)
        rng = f"{get_column_letter(c0)}{r0}:{get_column_letter(c1)}{r1}" if r1 >= 0 else ""
        title = ""
        try:
            title = "".join(run.t for p in ch.title.tx.rich.p for run in (p.r or []))  # type: ignore[union-attr]
        except Exception:  # noqa: BLE001 — 제목 없음·수식 제목
            title = ""
        anchor = getattr(ch, "anchor", None)
        frm = getattr(anchor, "_from", None)
        to = getattr(anchor, "to", None)
        r = getattr(frm, "row", 0) or 0
        c = getattr(frm, "col", 0) or 0
        w = int(((getattr(to, "col", c + 8) or c + 8) - c) * 64) if to is not None else int((ch.width or 15) * 37.8)
        h = int(((getattr(to, "row", r + 15) or r + 15) - r) * 20) if to is not None else int((ch.height or 7.5) * 37.8)
        out.append({"id": f"x{i + 1}", "kind": kind, "range": rng, "title": title[:200], "r": r, "c": c,
                    "w": max(min(w, 3999), 80), "h": max(min(h, 3999), 60), "original": True})
    return out


def read_extras(ws, name: str) -> tuple[dict, list[dict]]:
    warns: list[dict] = []
    ex: dict = {}
    conds = _read_conds(ws, name, warns)
    if conds:
        ex["conds"] = conds[:200]
    checks = _read_checks(ws, name, warns)
    if checks:
        ex["checks"] = checks[:500]
    if ws.auto_filter and ws.auto_filter.ref:
        rules = []
        for fc in ws.auto_filter.filterColumn or []:
            vals = list(getattr(getattr(fc, "filters", None), "filter", None) or [])
            if vals:
                rules.append({"col": int(fc.colId), "values": [str(v) for v in vals]})
        try:
            ex["filter"] = {"range": _plain(ws.auto_filter.ref), "rules": rules}
        except Exception:  # noqa: BLE001
            pass
    hrows = [r - 1 for r, d in ws.row_dimensions.items() if d.hidden]
    if hrows:
        ex["hrows"] = hrows
    hcols: list[int] = []
    for _letter, d in ws.column_dimensions.items():
        if d.hidden and d.min and d.max:
            hcols.extend(range(d.min - 1, min(d.max, d.min + 1000)))
    if hcols:
        ex["hcols"] = sorted(set(hcols))
    try:
        pa = ws.print_area
    except Exception:  # noqa: BLE001
        pa = None
    if pa:
        first = str(pa).split(",")[0]
        m = _REF_RE.match(first)
        if m:
            ex["print"] = _plain(m.group("rng"))
    charts = _read_charts(ws, name, warns)
    if charts:
        ex["charts"] = charts
    return ex, warns


def read_names(wb) -> tuple[list[dict], int]:
    """통합 문서 범위 이름 정의 → ``[{"name","ref"}]``, 건너뛴 개수."""
    out: list[dict] = []
    skipped = 0
    try:
        items = list(wb.defined_names.items())
    except Exception:  # noqa: BLE001 — openpyxl 버전 차이
        items = []
    for nm, dn in items:
        if nm.startswith("_xlnm.") or getattr(dn, "hidden", False):
            continue
        ref = getattr(dn, "attr_text", None) or getattr(dn, "value", None)
        if not ref or "#REF!" in ref:
            skipped += 1
            continue
        out.append({"name": nm, "ref": ref})
    for ws in wb.worksheets:
        try:
            skipped += len(ws.defined_names)
        except Exception:  # noqa: BLE001
            pass
    return out, skipped


# ── 쓰기 ────────────────────────────────────────────────────────────────────
def _dxf(rule: dict) -> DifferentialStyle | None:
    fill = _hex(rule.get("fill"))
    color = _hex(rule.get("color"))
    if not fill and not color:
        return None
    return DifferentialStyle(
        fill=PatternFill(bgColor=fill, fgColor=fill, fill_type="solid") if fill else None,
        font=Font(color=color) if color else None,
    )


def _quote(v: str) -> str:
    """조건 값 → Excel 수식 조각. 숫자·셀 참조·'=' 수식은 그대로, 나머지는 글자 상수."""
    v = str(v)
    if v.startswith("="):
        return v[1:]
    try:
        float(v)
        return v
    except ValueError:
        pass
    if re.match(r"^\$?[A-Z]{1,3}\$?\d+$", v):
        return v
    return '"' + v.replace('"', '""') + '"'


def filter_key(v: Any) -> str:
    """필터 값 비교 키 — 화면(model.ts filterKey)과 같은 규칙: 정수형 실수는 정수, 참/거짓은 TRUE/FALSE."""
    if v is None:
        return ""
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v)


def filtered_rows(tab: dict) -> list[int]:
    """자동 필터 규칙에 걸러져 숨는 행(0-based) — 내보낼 때 Excel 처럼 행을 숨긴다."""
    flt = (tab.get("extras") or {}).get("filter") or {}
    rules = [r for r in flt.get("rules") or [] if r.get("values") is not None and r.get("values") != []]
    if not flt.get("range") or not rules:
        return []
    min_c, min_r, _max_c, max_r = range_boundaries(flt["range"])
    grid: dict[tuple[int, int], Any] = {(c["r"], c["c"]): c.get("v") for c in tab.get("cells") or []}
    allowed = [(min_c - 1 + r["col"], {str(x) for x in r["values"]}) for r in rules]
    out = []
    for row in range(min_r, max_r):  # 0-based 로 min_r 은 머리글 다음 행
        if any(filter_key(grid.get((row, col))) not in vals for col, vals in allowed):
            out.append(row)
    return out


def _write_conds(ws, conds: list[dict]) -> None:
    for c in conds:
        rng = c["range"]
        kind = c["kind"]
        if kind == "cell":
            f = [_quote(c.get("a", "0"))]
            if c.get("op") in ("between", "notbetween"):
                f.append(_quote(c.get("b", "0")))
            dxf = _dxf(c)
            rule = CellIsRule(operator=_OPS_OUT[c["op"]], formula=f,
                              fill=dxf.fill if dxf else None, font=dxf.font if dxf else None)
        elif kind == "scale":
            if c.get("mid"):
                rule = ColorScaleRule(start_type="min", start_color=_hex(c.get("lo")), mid_type="percentile",
                                      mid_value=50, mid_color=_hex(c.get("mid")), end_type="max", end_color=_hex(c.get("hi")))
            else:
                rule = ColorScaleRule(start_type="min", start_color=_hex(c.get("lo")), end_type="max", end_color=_hex(c.get("hi")))
        elif kind == "bar":
            rule = DataBarRule(start_type="min", end_type="max", color=_hex(c.get("bar")) or "FF638EC6")
        elif kind == "text":
            first = rng.split(":")[0]
            text = (c.get("a") or "").replace('"', '""')
            rule = Rule(type="containsText", operator="containsText", text=c.get("a") or "", dxf=_dxf(c),
                        formula=[f'NOT(ISERROR(SEARCH("{text}",{first})))'])
        else:  # dup
            rule = Rule(type="duplicateValues", dxf=_dxf(c))
        ws.conditional_formatting.add(rng, rule)


def _write_checks(ws, checks: list[dict]) -> None:
    for c in checks:
        if c.get("source"):
            f1 = c["source"] if c["source"].startswith("=") else "=" + c["source"]
        else:
            f1 = '"' + ",".join(str(x).replace('"', '""') for x in c.get("items") or []) + '"'
            if len(f1) > 257:  # Excel 목록 상수 한도 255자 — 넘으면 쓰지 않는다
                continue
        dv = DataValidation(type="list", formula1=f1, allow_blank=True, showErrorMessage=bool(c.get("strict", True)))
        dv.add(c["range"])
        ws.add_data_validation(dv)


def _write_chart(ws, ch: dict) -> None:
    if not ch.get("range"):
        return
    min_c, min_r, max_c, max_r = range_boundaries(ch["range"])
    kind = ch["kind"]
    chart: Any
    if kind in ("bar", "col"):
        chart = BarChart()
        chart.type = "col" if kind == "col" else "bar"
    elif kind == "line":
        chart = LineChart()
    elif kind == "area":
        chart = AreaChart()
    elif kind == "scatter":
        chart = ScatterChart()
    else:
        chart = PieChart()
    if ch.get("title"):
        chart.title = ch["title"]
    # 첫 열 = 항목, 첫 행 = 계열 이름(머리글) — 화면 차트와 같은 규칙
    data = Reference(ws, min_col=min(min_c + 1, max_c), min_row=min_r, max_col=max_c, max_row=max_r)
    cats = Reference(ws, min_col=min_c, min_row=min_r + 1, max_row=max_r)
    if kind == "scatter":
        from openpyxl.chart import Series
        for col in range(min_c + 1, max_c + 1):
            ys = Reference(ws, min_col=col, min_row=min_r, max_row=max_r)
            chart.series.append(Series(ys, cats, title_from_data=True))
    else:
        chart.add_data(data, titles_from_data=True)
        chart.set_categories(cats)
    chart.width = round(ch.get("w", 480) / 37.8, 2)
    chart.height = round(ch.get("h", 288) / 37.8, 2)
    ws.add_chart(chart, f"{get_column_letter(ch.get('c', 0) + 1)}{ch.get('r', 0) + 1}")


def write_extras(ws, tab: dict, *, draw_charts: bool = True) -> None:
    ex = tab.get("extras") or {}
    if ex.get("conds"):
        _write_conds(ws, ex["conds"])
    if ex.get("checks"):
        _write_checks(ws, ex["checks"])
    for n in ex.get("notes") or []:
        cm = Comment(n["text"], n.get("author") or "PEP")
        cm.width, cm.height = 240, 100
        ws.cell(row=n["r"] + 1, column=n["c"] + 1).comment = cm
    flt = ex.get("filter")
    if flt and flt.get("range"):
        ws.auto_filter.ref = flt["range"]
        for rl in flt.get("rules") or []:
            if rl.get("values"):
                ws.auto_filter.add_filter_column(rl["col"], [str(v) for v in rl["values"]])
    for r in sorted(set(ex.get("hrows") or []) | set(filtered_rows(tab))):
        ws.row_dimensions[r + 1].hidden = True
    for c in ex.get("hcols") or []:
        ws.column_dimensions[get_column_letter(c + 1)].hidden = True
    if ex.get("print"):
        ws.print_area = ex["print"]
    if draw_charts:
        for ch in ex.get("charts") or []:
            try:
                _write_chart(ws, ch)
            except Exception:  # noqa: BLE001 — 잘못된 범위 차트 하나가 내보내기 전체를 막지 않게
                continue
