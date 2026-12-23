"""MCP 설정 — AppSetting ``mcp.settings`` (UI-First, 설정 ▸ MCP 에서 고친다). 기본은 꺼짐(opt-in)."""
from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

SETTINGS_KEY = "mcp.settings"
MAX_TOKEN_DAYS = (1, 730)


def normalize(stored: Any, tool_defaults: dict[str, bool]) -> dict[str, Any]:
    src = stored if isinstance(stored, dict) else {}
    tools = src.get("tools") if isinstance(src.get("tools"), dict) else {}
    try:
        days = int(src.get("max_token_days", 365))
    except (TypeError, ValueError):
        days = 365
    lo, hi = MAX_TOKEN_DAYS
    return {
        "enabled": src.get("enabled") is True,
        "tools": {t: tools[t] if isinstance(tools.get(t), bool) else on for t, on in tool_defaults.items()},
        "max_token_days": days if lo <= days <= hi else 365,
    }


def get_settings(db: Session, tool_defaults: dict[str, bool]) -> dict[str, Any]:
    from app.models.app_setting import AppSetting

    try:
        row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    except Exception:  # noqa: BLE001
        db.rollback()
        return normalize(None, tool_defaults)
    return normalize(row.value if row else None, tool_defaults)


def set_settings(db: Session, patch: dict[str, Any], tool_defaults: dict[str, bool]) -> dict[str, Any]:
    from app.models.app_setting import AppSetting

    row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    cur = normalize(row.value if row else None, tool_defaults)
    if isinstance(patch.get("tools"), dict):
        patch = {**patch, "tools": {**cur["tools"], **patch["tools"]}}
    value = normalize({**cur, **patch}, tool_defaults)
    if row:
        row.value = value
    else:
        db.add(AppSetting(key=SETTINGS_KEY, value=value))
    db.commit()
    return value
