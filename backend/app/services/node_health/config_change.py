"""containerd·kubelet 설정 파일 변경 → 노드 상태 기록. 보내기는 판정(``judge``)이 노드끼리 묶어서 한다.

에이전트가 보낸 파일끼리만 비교한다 — SSH 수집은 기본값까지 펼친 ``containerd config dump`` 라 섞어 견주면 바뀐 것처럼 보인다.
"""
from __future__ import annotations

import re
from datetime import datetime, timedelta
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models import ClusterConfigSnapshot
from app.models.node_health import NodeHealthEvent
from app.models.service_config import ServiceConfigApplyRun
from app.services.node_health.settings import get_settings, level_of
from app.services.node_param_watch.settings import get_settings as agent_settings
from app.services.service_config import current as C
from app.services.service_config.apply_nodes import split_toml_key

_SHOWN = 5
_VALUE_MAX = 60
_SECRET_KEY = re.compile(r"pass|token|auth|secret|credential|header", re.I)
_URL_LOGIN = re.compile(r"//[^/@\s\"]+@")


def flat_of(service: str, data: dict[str, Any]) -> dict[str, str]:
    return data.get("flat") or {} if service == "containerd" else C.parse_kubelet_yaml(data.get("config_content"))


def previous(db: Session, cluster_id: Any, component: str, path: Optional[str]) -> Optional[dict[str, Any]]:
    """에이전트가 같은 경로에서 마지막으로 읽은 내용. 처음이거나 읽는 경로를 바꿨으면 None."""
    row = (db.query(ClusterConfigSnapshot.data)
           .filter(ClusterConfigSnapshot.cluster_id == cluster_id, ClusterConfigSnapshot.component == component,
                   ClusterConfigSnapshot.data["source"].astext == "agent")
           .order_by(ClusterConfigSnapshot.collected_at.desc()).first())
    return row.data if row and row.data.get("config_file") == path else None


def _shown(value: Optional[str]) -> str:
    if value is None:
        return "(없음)"
    value = _URL_LOGIN.sub("//***@", value)
    return value if len(value) <= _VALUE_MAX else value[:_VALUE_MAX] + "…"


def describe(before: dict[str, str], after: dict[str, str]) -> tuple[int, str]:
    """바뀐 항목 수와 한 줄 설명. 알림 메일로도 나가므로 비밀번호·토큰은 값을 적지 않는다."""
    keys = [k for k in sorted({*before, *after}) if before.get(k) != after.get(k)]
    parts = []
    for k in keys[:_SHOWN]:
        name = ".".join(split_toml_key(k)[-2:])
        parts.append(f"{name} 바뀜" if _SECRET_KEY.search(k) else f"{name} {_shown(before.get(k))} → {_shown(after.get(k))}")
    more = f" 외 {len(keys) - _SHOWN:,}건" if len(keys) > _SHOWN else ""
    return len(keys), " · ".join(parts) + more


def _by_pep(db: Session, cluster_id: Any, service: str, node: str, host: str, now: datetime) -> bool:
    """PEP 가 이 노드에 적용 중이거나 막 끝냈는가 — 에이전트가 다음 주기에 알아채는 것까지 본다."""
    recent = now - timedelta(seconds=agent_settings(db)["interval_sec"] * 2 + 60)
    runs = db.query(ServiceConfigApplyRun.targets, ServiceConfigApplyRun.changes).filter(
        ServiceConfigApplyRun.cluster_id == cluster_id, ServiceConfigApplyRun.service == service,
        (ServiceConfigApplyRun.finished_at >= recent)
        | ServiceConfigApplyRun.finished_at.is_(None) & (ServiceConfigApplyRun.started_at >= now - timedelta(days=1)))
    return any(changes and any({t.get("node"), t.get("host")} & {node, host} for t in targets or []) for targets, changes in runs)


def record(db: Session, cluster_id: Any, service: str, node: str, host: str,
           before: dict[str, Any], after: dict[str, Any], now: datetime) -> None:
    """바뀐 것이 규칙의 기준을 넘으면 기록한다. PEP 가 적용한 변경은 기록만 하고 보내지 않는다. 호출자가 commit 한다."""
    rule = get_settings(db)["rules"]["config"]
    count, detail = describe(flat_of(service, before), flat_of(service, after))
    level = level_of(rule, count) if count and rule["enabled"] else None
    if level is None:
        return
    by_pep = _by_pep(db, cluster_id, service, node, host, now)
    db.add(NodeHealthEvent(cluster_id=cluster_id, node=node, at=now, kind="changed", level="info" if by_pep else level, rule="config",
                           name=f"{service} 설정 변경", detail=f"PEP 적용 · {detail}" if by_pep else detail, pending=not by_pep))
