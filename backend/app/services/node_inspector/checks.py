"""검사 정의 로드 — 공통 행 + 클러스터 재정의 병합, 직렬화.

같은 ``check_id`` 에 클러스터 행이 있으면 그 클러스터에서는 클러스터 행만 쓴다(OS 파라미터 감시 규칙과 같은 규칙).
"""
from __future__ import annotations

from typing import Any, Optional
from uuid import UUID

from sqlalchemy.orm import Session

from app.models.node_inspector import NodeInspectCheck

MODES = ("regular", "prejoin", "preupgrade")


def serialize(c: NodeInspectCheck, *, overridden: bool = False) -> dict[str, Any]:
    return {
        "id": str(c.id), "check_id": c.check_id, "cluster_id": str(c.cluster_id) if c.cluster_id else None,
        "origin": c.origin, "group": c.group, "scope": c.scope, "sources": list(c.sources or []), "fact": c.fact,
        "command": c.command, "extract": c.extract, "op": c.op, "expected": c.expected, "params": dict(c.params or {}),
        "severity": c.severity, "node_glob": c.node_glob, "modes": list(c.modes or []), "enabled": bool(c.enabled),
        "title": c.title, "msg_pass": c.msg_pass, "msg_fail": c.msg_fail, "remediation": dict(c.remediation or {}),
        "sort_order": c.sort_order or 0, "overrides_common": overridden,
        "updated_by": c.updated_by, "updated_at": c.updated_at.isoformat() if c.updated_at else None,
    }


def load_checks(db: Session, cluster_id: UUID) -> list[dict[str, Any]]:
    """이 클러스터에 적용되는 정의 전부(꺼진 것 포함) — 정렬 순."""
    rows = (
        db.query(NodeInspectCheck)
        .filter((NodeInspectCheck.cluster_id.is_(None)) | (NodeInspectCheck.cluster_id == cluster_id))
        .all()
    )
    common = {r.check_id: r for r in rows if r.cluster_id is None}
    scoped = {r.check_id: r for r in rows if r.cluster_id is not None}
    out = [serialize(r) for cid, r in common.items() if cid not in scoped]
    out += [serialize(r, overridden=cid in common) for cid, r in scoped.items()]
    out.sort(key=lambda c: (c["sort_order"], c["check_id"]))
    return out


def select_for_run(checks: list[dict[str, Any]], mode: str, groups: Optional[list[str]] = None,
                   check_ids: Optional[list[str]] = None) -> list[dict[str, Any]]:
    """실행에 쓸 정의 — 켜져 있고, 모드에 해당하고, 고른 그룹·검사에 드는 것."""
    out = []
    for c in checks:
        if not c["enabled"]:
            continue
        if c["modes"] and mode not in c["modes"]:
            continue
        if groups and c["group"] not in groups:
            continue
        if check_ids and c["check_id"] not in check_ids:
            continue
        out.append(c)
    return out
