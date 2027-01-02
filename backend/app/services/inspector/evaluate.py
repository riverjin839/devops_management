"""통과 조건 판정 — 순수 함수(DB·네트워크 없음).

실행기 출력(문자열 또는 JSON 값) → ``parse`` 로 값 뽑기 → ``op`` 로 기준값(``expected``)과 비교.
- 노드 대상 항목은 노드마다 관찰값 1개, 클러스터 대상 항목은 관찰값 1개 이상(JSON 경로 ``[*]`` 가 여러 값을 내면
  값마다 판정 — 하나라도 어긋나면 어긋난 값이 ``nodes`` 목록으로 나간다).
- ``same`` 은 관찰값끼리 비교(모든 노드가 같은 값) — 기준값을 쓰지 않는다.
"""
from __future__ import annotations

import json
import re
from typing import Any, Optional

PARSES: dict[str, str] = {
    "first_line": "첫 줄",
    "text": "전체 출력",
    "first_number": "첫 숫자",
    "line_count": "줄 수",
    "sum_numbers": "숫자 합",
    "bracket": "[대괄호] 값",
    "key_value": "키=값",
    "regex": "정규식 그룹",
    "json_path": "JSON 경로",
    "count": "JSON 개수",
    "exit_code": "종료 코드",
}
OPS: dict[str, str] = {
    "eq": "=", "ne": "≠", "lt": "<", "le": "≤", "gt": ">", "ge": "≥",
    "in": "중 하나", "contains": "포함", "not_contains": "미포함", "regex": "정규식",
    "empty": "비어 있음", "not_empty": "값 있음", "same": "노드 간 같음",
}
NUMERIC_OPS = {"lt", "le", "gt", "ge"}
NO_EXPECTED_OPS = {"empty", "not_empty", "same"}
ARG_PARSES = {"key_value", "regex", "json_path", "count"}

# K8S 는 0 인 개수를 응답에서 뺀다(omitempty) — 준비된 복제본이 0개면 readyReplicas 자체가 없다.
_ZERO_OMITTED = {"replicas", "readyReplicas", "availableReplicas", "updatedReplicas", "unavailableReplicas",
                 "updatedNumberScheduled", "numberAvailable", "numberUnavailable", "active", "ready", "succeeded", "failed"}

_NUM = re.compile(r"-?\d+(?:\.\d+)?")


class EvalError(Exception):
    pass


# ── JSON 경로(작은 부분집합) ─────────────────────────────────────────────────
# 지원: ``a.b``, ``a[0]``, ``a[*]``, ``a[?(@.k=='v')]``, ``a[?(@.k!='v')]``, 앞의 ``$``·``.`` 생략 가능.

_TOKEN = re.compile(r"\.?([A-Za-z0-9_\-/]+)|\[(\*|-?\d+|\?\(@\.([\w.\-/]+)\s*(==|!=)\s*'([^']*)'\))\]")


def _tokens(path: str) -> list[tuple[str, Any]]:
    p = path.strip()
    if p.startswith("$"):
        p = p[1:]
    out: list[tuple[str, Any]] = []
    pos = 0
    while pos < len(p):
        m = _TOKEN.match(p, pos)
        if not m or m.end() == pos:
            raise EvalError(f"JSON 경로 해석 불가: {path[:80]} (위치 {pos:,})")
        if m.group(1) is not None:
            out.append(("key", m.group(1)))
        elif m.group(2) == "*":
            out.append(("all", None))
        elif m.group(3) is not None:
            out.append(("filter", (m.group(3), m.group(4), m.group(5))))
        else:
            out.append(("index", int(m.group(2))))
        pos = m.end()
    return out


def _dig(obj: Any, dotted: str) -> Any:
    for part in dotted.split("."):
        if not isinstance(obj, dict):
            return None
        obj = obj.get(part)
    return obj


def json_path(data: Any, path: str, *, zero: bool = False) -> tuple[list[Any], bool]:
    """(값 목록, 여러 값 경로 여부). 없는 키는 건너뛴다. ``zero`` 면 K8S 가 뺀 0 개수를 0 으로 읽는다."""
    tokens = _tokens(path)
    return _walk(data, tokens, zero and _is_status_count(tokens))


def _is_status_count(tokens: list[tuple[str, Any]]) -> bool:
    return tokens[-2:-1] == [("key", "status")] and tokens[-1][0] == "key" and tokens[-1][1] in _ZERO_OMITTED


def _walk(data: Any, tokens: list[tuple[str, Any]], zero: bool = False) -> tuple[list[Any], bool]:
    cur = [data]
    multi = False
    for i, (kind, arg) in enumerate(tokens, 1):
        nxt: list[Any] = []
        for v in cur:
            if kind == "key":
                if isinstance(v, dict) and arg in v:
                    nxt.append(v[arg])
                elif zero and i == len(tokens) and isinstance(v, dict):
                    nxt.append(0)
            elif kind == "index":
                if isinstance(v, list) and -len(v) <= arg < len(v):
                    nxt.append(v[arg])
            elif kind == "all":
                multi = True
                if isinstance(v, list):
                    nxt.extend(v)
                elif isinstance(v, dict):
                    nxt.extend(v.values())
            else:
                multi = True
                field, cmp, want = arg
                if isinstance(v, list):
                    for e in v:
                        got = _dig(e, field)
                        got_s = "" if got is None else (str(got).lower() if isinstance(got, bool) else str(got))
                        if (got_s == want) == (cmp == "=="):
                            nxt.append(e)
        cur = nxt
    return cur, multi


def named_values(data: Any, path: str, name_path: str) -> Optional[list[tuple[str, str]]]:
    """목록 원소마다 이름과 값을 함께 뽑는다 — 값이 없는 원소는 빈 값. 두 경로가 같은 목록을 돌지 않으면 None."""
    value_t, name_t = _tokens(path), _tokens(name_path)
    split = 0
    for i, (v, n) in enumerate(zip(value_t, name_t), start=1):
        # 이름 경로가 ``[*]`` 면 값 경로의 필터로 고른 원소에서 이름을 읽는다
        if v != n and not (v[0] == "filter" and n[0] == "all"):
            break
        if v[0] in ("all", "filter"):
            split = i
    if not split:
        return None
    out: list[tuple[str, str]] = []
    missing = True
    for el in _walk(data, value_t[:split])[0]:
        name = next((_scalar(n) for n in _walk(el, name_t[split:])[0]), "")
        vals = _walk(el, value_t[split:], _is_status_count(value_t))[0]
        missing = missing and not vals
        out.extend((name, _scalar(v)) for v in vals or [None])
    if missing:
        raise EvalError(f"경로에 값 없음: {path}")
    return out


def _as_json(raw: Any) -> Any:
    if isinstance(raw, (dict, list)):
        return raw
    try:
        return json.loads(raw or "")
    except (TypeError, ValueError) as e:
        raise EvalError(f"JSON 이 아닌 출력: {str(e)[:80]}") from e


def _scalar(v: Any) -> str:
    if v is None:
        return ""
    if isinstance(v, bool):
        return str(v).lower()
    if isinstance(v, (dict, list)):
        return json.dumps(v, ensure_ascii=False, sort_keys=True)
    return str(v).strip()


# ── 출력 해석 ─────────────────────────────────────────────────────────────────

def parse(raw: Any, kind: str, arg: Optional[str] = None, rc: Optional[int] = None) -> list[str]:
    """출력 → 관찰값 목록(보통 1개). 값을 못 뽑으면 EvalError."""
    if kind == "exit_code":
        if rc is None:
            raise EvalError("종료 코드 없음(출력이 잘림)")
        return [str(rc)]
    if kind in ("json_path", "count"):
        if not arg:
            raise EvalError("JSON 경로가 비어 있음")
        vals, multi = json_path(_as_json(raw), arg, zero=kind == "json_path")
        if kind == "count":
            if len(vals) == 1 and isinstance(vals[0], list) and not multi:
                return [str(len(vals[0]))]
            return [str(len(vals))]
        if not vals:
            raise EvalError(f"경로에 값 없음: {arg}")
        if not multi and len(vals) == 1 and isinstance(vals[0], list):
            return [_scalar(v) for v in vals[0]] or [""]
        return [_scalar(v) for v in vals]
    text = raw if isinstance(raw, str) else _scalar(raw)
    text = (text or "").strip()
    if kind == "text":
        return [text]
    if kind == "first_line":
        return [text.splitlines()[0].strip() if text else ""]
    if kind == "line_count":
        return [str(len([ln for ln in text.splitlines() if ln.strip()]))]
    if kind == "first_number":
        m = _NUM.search(text)
        if not m:
            raise EvalError(f"숫자 없음: {text[:60]!r}")
        return [m.group(0)]
    if kind == "sum_numbers":
        nums = [float(n) for n in _NUM.findall(text)]
        total = sum(nums)
        return [str(int(total)) if total == int(total) else str(total)]
    if kind == "bracket":
        m = re.search(r"\[([^\]]*)\]", text)
        if not m:
            raise EvalError(f"[ ] 값 없음: {text[:60]!r}")
        return [m.group(1).strip()]
    if kind == "key_value":
        if not arg:
            raise EvalError("키가 비어 있음")
        for line in text.splitlines():
            m = re.match(r"\s*" + re.escape(arg) + r"\s*[=:]\s*(.*)$", line)
            if m:
                return [m.group(1).strip().strip('"')]
        raise EvalError(f"키 없음: {arg}")
    if kind == "regex":
        if not arg:
            raise EvalError("정규식이 비어 있음")
        try:
            m = re.search(arg, text, re.M)
        except re.error as e:
            raise EvalError(f"정규식 오류: {e}") from e
        if not m:
            raise EvalError(f"정규식 불일치: {arg[:60]}")
        return [(m.group(1) if m.groups() else m.group(0)).strip()]
    raise EvalError(f"알 수 없는 해석 방식: {kind}")


# ── 비교 ──────────────────────────────────────────────────────────────────────

def _num(s: str, what: str) -> float:
    m = _NUM.search(s or "")
    if not m:
        raise EvalError(f"{what} 이(가) 숫자가 아님: {s[:40]!r}")
    return float(m.group(0))


def compare(value: str, op: str, expected: Optional[str]) -> bool:
    exp = (expected or "").strip()
    if op == "eq":
        return value == exp
    if op == "ne":
        return value != exp
    if op in NUMERIC_OPS:
        a, b = _num(value, "값"), _num(exp, "기준값")
        return {"lt": a < b, "le": a <= b, "gt": a > b, "ge": a >= b}[op]
    if op == "in":
        return value in [p.strip() for p in exp.split(",")]
    if op == "contains":
        return exp in value
    if op == "not_contains":
        return exp not in value
    if op == "regex":
        try:
            return re.search(exp, value) is not None
        except re.error as e:
            raise EvalError(f"정규식 오류: {e}") from e
    if op == "empty":
        return value == ""
    if op == "not_empty":
        return value != ""
    raise EvalError(f"알 수 없는 연산자: {op}")


def condition_text(parse_kind: str, parse_arg: Optional[str], op: str, expected: Optional[str]) -> str:
    """사람이 읽는 통과 조건 — 「첫 숫자 ≤ 0」."""
    p = PARSES.get(parse_kind, parse_kind)
    if parse_arg and parse_kind in ARG_PARSES:
        p = f"{p}({parse_arg})"
    if op in NO_EXPECTED_OPS:
        return f"{p} {OPS.get(op, op)}"
    return f"{p} {OPS.get(op, op)} {expected or ''}".strip()


def _named(ob: dict[str, Any], kind: str, arg: Optional[str]) -> list[tuple[str, str]]:
    if kind == "json_path" and arg and ob.get("name_path"):
        pairs = named_values(_as_json(ob.get("raw")), arg, ob["name_path"])
        if pairs is not None:
            return [(n or ob["name"], v) for n, v in pairs]
    return [(ob["name"] if i == 0 else f"{ob['name']}[{i}]", v)
            for i, v in enumerate(parse(ob.get("raw"), kind, arg, ob.get("rc")))]


def readings(observations: list[dict[str, Any]], kind: str, arg: Optional[str], limit: int = 50) -> list[dict[str, str]]:
    """관찰에서 읽은 값 [{name, value}] — 실행 로그의 실시간 표시용(저장하지 않는다). 못 읽은 관찰은 판정 결과의 ``nodes`` 에 남는다."""
    out: list[dict[str, str]] = []
    for ob in observations:
        if ob.get("error"):
            continue
        try:
            out.extend({"name": n, "value": v[:200]} for n, v in _named(ob, kind, arg))
        except EvalError:
            continue
        if len(out) >= limit:
            break
    return out[:limit]


def judge(observations: list[dict[str, Any]], *, parse_kind: str, parse_arg: Optional[str], op: str,
          expected: Optional[str], severity: str) -> dict[str, Any]:
    """관찰 목록 [{name, raw, rc, name_path?, error?}] — ``name_path`` 는 K8S 목록에서 값마다 붙일 이름 경로 → {status, value, nodes}.

    수집 오류가 있는 관찰은 ``error`` 로 모은다. 어긋남이 있으면 심각도(fail|warn), 전부 통과면 pass,
    통과 없이 오류만 있으면 error.
    """
    bad_status = "warn" if severity == "warn" else "fail"
    values: list[tuple[str, str]] = []
    errors: list[dict[str, str]] = []
    for ob in observations:
        if ob.get("error"):
            errors.append({"name": ob["name"], "value": str(ob["error"])[:200], "status": "error"})
            continue
        try:
            values.extend(_named(ob, parse_kind, parse_arg))
        except EvalError as e:
            errors.append({"name": ob["name"], "value": str(e)[:200], "status": "error"})
    if not values and not errors:
        return {"status": "na", "value": "대상 없음", "nodes": []}

    bad: list[dict[str, str]] = []
    if op != "same":
        judged: list[tuple[str, str]] = []
        for n, v in values:
            try:
                if not compare(v, op, expected):
                    bad.append({"name": n, "value": v[:200] or "(빈 값)", "status": bad_status})
                judged.append((n, v))
            except EvalError as e:
                errors.append({"name": n, "value": str(e)[:200], "status": "error"})
        values = judged
    if not values:
        return {"status": "error", "value": errors[0]["value"], "nodes": errors[:200]}

    if op == "same":
        counts: dict[str, int] = {}
        for _n, v in values:
            counts[v] = counts.get(v, 0) + 1
        major = max(counts.items(), key=lambda kv: kv[1])[0]
        bad = [{"name": n, "value": v or "(빈 값)", "status": bad_status} for n, v in values if v != major]
        summary = f"{len(counts):,}종 — 다수 {major[:80]}" if bad else f"모두 {major[:120]}"
    else:
        uniq = sorted({v for _n, v in values})
        shown = ", ".join(u[:60] or "(빈 값)" for u in uniq[:3]) + (" …" if len(uniq) > 3 else "")
        summary = (f"{len(bad):,}/{len(values):,} 기준 밖 — {shown}" if bad
                   else (shown if len(values) == 1 else f"{len(values):,}개 모두 기준 충족 — {shown}"))
    if errors:
        summary += f" · 수집 실패 {len(errors):,}"
    # 일부 노드만 수집 실패하면 나머지가 통과해도 경고 — 「통과」로 덮으면 못 본 노드가 숨는다.
    status = bad_status if bad else ("warn" if errors else "pass")
    return {"status": status, "value": summary[:1000], "nodes": (bad + errors)[:200]}
