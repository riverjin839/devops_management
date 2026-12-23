"""자동 AI 진단 — 인스펙터 정기 실행 결과가 설정 수준 이상이면 그 클러스터 분석을 llm 큐에 넣는다.

- 설정 ``auto_analyze``(off|critical|warning) · ``auto_debounce_minutes`` (AppSetting ``llm_ops.settings``).
- 디바운스는 Redis ``SET NX EX`` — Redis 가 없으면 보내지 않는다(무제한 LLM 호출보다 보수적으로).
- 절대 raise 하지 않는다. 반환: disabled | below | debounced | queued | error
"""
from __future__ import annotations

import logging

from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)

RANK = {"healthy": 0, "pending": 0, "info": 1, "warning": 2, "critical": 3}


def maybe_enqueue_analysis(db: Session, cluster_id, status: str) -> str:
    try:
        from app.services.llm_ops.settings import get_settings

        cfg = get_settings(db)
        mode = cfg["auto_analyze"]
        if mode == "off":
            return "disabled"
        if RANK.get(str(status), 0) < RANK[mode]:
            return "below"
        from app.services.observability.analysis_hook import _get_redis

        client = _get_redis()
        if not client:
            return "debounced"
        key = f"llm-ops:auto:{cluster_id}"
        if not client.set(key, "1", nx=True, ex=int(cfg["auto_debounce_minutes"]) * 60):
            return "debounced"
        from app.celery_app import run_llm_ops_analysis

        run_llm_ops_analysis.apply_async(args=[str(cluster_id)], kwargs={"trigger": "auto"}, queue="llm")
        return "queued"
    except Exception as exc:  # noqa: BLE001
        logger.warning("LLM OPS 자동 분석 enqueue 실패 (%s)", exc)
        return "error"
