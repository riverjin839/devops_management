"""노드 상태 판정 규칙·알림 설정 — AppSetting ``node_health.settings`` (UI-First)."""
from __future__ import annotations

from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models.app_setting import AppSetting

SETTINGS_KEY = "node_health.settings"
ROLES = ("admin", "operator", "viewer")
REPEAT_LIMITS = (1, 10)
GROUP_LIMITS = (2, 1000)
VALUE_LIMITS = (1, 10000)

RULES: dict[str, dict[str, Any]] = {
    "heartbeat": {"name": "에이전트 무응답", "unit": "회", "warn": 3, "crit": 5,
                  "help": "보고 주기를 연달아 몇 번 놓쳤는지. 주기가 15초면 3회는 45초입니다. 모든 노드가 한꺼번에 끊기면 PEP 수신 문제로 보고 한 건만 알립니다."},
    "k8s": {"name": "K8S NotReady", "unit": "분", "warn": None, "crit": 1,
            "help": "K8S 가 노드를 Ready 로 보지 않은 시간."},
    "agent": {"name": "에이전트 없음", "unit": "분", "warn": 10, "crit": None,
              "help": "K8S 에는 있는데 노드 에이전트가 한 번도 보고하지 않은 시간."},
    "param": {"name": "커널 기준 위반", "unit": "건", "warn": 1, "crit": 1,
              "help": "OS 파라미터 감시 규칙을 어긴 수. 위험은 심각도가 「심각」인 규칙만 셉니다."},
    "metric": {"name": "메트릭 기준", "unit": "", "warn": None, "crit": None,
               "help": "메트릭마다 정한 경고·위험 기준을 연속으로 넘을 때. 기준과 알림 여부는 메트릭 탭에서 고칩니다."},
    "config": {"name": "설정 변경", "unit": "건", "warn": 1, "crit": None,
               "help": "containerd·kubelet 설정 파일에서 한 번에 바뀐 항목 수. 노드 상태는 바꾸지 않고 기록과 알림만 남기며, PEP 에서 적용한 변경은 알리지 않습니다."},
}
DEFAULTS: dict[str, Any] = {
    # 처음에는 기록만 한다 — 며칠 보고 기준을 맞춘 뒤 화면에서 켠다
    "alerts_enabled": False,
    "roles": ["admin", "operator"],
    "repeat": 3,
    "group_min": 3,
}


def level_of(rule: dict[str, Any], warn_value: float, crit_value: Optional[float] = None) -> Optional[str]:
    crit_value = warn_value if crit_value is None else crit_value
    if rule["crit"] is not None and crit_value >= rule["crit"]:
        return "critical"
    return "warning" if rule["warn"] is not None and warn_value >= rule["warn"] else None


def _int(value: Any, limits: tuple[int, int], default: Any) -> Any:
    return value if isinstance(value, int) and not isinstance(value, bool) and limits[0] <= value <= limits[1] else default


def _normalize(stored: Any) -> dict[str, Any]:
    src = stored if isinstance(stored, dict) else {}
    saved = src.get("rules") if isinstance(src.get("rules"), dict) else {}
    roles = [r for r in ROLES if r in (src.get("roles") or DEFAULTS["roles"])]
    rules = {}
    for key, spec in RULES.items():
        r = {"enabled": True, "warn": spec["warn"], "crit": spec["crit"], **(saved.get(key) or {})}
        rules[key] = {"enabled": bool(r["enabled"]), "warn": _int(r["warn"], VALUE_LIMITS, None), "crit": _int(r["crit"], VALUE_LIMITS, None)}
    return {
        "alerts_enabled": bool(src.get("alerts_enabled", DEFAULTS["alerts_enabled"])),
        "roles": roles or DEFAULTS["roles"],
        "repeat": _int(src.get("repeat"), REPEAT_LIMITS, DEFAULTS["repeat"]),
        "group_min": _int(src.get("group_min"), GROUP_LIMITS, DEFAULTS["group_min"]),
        "rules": rules,
    }


def _row(db: Session) -> AppSetting | None:
    return db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()


def get_settings(db: Session) -> dict[str, Any]:
    row = _row(db)
    return _normalize(row.value if row else None)


def set_settings(db: Session, value: dict[str, Any]) -> dict[str, Any]:
    for key, r in value["rules"].items():
        if key not in RULES:
            raise ValueError(f"없는 규칙입니다: {key}")
        # 커널 기준은 경고가 전체 위반 수, 위험이 심각 위반 수라 서로 견주지 않는다
        if key != "param" and r["warn"] is not None and r["crit"] is not None and r["warn"] > r["crit"]:
            raise ValueError(f"{RULES[key]['name']} — 경고가 위험보다 크면 안 됩니다")
    clean = _normalize(value)
    row = _row(db)
    if row:
        row.value = clean
    else:
        db.add(AppSetting(key=SETTINGS_KEY, value=clean))
    db.commit()
    return clean


def describe(cfg: dict[str, Any]) -> dict[str, Any]:
    """화면용 — 규칙마다 이름·단위·설명을 붙인다."""
    return {**cfg, "rules": [{"key": k, **{f: spec[f] for f in ("name", "unit", "help")}, **cfg["rules"][k]} for k, spec in RULES.items()]}
