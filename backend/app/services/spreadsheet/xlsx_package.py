"""xlsx 패키지(zip) 후처리 — openpyxl 이 못 하는 두 가지.

1. **수식 캐시 값** — openpyxl 은 수식 셀에 ``<v/>`` 를 비워 쓴다. 브라우저가 계산해 저장한 값(셀 ``v``)을
   채워 넣어, 다시 계산하지 않는 뷰어(미리보기·pandas·메일 첨부 미리보기)도 값을 보게 한다.
2. **원본 부분 되살리기** — 가져온 xlsx 의 차트·그림 묶음(drawing + chart + media)과 VBA(``vbaProject.bin``)를
   새 패키지에 옮겨 심는다. 옮긴 부분은 이름 앞에 ``orig_`` 를 붙여 openpyxl 이 만든 부분과 겹치지 않게 한다.
   VBA 는 보관·복원만 하고 실행하지 않는다(PLAN.md §2 범위 밖).

XML 은 문자열·정규식으로만 고친다(lxml 미의존 — 폐쇄망 추가 반입 없음). 대상은 openpyxl 이 방금 쓴
예측 가능한 XML 이고, 원본 쪽은 관계(rels)·content-types 만 읽는다.
"""
from __future__ import annotations

import io
import posixpath
import re
import zipfile
from typing import Any
from xml.sax.saxutils import escape

_REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
_DRAWING_TYPE = _REL_NS + "/drawing"
_VBA_TYPE = "http://schemas.microsoft.com/office/2006/relationships/vbaProject"
_MACRO_MAIN = "application/vnd.ms-excel.sheet.macroEnabled.main+xml"
_VBA_CT = "application/vnd.ms-office.vbaProject"
_ATTR_RE = r'{}="([^"]*)"'


def has_vba(data: bytes) -> bool:
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            return "xl/vbaProject.bin" in z.namelist()
    except zipfile.BadZipFile:
        return False


def _attr(tag: str, name: str) -> str | None:
    m = re.search(_ATTR_RE.format(name), tag)
    return m.group(1) if m else None


def _unescape(s: str) -> str:
    return s.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", '"').replace("&apos;", "'").replace("&amp;", "&")


def _rels_path(part: str) -> str:
    d, f = posixpath.split(part)
    return posixpath.join(d, "_rels", f + ".rels")


def _rels(z: dict[str, bytes], part: str) -> list[dict]:
    raw = z.get(_rels_path(part))
    if raw is None:
        return []
    out = []
    for tag in re.findall(r"<Relationship\b[^>]*/?>", raw.decode("utf-8", "replace")):
        out.append({"id": _attr(tag, "Id"), "type": _attr(tag, "Type"), "target": _unescape(_attr(tag, "Target") or ""),
                    "external": _attr(tag, "TargetMode") == "External", "tag": tag})
    return out


def _resolve(base_part: str, target: str) -> str:
    if target.startswith("/"):
        return target.lstrip("/")
    return posixpath.normpath(posixpath.join(posixpath.dirname(base_part), target))


def _sheet_paths(z: dict[str, bytes]) -> dict[str, str]:
    """시트 이름 → 패키지 안 경로(xl/worksheets/sheetN.xml)."""
    wb = z.get("xl/workbook.xml", b"").decode("utf-8", "replace")
    rels = {r["id"]: r["target"] for r in _rels(z, "xl/workbook.xml")}
    out = {}
    for tag in re.findall(r"<(?:\w+:)?sheet\b[^>]*/?>", wb):
        name = _attr(tag, "name")
        m = re.search(r'\b\w+:id="([^"]*)"', tag)
        rid = m.group(1) if m else None
        if name and rid and rid in rels:
            out[_unescape(name)] = _resolve("xl/workbook.xml", rels[rid])
    return out


def _content_types(raw: bytes) -> tuple[dict[str, str], dict[str, str]]:
    s = raw.decode("utf-8", "replace")
    defaults = {(_attr(t, "Extension") or "").lower(): _attr(t, "ContentType") or "" for t in re.findall(r"<Default\b[^>]*/?>", s)}
    overrides = {(_attr(t, "PartName") or ""): _attr(t, "ContentType") or "" for t in re.findall(r"<Override\b[^>]*/?>", s)}
    return defaults, overrides


# ── 1. 수식 캐시 값 ──────────────────────────────────────────────────────────
def _col_name(c: int) -> str:
    s = ""
    c += 1
    while c:
        c, rem = divmod(c - 1, 26)
        s = chr(65 + rem) + s
    return s


def _cached(v: Any, is_err: bool) -> tuple[str, str] | None:
    """값 → (t 속성, <v> 본문). None = 채우지 않음."""
    if v is None:
        return None
    if is_err:
        return "e", escape(str(v))
    if isinstance(v, bool):
        return "b", "1" if v else "0"
    if isinstance(v, int):
        return "", str(v)
    if isinstance(v, float):
        return "", str(int(v)) if v.is_integer() else repr(v)
    return "str", escape(str(v))


_FCELL_RE = re.compile(r'<c r="([A-Z]+[0-9]+)"((?: [a-z]+="[^"]*")*)><f>(.*?)</f><v ?/></c>', re.S)


def _inject_values(xml: str, cells: list[dict]) -> str:
    vals: dict[str, tuple[str, str]] = {}
    for c in cells:
        if not c.get("f"):
            continue
        res = _cached(c.get("v"), c.get("t") == "e")
        if res:
            vals[f"{_col_name(c['c'])}{c['r'] + 1}"] = res

    def sub(m: re.Match) -> str:
        res = vals.get(m.group(1))
        if not res:
            return m.group(0)
        t, body = res
        attrs = re.sub(r' t="[^"]*"', "", m.group(2))
        t_attr = f' t="{t}"' if t else ""
        return f'<c r="{m.group(1)}"{attrs}{t_attr}><f>{m.group(3)}</f><v>{body}</v></c>'

    return _FCELL_RE.sub(sub, xml) if vals else xml


# ── 2. 원본 부분 옮겨 심기 ───────────────────────────────────────────────────
_DRAWING_BEFORE = ("<legacyDrawing ", "<legacyDrawing>", "<legacyDrawingHF", "<drawingHF", "<picture", "<oleObjects",
                   "<controls", "<webPublishItems", "<tableParts", "<extLst", "</worksheet>")


def _orig_name(path: str) -> str:
    d, f = posixpath.split(path)
    return posixpath.join(d, "orig_" + f)


def _collect(orig: dict[str, bytes], start: str, acc: dict[str, str]) -> None:
    """``start`` 부분과 rels 로 닿는 내부 부분을 전부 모은다(원본 경로 → 새 경로)."""
    if start in acc or start not in orig:
        return
    acc[start] = _orig_name(start)
    for r in _rels(orig, start):
        if not r["external"]:
            _collect(orig, _resolve(start, r["target"]), acc)


def _rewrite_rels(raw: bytes, part: str, mapping: dict[str, str]) -> bytes:
    s = raw.decode("utf-8", "replace")

    def sub(m: re.Match) -> str:
        tag = m.group(0)
        if _attr(tag, "TargetMode") == "External":
            return tag
        target = _unescape(_attr(tag, "Target") or "")
        resolved = _resolve(part, target)
        new = mapping.get(resolved)
        if not new:
            return tag
        rel = posixpath.relpath(new, posixpath.dirname(mapping.get(part, part)))
        return tag.replace(f'Target="{_attr(tag, "Target")}"', f'Target="{escape(rel)}"')

    return re.sub(r"<Relationship\b[^>]*/?>", sub, s).encode("utf-8")


def _add_rel(z: dict[str, bytes], part: str, rid: str, rtype: str, target: str) -> None:
    path = _rels_path(part)
    tag = f'<Relationship Id="{rid}" Type="{rtype}" Target="{escape(target)}"/>'
    raw = z.get(path)
    if raw is None:
        z[path] = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                   '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                   f"{tag}</Relationships>").encode("utf-8")
    else:
        z[path] = raw.decode("utf-8").replace("</Relationships>", tag + "</Relationships>").encode("utf-8")


def _graft_sheet(new: dict[str, bytes], orig: dict[str, bytes], new_sheet: str, orig_sheet: str,
                 ct_add: dict[str, str], ct_defaults: dict[str, str], orig_ct: tuple[dict, dict]) -> bool:
    drawing = next((r for r in _rels(orig, orig_sheet) if r["type"] == _DRAWING_TYPE and not r["external"]), None)
    if drawing is None:
        return False
    xml = new.get(new_sheet, b"").decode("utf-8")
    if "<drawing " in xml:
        return False  # openpyxl 이 이미 그림을 썼다(새 차트) — 섞지 않는다
    mapping: dict[str, str] = {}
    _collect(orig, _resolve(orig_sheet, drawing["target"]), mapping)
    if not mapping:
        return False
    o_defaults, o_overrides = orig_ct
    for src, dst in mapping.items():
        if dst in new:
            continue
        new[dst] = orig[src]
        if _rels_path(src) in orig:
            new[_rels_path(dst)] = _rewrite_rels(orig[_rels_path(src)], src, mapping)
        ct = o_overrides.get("/" + src)
        if ct:
            ct_add["/" + dst] = ct
        else:
            ext = posixpath.splitext(src)[1].lstrip(".").lower()
            if ext and ext in o_defaults:
                ct_defaults.setdefault(ext, o_defaults[ext])
    rid = "rIdPepDrawing"
    _add_rel(new, new_sheet, rid, _DRAWING_TYPE,
             posixpath.relpath(mapping[_resolve(orig_sheet, drawing["target"])], posixpath.dirname(new_sheet)))
    node = f'<drawing xmlns:r="{_REL_NS}" r:id="{rid}"/>'
    for marker in _DRAWING_BEFORE:
        i = xml.find(marker)
        if i >= 0:
            xml = xml[:i] + node + xml[i:]
            break
    new[new_sheet] = xml.encode("utf-8")
    return True


def _write_ct(raw: bytes, overrides: dict[str, str], defaults: dict[str, str], replace: dict[str, str]) -> bytes:
    s = raw.decode("utf-8")
    have_defaults, have_overrides = _content_types(raw)
    for part, ct in replace.items():
        s = re.sub(rf'(<Override PartName="{re.escape(part)}" ContentType=")[^"]*(")', rf"\g<1>{ct}\g<2>", s)
    add = "".join(f'<Default Extension="{e}" ContentType="{ct}"/>' for e, ct in defaults.items() if e not in have_defaults)
    add += "".join(f'<Override PartName="{p}" ContentType="{ct}"/>' for p, ct in overrides.items() if p not in have_overrides)
    return s.replace("</Types>", add + "</Types>").encode("utf-8")


def postprocess(data: bytes, values: dict[str, list[dict]], *, original: bytes | None = None,
                graft: dict[str, str] | None = None, vba: bool = False) -> tuple[bytes, str]:
    """openpyxl 출력 → (최종 바이트, 확장자 xlsx|xlsm). 원본이 깨져 있어도 캐시 값 채우기까지는 한다."""
    with zipfile.ZipFile(io.BytesIO(data)) as zin:
        order = zin.namelist()
        new = {n: zin.read(n) for n in order}
    paths = _sheet_paths(new)
    for title, cells in values.items():
        p = paths.get(title)
        if p and p in new:
            new[p] = _inject_values(new[p].decode("utf-8"), cells).encode("utf-8")

    ext = "xlsx"
    if original and (graft or vba):
        try:
            with zipfile.ZipFile(io.BytesIO(original)) as zo:
                orig = {n: zo.read(n) for n in zo.namelist()}
        except zipfile.BadZipFile:
            orig = {}
        if orig:
            orig_ct = _content_types(orig.get("[Content_Types].xml", b""))
            orig_paths = _sheet_paths(orig)
            ct_add: dict[str, str] = {}
            ct_defaults: dict[str, str] = {}
            ct_replace: dict[str, str] = {}
            for new_title, orig_title in (graft or {}).items():
                ns, os_ = paths.get(new_title), orig_paths.get(orig_title)
                if ns and os_:
                    _graft_sheet(new, orig, ns, os_, ct_add, ct_defaults, orig_ct)
            if vba and "xl/vbaProject.bin" in orig:
                new["xl/vbaProject.bin"] = orig["xl/vbaProject.bin"]
                _add_rel(new, "xl/workbook.xml", "rIdPepVba", _VBA_TYPE, "vbaProject.bin")
                ct_defaults["bin"] = _VBA_CT
                ct_replace["/xl/workbook.xml"] = _MACRO_MAIN
                ext = "xlsm"
            new["[Content_Types].xml"] = _write_ct(new["[Content_Types].xml"], ct_add, ct_defaults, ct_replace)

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zout:
        names = ["[Content_Types].xml"] + [n for n in order if n != "[Content_Types].xml"]
        names += [n for n in new if n not in names]
        for n in names:
            zout.writestr(n, new[n])
    return buf.getvalue(), ext
