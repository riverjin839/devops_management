"""라이프사이클 단계 상태·개요.

클러스터당 단계 상태(``LifecycleClusterState`` — 단계·담당자·전환 이력)는 K8S 인스펙터의 DAY 전환 게이트가 바꾸고,
개요의 단계별 수·문제는 인스펙터 DAY 그룹 결과로 센다.
"""
from __future__ import annotations

from datetime import datetime
from typing import Any, Optional

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.models.lifecycle import LifecycleClusterState
from app.services.lifecycle import catalog as CAT


def _iso(dt: Optional[datetime]) -> Optional[str]:
    return dt.isoformat() if dt else None


def state_of(db: Session, cluster_id: Any) -> Optional[LifecycleClusterState]:
    return db.get(LifecycleClusterState, cluster_id)


def state_out(st: Optional[LifecycleClusterState]) -> dict[str, Any]:
    if st is None:
        return {"stage": CAT.DEFAULT_STAGE, "stage_set": False, "since": None, "owner": None, "history": []}
    return {"stage": st.stage, "stage_set": True, "since": _iso(st.since), "owner": st.owner,
            "history": list(st.history or [])[-50:]}


def ensure_state(db: Session, cluster: Cluster) -> LifecycleClusterState:
    st = state_of(db, cluster.id)
    if st is None:
        st = LifecycleClusterState(cluster_id=cluster.id, stage=CAT.DEFAULT_STAGE, since=datetime.utcnow(), history=[])
        db.add(st)
    return st


def move(st: LifecycleClusterState, to: str, actor: str, note: Optional[str], *, warns: list[str], kind: str) -> None:
    hist = list(st.history or [])
    hist.append({"from": st.stage, "to": to, "at": datetime.utcnow().isoformat(), "by": actor, "note": note or "",
                 "warns": warns, "kind": kind})
    st.history = hist[-200:]
    st.stage = to
    st.since = datetime.utcnow()


def overview(db: Session, clusters: list[Cluster]) -> dict[str, Any]:
    """전체 클러스터 — 단계·단계별 집계·현재 단계 문제. 판정은 K8S 인스펙터 DAY 그룹 결과(저장된 것만 읽는다)."""
    from app.models.inspector import InspectorRun
    from app.models.llm_ops import LlmOpsFinding
    from app.services.inspector import catalog as ICAT
    from app.services.inspector import overrides as IOV
    from app.services.inspector import service as ISVC

    items = ICAT.load_items(db)
    ids = [c.id for c in clusters]
    own = IOV.load_all(db, ids)
    states = {s.cluster_id: s for s in db.query(LifecycleClusterState).filter(
        LifecycleClusterState.cluster_id.in_(ids)).all()} if clusters else {}
    res = ISVC.results_map(db, ids)
    last_runs = dict(db.query(InspectorRun.cluster_id, func.max(InspectorRun.started_at))
                     .filter(InspectorRun.cluster_id.in_(ids)).group_by(InspectorRun.cluster_id).all()) if clusters else {}
    findings = dict(db.query(LlmOpsFinding.cluster_id, func.count(LlmOpsFinding.id))
                    .filter(LlmOpsFinding.cluster_id.in_(ids), LlmOpsFinding.state.in_(("open", "acked")))
                    .group_by(LlmOpsFinding.cluster_id).all()) if clusters else {}

    def stage_of(g: dict[str, Any]) -> dict[str, Any]:
        c = g["counts"]
        counts = {"pass": c["pass"], "warn": c["warn"], "fail": c["fail"], "pending": c["pending"] + c["error"], "na": c["na"]}
        return {"total": g["total"], "counts": counts, "blockers": len(g["blockers"]), "warns": len(g["warns"])}

    out = []
    for c in clusters:
        st = state_out(states.get(c.id))
        rs = res.get(c.id, {})
        mine = IOV.view("item", items, c.id, own.get(c.id, {}))
        groups = {s: ISVC.group_stats(s, mine, rs) for s in CAT.STAGES}
        cur = groups[st["stage"]]
        problems = [{**p, "status": "pending" if p["status"] == "error" else p["status"]}
                    for p in cur["blockers"] + cur["warns"]]
        out.append({
            "id": str(c.id), "name": c.name, "operation_level": getattr(c, "operation_level", None),
            "region": (c.region or "").strip() or None, **st,
            "stages": {s: stage_of(g) for s, g in groups.items()},
            "problems": problems[:20], "last_run_at": _iso(last_runs.get(c.id)),
            "open_findings": findings.get(c.id, 0),
        })
    return {"clusters": out, "checks": [{"key": it.key, "title": it.title} for it in items], "stages": list(CAT.STAGES)}
