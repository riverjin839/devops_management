"""
AI Agent router — 챗봇 (멀티턴 대화 + RAG 근거 인용 + 정보요청 루프).

All endpoints are fail-safe: if the LLM is down the frontend receives
a structured response (never a 500) so the main dashboard keeps working.
분석/조언 전용 — 응답에는 실행 가능한 필드가 없다.
"""

import json
import logging
import uuid as _uuid
from typing import Any, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session

from app.auth.deps import get_current_user
from app.database import get_db
from app.models.agent_conversation import AgentConversation, AgentMessage
from app.models.user import User
from app.services.agent_service import agent_service
from app.services.llm import llm_service
from app.services.llm.service import llm_tenant_context
from app.services.tenant_scope import resolve_llm_tenant
from app.services.llm.response_parser import extract_info_requests

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/agent", tags=["agent"])

# 멀티턴 히스토리 프롬프트 예산 (문자) — 초과분은 오래된 메시지부터 버린다.
_HISTORY_CHAR_BUDGET = 6000
_MAX_HISTORY_MESSAGES = 12


# ── Request / Response schemas ────────────────────────────────────────

CONTEXT_MAX_CHARS = 100_000


class AgentChatRequest(BaseModel):
    query: str = Field(..., min_length=1, max_length=20000, description="User question (붙여넣은 로그 포함)")
    context: Optional[dict] = Field(default=None, description="Optional K8s context (cluster_name, pod_logs, …)")
    conversation_id: Optional[str] = Field(default=None, description="이어갈 대화 id (없으면 새 대화)")
    # DEVOPS AI ASSISTANT 화면(/assistant) — 켜면 읽기 전용 규칙·프로젝트 지침·기능(스킬) 본문을 프롬프트 앞에 붙인다.
    assistant: bool = Field(default=False, description="어시스턴트 화면에서 보낸 질문")
    skill: Optional[str] = Field(default=None, max_length=32, description="고른 기능 호출(slug)")
    project_id: Optional[str] = Field(default=None, description="어시스턴트 프로젝트 id")
    scope: Optional[dict] = Field(default=None, description="범위 {cluster_id, cluster_name, namespace}")
    investigate: bool = Field(default=True, description="어시스턴트 화면에서 읽기 도구로 먼저 조사할지(스트림 전용)")

    @field_validator("context")
    @classmethod
    def _cap_context(cls, v: Optional[dict]) -> Optional[dict]:
        # 첨부·붙여넣은 로그가 통째로 프롬프트에 들어간다 — 서버에서도 크기를 막는다(화면 상한 60,000자 + 여유).
        if v is not None and len(json.dumps(v, ensure_ascii=False, default=str)) > CONTEXT_MAX_CHARS:
            raise ValueError(f"context 가 너무 큽니다(최대 {CONTEXT_MAX_CHARS:,}자) — 첨부를 줄여 주세요")
        return v


class AgentChatResponse(BaseModel):
    status: str = Field(..., description="'ok' when LLM responded, 'offline' otherwise")
    answer: str = Field(..., description="LLM answer or fallback message")
    model: str = Field(default="", description="Model name (empty when offline)")
    conversation_id: Optional[str] = None
    citations: list[dict] = Field(default_factory=list, description="RAG 근거 인용")
    requests: list[dict] = Field(default_factory=list, description="AI 의 추가 정보 요청 (운영자가 제공)")
    retrieval: dict = Field(default_factory=dict, description="근거 검색 정보 — 검색어(재작성 여부)·검색 방식")


class AgentHealthResponse(BaseModel):
    status: str = Field(..., description="'online' or 'offline'")
    model: Optional[str] = Field(default=None, description="Configured model name")
    detail: Optional[str] = None


class AgentPullRequest(BaseModel):
    model: Optional[str] = Field(default=None, description="Model name to pull (defaults to configured model)")


class AgentPullResponse(BaseModel):
    status: str
    message: str


class AgentModelsResponse(BaseModel):
    status: str
    models: list[str] = []


class ConversationOut(BaseModel):
    id: str
    title: str
    project_id: Optional[str] = None
    created_at: str
    updated_at: str


class MessageOut(BaseModel):
    id: str
    role: str
    content: str
    citations: list[dict] = []
    requests: list[dict] = []
    steps: list[dict] = []   # 어시스턴트 조사 과정(도구 호출) — cmd 는 관리자에게만
    model: Optional[str] = None
    feedback: Optional[str] = None          # up | down — 대화 주인의 답 평가
    feedback_reason: Optional[str] = None
    feedback_note: Optional[str] = None
    created_at: str


# ── Helpers ───────────────────────────────────────────────────────────

def _get_owned_conversation(db: Session, conversation_id: str, user: User) -> AgentConversation:
    try:
        cid = _uuid.UUID(conversation_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="잘못된 대화 id 입니다.")
    conv = db.query(AgentConversation).filter(AgentConversation.id == cid).first()
    if conv is None:
        raise HTTPException(status_code=404, detail="대화를 찾을 수 없습니다.")
    if conv.username != user.username:
        raise HTTPException(status_code=403, detail="본인 대화만 접근할 수 있습니다.")
    return conv


def _recent_messages(db: Session, conv: AgentConversation) -> list[AgentMessage]:
    """최근 메시지 (최신부터, 최대 _MAX_HISTORY_MESSAGES)."""
    return (
        db.query(AgentMessage)
        .filter(AgentMessage.conversation_id == conv.id)
        .order_by(AgentMessage.created_at.desc())
        .limit(_MAX_HISTORY_MESSAGES)
        .all()
    )


def _history_block(db: Session, conv: AgentConversation, rows: Optional[list[AgentMessage]] = None,
                   summary: Optional[str] = None) -> str:
    """최근 메시지로 멀티턴 히스토리 블록 구성 (문자 예산 내). 요약 기억이 있으면 앞에 붙인다."""
    if rows is None:
        rows = _recent_messages(db, conv)
    lines: list[str] = []
    used = 0
    for m in rows:  # 최신부터 — 예산 초과 시 오래된 것 버림
        text = f"{'사용자' if m.role == 'user' else '어시스턴트'}: {m.content}"
        if used + len(text) > _HISTORY_CHAR_BUDGET:
            break
        lines.append(text)
        used += len(text)
    lines.reverse()
    out = []
    if summary:
        out.append("### 앞선 대화 요약\n" + summary)
    if lines:
        out.append("### 이전 대화\n" + "\n".join(lines))
    return "\n\n".join(out)


async def _retrieve_citations(db: Session, query: str, user: Optional[User] = None,
                              history: Optional[list[tuple[str, str]]] = None) -> tuple[list[dict], dict]:
    """근거 검색 — 이전 대화가 있으면 질문을 검색어로 재작성한다(설정). 반환 (citations, retrieval 정보)."""
    try:
        from app.services.chat_retrieval import retrieve_for_chat
        scope = None
        tscope = None
        if user is not None:
            # 온톨로지 이벤트 근거를 사용자 클러스터 가시 범위로 거른다(없으면 rag_service 의 fail-closed 기본).
            from app.services.cluster_access import ClusterScope, hidden_cluster_ids
            scope = ClusterScope(hidden_cluster_ids(db, user))
            # 가이드·업무 이력·운영 노트는 테넌트 가시 범위로 — auth.deps.get_tenant_scope 와 같은 판정.
            from app.services.tenant_scope import TenantScope, user_tenant_ids
            tscope = TenantScope(is_admin=user.role == "admin", tenant_ids=user_tenant_ids(db, user))
        return await retrieve_for_chat(db, query, history or [], k=3, cluster_scope=scope, tenant_scope=tscope)
    except Exception:  # noqa: BLE001  (RAG 실패가 챗을 막지 않게)
        return [], {}


def _resolve_conversation(db: Session, conversation_id: Optional[str], query: str, user: User,
                          project_id: Optional[str] = None) -> Optional[AgentConversation]:
    """대화 확보(지속성) — DB 장애 시에도 챗 자체는 동작해야 하므로 방어적으로."""
    try:
        if conversation_id:
            return _get_owned_conversation(db, conversation_id, user)
        from app.services.assistant.context import project_uuid

        conv = AgentConversation(username=user.username, title=query.strip()[:40] or "새 대화",
                                 project_id=project_uuid(project_id))
        db.add(conv)
        db.flush()
        return conv
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        logger.warning("대화 저장 불가 — 무기록 모드로 진행: %s", exc)
        return None


async def _build_chat_prompt(
    db: Session, conv: Optional[AgentConversation], query: str, context: Optional[dict],
    user: Optional[User] = None,
) -> tuple[str, list[dict], dict]:
    """히스토리 + RAG 참고자료 + 컨텍스트 + 질문을 하나의 프롬프트로 조립.

    반환: (prompt, citations, retrieval) — citations 는 그대로 응답/저장에 재사용한다.
    """
    parts: list[str] = []
    turns: list[tuple[str, str]] = []
    if conv is not None:
        try:
            rows = _recent_messages(db, conv)
            turns = [(m.role, m.content or "") for m in reversed(rows)]
            summary = await _conversation_summary(db, conv)
            history = _history_block(db, conv, rows, summary)
            if history:
                parts.append(history)
        except Exception:  # noqa: BLE001
            db.rollback()
    citations, retrieval = await _retrieve_citations(db, query, user, turns)
    if citations:
        from app.services.rag_service import build_reference_block
        parts.append(build_reference_block(citations))
        parts.append(
            "참고자료에 근거한 내용에는 [번호] 로 출처를 표기하고, "
            "참고자료에 없는 내용은 일반 지식임을 밝혀라."
        )
    parts.append(agent_service._build_prompt(query, context))
    return "\n\n".join(parts), citations, retrieval


async def _conversation_summary(db: Session, conv: AgentConversation) -> Optional[str]:
    """대화 요약 기억(설정 chat_memory.summarize) — 끄면 None. 최근 창 밖 대화만 요약한다."""
    from app.services.chat_retrieval import rag_options, refresh_summary
    if not rag_options(db)["summarize"]:
        return None
    total = db.query(AgentMessage).filter(AgentMessage.conversation_id == conv.id).count()
    if total <= _MAX_HISTORY_MESSAGES:
        return conv.summary
    return await refresh_summary(db, conv, total, _MAX_HISTORY_MESSAGES)


def _persist_turn(
    db: Session, conv: Optional[AgentConversation], query: str, answer: str,
    citations: list[dict], requests: list[dict], model: str, steps: Optional[list[dict]] = None,
    message_id: Optional[_uuid.UUID] = None, skill_id: Optional[_uuid.UUID] = None,
) -> Optional[str]:
    """사용자 질문 + 어시스턴트 응답을 메시지로 저장 (best-effort).

    ``message_id`` 를 주면 답 메시지 id 로 쓴다 — 스트림 끝(done)에서 화면에 알려 평가 버튼이 그 답을 가리킨다.
    """
    if conv is None:
        return None
    try:
        db.add(AgentMessage(conversation_id=conv.id, role="user", content=query))
        db.add(AgentMessage(
            conversation_id=conv.id, role="assistant", content=answer,
            citations=citations or None, requests=requests or None, model=model or None,
            steps=steps or None, skill_id=skill_id,
            **({"id": message_id} if message_id else {}),
        ))
        from datetime import datetime as _dt
        conv.updated_at = _dt.utcnow()
        db.commit()
        return str(conv.id)
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        logger.warning("대화 메시지 저장 실패 — 응답은 정상 반환: %s", exc)
        return None


def _commit_conversation(db: Session, conv: Optional[AgentConversation]) -> Optional[str]:
    """스트리밍 전에 대화 행을 확정한다 — 실패하면 무기록 모드(None)."""
    if conv is None:
        return None
    try:
        db.commit()
        return str(conv.id)
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        logger.warning("대화 저장 불가 — 무기록 모드로 진행: %s", exc)
        return None


def _persist_turn_fresh(
    conversation_id: Optional[str], query: str, answer: str,
    citations: list[dict], requests: list[dict], model: str, steps: Optional[list[dict]] = None,
    message_id: Optional[_uuid.UUID] = None, skill_id: Optional[_uuid.UUID] = None,
) -> Optional[str]:
    """스트림 끝에서 쓰는 ``_persist_turn`` — 요청 세션이 이미 닫혔으므로 새 세션으로 저장한다."""
    if not conversation_id:
        return None
    from app.database import SessionLocal
    sdb = SessionLocal()
    try:
        conv = sdb.query(AgentConversation).filter(AgentConversation.id == _uuid.UUID(conversation_id)).first()
        return _persist_turn(sdb, conv, query, answer, citations, requests, model, steps, message_id, skill_id)
    except Exception as exc:  # noqa: BLE001
        logger.warning("대화 메시지 저장 실패 — 응답은 정상 반환: %s", exc)
        return None
    finally:
        sdb.close()


def _visible_steps(raw: Any, user: User) -> list[dict]:
    """저장된 조사 과정 — 실제 명령(cmd)은 관리자에게만."""
    from app.services.command_trace import is_admin_user

    admin = is_admin_user(user)
    out = []
    for s in list(raw or []):
        if isinstance(s, dict):
            out.append(s if admin else {k: v for k, v in s.items() if k != "cmd"})
    return out


async def _investigate_stream(user_id, body: AgentChatRequest, block: str, skill, prompt: str, llm_tenant, steps: list[dict],
                              history: str = ""):
    """읽기 도구 조사 — SSE ``data: {"step": ...}`` 문자열을 내보내고, 마지막에 답변 프롬프트(str 아님 → 구분용 tuple)를 준다.

    요청 세션은 이미 닫혔으므로 새 세션을 연다. 저장용 ``steps`` 에는 끝난 걸음만(cmd 포함 — 조회 때 관리자만 본다).
    """
    from app.database import SessionLocal
    from app.services import command_trace
    from app.services.assistant import executors, runner

    sdb = SessionLocal()
    try:
        user = sdb.query(User).filter(User.id == user_id).first()
        if user is None:
            return
        admin = command_trace.is_admin_user(user)
        scope = body.scope or {}
        ctx = executors.Ctx(sdb, user, cluster_id=scope.get("cluster_id") or None, namespace=scope.get("namespace") or None)
        inv = None
        with llm_tenant_context(llm_tenant):
            question = body.query
            extra = (body.context or {}).get("extra") if isinstance(body.context, dict) else None
            if extra:  # 첨부 파일 — 계획자에겐 앞부분만(무엇을 조회할지 고르는 데 충분)
                from app.services.llm.prompts import wrap_untrusted
                question += "\n\n" + wrap_untrusted("첨부 파일 일부", str(extra)[:3000])
            async for kind, payload in runner.investigate(ctx, question, block, skill, admin=admin, history=history):
                if kind == "step":
                    yield f"data: {json.dumps({'step': payload}, ensure_ascii=False)}\n\n"
                else:
                    inv = payload
        if inv is not None:
            for s in inv.steps:
                steps.append(s.public(admin=True))
            yield _AnswerPrompt(runner.answer_prompt(prompt, inv))
    except Exception as exc:  # noqa: BLE001 — 조사 실패는 조사 없이 답하기로
        logger.warning("assistant 조사 실패 — 조사 없이 답합니다: %s", exc)
    finally:
        sdb.close()


def _planner_history(db: Session, conv: Optional[AgentConversation], turns: int = 4, per: int = 600) -> str:
    """조사 계획자용 짧은 이전 대화 — 이어지는 질문의 대상(파드·클러스터 이름)을 잃지 않게."""
    if conv is None:
        return ""
    try:
        rows = list(reversed(_recent_messages(db, conv)[:turns]))
    except Exception:  # noqa: BLE001
        db.rollback()
        return ""
    return "\n".join(
        f"{'사용자' if m.role == 'user' else '어시스턴트'}: {(m.content or '')[:per]}" for m in rows
    )


class _AnswerPrompt(tuple):
    """``_investigate_stream`` 이 SSE 문자열과 구분해 돌려주는 최종 답변 프롬프트."""

    def __new__(cls, text: str):
        return super().__new__(cls, (text,))


# ── Endpoints ─────────────────────────────────────────────────────────

def _acquire_chat_slot(db: Session, user: User) -> tuple[str, str]:
    """사용자당 동시 답 생성 상한 — 넘치면 429. 반환 (사용자 키, 슬롯 토큰)."""
    from app.services.assistant import inflight

    key = str(getattr(user, "id", None) or getattr(user, "username", "") or "anon")
    limit = inflight.max_concurrent(db)
    token = inflight.acquire(key, limit)
    if token is None:
        raise HTTPException(
            status_code=429,
            detail=f"동시에 진행 중인 답이 {limit}개입니다 — 하나가 끝난 뒤 다시 보내 주세요.",
        )
    return key, token


def _assistant_block(db: Session, user: User, body: AgentChatRequest):
    """어시스턴트 화면 질문이면 (읽기 전용 규칙·프로젝트 지침·기능 본문 블록, 고른 기능). 아니면 ("", None)."""
    if not body.assistant:
        return "", None
    from app.services.assistant import context as assistant_context

    block, skill = assistant_context.build(db, user, skill_slug=body.skill, project_id=body.project_id, scope=body.scope)
    assistant_context.bump_use(db, skill)
    return block, skill


def _with_assistant_context(db: Session, user: User, body: AgentChatRequest, prompt: str) -> str:
    """떠 있는 챗봇은 그대로, 어시스턴트 화면 질문은 블록을 앞에 붙인다."""
    block, _skill = _assistant_block(db, user, body)
    return f"{block}\n\n{prompt}" if block else prompt


@router.post("/chat", response_model=AgentChatResponse)
async def agent_chat(
    body: AgentChatRequest,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """
    Send a question to the AI Agent (멀티턴 + RAG 인용 + 정보요청).

    Returns HTTP 200 (사용자당 동시 답 상한을 넘으면 429):
    - ``status: "ok"``      → LLM answered successfully
    - ``status: "offline"`` → LLM unreachable; ``answer`` contains a friendly message
    """
    from app.services.assistant import inflight

    slot_key, slot = _acquire_chat_slot(db, user)
    try:
        return await _agent_chat(body, db, user)
    finally:
        inflight.release(slot_key, slot)


async def _agent_chat(body: AgentChatRequest, db: Session, user: User) -> AgentChatResponse:
    conv = _resolve_conversation(db, body.conversation_id, body.query, user, body.project_id)
    prompt, citations, retrieval = await _build_chat_prompt(db, conv, body.query, body.context, user)
    prompt = _with_assistant_context(db, user, body, prompt)

    # 멀티테넌시 4단계 — 사용자 테넌트의 LLM 라우팅 오버라이드 + 테넌트별 사용량 집계
    with llm_tenant_context(resolve_llm_tenant(db, user)):
        result = await agent_service._call_llm(prompt, purpose="chat")
    answer, requests = extract_info_requests(result.get("answer", ""))
    if not answer:
        answer = result.get("answer", "")

    conversation_id = _persist_turn(db, conv, body.query, answer, citations, requests, result.get("model", ""))

    return AgentChatResponse(
        status=result.get("status", "offline"),
        answer=answer,
        model=result.get("model", ""),
        conversation_id=conversation_id,
        citations=citations if result.get("status") == "ok" else [],
        requests=requests,
        retrieval=retrieval,
    )


@router.post("/chat/stream")
async def agent_chat_stream(
    body: AgentChatRequest,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """``/chat`` 의 SSE 스트리밍 버전 — 토큰 단위로 ``data: {"delta": "..."}`` 를 보내고,
    마지막에 ``data: {"done": true, ...}`` (상태/모델/대화id/인용/정보요청 포함)로 끝난다.

    대화 조회·RAG 검색은 스트림 시작 전에 미리 끝낸다 — 스트리밍 도중 DB 세션을
    오래 들고 있지 않기 위함. 메시지 저장은 전체 텍스트가 모인 뒤 스트림 끝에서
    한 번 수행한다(best-effort — 실패해도 이미 보낸 응답에는 영향 없음).
    """
    from app.services.assistant import inflight

    slot_key, slot = _acquire_chat_slot(db, user)
    try:
        return await _agent_chat_stream(body, db, user, slot_key, slot)
    except BaseException:
        inflight.release(slot_key, slot)
        raise


async def _agent_chat_stream(body: AgentChatRequest, db: Session, user: User, slot_key: str, slot: str):
    from app.services.assistant import inflight

    conv = _resolve_conversation(db, body.conversation_id, body.query, user, body.project_id)
    prompt, citations, retrieval = await _build_chat_prompt(db, conv, body.query, body.context, user)
    assistant_block, assistant_skill = _assistant_block(db, user, body)
    if assistant_block:
        prompt = f"{assistant_block}\n\n{prompt}"
    # 조사 루프(읽기 도구)는 어시스턴트 화면에서만 — 스트림 안에서 새 세션으로 돈다.
    investigate = bool(body.assistant and body.investigate)
    user_id = getattr(user, "id", None) if investigate else None
    viewer_admin = getattr(user, "role", None) == "admin"  # 커밋 뒤엔 user 속성이 만료되므로 미리
    skill_snapshot = None
    skill_id = assistant_skill.id if assistant_skill is not None else None
    if assistant_skill is not None:
        from types import SimpleNamespace
        skill_snapshot = SimpleNamespace(tools=list(assistant_skill.tools or []), effort=assistant_skill.effort)
    planner_history = _planner_history(db, conv) if investigate else ""
    llm_tenant = resolve_llm_tenant(db, user)  # 스트림 시작 전에 확정 (4단계)
    # 요청 세션(get_db)은 StreamingResponse 본문이 돌기 전에 닫힌다(FastAPI ≥0.106 —
    # yield 의존성 종료가 응답 전송보다 먼저). 새 대화 행을 지금 커밋해 두지 않으면 flush 만 된
    # 행이 롤백되고, 화면은 존재하지 않는 대화 id 로 다음 질문을 보내 404 가 난다.
    conversation_id = _commit_conversation(db, conv)

    async def _gen():
        # 슬롯은 스트림이 끝나거나 끊길 때(GeneratorExit) 반납한다.
        try:
            async for chunk in _gen_body():
                yield chunk
        finally:
            inflight.release(slot_key, slot)

    async def _gen_body():
        collected: list[str] = []
        final_status = "offline"
        final_model = ""
        final_error: Optional[str] = None
        steps: list[dict] = []
        answer_prompt = prompt
        if investigate:
            async for event in _investigate_stream(user_id, body, assistant_block, skill_snapshot, prompt, llm_tenant, steps,
                                                 planner_history):
                if isinstance(event, _AnswerPrompt):
                    answer_prompt = event[0]
                else:
                    yield event
        try:
            with llm_tenant_context(llm_tenant):
                async for chunk in llm_service.chat_stream_for_purpose("chat", answer_prompt):
                    if not chunk.done:
                        if chunk.delta:
                            collected.append(chunk.delta)
                            yield f"data: {json.dumps({'delta': chunk.delta}, ensure_ascii=False)}\n\n"
                        continue
                    final_status = chunk.status
                    final_model = chunk.model
                    final_error = chunk.error
        except Exception as exc:  # noqa: BLE001  (게이트웨이는 원래 raise 안 하지만 방어적으로)
            logger.exception("chat stream 예외: %s", exc)
            final_status = "error"
            final_error = str(exc)[:200]

        raw_answer = "".join(collected)
        answer, requests = extract_info_requests(raw_answer)
        if not answer:
            answer = raw_answer

        if final_status != "ok" and not answer:
            answer = (
                "AI 어시스턴트에 연결할 수 없습니다. Settings → AI/LLM 에서 LLM 연결 상태를 확인하세요."
                if final_status == "offline" else
                "AI 어시스턴트에 일시적인 오류가 발생했습니다."
            )
            yield f"data: {json.dumps({'delta': answer}, ensure_ascii=False)}\n\n"

        if steps:
            from app.services.assistant import runner as _runner

            # 없는 걸음·실패한 걸음을 가리키는 근거 번호는 지운다(가짜 근거 방지 — 화면도 같은 규칙으로 그린다).
            answer = _runner.sanitize_citations(answer, steps)
        message_id = _uuid.uuid4()
        saved_id = _persist_turn_fresh(conversation_id, body.query, answer, citations, requests, final_model, steps,
                                       message_id, skill_id)
        # 이 SSE 바디는 axios 인터셉터를 거치지 않는(수동 fetch+reader 소비) 원문 JSON 이라
        # snake_case 그대로 보낸다 — /agent/chat 의 camelCase 응답과는 별개 규약.
        done_payload = {
            "done": True, "status": final_status, "model": final_model,
            "conversation_id": saved_id,
            "message_id": str(message_id) if saved_id else None,
            "citations": citations if final_status == "ok" else [],
            "requests": requests, "error": final_error, "retrieval": retrieval,
            "steps": steps if viewer_admin else [{k: v for k, v in st.items() if k != "cmd"} for st in steps],
        }
        yield f"data: {json.dumps(done_payload, ensure_ascii=False)}\n\n"

    return StreamingResponse(
        _gen(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
            # GZipMiddleware 는 이 헤더가 있으면 압축을 건너뛴다 — SSE 를 gzip 하면
            # zlib 내부 버퍼링 때문에 X-Accel-Buffering:no 의 실시간성이 깨진다.
            "Content-Encoding": "identity",
        },
    )


@router.get("/health", response_model=AgentHealthResponse)
async def agent_health():
    """Quick LLM availability probe — chat 용도의 primary 프로필."""
    result = await agent_service.health_check()
    return AgentHealthResponse(**result)


@router.post("/pull-model", response_model=AgentPullResponse)
async def pull_model(body: AgentPullRequest = AgentPullRequest()):
    """Trigger model download on Ollama (runs server-side)."""
    result = await agent_service.pull_model(model=body.model)
    return AgentPullResponse(**result)


@router.get("/models", response_model=AgentModelsResponse)
async def list_models():
    """List models currently available on Ollama."""
    result = await agent_service.list_models()
    return AgentModelsResponse(**result)


# ── Conversations (대화 지속성) ────────────────────────────────────────

@router.get("/conversations")
def list_conversations(
    project_id: Optional[str] = None,
    limit: int = 30,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    q = db.query(AgentConversation).filter(AgentConversation.username == user.username)
    if project_id:
        from app.services.assistant.context import project_uuid

        q = q.filter(AgentConversation.project_id == project_uuid(project_id))
    rows = q.order_by(AgentConversation.updated_at.desc()).limit(max(1, min(limit, 200))).all()
    return {"data": [ConversationOut(
        id=str(r.id), title=r.title, project_id=str(r.project_id) if r.project_id else None,
        created_at=r.created_at.isoformat(), updated_at=r.updated_at.isoformat(),
    ) for r in rows]}


@router.get("/conversations/{conversation_id}/messages")
def list_messages(
    conversation_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    conv = _get_owned_conversation(db, conversation_id, user)
    rows = (
        db.query(AgentMessage)
        .filter(AgentMessage.conversation_id == conv.id)
        .order_by(AgentMessage.created_at.asc())
        .limit(200)
        .all()
    )
    return {"data": [MessageOut(
        id=str(m.id), role=m.role, content=m.content,
        citations=list(m.citations or []), requests=list(m.requests or []),
        steps=_visible_steps(m.steps, user),
        model=m.model, feedback=m.feedback, feedback_reason=m.feedback_reason, feedback_note=m.feedback_note,
        created_at=m.created_at.isoformat(),
    ) for m in rows]}


class MessageFeedback(BaseModel):
    rating: Optional[Literal["up", "down"]] = None        # None = 평가 취소
    reason: Optional[str] = Field(default=None, max_length=32)
    note: Optional[str] = Field(default=None, max_length=500)


@router.put("/messages/{message_id}/feedback")
def put_message_feedback(
    message_id: str,
    body: MessageFeedback,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """답 평가 — 대화 주인만. 아쉬워요(down)는 사유 필수, 좋아요(up)는 사유·메모 없음."""
    from datetime import datetime as _dt

    from app.services.assistant.feedback import FEEDBACK_REASONS

    try:
        mid = _uuid.UUID(message_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="잘못된 메시지 id 입니다.")
    msg = db.query(AgentMessage).filter(AgentMessage.id == mid).first()
    if msg is None or msg.role != "assistant":
        raise HTTPException(status_code=404, detail="답을 찾을 수 없습니다.")
    _get_owned_conversation(db, str(msg.conversation_id), user)
    if body.rating == "down" and body.reason not in FEEDBACK_REASONS:
        raise HTTPException(status_code=422, detail="사유를 고르세요.")
    msg.feedback = body.rating
    msg.feedback_reason = body.reason if body.rating == "down" else None
    note = (body.note or "").strip() if body.rating == "down" else ""
    msg.feedback_note = note or None
    msg.feedback_at = _dt.utcnow() if body.rating else None
    db.commit()
    return {"ok": True, "feedback": msg.feedback, "feedback_reason": msg.feedback_reason, "feedback_note": msg.feedback_note}


class ConversationRename(BaseModel):
    title: str = Field(..., min_length=1, max_length=120)


@router.patch("/conversations/{conversation_id}")
def rename_conversation(
    conversation_id: str,
    body: ConversationRename,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    conv = _get_owned_conversation(db, conversation_id, user)
    conv.title = body.title.strip()
    db.commit()
    return {"ok": True, "title": conv.title}


@router.delete("/conversations/{conversation_id}")
def delete_conversation(
    conversation_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    conv = _get_owned_conversation(db, conversation_id, user)
    db.query(AgentMessage).filter(AgentMessage.conversation_id == conv.id).delete()
    db.delete(conv)
    db.commit()
    return {"ok": True}
