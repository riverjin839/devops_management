"""클러스터 점검 요약 — 상태 반영을 켠 정기 실행 그룹의 최신 결과.

클러스터 상태(``Cluster.status``)·K8S 운영 「점검」 칸·클러스터 아이콘·AI 진단이 모두 이 요약을 읽는다.
정기 실행이 하나도 없으면 「정기 점검」(``regular``) 그룹을 본다 — DAY 설계 항목까지 상태에 넣지 않기 위해서다.
"""
from __future__ import annotations

from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models.inspector import InspectorItem, InspectorResult, InspectorSchedule
from app.services.inspector.catalog import applies_to, load_items

DEFAULT_GROUP = "regular"
LEVEL = {"pass": "healthy", "na": "healthy", "warn": "warning", "fail": "critical", "error": "none"}


def monitored(db: Session, cluster_id: Any) -> list[tuple[InspectorItem, Optional[InspectorResult]]]:
    """상태에 반영하는 항목과 최신 결과."""
    groups = {k for (k,) in db.query(InspectorSchedule.group_key).filter(
        InspectorSchedule.cluster_id == cluster_id, InspectorSchedule.enabled.is_(True),
        InspectorSchedule.affects_status.is_(True))} or {DEFAULT_GROUP}
    results = {r.item_key: r for r in db.query(InspectorResult).filter(InspectorResult.cluster_id == cluster_id)}
    return [(it, results.get(it.key)) for it in load_items(db, include_disabled=False)
            if groups & set(it.groups or []) and applies_to(it, cluster_id)]


def check_summary(db: Session, cluster_id: Any, *, skip_builtin: Optional[str] = None) -> dict[str, Any]:
    counts = {"healthy": 0, "warning": 0, "critical": 0, "none": 0}
    problems: list[dict[str, Any]] = []
    rows = [(it, r) for it, r in monitored(db, cluster_id)
            if not skip_builtin or (it.spec or {}).get("builtin") != skip_builtin]
    for it, r in rows:
        level = LEVEL.get(r.status, "none") if r else "none"
        counts[level] += 1
        if level in ("warning", "critical"):
            problems.append({"key": it.key, "name": it.title, "status": level, "message": r.value,
                             "checked_at": r.checked_at.isoformat() if r.checked_at else None})
    problems.sort(key=lambda p: (p["status"] != "critical", p["name"]))
    status = next((s for s in ("critical", "warning", "healthy") if counts[s]), "none")
    return {"cluster_id": str(cluster_id), "status": status, "counts": counts, "total": len(rows), "problems": problems}
