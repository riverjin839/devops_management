"""노드 인스펙터 설정 — AppSetting ``node_inspector.settings`` (UI-First).

검사별 기준값은 검사 정의 행(``node_inspect_checks``)이 들고 있고, 여기에는 실행 전체에 걸리는 값만 둔다.
저장값이 손상돼 있어도 기본값으로 되돌려 실행이 죽지 않게 한다(fail-safe).
"""
from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

SETTINGS_KEY = "node_inspector.settings"

COMPARE_BY = ("role", "all")
AGENT_STATES = ("reporting", "late", "offline", "unknown")

DEFAULTS: dict[str, Any] = {
    # 노드 간 비교(다수결) 묶음 — role: K8S 역할 라벨(control-plane·gpu·worker …)별, all: 클러스터 전체 한 묶음.
    "compare_by": "role",
    # 다수결로 '다른 노드'를 판정할 최소 묶음 크기. 이보다 작은 묶음은 이탈 판정을 하지 않는다(2대면 누가 다른지 모름).
    "min_group_size": 3,
    # 에이전트 보고를 사실로 인정할 상태 — 여기 없는 상태(무응답 등)의 노드는 에이전트 검사에서 '수집 실패'.
    "agent_ok_states": ["reporting", "late"],
    # 이력 탭·직전 대비 비교에 쓰는 최근 실행 수.
    "history_limit": 30,
    # ── SSH 묶음 수집 ──
    # 접속 주소: internal_ip(K8S InternalIP, 없으면 에이전트 host_ip) | name(노드 이름을 DNS 로).
    "ssh_address": "internal_ip",
    "ssh_parallel": 10,           # 동시에 접속할 노드 수
    "ssh_connect_timeout": 8,     # 접속 제한(초)
    "ssh_exec_timeout": 120,      # 노드 1대 묶음 스크립트 전체 제한(초)
    "ssh_section_timeout": 30,    # 검사 구간 1개 제한(초, 노드에 timeout 명령이 있을 때)
    "ssh_peer_max": 100,          # 대상이 이 수+1대 이하면 노드마다 다른 노드 전부를 풀어 본다
    "gate_max_age_hours": 24,     # 업그레이드 전 게이트 — 마지막 검사가 이보다 오래되면 다시 검사
    "pair_sample": 8,             # 그보다 많으면 이름순 고리에서 앞뒤 이웃 이만큼만(결정적 표본 — 재실행해도 같은 쌍)
}

SSH_ADDRESS = ("internal_ip", "name")

_LIMITS = {"min_group_size": (2, 50), "history_limit": (5, 200), "ssh_parallel": (1, 50),
           "ssh_connect_timeout": (1, 60), "ssh_exec_timeout": (10, 900), "ssh_section_timeout": (5, 300),
           "ssh_peer_max": (0, 2000), "pair_sample": (1, 200), "gate_max_age_hours": (1, 720)}


def normalize(stored: Any) -> dict[str, Any]:
    merged = {**DEFAULTS, **(stored if isinstance(stored, dict) else {})}
    for key, (lo, hi) in _LIMITS.items():
        try:
            val = int(merged.get(key))
        except (TypeError, ValueError):
            val = DEFAULTS[key]
        merged[key] = val if lo <= val <= hi else DEFAULTS[key]
    if merged.get("ssh_address") not in SSH_ADDRESS:
        merged["ssh_address"] = DEFAULTS["ssh_address"]
    if merged.get("compare_by") not in COMPARE_BY:
        merged["compare_by"] = DEFAULTS["compare_by"]
    states = merged.get("agent_ok_states")
    if not isinstance(states, list):
        states = DEFAULTS["agent_ok_states"]
    states = [s for s in states if s in AGENT_STATES]
    merged["agent_ok_states"] = states or list(DEFAULTS["agent_ok_states"])
    return {k: merged[k] for k in DEFAULTS}


def get_settings(db: Session) -> dict[str, Any]:
    from app.models.app_setting import AppSetting

    try:
        row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    except Exception:  # noqa: BLE001
        db.rollback()
        return normalize(None)
    return normalize(row.value if row else None)


def set_settings(db: Session, patch: dict[str, Any]) -> dict[str, Any]:
    from app.models.app_setting import AppSetting

    row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    prev = row.value if row and isinstance(row.value, dict) else {}
    merged = normalize({**prev, **{k: v for k, v in patch.items() if v is not None}})
    if row:
        row.value = merged
    else:
        db.add(AppSetting(key=SETTINGS_KEY, value=merged))
    db.commit()
    return get_settings(db)
