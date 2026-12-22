"""메트릭 계산식 — 사칙연산과 몇 가지 함수만 되는 작은 언어. 파이썬 코드를 실행하지 않는다.

``rate(식)`` 은 직전 보고와의 초당 증가량, ``delta(식)`` 은 증가량이다.
"""
from __future__ import annotations

import ast
import math
from functools import lru_cache
from typing import Mapping, Optional

FUNCTIONS = {
    "rate": "초당 증가량 (직전 보고와 비교)",
    "delta": "직전 보고 뒤 증가량",
    "abs": "절댓값",
    "min": "작은 값",
    "max": "큰 값",
    "round": "반올림",
}
_DIFF = {"rate", "delta"}
_BIN = {ast.Add: lambda a, b: a + b, ast.Sub: lambda a, b: a - b, ast.Mult: lambda a, b: a * b, ast.Div: lambda a, b: a / b}
FORMULA_MAX = 500


class FormulaError(ValueError):
    """식을 계산할 수 없다 — 메시지를 그대로 화면에 보인다."""


@lru_cache(maxsize=512)
def parse(text: str) -> ast.expr:
    src = (text or "").strip()
    if not src:
        raise FormulaError("계산식을 입력하세요")
    if len(src) > FORMULA_MAX:
        raise FormulaError(f"계산식은 {FORMULA_MAX}자까지입니다")
    try:
        node = ast.parse(src, mode="eval").body
        _check(node, in_diff=False)
    except (SyntaxError, RecursionError, MemoryError) as exc:
        raise FormulaError("계산식 문법이 맞지 않습니다") from exc
    return node


def _check(node: ast.expr, in_diff: bool) -> None:
    if isinstance(node, ast.Constant) and type(node.value) in (int, float):
        return
    if isinstance(node, ast.Name):
        if node.id in FUNCTIONS:
            raise FormulaError(f"{node.id} 는 함수입니다 — {node.id}(…) 로 쓰세요")
        return
    if isinstance(node, ast.BinOp) and type(node.op) in _BIN:
        _check(node.left, in_diff)
        _check(node.right, in_diff)
        return
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
        _check(node.operand, in_diff)
        return
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and not node.keywords:
        fn = node.func.id
        if fn not in FUNCTIONS:
            raise FormulaError(f"모르는 함수입니다: {fn} — {', '.join(FUNCTIONS)} 만 됩니다")
        if fn in _DIFF and in_diff:
            raise FormulaError("rate·delta 안에 rate·delta 를 또 쓸 수 없습니다")
        if fn in ("min", "max"):
            if len(node.args) < 2:
                raise FormulaError(f"{fn} 에는 값이 2개 이상 필요합니다")
        elif len(node.args) != 1:
            raise FormulaError(f"{fn} 에는 값이 1개 필요합니다")
        for a in node.args:
            _check(a, in_diff or fn in _DIFF)
        return
    raise FormulaError("계산식에는 값 이름·숫자·+ - * /·괄호·함수만 쓸 수 있습니다")


def names(node: ast.expr) -> set[str]:
    return {n.id for n in ast.walk(node) if isinstance(n, ast.Name)} - set(FUNCTIONS)


def needs_previous(node: ast.expr) -> bool:
    return any(isinstance(n, ast.Name) and n.id in _DIFF for n in ast.walk(node))


def evaluate(node: ast.expr, cur: Mapping[str, float], prev: Optional[Mapping[str, float]], seconds: Optional[float]) -> float:
    try:
        value = _eval(node, cur, prev, seconds)
    except ZeroDivisionError as exc:
        raise FormulaError("0 으로 나눌 수 없습니다") from exc
    except OverflowError as exc:
        raise FormulaError("계산 결과가 너무 큽니다") from exc
    if not math.isfinite(value):
        raise FormulaError("계산 결과가 숫자가 아닙니다")
    return value


def _eval(node: ast.expr, cur, prev, seconds) -> float:
    if isinstance(node, ast.Constant):
        return float(node.value)
    if isinstance(node, ast.Name):
        if node.id not in cur:
            raise FormulaError(f"꺼내지 않은 값입니다: {node.id}")
        return cur[node.id]
    if isinstance(node, ast.BinOp):
        return _BIN[type(node.op)](_eval(node.left, cur, prev, seconds), _eval(node.right, cur, prev, seconds))
    if isinstance(node, ast.UnaryOp):
        return -_eval(node.operand, cur, prev, seconds)
    fn = node.func.id
    if fn in _DIFF:
        if prev is None or not seconds:
            raise FormulaError("비교할 직전 보고가 없습니다 — 다음 보고부터 나옵니다")
        diff = _eval(node.args[0], cur, prev, seconds) - _eval(node.args[0], prev, None, None)
        if diff < 0:
            raise FormulaError("누적값이 줄었습니다 — 다음 보고부터 나옵니다")
        return diff / seconds if fn == "rate" else diff
    args = [_eval(a, cur, prev, seconds) for a in node.args]
    return {"abs": lambda: abs(args[0]), "round": lambda: float(round(args[0])), "min": lambda: min(args), "max": lambda: max(args)}[fn]()
