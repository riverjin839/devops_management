"""DEVOPS AI ASSISTANT 답 품질 — 근거 번호 정리·도구 실패 시 추측 금지 규칙·답 평가·기능별 집계."""
import uuid
from types import SimpleNamespace as NS

import pytest

from app.services.assistant import runner


def _steps(*statuses):
    return [{"i": i, "tool": "t", "target": "", "status": st, "summary": "", "ms": 1} for i, st in enumerate(statuses, 1)]


# ── 근거 번호 ─────────────────────────────────────────────────────────

def test_sanitize_citations_drops_missing_and_failed_steps():
    steps = _steps("ok", "error", "empty", "skipped")
    text = "노드 NotReady [1]. 디스크 95% [2]. 이벤트 없음 [3]. 반복 [4]. 없는 걸음 [9]. 둘 [1][3]."
    assert runner.sanitize_citations(text, steps) == "노드 NotReady [1]. 디스크 95% . 이벤트 없음 [3]. 반복 . 없는 걸음 . 둘 [1][3]."


def test_sanitize_citations_keeps_code_and_links():
    steps = _steps("ok")
    text = "배열 `a[2]` 과\n```\nx = b[5]\n```\n링크 [2](http://x) 와 [2]"
    out = runner.sanitize_citations(text, steps)
    assert "`a[2]`" in out and "x = b[5]" in out and "[2](http://x)" in out
    assert out.endswith("와 ")


def test_sanitize_citations_accepts_step_objects():
    inv = runner.Investigation(steps=[runner.Step(index=1, tool="t", args={}, status="ok")])
    assert runner.sanitize_citations("a [1] b [2]", inv.steps) == "a [1] b "


# ── 도구 실패 시 추측 금지 ────────────────────────────────────────────

def test_answer_prompt_names_failed_steps_and_forbids_guessing():
    inv = runner.Investigation(steps=[
        runner.Step(index=1, tool="k8s_nodes", args={}, status="ok", summary="노드 6"),
        runner.Step(index=2, tool="promql", args={}, target="disk", status="error", summary="시간 초과 5s"),
        runner.Step(index=3, tool="alarms", args={}, status="skipped", summary="같은 호출 반복 — 건너뜀"),
    ])
    p = runner.answer_prompt("질문", inv)
    assert "[2] promql disk" in p and "확인하지 못했다" in p
    assert "[3] alarms" not in p.split("가져오지 못했다")[1].split("\n")[0]   # 계획 실수는 데이터 실패가 아니다
    assert "[n]" in p and p.rstrip().endswith("질문")


def test_answer_prompt_without_failure_has_no_gap_rule():
    inv = runner.Investigation(steps=[runner.Step(index=1, tool="k8s_nodes", args={}, status="ok")])
    assert "가져오지 못했다" not in runner.answer_prompt("q", inv)
    assert runner.gaps(_steps("ok", "error", "skipped")) == [_steps("ok", "error", "skipped")[1]]


# ── 답 평가 API ───────────────────────────────────────────────────────

@pytest.fixture()
def seeded():
    from sqlalchemy import text

    from app.database import Base, SessionLocal, engine
    from app.main import _ensure_pgvector_extension
    from app.models.agent_conversation import AgentConversation, AgentMessage
    from app.models.assistant import AssistantSkill

    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    with engine.begin() as conn:  # 이전 실행에서 만든 테이블엔 새 컬럼이 없을 수 있다(운영은 _run_migrations)
        for col, typ in (("steps", "JSONB"), ("skill_id", "UUID"), ("feedback", "VARCHAR(8)"),
                         ("feedback_reason", "VARCHAR(32)"), ("feedback_note", "TEXT"), ("feedback_at", "TIMESTAMP")):
            conn.execute(text(f"ALTER TABLE agent_messages ADD COLUMN IF NOT EXISTS {col} {typ}"))
    s = SessionLocal()
    owner = f"fb-{uuid.uuid4().hex[:6]}"
    sk = AssistantSkill(slug=f"s{uuid.uuid4().hex[:8]}", label="장애 조사", scope="me", owner=owner,
                        tools=["alarms"], body="조사", version=1)
    s.add(sk)
    s.flush()
    conv = AgentConversation(username=owner, title="t")
    s.add(conv)
    s.flush()
    s.add(AgentMessage(conversation_id=conv.id, role="user", content="prod-a NotReady 원인"))
    s.flush()
    ans = AgentMessage(conversation_id=conv.id, role="assistant", content="답 [1]", skill_id=sk.id,
                       steps=[{"i": 1, "tool": "promql", "status": "error", "summary": "시간 초과", "cmd": "curl x"}])
    s.add(ans)
    s.commit()
    data = NS(owner=owner, skill_id=str(sk.id), conv_id=str(conv.id), msg_id=str(ans.id))
    s.close()
    yield data


def _client(username, role="viewer"):
    from fastapi.testclient import TestClient

    from app.auth.deps import get_current_user
    from app.main import app

    app.dependency_overrides[get_current_user] = lambda: NS(id=f"u-{username}", username=username, role=role)
    return TestClient(app)


def _done():
    from app.auth.deps import get_current_user
    from app.main import app

    app.dependency_overrides.pop(get_current_user, None)


def test_feedback_down_requires_reason_and_owner(seeded):
    try:
        c = _client(seeded.owner)
        url = f"/api/v1/agent/messages/{seeded.msg_id}/feedback"
        assert c.put(url, json={"rating": "down"}).status_code == 422
        r = c.put(url, json={"rating": "down", "reason": "no_evidence", "note": " 디스크? "})
        assert r.status_code == 200 and r.json()["feedback_note"] == "디스크?"
        msgs = c.get(f"/api/v1/agent/conversations/{seeded.conv_id}/messages").json()["data"]
        assert msgs[-1]["feedback"] == "down" and msgs[-1]["feedback_reason"] == "no_evidence"
        # 좋아요로 바꾸면 사유·메모는 지운다, None 이면 취소
        r = c.put(url, json={"rating": "up", "reason": "wrong", "note": "x"})
        assert r.json() == {"ok": True, "feedback": "up", "feedback_reason": None, "feedback_note": None}
        assert c.put(url, json={"rating": None}).json()["feedback"] is None
        _done()
        other = _client("someone-else")
        assert other.put(url, json={"rating": "up"}).status_code == 403
    finally:
        _done()


def test_skill_list_carries_feedback_and_down_list_is_restricted(seeded):
    try:
        c = _client(seeded.owner)
        c.put(f"/api/v1/agent/messages/{seeded.msg_id}/feedback", json={"rating": "down", "reason": "no_evidence"})
        rows = c.get("/api/v1/assistant/skills").json()["data"]
        fb = next(r for r in rows if r["id"] == seeded.skill_id)["feedback"]
        assert fb == {"up": 0, "down": 1, "top_reason": "no_evidence", "top_reason_count": 1}
        body = c.get(f"/api/v1/assistant/skills/{seeded.skill_id}/feedback").json()
        item = body["data"][0]
        assert item["question"] == "prod-a NotReady 원인" and item["failed_steps"] == 1 and item["mine"] is True
        assert "cmd" not in item["steps"][0]          # 작성자라도 관리자가 아니면 명령은 숨긴다
        assert {"key": "no_evidence", "label": "근거 부족"} in body["meta"]["reasons"]
        _done()
        admin = _client("root-admin", role="admin")
        assert admin.get(f"/api/v1/assistant/skills/{seeded.skill_id}/feedback").status_code in (200, 404)
    finally:
        _done()
