"""서비스 구성 설정 버전의 날짜 이름 — 사용자에게 보이는 버전 이름은 저장 시각(``YYYYMMDD-HH:MM``)이다.

내부 키는 그대로 ``version_no``(범위 안 1씩 증가하는 순번)다. 저장 충돌 검사(base_version_no)·적용 실행 이력·
노드 백업 파일 이름(``*.pep-bak-v{n}``)이 이 순번을 쓰므로 바꾸지 않고, 화면·실행 로그·알람 문구만 이름을 쓴다.

- 이름은 저장할 때 한 번 정하고 바꾸지 않는다(적용 시각은 ``applied_at`` 이 따로 들고 있다).
- 시간대는 적용 설정(AppSetting ``service_config.settings``)의 ``version_tz``(기본 Asia/Seoul) — 화면에서 바꾼다.
- 같은 범위(클러스터·서비스·그룹)에 같은 분 이름이 이미 있으면 ``.2``, ``.3`` … 을 붙인다.
- 이름이 없는(마이그레이션 전) 행은 ``V{n}`` 으로 보인다.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Iterable, Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

DEFAULT_TZ = "Asia/Seoul"
LABEL_FORMAT = "%Y%m%d-%H:%M"
# 마이그레이션 백필(PostgreSQL to_char) — LABEL_FORMAT 과 같은 모양이어야 한다.
PG_LABEL_FORMAT = "YYYYMMDD-HH24:MI"


def valid_tz(name: Any) -> bool:
    if not isinstance(name, str) or not name or len(name) > 64:
        return False
    try:
        ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError):
        return False
    return True


def _zone(tz: Optional[str]) -> ZoneInfo:
    return ZoneInfo(tz if valid_tz(tz) else DEFAULT_TZ)


def make_label(created_at: datetime, tz: Optional[str], taken: Iterable[Optional[str]] = ()) -> str:
    """``created_at``(naive = UTC) → ``YYYYMMDD-HH:MM``. ``taken`` 에 이미 있으면 ``.2`` 부터 붙인다."""
    dt = created_at if created_at.tzinfo else created_at.replace(tzinfo=timezone.utc)
    base = dt.astimezone(_zone(tz)).strftime(LABEL_FORMAT)
    used = {t for t in taken if t}
    if base not in used:
        return base
    n = 2
    while f"{base}.{n}" in used:
        n += 1
    return f"{base}.{n}"


def label_of(v: Any) -> Optional[str]:
    """버전 행(또는 실행 행) → 보이는 이름. 이름이 없으면 ``V{n}``, 순번도 없으면 None."""
    if v is None:
        return None
    lbl = getattr(v, "version_label", None)
    if lbl:
        return lbl
    no = getattr(v, "version_no", None)
    return f"V{no}" if no else None


def display(label: Optional[str], version_no: Optional[int]) -> str:
    """로그·알람 문구용 — 이름이 있으면 이름, 없으면 ``V{n}``."""
    if label:
        return label
    return f"V{version_no}" if version_no else "기준 없음"


def plan_name(plan: dict[str, Any]) -> str:
    """적용 계획 → 실행 로그 시작 줄의 버전 표기. 기준 버전이 있으면 노드 백업 파일 접미사(순번)와의 대응을 덧붙인다."""
    name = display(plan.get("version_label"), plan.get("version_no"))
    base_no = plan.get("baseline_version_no")
    if not base_no:
        return name
    return f"{name} (기준 {display(plan.get('baseline_version_label'), base_no)} — 노드 백업 접미사 .pep-bak-v{base_no})"
