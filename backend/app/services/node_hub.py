"""노드 허브 — 흩어진 노드 정보를 노드 한 행으로 모은다.

원본(각자 그대로 둔다, 여기서는 읽기만):
- K8S API 노드 목록       : ``routers/k8s_resources._load_nodes_rich`` (목록 캐시 공유)
- 노드 에이전트 보고       : ``NodeParamAgent`` (상태 판정은 ``services/node_param_watch/service.py`` 와 같은 기준)
- 열린 알람               : ``AlertEvent`` (firing) — 노드 이름은 라벨 키로만 찾는다(``maintenance.alert_node_candidates``)
- 물리 위치               : ``DcDevice.k8s_node_name`` → 랙 → 열 → 홀 → 사이트
- 유지보수 창             : ``services/maintenance.py``

상태 판정(구조화 필드만 — 문구 추론 없음):
- ``critical`` : Ready 조건이 False(NotReady) 이거나 critical 알람이 열려 있음
- ``warning``  : *Pressure 조건 True, warning 알람, 또는 에이전트 무응답(offline)
- ``unknown``  : K8S API 에서 노드를 못 읽음(조회 실패·Ready 조건 없음)
- ``healthy``  : 그 외
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models.alert_event import AlertEvent
from app.models.cluster import Cluster
from app.services import maintenance as M

_log = logging.getLogger(__name__)

_ALERT_SCAN_LIMIT = 5000
_STATUS_RANK = {"critical": 0, "warning": 1, "unknown": 2, "healthy": 3}


# ── 원본 읽기 ────────────────────────────────────────────────────────────────

def fetch_k8s_nodes(cluster: Cluster, refresh: bool = False) -> tuple[Optional[list[dict[str, Any]]], Optional[str], dict[str, Any]]:
    """K8S 노드 목록 — 실패해도 예외 대신 (None, 사유) 를 돌려준다(fail-safe)."""
    try:
        from app.routers import k8s_resources as KR
        from app.services.k8s_list_cache import cache_group

        client = KR._api_client(cluster)
        body, meta = KR._list_cache.get((cache_group(client, cluster.id), "nodes-rich"),
                                        lambda: KR._load_nodes_rich(client), refresh=refresh)
        items = [i.model_dump() if hasattr(i, "model_dump") else dict(i) for i in (body.get("items") or [])]
        return items, None, {"cache": meta.get("cache"), "cache_age_seconds": meta.get("age"),
                             "metrics_available": bool(body.get("metrics_available"))}
    except Exception as e:  # noqa: BLE001
        msg = getattr(e, "detail", None) or str(e)
        _log.info("node hub: K8S 노드 조회 실패 (%s) — DB 정보만 표시", str(msg)[:200])
        return None, f"K8S 노드 조회 실패: {str(msg)[:300]}", {}


def _agent_states(db: Session, cluster_id) -> dict[str, dict[str, Any]]:
    from app.models.node_param_watch import NodeParamAgent
    from app.services.node_param_watch.settings import get_settings

    try:
        cfg = get_settings(db)
        agents = db.query(NodeParamAgent).filter(NodeParamAgent.cluster_id == cluster_id).all()
    except Exception as e:  # noqa: BLE001
        db.rollback()
        _log.info("node hub: 에이전트 조회 실패 (%s)", e)
        return {}
    now = datetime.utcnow()
    offline_after = timedelta(minutes=cfg["offline_minutes"]) if cfg.get("offline_minutes") else None
    late_after = timedelta(seconds=int(cfg.get("interval_sec") or 60) * 3)
    out: dict[str, dict[str, Any]] = {}
    for ag in agents:
        if ag.last_seen_at is None:
            state = "unknown"
        elif offline_after is not None and now - ag.last_seen_at > offline_after:
            state = "offline"
        elif now - ag.last_seen_at > late_after:
            state = "late"
        else:
            state = "reporting"
        out[ag.node] = {
            "state": state,
            "host_ip": ag.host_ip,
            "version": ag.agent_version,
            "last_seen_at": ag.last_seen_at.isoformat() if ag.last_seen_at else None,
            "last_seen_age_sec": int((now - ag.last_seen_at).total_seconds()) if ag.last_seen_at else None,
            "violation_count": int(ag.violation_count or 0),
            "mismatch_count": int(ag.mismatch_count or 0),
        }
    return out


def _open_alerts(db: Session, cluster_id) -> list[AlertEvent]:
    try:
        return (
            db.query(AlertEvent)
            .filter(AlertEvent.cluster_id == cluster_id, AlertEvent.status == "firing")
            .order_by(AlertEvent.updated_at.desc())
            .limit(_ALERT_SCAN_LIMIT)
            .all()
        )
    except Exception as e:  # noqa: BLE001
        db.rollback()
        _log.info("node hub: 알람 조회 실패 (%s)", e)
        return []


def _locations(db: Session, cluster_id) -> dict[str, dict[str, Any]]:
    """K8S 노드 이름 → DC 위치. DC 인벤토리가 비어 있으면 빈 dict."""
    try:
        from app.models.dc_inventory import DcDevice, DcHall, DcRack, DcRackRow, DcSite

        rows = (
            db.query(DcDevice.k8s_node_name, DcDevice.position_u, DcRack.name, DcRackRow.name, DcHall.name, DcSite.name)
            .outerjoin(DcRack, DcRack.id == DcDevice.rack_id)
            .outerjoin(DcRackRow, DcRackRow.id == DcRack.row_id)
            .outerjoin(DcHall, DcHall.id == DcRackRow.hall_id)
            .outerjoin(DcSite, DcSite.id == DcHall.site_id)
            .filter(DcDevice.cluster_id == cluster_id, DcDevice.k8s_node_name.isnot(None))
            .all()
        )
    except Exception as e:  # noqa: BLE001
        db.rollback()
        _log.info("node hub: DC 위치 조회 실패 (%s)", e)
        return {}
    return {
        node: {"site": site, "hall": hall, "row": row, "rack": rack, "u": u}
        for node, u, rack, row, hall, site in rows if node
    }


# ── 합치기 ───────────────────────────────────────────────────────────────────

def _node_status(k8s: Optional[dict[str, Any]], alerts: dict[str, int], agent: Optional[dict[str, Any]]) -> tuple[str, list[str]]:
    reasons: list[str] = []
    status = "healthy"
    conds = list((k8s or {}).get("conditions") or [])
    if k8s is None or not conds or conds[0] not in ("Ready", "NotReady"):
        status = "unknown"
        reasons.append("K8S 상태 없음")
    elif conds[0] == "NotReady":
        status = "critical"
        reasons.append("NotReady")
    pressures = [c for c in conds if c.endswith("Pressure")]
    if pressures:
        reasons.extend(pressures)
        if status == "healthy":
            status = "warning"
    if alerts.get("critical"):
        reasons.append(f"critical 알람 {alerts['critical']}")
        status = "critical"
    if alerts.get("warning"):
        reasons.append(f"warning 알람 {alerts['warning']}")
        if status == "healthy":
            status = "warning"
    if agent and agent.get("state") == "offline":
        reasons.append("에이전트 무응답")
        if status == "healthy":
            status = "warning"
    return status, reasons


def build_overview(db: Session, cluster: Cluster, k8s_items: Optional[list[dict[str, Any]]],
                   k8s_error: Optional[str], now: Optional[datetime] = None) -> dict[str, Any]:
    now = now or datetime.utcnow()
    agents = _agent_states(db, cluster.id)
    locations = _locations(db, cluster.id)
    windows = M.active_windows(db, cluster.id, now)

    k8s_by_name = {i["name"]: i for i in (k8s_items or []) if i.get("name")}
    if k8s_items is not None:
        names = list(k8s_by_name)
    else:
        # K8S 를 못 읽으면 DB 가 아는 노드(에이전트·DC 장비)라도 보여준다 — 상태는 unknown.
        names = sorted(set(agents) | set(locations))

    alert_counts: dict[str, dict[str, int]] = {}
    name_set = set(names)
    for ev in _open_alerts(db, cluster.id):
        for cand in M.alert_node_candidates(ev.labels, ev.resource):
            if cand in name_set:
                c = alert_counts.setdefault(cand, {})
                c[ev.severity] = c.get(ev.severity, 0) + 1
                break

    rows: list[dict[str, Any]] = []
    for name in names:
        k8s = k8s_by_name.get(name)
        agent = agents.get(name)
        alerts = alert_counts.get(name, {})
        status, reasons = _node_status(k8s, alerts, agent)
        node_windows = M.windows_for_node(windows, name)
        roles = (k8s or {}).get("roles") or []
        rows.append({
            "name": name,
            "roles": roles,
            "status": status,
            "reasons": reasons,
            "conditions": (k8s or {}).get("conditions") or [],
            "kubelet_version": (k8s or {}).get("version"),
            "unschedulable": bool((k8s or {}).get("unschedulable")),
            "taints": int((k8s or {}).get("taints") or 0),
            "cpu_capacity": (k8s or {}).get("cpu_capacity"),
            "mem_capacity": (k8s or {}).get("mem_capacity"),
            "cpu_usage": (k8s or {}).get("cpu_usage"),
            "mem_usage": (k8s or {}).get("mem_usage"),
            "age_seconds": (k8s or {}).get("age_seconds"),
            "ip": (agent or {}).get("host_ip"),
            "agent": agent,
            "alerts": {"critical": alerts.get("critical", 0), "warning": alerts.get("warning", 0),
                       "info": alerts.get("info", 0)},
            "location": locations.get(name),
            "maintenance": [M.serialize(w, now) for w in node_windows],
            "in_maintenance": bool(node_windows),
        })
    rows.sort(key=lambda r: (_STATUS_RANK.get(r["status"], 9), r["name"]))

    summary = {
        "total": len(rows),
        "critical": sum(1 for r in rows if r["status"] == "critical"),
        "warning": sum(1 for r in rows if r["status"] == "warning"),
        "unknown": sum(1 for r in rows if r["status"] == "unknown"),
        "in_maintenance": sum(1 for r in rows if r["in_maintenance"]),
        "cordoned": sum(1 for r in rows if r["unschedulable"]),
        "agent_offline": sum(1 for r in rows if (r["agent"] or {}).get("state") == "offline"),
        "agent_missing": sum(1 for r in rows if r["agent"] is None),
        "located": sum(1 for r in rows if r["location"]),
    }
    return {
        "cluster_id": str(cluster.id),
        "cluster_name": cluster.name,
        "generated_at": now.isoformat(),
        "k8s_error": k8s_error,
        "summary": summary,
        "items": rows,
        "maintenance": [M.serialize(w, now) for w in windows],
    }
