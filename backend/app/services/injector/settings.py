"""실행기 설정 — AppSetting ``injector.executors`` (EXECUTOR 탭에서 고친다). 자격증명은 여기에 없다.

파드 exec 와 K8S API 쓰기는 범위가 넓어 꺼진 채로 시작한다.
"""
from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

SETTINGS_KEY = "injector.executors"
EXECUTOR_LABEL = {"bash": "Bash", "ansible": "Ansible", "pod_exec": "Pod exec", "k8s_api": "K8S API"}
NODE_EXECUTORS = ("bash", "ansible")

DEFAULTS: dict[str, dict[str, Any]] = {
    "bash": {"enabled": True, "address": "internal_ip", "connect_timeout": 8},
    "ansible": {"enabled": True, "binary": "ansible-playbook", "forks": 10},
    "pod_exec": {"enabled": False, "namespaces": ""},
    "k8s_api": {"enabled": False},
}
_INTS = {"connect_timeout": (1, 60), "forks": (1, 50)}


def normalize(stored: Any) -> dict[str, dict[str, Any]]:
    src = stored if isinstance(stored, dict) else {}
    out: dict[str, dict[str, Any]] = {}
    for ex, base in DEFAULTS.items():
        saved = src.get(ex) if isinstance(src.get(ex), dict) else {}
        cur = {k: saved.get(k, v) for k, v in base.items()}
        cur["enabled"] = bool(cur["enabled"])
        for key, value in cur.items():
            if key in _INTS:
                lo, hi = _INTS[key]
                cur[key] = value if isinstance(value, int) and lo <= value <= hi else base[key]
            elif isinstance(base[key], str):
                cur[key] = str(value or "").strip()[:500]
        if ex == "bash" and cur["address"] not in ("internal_ip", "name"):
            cur["address"] = base["address"]
        if ex == "ansible" and not cur["binary"]:
            cur["binary"] = base["binary"]
        out[ex] = cur
    return out


def get_settings(db: Session) -> dict[str, dict[str, Any]]:
    from app.models.app_setting import AppSetting

    row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    return normalize(row.value if row else None)


def set_settings(db: Session, patch: dict[str, Any]) -> dict[str, dict[str, Any]]:
    from app.models.app_setting import AppSetting

    row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    cur = normalize(row.value if row else None)
    value = normalize({ex: {**cur[ex], **(patch.get(ex) if isinstance(patch.get(ex), dict) else {})} for ex in DEFAULTS})
    if row:
        row.value = value
    else:
        db.add(AppSetting(key=SETTINGS_KEY, value=value))
    db.commit()
    return value


def allowed_namespaces(cfg: dict[str, Any]) -> list[str]:
    return [n.strip() for n in (cfg.get("namespaces") or "").replace("\n", ",").split(",") if n.strip()]
