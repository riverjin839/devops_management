"""점검 항목 입력값과 저장 전 검사."""
from __future__ import annotations

import re
from typing import Any, Optional
from uuid import UUID

from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.services.inspector import catalog as CAT
from app.services.inspector import evaluate as EV
from app.services.inspector import executors as EX

KEY_PATTERN = r"^[a-z0-9][a-z0-9._-]*$"


class ItemBody(BaseModel):
    key: Optional[str] = Field(default=None, max_length=64, pattern=KEY_PATTERN)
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
    sort_order: Optional[int] = Field(default=None, ge=0, le=1_000_000)


def clean_spec(executor: str, spec: dict[str, Any]) -> dict[str, Any]:
    keep = {"bash": ("command",), "ansible": ("tasks",), "python": ("builtin", "params", "cluster_params", "source"),
            "k8s_api": ("path", "name_path")}[executor]
    out = {k: spec[k] for k in keep if spec.get(k) not in (None, "")}
    for k in ("command", "tasks", "source"):
        if k in out:
            out[k] = str(out[k])[:20000]
    return out


def validate_item(db: Session, body: ItemBody, groups: Optional[set[str]] = None) -> list[str]:
    """저장할 수 없는 까닭 목록. 화면 저장·파일 가져오기·GitLab 가져오기가 같은 검사를 쓴다."""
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
    builtin = body.executor == "python" and body.spec.get("builtin")
    if not builtin:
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
    known = groups if groups is not None else {g.key for g in CAT.load_groups(db)}
    unknown = [g for g in body.groups if g not in known]
    if unknown:
        errs.append(f"알 수 없는 그룹: {', '.join(unknown[:5])}")
    return errs


def own_spec(executor: str, spec: dict[str, Any]) -> dict[str, Any]:
    """클러스터 하나의 명령 — 다른 클러스터 기준(``cluster_params``)은 뺀다."""
    if executor not in CAT.EXECUTOR_LABEL:
        return {}
    return {k: v for k, v in clean_spec(executor, spec).items() if k != "cluster_params"}


def item_value(body: ItemBody, sort_order: int) -> dict[str, Any]:
    """클러스터별 값으로 저장할 항목 — ``CAT.ITEM_FIELDS`` 전체."""
    data = body.model_dump(include=set(CAT.ITEM_FIELDS))
    return {**data, "spec": own_spec(body.executor, body.spec),
            "node_glob": (body.node_glob or "").strip() or None, "sort_order": sort_order if body.sort_order is None else body.sort_order}
