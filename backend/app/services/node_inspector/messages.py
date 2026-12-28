"""판정 → 결과 문장. 통과 행도 무엇을 확인했는지 남긴다(CM Validations 처럼).

정의 행의 ``msg_pass`` / ``msg_fail`` 템플릿을 채운다. 쓸 수 있는 자리표시자:
``{count}`` 해당 노드 수 · ``{nodes}`` 해당 노드(최대 5개) · ``{total}`` 판정한 노드 수 · ``{majority}`` 다수 값 ·
``{values}`` 값 목록 · ``{expected}`` 기준값 · ``{value}`` 모든 노드가 같을 때 그 값.
템플릿이 깨져 있어도(모르는 자리표시자) 예외 없이 그대로 둔다.
"""
from __future__ import annotations

from typing import Any

OP_LABELS = {
    "eq": "=", "ne": "≠", "gte": "≥", "lte": "≤", "in": "다음 중 하나", "regex": "정규식 일치",
    "empty": "비어 있음", "nonempty": "값 있음", "majority": "그룹 다수결", "glob_deny": "금지 목록에 없음",
}
NODES_MAX = 5


class _Safe(dict):
    def __missing__(self, key: str) -> str:
        return "{" + key + "}"


def nodes_text(nodes: list[str]) -> str:
    if len(nodes) <= NODES_MAX:
        return ", ".join(nodes)
    return ", ".join(nodes[:NODES_MAX]) + f" 외 {len(nodes) - NODES_MAX:,}대"


def fill(template: str, values: dict[str, Any]) -> str:
    try:
        return str(template or "").format_map(_Safe({k: ("" if v is None else v) for k, v in values.items()}))
    except Exception:  # noqa: BLE001 — 잘못된 중괄호 등
        return str(template or "")


def rule_text(check: dict[str, Any], ctx: dict[str, Any], override: str = "") -> str:
    """화면 「기준」 줄 — 무엇과 비교했는지."""
    if override:
        return override
    op = check.get("op") or "eq"
    if op == "majority":
        how = "역할별" if ctx.get("compare_by", "role") == "role" else "클러스터 전체"
        txt = f"그룹 다수결 ({how}, {ctx.get('min_group_size', 3)}대 이상 묶음)"
        skew = (check.get("params") or {}).get("skew_minor")
        if skew is not None:
            txt += f" + 컨트롤 플레인 대비 skew ≤ {skew} minor"
        return txt
    if op == "glob_deny":
        return f"금지 목록: {check.get('expected') or '(비어 있음)'}"
    if op in ("empty", "nonempty"):
        return OP_LABELS[op]
    txt = f"{OP_LABELS.get(op, op)} {check.get('expected') or ''}".strip()
    params = check.get("params") or {}
    if params.get("fail_op"):
        fail = f"{OP_LABELS.get(params['fail_op'], params['fail_op'])} {params.get('fail_expected') or ''}".strip()
        txt = f"{txt} (아니면 경고) · {fail} 이면 실패"
    return txt
