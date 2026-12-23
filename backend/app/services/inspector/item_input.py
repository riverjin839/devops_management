"""점검 항목 입력과 저장 전 검사 — 편집기·JSON 가져오기·GitLab 가져오기가 같은 검사를 쓴다."""
from __future__ import annotations

import re
from typing import Any, Optional
from uuid import UUID

from pydantic import BaseModel, Field

from app.services.inspector import catalog as CAT
from app.services.inspector import evaluate as EV
from app.services.inspector import executors as EX

KEY_RE = r"^[a-z0-9][a-z0-9._-]*$"
SPEC_KEYS = {"bash": ("command",), "ansible": ("tasks",), "python": ("builtin", "params", "cluster_params", "source"),
             "k8s_api": ("path", "name_path")}
MAX_CODE = 20000


class ItemBody(BaseModel):
    key: Optional[str] = Field(default=None, max_length=64, pattern=KEY_RE)
    title: str = Field(min_length=1, max_length=200)
    area: str = Field(max_length=16)
    executor: str = Field(max_length=16)
    spec: dict[str, Any] = Field(default_factory=dict)
    target: str = Field(default="node", max_length=8)
    node_glob: Optional[str] = Field(default=None, max_length=500)
    parse: str = Field(default="first_line", max_length=24)
    parse_arg: Optional[str] = Field(default=None, max_length=300)
    op: str = Field(default="eq", max_length=16)
    expected: Optional[str] = Field(default=None, max_length=500)
    severity: str = Field(default="fail", max_length=8)
    groups: list[str] = Field(default_factory=list, max_length=20)
    hint: str = Field(default="", max_length=500)
    remediation: Optional[str] = Field(default=None, max_length=4000)
    cluster_ids: list[UUID] = Field(default_factory=list, max_length=500)
    enabled: bool = True


def clean_spec(executor: str, spec: dict[str, Any]) -> dict[str, Any]:
    out = {k: spec[k] for k in SPEC_KEYS[executor] if spec.get(k) not in (None, "")}
    for k in ("command", "tasks", "source"):
        if k in out:
            out[k] = str(out[k])[:MAX_CODE]
    return out


def fields_of(body: ItemBody) -> dict[str, Any]:
    """저장할 열 값."""
    data = body.model_dump(exclude={"key"})
    data["spec"] = clean_spec(body.executor, body.spec)
    data["groups"] = list(dict.fromkeys(body.groups))
    data["cluster_ids"] = [str(c) for c in body.cluster_ids]
    data["node_glob"] = (body.node_glob or "").strip() or None
    return data


def validate_item(body: ItemBody, known_groups: set[str]) -> list[str]:
    errs: list[str] = []
    if body.area not in CAT.AREAS:
        errs.append(f"영역은 {', '.join(CAT.AREAS)} 중 하나")
    if body.executor not in CAT.EXECUTOR_LABEL:
        errs.append(f"실행기는 {', '.join(CAT.EXECUTOR_LABEL)} 중 하나")
        return errs
    if body.target not in CAT.TARGETS:
        errs.append("대상은 node 또는 cluster")
    if body.executor == "k8s_api" and body.target != "cluster":
        errs.append("K8S API 항목은 클러스터 대상")
    if body.executor in ("bash", "ansible") and body.target != "node":
        errs.append(f"{CAT.EXECUTOR_LABEL[body.executor]} 항목은 노드 대상")
    if body.severity not in CAT.SEVERITIES:
        errs.append("심각도는 fail 또는 warn")
    errs += EX.validate_spec(body.executor, clean_spec(body.executor, body.spec))
    if not CAT.is_builtin_spec(body.executor, body.spec):
        if body.parse not in EV.PARSES:
            errs.append(f"알 수 없는 해석 방식 {body.parse}")
        elif body.parse in EV.ARG_PARSES and not (body.parse_arg or "").strip():
            errs.append(f"{EV.PARSES[body.parse]} 인자가 비어 있음")
        if body.op not in EV.OPS:
            errs.append(f"알 수 없는 연산자 {body.op}")
        elif body.op not in EV.NO_EXPECTED_OPS and (body.expected is None or body.expected == ""):
            errs.append("기준값이 비어 있음")
        if body.parse == "regex" and body.parse_arg:
            try:
                re.compile(body.parse_arg)
            except re.error as e:
                errs.append(f"정규식 오류: {e}")
    unknown = [g for g in body.groups if g not in known_groups]
    if unknown:
        errs.append(f"알 수 없는 그룹: {', '.join(unknown[:5])}")
    return errs


def changes_code(executor: str, spec: dict[str, Any], prev: Any) -> bool:
    """직접 쓴 Python 코드를 넣거나 고치거나 없애는 변경 — 관리자만 할 수 있다."""
    src = spec.get("source") if executor == "python" else None
    before = (prev.spec or {}).get("source") if prev is not None and prev.executor == "python" else None
    return bool(src or before) and src != before
