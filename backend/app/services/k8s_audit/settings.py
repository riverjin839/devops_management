"""권장 설정 점검 설정 — AppSetting ``k8s_audit.settings`` (UI-First, 인스펙터 「권장 설정 점검」 ▸ 규칙에서 고친다).

제외 네임스페이스·끈 규칙은 설치마다 다르므로 코드가 아니라 여기 둔다. 손상된 저장값은 기본값으로 되돌린다(fail-safe).
"""
from __future__ import annotations

import re
from typing import Any

from sqlalchemy.orm import Session

SETTINGS_KEY = "k8s_audit.settings"
DEFAULTS: dict[str, Any] = {
    "excluded_namespaces": ["kube-system", "kube-public", "kube-node-lease"],
    "disabled_rules": [],
}
_NS_RE = re.compile(r"^[a-z0-9]([-a-z0-9]*[a-z0-9])?$")


def normalize(stored: Any, rule_keys: frozenset[str]) -> dict[str, Any]:
    src = stored if isinstance(stored, dict) else {}
    ns = src.get("excluded_namespaces", DEFAULTS["excluded_namespaces"])
    rules = src.get("disabled_rules", DEFAULTS["disabled_rules"])
    ns = [n for n in ns if isinstance(n, str) and len(n) <= 63 and _NS_RE.match(n)] if isinstance(ns, list) else []
    rules = [r for r in rules if r in rule_keys] if isinstance(rules, list) else []
    return {"excluded_namespaces": sorted(set(ns)), "disabled_rules": sorted(set(rules))}


def get_settings(db: Session, rule_keys: frozenset[str]) -> dict[str, Any]:
    from app.models.app_setting import AppSetting

    try:
        row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    except Exception:  # noqa: BLE001
        db.rollback()
        return normalize(None, rule_keys)
    return normalize(row.value if row else None, rule_keys)


def set_settings(db: Session, patch: dict[str, Any], rule_keys: frozenset[str]) -> dict[str, Any]:
    from app.models.app_setting import AppSetting

    row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    value = normalize({**normalize(row.value if row else None, rule_keys), **patch}, rule_keys)
    if row:
        row.value = value
    else:
        db.add(AppSetting(key=SETTINGS_KEY, value=value))
    db.commit()
    return value
