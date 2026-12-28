"""실행기 설정 — AppSetting ``inspector.executors`` (UI-First, 실행기 탭에서 고친다).

자격증명은 여기에 없다(SSH 접속 정보는 실행 요청에만 — 저장하지 않는다). 저장값이 손상돼 있어도 기본값으로
되돌려 실행이 죽지 않게 한다(fail-safe).
"""
from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

SETTINGS_KEY = "inspector.executors"
EXECUTORS = ("bash", "ansible", "python", "k8s_api")
SSH_ADDRESS = ("internal_ip", "name")

DEFAULTS: dict[str, dict[str, Any]] = {
    "bash": {"enabled": True, "address": "internal_ip", "parallel": 10, "connect_timeout": 8,
             "exec_timeout": 120, "section_timeout": 30},
    "ansible": {"enabled": True, "binary": "ansible-playbook", "forks": 10, "timeout": 300},
    "python": {"enabled": True, "interpreter": "python3", "timeout": 30},
    "k8s_api": {"enabled": True, "timeout": 20},
}
_LIMITS: dict[str, dict[str, tuple[int, int]]] = {
    "bash": {"parallel": (1, 50), "connect_timeout": (1, 60), "exec_timeout": (10, 900), "section_timeout": (5, 300)},
    "ansible": {"forks": (1, 50), "timeout": (10, 1800)},
    "python": {"timeout": (1, 300)},
    "k8s_api": {"timeout": (1, 120)},
}
_STR = {"ansible": ("binary",), "python": ("interpreter",)}


def normalize(stored: Any) -> dict[str, dict[str, Any]]:
    src = stored if isinstance(stored, dict) else {}
    out: dict[str, dict[str, Any]] = {}
    for ex, base in DEFAULTS.items():
        cur = {**base, **(src.get(ex) if isinstance(src.get(ex), dict) else {})}
        cur["enabled"] = bool(cur.get("enabled"))
        for key, (lo, hi) in _LIMITS[ex].items():
            try:
                v = int(cur.get(key))
            except (TypeError, ValueError):
                v = base[key]
            cur[key] = v if lo <= v <= hi else base[key]
        for key in _STR.get(ex, ()):
            v = str(cur.get(key) or "").strip()
            cur[key] = v[:300] if v and "\n" not in v else base[key]
        if ex == "bash" and cur.get("address") not in SSH_ADDRESS:
            cur["address"] = base["address"]
        out[ex] = {k: cur[k] for k in base}
    return out


def get_settings(db: Session) -> dict[str, dict[str, Any]]:
    from app.models.app_setting import AppSetting

    try:
        row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    except Exception:  # noqa: BLE001
        db.rollback()
        return normalize(None)
    return normalize(row.value if row else None)


def set_settings(db: Session, patch: dict[str, Any]) -> dict[str, dict[str, Any]]:
    from app.models.app_setting import AppSetting

    row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    cur = normalize(row.value if row else None)
    for ex in EXECUTORS:
        if isinstance(patch.get(ex), dict):
            cur[ex] = {**cur[ex], **patch[ex]}
    value = normalize(cur)
    if row:
        row.value = value
    else:
        db.add(AppSetting(key=SETTINGS_KEY, value=value))
    db.commit()
    return value
