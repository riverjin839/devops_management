"""DEVOPS AI ASSISTANT 답 평가 — 기능(스킬)별 집계와 아쉬워요 목록.

평가는 답 메시지(``agent_messages``)의 열이다 — 질문·기능·모델·조사 과정이 같은 행/대화에 이미 있어
따로 추적 테이블을 두지 않는다. 목록의 「실패 걸음」(도구가 데이터를 못 가져온 걸음 수)으로 수집 문제와
지침·모델 문제를 1차로 가른다.
"""
from __future__ import annotations

import uuid
from collections import Counter
from datetime import datetime, timedelta
from typing import Any, Optional

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.agent_conversation import AgentConversation, AgentMessage

# 아쉬워요 사유 — 화면 칩과 같은 키. 순서 = 화면 순서.
FEEDBACK_REASONS: dict[str, str] = {
    "no_evidence": "근거 부족",
    "wrong": "틀린 내용",
    "misread": "질문 오해",
    "slow": "느림",
    "other": "기타",
}

MAX_DAYS = 365


def reasons_list() -> list[dict[str, str]]:
    """화면용 — 목록으로 준다(응답 키는 camelCase 로 바뀌므로 사유 키를 딕셔너리 키로 쓰지 않는다)."""
    return [{"key": k, "label": v} for k, v in FEEDBACK_REASONS.items()]


def _since(days: int) -> datetime:
    return datetime.utcnow() - timedelta(days=max(1, min(int(days or 30), MAX_DAYS)))


def summary(db: Session, skill_ids: list[uuid.UUID], days: int = 30) -> dict[str, dict[str, Any]]:
    """기능 id → {up, down, top_reason, top_reason_count} (평가가 있는 기능만)."""
    if not skill_ids:
        return {}
    rows = (
        db.query(AgentMessage.skill_id, AgentMessage.feedback, AgentMessage.feedback_reason, func.count())
        .filter(AgentMessage.skill_id.in_(skill_ids), AgentMessage.feedback.isnot(None),
                AgentMessage.feedback_at >= _since(days))
        .group_by(AgentMessage.skill_id, AgentMessage.feedback, AgentMessage.feedback_reason)
        .all()
    )
    out: dict[str, dict[str, Any]] = {}
    reasons: dict[str, Counter] = {}
    for sid, rating, reason, n in rows:
        d = out.setdefault(str(sid), {"up": 0, "down": 0, "top_reason": None, "top_reason_count": 0})
        if rating in ("up", "down"):
            d[rating] += int(n)
        if rating == "down" and reason:
            reasons.setdefault(str(sid), Counter())[reason] += int(n)
    for sid, c in reasons.items():
        reason, n = c.most_common(1)[0]
        out[sid]["top_reason"], out[sid]["top_reason_count"] = reason, n
    return out


def _failed_steps(steps: Any) -> int:
    return sum(1 for s in (steps or []) if isinstance(s, dict) and s.get("status") == "error")


def down_list(db: Session, skill_id: uuid.UUID, *, viewer: str, admin: bool, days: int = 30,
              limit: int = 100) -> list[dict[str, Any]]:
    """그 기능의 아쉬워요 답 — 최근 순. 질문은 같은 대화에서 그 답 바로 앞의 사용자 메시지.

    남의 대화는 열 수 없으므로(대화는 주인만) 답 본문·조사 과정을 함께 돌려 행을 펼쳐 보게 한다.
    실제 명령(cmd)은 관리자에게만.
    """
    rows = (
        db.query(AgentMessage, AgentConversation.username)
        .join(AgentConversation, AgentConversation.id == AgentMessage.conversation_id)
        .filter(AgentMessage.skill_id == skill_id, AgentMessage.feedback == "down",
                AgentMessage.feedback_at >= _since(days))
        .order_by(AgentMessage.feedback_at.desc())
        .limit(max(1, min(limit, 500)))
        .all()
    )
    out = []
    for m, username in rows:
        q: Optional[AgentMessage] = (
            db.query(AgentMessage)
            .filter(AgentMessage.conversation_id == m.conversation_id, AgentMessage.role == "user",
                    AgentMessage.created_at <= m.created_at, AgentMessage.id != m.id)
            .order_by(AgentMessage.created_at.desc())
            .first()
        )
        out.append({
            "message_id": str(m.id),
            "conversation_id": str(m.conversation_id),
            "username": username,
            "question": (q.content if q else "")[:300],
            "reason": m.feedback_reason,
            "note": m.feedback_note,
            "failed_steps": _failed_steps(m.steps),
            "answer": (m.content or "")[:4000],
            "steps": [s if admin else {k: v for k, v in s.items() if k != "cmd"}
                      for s in (m.steps or []) if isinstance(s, dict)],
            "mine": username == viewer,
            "model": m.model,
            "at": m.feedback_at.isoformat() if m.feedback_at else None,
        })
    return out
