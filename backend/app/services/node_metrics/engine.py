"""원문 → 값. 화면의 「과정」과 보고 처리가 같은 함수를 쓴다 — 보이는 과정이 곧 실제 계산이다."""
from __future__ import annotations

import math
import re
from typing import Any, Mapping, Optional

from app.services.node_metrics import commands as C
from app.services.node_metrics import formula as F

LEVELS = ("critical", "warning", "ok")
LINES_MAX = 64
_SEVERITY = {"ok": 0, "warning": 1, "critical": 2}


class ExtractError(ValueError):
    pass


def extract(raw: str, field: Mapping[str, Any]) -> float:
    """``line`` 으로 시작하는 첫 줄(비면 첫 줄)의 ``word`` 번째 값. 0번째는 그렇게 시작하는 줄의 수."""
    prefix, word = field.get("line") or "", int(field["word"])
    if word == 0:
        return float(sum(ln.startswith(prefix) for ln in raw.splitlines()))
    line = next((ln for ln in raw.splitlines() if ln.startswith(prefix)), None)
    if line is None:
        raise ExtractError(f"「{prefix.strip()}」 로 시작하는 줄이 없습니다")
    sep = field.get("sep") or ""
    words = [w for w in re.split(rf"[\s{re.escape(sep)}]+", line) if w] if sep else line.split()
    if word > len(words):
        raise ExtractError(f"「{prefix.strip() or '첫 줄'}」 에 {word}번째 값이 없습니다 (값 {len(words):,}개)")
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


def _split(items: Mapping[str, Mapping[str, Any]], read: C.Read, per_line: Optional[int]) -> dict[tuple[str, str], Mapping[str, Any]]:
    """값 하나가 나오는 단위 ``(대상, 이름) → 원문``. ``per_line`` 이 있으면 줄마다 하나이고, 그 줄의 그 번째 단어가 이름이다."""
    out: dict[tuple[str, str], Mapping[str, Any]] = {}
    for target, item in items.items():
        base = C.instance_name(read, target)
        if not per_line or item.get("raw") is None:
            out[target, base] = item
            continue
        for line in item["raw"].splitlines():
            words = line.split()
            if len(words) < per_line:
                continue
            if len(out) >= LINES_MAX:
                out[target, ""] = {"error": f"{LINES_MAX}줄까지만 계산합니다 — grep 으로 줄을 줄이세요"}
                return out
            out[target, f"{base} {words[per_line - 1].strip(':')}".strip()] = {"raw": line}
    return out


def level(value: float, metric: Mapping[str, Any]) -> str:
    over = (lambda limit: value <= limit) if metric.get("direction") == "lte" else (lambda limit: value >= limit)
    if metric.get("crit") is not None and over(metric["crit"]):
        return "critical"
    if metric.get("warn") is not None and over(metric["warn"]):
        return "warning"
    return "ok"


def confirm(before: Optional[str], levels: list[Optional[str]], repeat: int) -> Optional[str]:
    """최근 판정들로 정한 등급(정상이면 None). ``repeat`` 번 모두 넘어야 올리고, 모두 내려가야 내린다 — 기준 근처에서 오르내려도 흔들리지 않는다.

    ``levels`` 는 이 대상의 최근 판정(값이 없던 보고는 None).
    """
    known = [_SEVERITY[lv] for lv in levels if lv is not None]
    if not known:
        return None
    low = min(known) if len(known) >= repeat else 0
    rank = min(max(_SEVERITY.get(before, 0), low), max(known))
    return next((lv for lv, r in _SEVERITY.items() if r == rank and r), None)


def compute(metric: Mapping[str, Any], read: C.Read, raw: Mapping[str, Any], prev_raw: Optional[Mapping[str, Any]],
            seconds: Optional[float], splits: Optional[dict] = None) -> list[dict[str, Any]]:
    """대상(또는 줄)마다 ``{instance, target, raw, fields, value | error}``. 원문이 없으면 빈 목록.

    같은 두 원문으로 여러 메트릭을 계산할 때 ``splits`` 에 빈 dict 하나를 함께 넘기면 원문을 한 번만 나눈다.
    """
    node = F.parse(metric["formula"])
    splits = {} if splits is None else splits
    key = metric["source_key"], metric["per_line"]
    if key not in splits:
        splits[key] = [_split(items_of(r, metric["source_key"], read.rev), read, metric["per_line"]) for r in (raw, prev_raw)]
    cur_items, prev_items = splits[key]
    out: list[dict[str, Any]] = []
    for (target, instance), item in cur_items.items():
        row: dict[str, Any] = {"instance": instance, "target": target,
                               "raw": item.get("raw"), "fields": [], "value": None, "error": item.get("error")}
        out.append(row)
        if row["raw"] is None:
            continue
        prev_text = (prev_items.get((target, instance)) or {}).get("raw")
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
            row["error"] = None
        except (ExtractError, F.FormulaError) as exc:
            row["error"] = item.get("error") or str(exc)
    return out
