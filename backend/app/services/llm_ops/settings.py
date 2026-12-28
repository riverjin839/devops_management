"""K8S LLM OPS 설정 — AppSetting ``llm_ops.settings`` (UI-First, Settings ▸ AI·LLM ▸ LLM OPS).

저장값이 손상돼 있어도 기본값으로 되돌려 실행이 죽지 않게 한다(fail-safe).
LLM 프로필·용도별 라우팅(``ops_findings``·``ops_daily_report``)은 ``llm_settings`` 가 원천이다.
"""
from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

SETTINGS_KEY = "llm_ops.settings"

AUTO_TRIGGERS = ("off", "critical", "warning")
SEVERITIES = ("critical", "warning", "info")

DEFAULTS: dict[str, Any] = {
    # 자동 분석 — 인스펙터 정기 실행이 이 수준 이상 결과를 남기면 그 클러스터를 다시 분석한다.
    "auto_analyze": "warning",
    "auto_debounce_minutes": 30,          # 같은 클러스터 자동 분석 최소 간격
    # 분석 입력 — 최근 N시간 결과.
    "window_hours": 24,
    "min_severity": "warning",            # 이 수준 미만 signal 은 분석 입력에서 뺀다
    "max_signals": 80,                    # 프롬프트에 넣을 signal 상한(나머지는 개수만)
    "use_wiki": True,                     # 근거 검색(LLM 위키·업무 가이드·운영 노트)
    "rag_k": 6,
    # 운영 점검 리포트.
    "report_enabled": True,
    "report_cron": "30 7 * * *",
    "report_timezone": "Asia/Seoul",
    "report_per_cluster": True,           # 클러스터별 리포트도 만든다(전체 1건은 항상)
    "report_analyze_first": True,         # 리포트 전에 클러스터별 AI 진단을 새로 돌린다
    "carryover_days": 3,                  # 이 일수 이상 열린 이슈를 「미해결」로 표시
    "notify_in_app": True,                # 리포트 생성 시 관리자에게 앱 알림
    # 위키.
    "wiki_compile_on_sync": True,         # 동기화 뒤 관련 위키 페이지 갱신 제안을 만든다
    "wiki_feedback_on_resolve": True,     # 이슈를 「해결됨」으로 바꾸면 위키 변경 제안을 만든다
}

_INT_LIMITS = {"auto_debounce_minutes": (1, 1440), "window_hours": (1, 168), "max_signals": (10, 300),
               "rag_k": (0, 20), "carryover_days": (1, 60)}
_BOOLS = ("use_wiki", "report_enabled", "report_per_cluster", "report_analyze_first", "notify_in_app",
          "wiki_compile_on_sync", "wiki_feedback_on_resolve")


def normalize(stored: Any) -> dict[str, Any]:
    merged = {**DEFAULTS, **(stored if isinstance(stored, dict) else {})}
    for key, (lo, hi) in _INT_LIMITS.items():
        try:
            val = int(merged.get(key))
        except (TypeError, ValueError):
            val = DEFAULTS[key]
        merged[key] = val if lo <= val <= hi else DEFAULTS[key]
    for key in _BOOLS:
        merged[key] = bool(merged.get(key))
    if merged.get("auto_analyze") not in AUTO_TRIGGERS:
        merged["auto_analyze"] = DEFAULTS["auto_analyze"]
    if merged.get("min_severity") not in SEVERITIES:
        merged["min_severity"] = DEFAULTS["min_severity"]
    cron = str(merged.get("report_cron") or "").strip()
    if not _valid_cron(cron):
        cron = DEFAULTS["report_cron"]
    merged["report_cron"] = cron
    tz = str(merged.get("report_timezone") or "").strip()
    merged["report_timezone"] = tz if _valid_tz(tz) else DEFAULTS["report_timezone"]
    return {k: merged[k] for k in DEFAULTS}


def _valid_cron(expr: str) -> bool:
    if not expr:
        return False
    try:
        from croniter import croniter
        return bool(croniter.is_valid(expr))
    except Exception:  # noqa: BLE001
        return False


def _valid_tz(name: str) -> bool:
    if not name:
        return False
    try:
        from zoneinfo import ZoneInfo
        ZoneInfo(name)
        return True
    except Exception:  # noqa: BLE001
        return False


def validate_patch(patch: dict[str, Any]) -> list[str]:
    """화면 저장 값 검증 — 문제 목록(빈 목록이면 통과)."""
    errors: list[str] = []
    if "report_cron" in patch and not _valid_cron(str(patch["report_cron"] or "")):
        errors.append("report_cron 이 올바른 cron 식이 아닙니다.")
    if "report_timezone" in patch and not _valid_tz(str(patch["report_timezone"] or "")):
        errors.append("report_timezone 이 올바른 시간대 이름이 아닙니다.")
    if "auto_analyze" in patch and patch["auto_analyze"] not in AUTO_TRIGGERS:
        errors.append(f"auto_analyze 는 {' | '.join(AUTO_TRIGGERS)} 중 하나여야 합니다.")
    if "min_severity" in patch and patch["min_severity"] not in SEVERITIES:
        errors.append(f"min_severity 는 {' | '.join(SEVERITIES)} 중 하나여야 합니다.")
    for key, (lo, hi) in _INT_LIMITS.items():
        if key in patch:
            try:
                v = int(patch[key])
            except (TypeError, ValueError):
                errors.append(f"{key} 는 정수여야 합니다.")
                continue
            if not lo <= v <= hi:
                errors.append(f"{key} 는 {lo:,}~{hi:,} 사이여야 합니다.")
    return errors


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
    value = normalize({**prev, **{k: v for k, v in patch.items() if k in DEFAULTS}})
    if row is None:
        row = AppSetting(key=SETTINGS_KEY, value=value)
        db.add(row)
    else:
        row.value = value
    db.commit()
    return value


# 디스패처 앵커(마지막 리포트 cron 실행 시각)는 설정과 분리해 둔다 — 설정 저장이 앵커를 덮지 않게.
STATE_KEY = "llm_ops.state"


def get_state(db: Session) -> dict[str, Any]:
    from app.models.app_setting import AppSetting

    try:
        row = db.query(AppSetting).filter(AppSetting.key == STATE_KEY).first()
    except Exception:  # noqa: BLE001
        db.rollback()
        return {}
    return dict(row.value) if row and isinstance(row.value, dict) else {}


def set_state(db: Session, patch: dict[str, Any]) -> dict[str, Any]:
    from app.models.app_setting import AppSetting

    row = db.query(AppSetting).filter(AppSetting.key == STATE_KEY).first()
    value = {**(row.value if row and isinstance(row.value, dict) else {}), **patch}
    if row is None:
        db.add(AppSetting(key=STATE_KEY, value=value))
    else:
        row.value = value
    db.commit()
    return value
