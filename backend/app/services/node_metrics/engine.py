"""원문 → 값. 화면의 「과정」과 보고 처리가 같은 함수를 쓴다 — 보이는 과정이 곧 실제 계산이다."""
from __future__ import annotations

import math
import re
from typing import Any, Mapping, Optional

from app.services.node_metrics import commands as C
from app.services.node_metrics import formula as F

LEVELS = ("critical", "warning", "ok")


class ExtractError(ValueError):
    pass


def extract(raw: str, field: Mapping[str, Any]) -> float:
    """``line`` 으로 시작하는 첫 줄(비면 첫 줄)의 ``word`` 번째 값."""
    prefix, word = field.get("line") or "", int(field["word"])
    line = next((ln for ln in raw.splitlines() if ln.startswith(prefix)), None)
    if line is None:
        raise ExtractError(f"「{prefix.strip()}」 로 시작하는 줄이 없습니다")
    sep = field.get("sep") or ""
    words = [w for w in re.split(rf"[\s{re.escape(sep)}]+", line) if w] if sep else line.split()
    if word > len(words):
        raise ExtractError(f"「{prefix.strip() or '첫 줄'}」 에 {word}번째 값이 없습니다 (값 {len(words)}개)")
    try:
        value = float(words[word - 1])
    except ValueError:
        value = math.nan
    if not math.isfinite(value):
        raise ExtractError(f"{word}번째 값이 숫자가 아닙니다: {words[word - 1][:40]}")
    return value


def items_of(raw: Optional[Mapping[str, Any]], key: str, rev: str) -> dict[str, dict[str, Any]]:
    """이 읽기의 대상별 원문. 명령이 바뀐 뒤 아직 옛 명령으로 읽은 원문이면 비운다."""
    entry = (raw or {}).get(key) or {}
    return {i.get("target") or "": i for i in entry.get("items") or []} if entry.get("rev") == rev else {}


def level(value: float, metric: Mapping[str, Any]) -> str:
    over = (lambda limit: value <= limit) if metric.get("direction") == "lte" else (lambda limit: value >= limit)
    if metric.get("crit") is not None and over(metric["crit"]):
        return "critical"
    if metric.get("warn") is not None and over(metric["warn"]):
        return "warning"
    return "ok"


def compute(metric: Mapping[str, Any], read: C.Read, raw: Mapping[str, Any], prev_raw: Optional[Mapping[str, Any]],
            seconds: Optional[float]) -> list[dict[str, Any]]:
    """대상마다 ``{instance, target, raw, fields, value | error}``. 원문이 없으면 빈 목록."""
    node = F.parse(metric["formula"])
    cur_items = items_of(raw, metric["source_key"], read.rev)
    prev_items = items_of(prev_raw, metric["source_key"], read.rev)
    out: list[dict[str, Any]] = []
    for target, item in cur_items.items():
        row: dict[str, Any] = {"instance": C.instance_name(read, target), "target": target,
                               "raw": item.get("raw"), "fields": [], "value": None, "error": item.get("error")}
        out.append(row)
        if row["raw"] is None:
            continue
        prev_text = (prev_items.get(target) or {}).get("raw")
        cur: dict[str, float] = {}
        prev: dict[str, float] = {}
        try:
            for f in metric["fields"]:
                shown = {"name": f["name"], "value": None, "previous": None}
                row["fields"].append(shown)
                shown["value"] = cur[f["name"]] = extract(row["raw"], f)
                if prev_text is not None:
                    try:
                        shown["previous"] = prev[f["name"]] = extract(prev_text, f)
                    except ExtractError:
                        prev_text = None
            row["value"] = F.evaluate(node, cur, prev if prev_text is not None else None, seconds)
        except (ExtractError, F.FormulaError) as exc:
            row["error"] = str(exc)
    return out
