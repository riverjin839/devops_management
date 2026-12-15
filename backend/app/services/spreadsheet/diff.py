"""버전 비교 — 두 시점의 탭 목록을 셀 단위로 맞대어 바뀐 셀·시트를 돌려준다.

시트는 이름으로 짝짓는다(이름을 바꾸면 지운 시트 + 새 시트로 보인다). 셀은 (행, 열)의 값·수식을 비교하고
서식만 바뀐 셀은 ``style`` 로 따로 센다. 큰 문서에서 응답이 커지지 않게 ``limit`` 개까지만 싣는다.
"""
from __future__ import annotations

from typing import Any

from app.services.spreadsheet.model import addr


def _show(cell: dict | None) -> Any:
    if not cell:
        return None
    if cell.get("f"):
        return "=" + cell["f"]
    return cell.get("v")


def _style(tab: dict, cell: dict | None) -> Any:
    s = (cell or {}).get("s")
    styles = tab.get("styles") or []
    return styles[s] if isinstance(s, int) and 0 <= s < len(styles) else None


def diff_tabs(before: list[dict], after: list[dict], limit: int = 5000) -> dict:
    b_by = {t.get("name"): t for t in before}
    a_by = {t.get("name"): t for t in after}
    sheets = []
    changes: list[dict] = []
    counts = {"added": 0, "removed": 0, "changed": 0, "style": 0}
    for name in [t.get("name") for t in before if t.get("name") not in a_by]:
        sheets.append({"sheet": name, "kind": "removed"})
    for name in [t.get("name") for t in after if t.get("name") not in b_by]:
        sheets.append({"sheet": name, "kind": "added"})
    for t_after in after:
        name = t_after.get("name")
        t_before = b_by.get(name, {"cells": [], "styles": []})
        bc = {(c["r"], c["c"]): c for c in t_before.get("cells") or []}
        ac = {(c["r"], c["c"]): c for c in t_after.get("cells") or []}
        for key in sorted(set(bc) | set(ac)):
            x, y = bc.get(key), ac.get(key)
            vx, vy = _show(x), _show(y)
            if vx != vy:
                kind = "added" if vx in (None, "") else "removed" if vy in (None, "") else "changed"
            elif _style(t_before, x) != _style(t_after, y):
                kind = "style"
            else:
                continue
            counts[kind] += 1
            if len(changes) < limit:
                changes.append({"sheet": name, "addr": addr(*key), "r": key[0], "c": key[1], "kind": kind,
                                "before": vx, "after": vy})
    total = sum(counts.values())
    return {"sheets": sheets, "changes": changes, "counts": counts, "total": total, "truncated": total > len(changes)}
