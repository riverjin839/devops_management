"""유지보수 모드 — 판정 단일 원본.

알람 라우팅·노드 화면·일괄 작업이 모두 여기 함수만 부른다(같은 판정을 여러 곳에 다시 짜지 않는다).
상태 판정은 멈추지 않는다 — 바뀌는 건 알림과 일괄 작업 대상 선정뿐이다.

설정(UI-First): ``AppSetting["maintenance.settings"]`` = ``{"max_hours": 72}`` — 한 번에 걸 수 있는 최대 기간.
"""
from __future__ import annotations

import fnmatch
import logging
from datetime import datetime, timedelta
from typing import Any, Iterable, Optional
from uuid import UUID

from sqlalchemy.orm import Session

from app.models.maintenance_window import MaintenanceWindow

_log = logging.getLogger(__name__)

SETTINGS_KEY = "maintenance.settings"
DEFAULT_MAX_HOURS = 72
SCOPES = ("node", "cluster")


class MaintenanceError(ValueError):
    """입력 검증 실패 — 라우터가 422 로 바꾼다."""


# ── 설정 ─────────────────────────────────────────────────────────────────────

def get_settings(db: Session) -> dict[str, Any]:
    from app.models.app_setting import AppSetting

    try:
        row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    except Exception:  # noqa: BLE001
        db.rollback()
        row = None
    raw = row.value if row and isinstance(row.value, dict) else {}
    try:
        max_hours = int(raw.get("max_hours") or DEFAULT_MAX_HOURS)
    except (TypeError, ValueError):
        max_hours = DEFAULT_MAX_HOURS
    return {"max_hours": max(1, min(max_hours, 24 * 30))}


# ── 대상 일치 ────────────────────────────────────────────────────────────────

def split_patterns(target: Optional[str]) -> list[str]:
    """``"lake-gpu-00[45], lake-w-1*"`` → ``["lake-gpu-00[45]", "lake-w-1*"]``."""
    if not target:
        return []
    return [p for p in (t.strip() for t in target.replace("\n", ",").split(",")) if p]


def window_matches(w: MaintenanceWindow, node: Optional[str]) -> bool:
    """창이 이 노드를 덮는가. 클러스터 범위 창은 노드와 무관하게 덮는다."""
    if w.scope == "cluster":
        return True
    if not node:
        return False
    return any(fnmatch.fnmatchcase(node, p) for p in split_patterns(w.target))


def is_active(w: MaintenanceWindow, now: Optional[datetime] = None) -> bool:
    now = now or datetime.utcnow()
    return w.ended_at is None and w.starts_at <= now < w.ends_at


def window_state(w: MaintenanceWindow, now: Optional[datetime] = None) -> str:
    """active | scheduled | ended."""
    now = now or datetime.utcnow()
    if w.ended_at is not None or now >= w.ends_at:
        return "ended"
    if now < w.starts_at:
        return "scheduled"
    return "active"


def active_windows(db: Session, cluster_id: UUID, now: Optional[datetime] = None) -> list[MaintenanceWindow]:
    now = now or datetime.utcnow()
    return (
        db.query(MaintenanceWindow)
        .filter(
            MaintenanceWindow.cluster_id == cluster_id,
            MaintenanceWindow.ended_at.is_(None),
            MaintenanceWindow.starts_at <= now,
            MaintenanceWindow.ends_at > now,
        )
        .order_by(MaintenanceWindow.ends_at.asc())
        .all()
    )


def windows_for_node(windows: Iterable[MaintenanceWindow], node: Optional[str]) -> list[MaintenanceWindow]:
    return [w for w in windows if window_matches(w, node)]


def is_under_maintenance(db: Session, cluster_id: Optional[UUID], node: Optional[str] = None,
                         effect: Optional[str] = None, now: Optional[datetime] = None) -> bool:
    """노드(없으면 클러스터 전체 창만)가 지금 유지보수 중인가.

    ``effect`` = ``"suppress_alerts"`` | ``"exclude_bulk"`` 를 주면 그 효과가 켜진 창만 본다.
    """
    if cluster_id is None:
        return False
    for w in windows_for_node(active_windows(db, cluster_id, now), node):
        if effect is None or bool(getattr(w, effect, False)):
            return True
    return False


# ── 알람 연동 ────────────────────────────────────────────────────────────────

def alert_node_candidates(labels: Optional[dict[str, Any]], resource: Optional[str]) -> list[str]:
    """알람이 가리키는 노드 이름 후보 — 라벨 키를 정확히 읽는다(문구 추론 없음).

    ``instance`` 는 ``host:port`` 형태라 포트를 뗀다. ``resource`` 는 수신 정규화가 채운 대상(노드·파드·인스턴스).
    """
    out: list[str] = []
    lb = labels if isinstance(labels, dict) else {}
    for key in ("node", "kubernetes_node", "nodename", "hostname", "instance"):
        v = lb.get(key)
        if isinstance(v, str) and v:
            if key == "instance":
                v = v.rsplit(":", 1)[0] if v.count(":") == 1 else v
            out.append(v)
    if resource:
        out.append(resource)
    seen: set[str] = set()
    return [x for x in out if not (x in seen or seen.add(x))]


def suppressing_window(db: Session, event: Any, now: Optional[datetime] = None) -> Optional[MaintenanceWindow]:
    """이 알람의 알림을 막는 유지보수 창. 없으면 None.

    알람 수신 경로에서 불린다 — 어떤 실패도 수신을 깨지 않게 호출자가 감싼다.
    """
    cluster_id = getattr(event, "cluster_id", None)
    if cluster_id is None:
        return None
    windows = [w for w in active_windows(db, cluster_id, now) if w.suppress_alerts]
    if not windows:
        return None
    nodes = alert_node_candidates(getattr(event, "labels", None), getattr(event, "resource", None))
    for w in windows:
        if w.scope == "cluster" or any(window_matches(w, n) for n in nodes):
            return w
    return None


# ── 생성·종료 ────────────────────────────────────────────────────────────────

def create_window(db: Session, cluster_id: UUID, *, scope: str, target: Optional[str], reason: str,
                  starts_at: Optional[datetime], ends_at: datetime, suppress_alerts: bool = True,
                  exclude_bulk: bool = True, actor: Optional[str] = None,
                  now: Optional[datetime] = None) -> MaintenanceWindow:
    now = now or datetime.utcnow()
    if scope not in SCOPES:
        raise MaintenanceError(f"범위는 {', '.join(SCOPES)} 중 하나여야 합니다.")
    reason = (reason or "").strip()
    if not reason:
        raise MaintenanceError("사유를 입력하세요.")
    patterns = split_patterns(target)
    if scope == "node" and not patterns:
        raise MaintenanceError("대상 노드(이름 또는 glob)를 입력하세요.")
    start = starts_at or now
    if ends_at <= start:
        raise MaintenanceError("종료 시각은 시작 시각보다 뒤여야 합니다.")
    if ends_at <= now:
        raise MaintenanceError("종료 시각이 이미 지났습니다.")
    max_hours = get_settings(db)["max_hours"]
    if ends_at - start > timedelta(hours=max_hours):
        raise MaintenanceError(f"한 번에 걸 수 있는 기간은 최대 {max_hours}시간입니다.")
    w = MaintenanceWindow(
        cluster_id=cluster_id, scope=scope, target=", ".join(patterns) if scope == "node" else None,
        reason=reason[:2000], starts_at=start, ends_at=ends_at, suppress_alerts=bool(suppress_alerts),
        exclude_bulk=bool(exclude_bulk), created_by=actor, created_at=now,
    )
    db.add(w)
    db.flush()
    return w


def end_window(w: MaintenanceWindow, actor: Optional[str], now: Optional[datetime] = None) -> MaintenanceWindow:
    now = now or datetime.utcnow()
    if window_state(w, now) == "ended":
        raise MaintenanceError("이미 끝난 유지보수입니다.")
    w.ended_at = now
    w.ended_by = actor
    return w


def serialize(w: MaintenanceWindow, now: Optional[datetime] = None) -> dict[str, Any]:
    return {
        "id": str(w.id),
        "cluster_id": str(w.cluster_id),
        "scope": w.scope,
        "target": w.target,
        "reason": w.reason,
        "starts_at": w.starts_at.isoformat() if w.starts_at else None,
        "ends_at": w.ends_at.isoformat() if w.ends_at else None,
        "suppress_alerts": bool(w.suppress_alerts),
        "exclude_bulk": bool(w.exclude_bulk),
        "created_by": w.created_by,
        "created_at": w.created_at.isoformat() if w.created_at else None,
        "ended_at": w.ended_at.isoformat() if w.ended_at else None,
        "ended_by": w.ended_by,
        "state": window_state(w, now),
    }
