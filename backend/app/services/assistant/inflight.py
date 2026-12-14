"""사용자별 동시 대화(답 생성) 상한 — AI 어시스턴트·떠 있는 챗봇 공용.

왜 필요한가: LLM 호출은 프로필 세마포어(기본 2)로 줄을 세우지만, 줄을 선 요청도 HTTP 연결과
(조사 중이면) DB 세션을 계속 쥐고 있다. 한 사용자가 대화를 옮겨 가며 질문을 쌓으면 DB 커넥션 풀이
바닥나 앱 전체가 멈추고, 다른 사용자의 질문이 그 사람 줄 뒤에 선다. 그래서 사용자당 동시에 진행 중인
답 수를 묶는다(넘치면 429 — 하나가 끝나면 다시 보낸다).

- 상한은 AppSetting ``assistant.limits`` ``{"max_concurrent_per_user": N}``(기본 3, 1~10).
- 슬롯은 Redis ZSET(``agentchat:inflight:{user}``, 점수=만료 시각) — 여러 백엔드 레플리카가 같은 수를 본다.
  응답이 끊겨 반납하지 못한 슬롯은 ``HOLD_SEC`` 뒤 자동 회수된다.
- Redis 가 없으면 프로세스 안 카운터로 센다(레플리카별) — 상한이 아예 꺼지지는 않는다.
"""
from __future__ import annotations

import logging
import threading
import time
import uuid
from collections import defaultdict
from typing import Any, Optional

from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)

SETTINGS_KEY = "assistant.limits"
DEFAULT_MAX = 3
HOLD_SEC = 15 * 60          # 한 답이 이보다 오래 걸리면 슬롯을 회수한다(스트림이 비정상 종료된 경우 대비)

_local: dict[str, dict[str, float]] = defaultdict(dict)
_lock = threading.Lock()


def max_concurrent(db: Session) -> int:
    from app.models.app_setting import AppSetting

    try:
        row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    except Exception:  # noqa: BLE001
        db.rollback()
        row = None
    raw = row.value if row and isinstance(row.value, dict) else {}
    try:
        n = int(raw.get("max_concurrent_per_user") or DEFAULT_MAX)
    except (TypeError, ValueError):
        n = DEFAULT_MAX
    return max(1, min(n, 10))


def _redis() -> Any:
    from app.services.tenant_concurrency import _default_redis

    try:
        return _default_redis()
    except Exception:  # noqa: BLE001
        return None


def acquire(user_key: str, limit: int, redis_client: Any = None) -> Optional[str]:
    """슬롯을 얻으면 토큰, 상한이면 None."""
    token = uuid.uuid4().hex
    now = time.time()
    r = redis_client if redis_client is not None else _redis()
    if r:
        key = f"agentchat:inflight:{user_key}"
        try:
            pipe = r.pipeline()
            pipe.zremrangebyscore(key, 0, now)
            pipe.zadd(key, {token: now + HOLD_SEC})
            pipe.zcard(key)
            pipe.expire(key, HOLD_SEC)
            _, _, count, _ = pipe.execute()
            if int(count) > limit:
                r.zrem(key, token)
                return None
            return f"r:{token}"
        except Exception as exc:  # noqa: BLE001 — Redis 장애는 프로세스 카운터로
            logger.warning("agentchat inflight redis 실패 — 프로세스 카운터로 셉니다: %s", exc)
    with _lock:
        slots = _local[user_key]
        for t, exp in list(slots.items()):
            if exp <= now:
                slots.pop(t, None)
        if len(slots) >= limit:
            return None
        slots[token] = now + HOLD_SEC
    return f"l:{token}"


def release(user_key: str, token: Optional[str], redis_client: Any = None) -> None:
    if not token:
        return
    kind, _, raw = token.partition(":")
    if kind == "r":
        r = redis_client if redis_client is not None else _redis()
        if r:
            try:
                r.zrem(f"agentchat:inflight:{user_key}", raw)
            except Exception:  # noqa: BLE001
                pass
        return
    with _lock:
        _local[user_key].pop(raw, None)
