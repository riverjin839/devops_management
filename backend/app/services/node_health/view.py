"""노드 상태 조회 — 구간·비율·기록, 그리고 메트릭이 읽는 집계 원문."""
from __future__ import annotations

from collections import Counter, defaultdict
from datetime import datetime, timedelta
from typing import Any, Optional

from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.models.node_health import NodeHealthCluster, NodeHealthEvent, NodeHealthSpan, NodeHealthState
from app.models.node_param_watch import NodeParamAgent
from app.services.node_health.settings import get_settings

STATES = ("good", "concerning", "bad", "unknown", "disabled")
_RANK = {"bad": 0, "concerning": 1, "unknown": 2, "disabled": 3, "good": 4}


def _spans(db: Session, cluster_id: Any, since: datetime, node: Optional[str] = None) -> list[NodeHealthSpan]:
    q = db.query(NodeHealthSpan).filter(NodeHealthSpan.cluster_id == cluster_id,
                                        or_(NodeHealthSpan.ended_at.is_(None), NodeHealthSpan.ended_at > since))
    if node is not None:
        q = q.filter(NodeHealthSpan.node == node)
    return q.order_by(NodeHealthSpan.started_at.asc()).all()


def _seconds(spans: list[NodeHealthSpan], since: datetime, until: datetime) -> Counter:
    out: Counter = Counter()
    for s in spans:
        out[s.state] += max(0.0, (min(s.ended_at or until, until) - max(s.started_at, since)).total_seconds())
    return out


def raw_text(db: Session, cluster_id: Any, node: str, hours: int, now: datetime) -> Optional[str]:
    """``pep health <시간>h`` 의 출력. 아직 판정 기록이 없으면 None."""
    since = now - timedelta(hours=hours)
    sec = _seconds(_spans(db, cluster_id, since, node), since, now)
    if not sum(sec.values()):
        return None
    of_node = (NodeHealthEvent.cluster_id == cluster_id, NodeHealthEvent.node == node)
    events = dict(db.query(NodeHealthEvent.level, func.count()).filter(*of_node, NodeHealthEvent.at > since).group_by(NodeHealthEvent.level).all())
    alerts = db.query(func.count()).select_from(NodeHealthEvent).filter(*of_node, NodeHealthEvent.alerted_at > since).scalar()
    lines = [f"observed_seconds {sum(sec.values()):.0f}", *(f"{s}_seconds {sec[s]:.0f}" for s in STATES),
             *(f"events_{lv} {events.get(lv, 0)}" for lv in ("critical", "warning", "info")), f"alerts {alerts}"]
    return "\n".join(lines) + "\n"


def _unread_configs(db: Session, cluster_id: Any) -> list[dict[str, str]]:
    """설정 파일을 읽지 못해 변경을 알 수 없는 노드."""
    if not get_settings(db)["rules"]["config"]["enabled"]:
        return []
    rows = db.query(NodeParamAgent.node, NodeParamAgent.file_errors).filter(
        NodeParamAgent.cluster_id == cluster_id, NodeParamAgent.file_errors.isnot(None)).order_by(NodeParamAgent.node)
    return [{"node": node, "detail": " · ".join(f"{k}: {v}" for k, v in sorted(errors.items()))} for node, errors in rows]


def overview(db: Session, cluster_id: Any, hours: int) -> dict[str, Any]:
    now = datetime.utcnow()
    since = now - timedelta(hours=hours)
    row = db.get(NodeHealthCluster, cluster_id)
    by_node: dict[str, list[NodeHealthSpan]] = defaultdict(list)
    for s in _spans(db, cluster_id, since):
        by_node[s.node].append(s)
    alerts = dict(db.query(NodeHealthEvent.node, func.count()).filter(
        NodeHealthEvent.cluster_id == cluster_id, NodeHealthEvent.alerted_at > since).group_by(NodeHealthEvent.node).all())
    nodes = []
    for s in db.query(NodeHealthState).filter(NodeHealthState.cluster_id == cluster_id):
        sec = _seconds(by_node[s.node], since, now)
        total = sum(sec.values())
        nodes.append({
            "node": s.node, "state": s.state, "since": s.since.isoformat(),
            "problems": [{k: p[k] for k in ("rule", "metric", "instance", "name", "detail", "level", "since")} for p in s.problems],
            "good_percent": 100 * sec["good"] / total if total else None,
            "alerts": alerts.get(s.node, 0),
            "spans": [{"state": x.state, "start": max(x.started_at, since).isoformat(), "end": (x.ended_at or now).isoformat()} for x in by_node[s.node]],
        })
    nodes.sort(key=lambda n: (_RANK[n["state"]], n["node"]))
    return {"start": since.isoformat(), "end": now.isoformat(), "checked_at": row.checked_at.isoformat() if row and row.checked_at else None,
            "k8s_error": row.k8s_error if row else None, "unread_configs": _unread_configs(db, cluster_id), "nodes": nodes}


def events(db: Session, cluster_id: Any, node: Optional[str], before: Optional[int], limit: int) -> dict[str, Any]:
    q = db.query(NodeHealthEvent).filter(NodeHealthEvent.cluster_id == cluster_id)
    if node:
        q = q.filter(NodeHealthEvent.node == node)
    if before:
        q = q.filter(NodeHealthEvent.id < before)
    rows = q.order_by(NodeHealthEvent.id.desc()).limit(limit + 1).all()
    return {"more": len(rows) > limit, "items": [
        {**{k: getattr(e, k) for k in ("id", "node", "kind", "level", "rule", "metric", "instance", "name", "detail")},
         "at": e.at.isoformat(), "alerted_at": e.alerted_at.isoformat() if e.alerted_at else None} for e in rows[:limit]]}


def remove_node(db: Session, cluster_id: Any, node: str) -> None:
    """에이전트를 목록에서 지울 때 — 열린 문제를 「노드 제거」로 닫고 지금 상태를 지운다. 기록은 보관 기간까지 남는다."""
    now = datetime.utcnow()
    for s in db.query(NodeHealthState).filter(NodeHealthState.cluster_id == cluster_id, NodeHealthState.node == node):
        for p in s.problems:
            db.add(NodeHealthEvent(cluster_id=cluster_id, node=node, at=now, kind="removed", level="info", pending=bool(p["alerted"]),
                                   **{k: p[k] for k in ("rule", "metric", "instance", "name", "detail")}))
    db.query(NodeHealthState).filter(NodeHealthState.cluster_id == cluster_id, NodeHealthState.node == node).delete(synchronize_session=False)
    db.query(NodeHealthSpan).filter(NodeHealthSpan.cluster_id == cluster_id, NodeHealthSpan.node == node, NodeHealthSpan.ended_at.is_(None)).update(
        {"ended_at": now}, synchronize_session=False)
    db.commit()
