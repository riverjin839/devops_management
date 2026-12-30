"""합격 기준 — 기본 템플릿 채우기, 검증, 판정."""
from __future__ import annotations

import re
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models.app_setting import AppSetting
from app.models.load_test import BenchCriterion
from app.services.cluster_build import versions as V
from app.services.load_test import LoadTestError
from app.services.load_test import catalog as CAT

SEEDED_KEY = "load_test.criteria_seeded"
OPS = {"<=": lambda a, b: a <= b, ">=": lambda a, b: a >= b, "==": lambda a, b: a == b}


def seed(db: Session, *, restore: bool = False) -> int:
    """처음 보는 템플릿만 넣는다 — 지운 항목은 다시 생기지 않는다. ``restore`` 면 없는 기본 항목을 모두 되살린다."""
    row = db.query(AppSetting).filter(AppSetting.key == SEEDED_KEY).with_for_update().first()
    seen = set(row.value.get("keys", [])) if row else set()
    have = {k for (k,) in db.query(BenchCriterion.template_key) if k}
    new = [t for t in CAT.TEMPLATES if t["template_key"] not in have and (restore or t["template_key"] not in seen)]
    if not new and row:
        return 0
    db.add_all([BenchCriterion(**t) for t in new])
    keys = {"keys": sorted(seen | {t["template_key"] for t in CAT.TEMPLATES})}
    if row:
        row.value = keys
    else:
        db.add(AppSetting(key=SEEDED_KEY, value=keys))
    db.commit()
    return len(new)


def out(c: BenchCriterion) -> dict[str, Any]:
    return {"id": str(c.id), "kind": c.kind, "metric": c.metric, "label": c.label, "op": c.op, "value": c.value, "unit": c.unit,
            "step": c.step, "extract": c.extract, "k8s_min": c.k8s_min, "k8s_max": c.k8s_max, "enabled": c.enabled, "builtin": bool(c.template_key), "source": c.source, "source_url": c.source_url, "note": c.note}


def applies(c: BenchCriterion, k8s: str) -> bool:
    minor = (V.parse(k8s) or (0, 0, 0))[:2]
    low, high = V.parse(c.k8s_min), V.parse(c.k8s_max)
    return (low is None or low[:2] <= minor) and (high is None or minor <= high[:2])


def for_version(rows: list[BenchCriterion], k8s: str) -> list[BenchCriterion]:
    """이 버전에 쓸 기준 — 버전을 정한 기준이 맞으면, 같은 지표·비교의 「모든 버전」 기준을 대신한다."""
    rows = [c for c in rows if applies(c, k8s)]
    special = {(c.metric, c.op, c.step) for c in rows if c.k8s_min or c.k8s_max}
    return [c for c in rows if c.k8s_min or c.k8s_max or (c.metric, c.op, c.step) not in special]


def check(data: dict[str, Any]) -> dict[str, Any]:
    kind = data["kind"]
    if kind not in CAT.KINDS:
        raise LoadTestError(422, "모르는 테스트 종류입니다")
    if data["op"] not in OPS:
        raise LoadTestError(422, "비교는 <= · >= · == 중 하나입니다")
    low, high = V.parse(data.get("k8s_min")), V.parse(data.get("k8s_max"))
    if low and high and low > high:
        raise LoadTestError(422, "K8S 버전 범위의 시작이 끝보다 높습니다")
    if data.get("extract"):
        if not re.fullmatch(r"[a-z0-9_]{1,64}", data["metric"]):
            raise LoadTestError(422, "지표 이름은 영문 소문자·숫자·_ 로 적습니다")
        if data["metric"] in CAT.METRICS[kind]:
            raise LoadTestError(422, "이미 있는 지표 이름입니다 — 지표 목록에서 고르세요")
        if kind in CAT.TEXT_OUTPUT:
            try:
                if re.compile(data["extract"]).groups != 1:
                    raise LoadTestError(422, "정규식에는 값을 뽑는 괄호가 1개 있어야 합니다")
            except re.error as e:
                raise LoadTestError(422, f"정규식을 읽을 수 없습니다 — {e}") from e
    else:
        if data["metric"] not in CAT.METRICS[kind]:
            raise LoadTestError(422, "지표를 고르세요")
        data = {**data, "step": None, "extract": None}
    return data


def judge(results: list[dict[str, Any]], criteria: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], str]:
    """지표 행마다 걸리는 기준을 붙인다. 기준이 둘이면 하나라도 어긋나면 미달이다."""
    out_rows = []
    for row in results:
        mine = [c for c in criteria if c["metric"] == row["metric"] and c["value"] is not None]
        failed = [c for c in mine if row["value"] is not None and not OPS[c["op"]](row["value"], c["value"])]
        shown: Optional[dict[str, Any]] = (failed or mine or [None])[0]
        verdict = None if not mine or row["value"] is None else "fail" if failed else "pass"
        out_rows.append({**row, "op": shown["op"] if shown else None, "limit": shown["value"] if shown else None, "verdict": verdict})
    states = {r["verdict"] for r in out_rows}
    return out_rows, "fail" if "fail" in states else "pass" if "pass" in states else "none"
