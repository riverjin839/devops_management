"""챗봇 근거 검색 파이프라인 — 질문 재작성 → 검색(하이브리드) → (선택) LLM 재순위 + 대화 요약 기억.

- **질문 재작성**(``llm_settings.rag.query_rewrite``, 기본 켬): "그거 왜 그래?" 같은 이어지는 질문은 그대로 검색하면
  근거를 못 찾는다. 이전 대화가 있을 때만 ``query_rewrite`` 용도로 LLM 을 한 번 불러 완결된 검색어로 바꾼다.
  답변 프롬프트의 질문은 원문 그대로 두고, 검색에만 재작성 결과를 쓴다.
- **재순위**(``rag.rerank``, 기본 끔): 검색 후보를 넉넉히 뽑아 ``rerank`` 용도 LLM 이 질문 관련도 순으로 다시 고른다.
- **대화 요약 기억**(``chat_memory.summarize``, 기본 끔): 최근 메시지 창 밖으로 밀려난 대화를 요약해 대화 행에 둔다.

모두 fail-safe — LLM 이 실패하면 원래 질문·원래 순서·요약 없음으로 진행한다(챗을 막지 않는다).
"""
from __future__ import annotations

import json
import logging
import re
from typing import Any, Optional

from app.services.llm import llm_service

logger = logging.getLogger(__name__)

REWRITE_HISTORY_MESSAGES = 6
REWRITE_HISTORY_CHARS = 2000
MAX_QUERY_CHARS = 300
RERANK_POOL_FACTOR = 3
SUMMARY_BATCH = 6          # 창 밖 메시지가 이만큼 새로 쌓이면 요약을 갱신한다
SUMMARY_MAX_CHARS = 1500


def rag_options(db=None) -> dict:
    try:
        cfg = llm_service.resolve_settings(db)
    except Exception:  # noqa: BLE001
        cfg = {}
    rag = cfg.get("rag") or {}
    mem = cfg.get("chat_memory") or {}
    return {
        "mode": rag.get("mode") or "hybrid",
        "query_rewrite": bool(rag.get("query_rewrite", True)),
        "rerank": bool(rag.get("rerank", False)),
        "summarize": bool(mem.get("summarize", False)),
    }


def _clean_query(text: str, original: str) -> str:
    """LLM 출력 → 검색어 한 줄. 이상하면 원문을 쓴다."""
    line = next((ln.strip() for ln in (text or "").splitlines() if ln.strip()), "")
    line = re.sub(r"^(검색\s*(질의|어)\s*[:：]|query\s*[:：])\s*", "", line, flags=re.I)
    line = line.strip().strip('"\'`“”‘’').strip()
    if not line or len(line) > MAX_QUERY_CHARS:
        return original
    return line


async def rewrite_query(history: list[tuple[str, str]], query: str, db=None) -> str:
    """이전 대화 [(role, content)] + 마지막 질문 → 검색어. 대화가 없거나 실패하면 원문."""
    if not history:
        return query
    lines: list[str] = []
    used = 0
    for role, content in reversed(history[-REWRITE_HISTORY_MESSAGES:]):
        t = f"{'사용자' if role == 'user' else '어시스턴트'}: {(content or '')[:600]}"
        if used + len(t) > REWRITE_HISTORY_CHARS:
            break
        lines.append(t)
        used += len(t)
    lines.reverse()
    from app.services.llm.prompts import wrap_untrusted
    prompt = (wrap_untrusted("이전 대화", "\n".join(lines))
              + f"\n\n마지막 질문: {query}\n\n검색 질의 한 줄:")
    try:
        result = await llm_service.chat_for_purpose("query_rewrite", prompt,
                                                    options={"temperature": 0}, db=db)
    except Exception as exc:  # noqa: BLE001
        logger.debug("질문 재작성 실패: %s", exc)
        return query
    if result.status != "ok":
        return query
    return _clean_query(result.text, query)


def _parse_order(text: str, n: int) -> Optional[list[int]]:
    m = re.search(r"\{.*\}", text or "", re.S)
    try:
        data = json.loads(m.group(0)) if m else None
    except ValueError:
        data = None
    raw = data.get("order") if isinstance(data, dict) else None
    if not isinstance(raw, list):
        return None
    out: list[int] = []
    for v in raw:
        try:
            i = int(v)
        except (TypeError, ValueError):
            continue
        if 1 <= i <= n and i not in out:
            out.append(i)
    return out or None


async def rerank(query: str, candidates: list[dict], k: int, db=None) -> list[dict]:
    """후보를 LLM 으로 재순위 — 실패하면 원래 순서의 앞 k 개."""
    if len(candidates) <= 1:
        return candidates[:k]
    body = "\n".join(f"[{i}] {c.get('title', '')} — {(c.get('snippet') or '')[:300]}"
                     for i, c in enumerate(candidates, 1))
    from app.services.llm.prompts import wrap_untrusted
    prompt = f"질문: {query}\n\n" + wrap_untrusted("후보 문서", body)
    try:
        result = await llm_service.chat_for_purpose("rerank", prompt, options={"temperature": 0}, db=db)
    except Exception as exc:  # noqa: BLE001
        logger.debug("재순위 실패: %s", exc)
        return candidates[:k]
    order = _parse_order(result.text, len(candidates)) if result.status == "ok" else None
    if not order:
        return candidates[:k]
    return [candidates[i - 1] for i in order][:k]


async def retrieve_for_chat(
    db, query: str, history: list[tuple[str, str]], *, k: int = 3,
    cluster_scope: Any = None, tenant_scope: Any = None,
) -> tuple[list[dict], dict]:
    """챗봇 한 턴의 근거 검색 → (citations, info{search_query, rewritten, mode, reranked, vector, keyword})."""
    from app.services import rag_service

    opts = rag_options(db)
    search_query = query
    if opts["query_rewrite"] and history:
        search_query = await rewrite_query(history, query, db=db)
    stats: dict = {}
    pool = k * RERANK_POOL_FACTOR if opts["rerank"] else k
    cands = await rag_service.retrieve(db, search_query, k=pool, cluster_scope=cluster_scope,
                                       tenant_scope=tenant_scope, mode=opts["mode"], stats=stats)
    reranked = False
    if opts["rerank"] and len(cands) > 1:
        cands = await rerank(search_query, cands, k, db=db)
        reranked = True
    info = {
        "search_query": search_query,
        "rewritten": search_query != query,
        "mode": stats.get("mode", opts["mode"]),
        "reranked": reranked,
        "vector": stats.get("vector", 0),
        "keyword": stats.get("keyword", 0),
    }
    return cands[:k], info


async def refresh_summary(db, conv, messages_total: int, window: int) -> Optional[str]:
    """창(window) 밖 메시지가 SUMMARY_BATCH 이상 새로 쌓였으면 요약을 갱신한다. 현재 요약을 반환."""
    from app.models.agent_conversation import AgentMessage

    outside = max(0, messages_total - window)
    done = int(conv.summary_upto or 0)
    if outside - done < SUMMARY_BATCH:
        return conv.summary
    rows = (db.query(AgentMessage).filter(AgentMessage.conversation_id == conv.id)
            .order_by(AgentMessage.created_at.asc()).offset(done).limit(outside - done).all())
    if not rows:
        return conv.summary
    text = "\n".join(f"{'사용자' if m.role == 'user' else '어시스턴트'}: {(m.content or '')[:800]}" for m in rows)
    from app.services.llm.prompts import get_system_prompt, wrap_untrusted
    prompt = ((f"지금까지의 요약:\n{conv.summary}\n\n" if conv.summary else "")
              + wrap_untrusted("이어진 대화", text) + "\n\n갱신된 요약:")
    try:
        cfg_lang = (llm_service.resolve_settings(db).get("language") or "ko")
        result = await llm_service.chat_for_purpose("chat", prompt, db=db,
                                                    system=get_system_prompt("chat_summary", cfg_lang),
                                                    options={"temperature": 0.2})
    except Exception as exc:  # noqa: BLE001
        logger.debug("대화 요약 실패: %s", exc)
        return conv.summary
    if result.status != "ok" or not (result.text or "").strip():
        return conv.summary
    try:
        conv.summary = result.text.strip()[:SUMMARY_MAX_CHARS]
        conv.summary_upto = outside
        db.commit()
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        logger.debug("대화 요약 저장 실패: %s", exc)
    return conv.summary
