"""노드 메트릭 설정 — AppSetting ``node_metrics.settings`` (UI-First). 보고 주기는 노드 에이전트 공통 설정(node_param_watch)이다."""
from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from app.models.app_setting import AppSetting

SETTINGS_KEY = "node_metrics.settings"
DEFAULTS: dict[str, Any] = {"enabled": True, "history_hours": 6}
HISTORY_LIMITS = (1, 72)


def _normalize(stored: Any) -> dict[str, Any]:
    src = stored if isinstance(stored, dict) else {}
    hours = src.get("history_hours")
    ok = isinstance(hours, int) and HISTORY_LIMITS[0] <= hours <= HISTORY_LIMITS[1]
    return {"enabled": bool(src.get("enabled", DEFAULTS["enabled"])), "history_hours": hours if ok else DEFAULTS["history_hours"]}


def get_settings(db: Session) -> dict[str, Any]:
    row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    return _normalize(row.value if row else None)


def set_settings(db: Session, patch: dict[str, Any]) -> dict[str, Any]:
    row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    merged = _normalize({**(row.value if row and isinstance(row.value, dict) else {}), **patch})
    if row:
        row.value = merged
    else:
        db.add(AppSetting(key=SETTINGS_KEY, value=merged))
    db.commit()
    return merged
