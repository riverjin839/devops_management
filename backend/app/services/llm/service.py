"""LLM 게이트웨이 — 프로필 × 용도(purpose) 라우팅의 단일 진입점.

- 설정 원천: AppSetting ``llm_settings`` (UI-First — Settings → AI/LLM 탭에서 편집).
  행이 없으면 환경변수(OLLAMA_URL / LLM_API_BASE …)로 기본 프로필을 합성한다.
- 용도별 primary → fallback 프로필 순서로 호출하고, 둘 다 실패하면
  ``status="offline"`` 결과를 반환한다 (호출부는 각자 fail-safe 처리 —
  분석은 rule_based 로, 챗은 오프라인 안내문으로).
- 프로필별 동시성은 프로세스 내 ``asyncio.Semaphore`` 로 제한한다 (이벤트 루프별
  분리 — Celery 태스크가 매번 새 루프를 만들어도 안전). 전역(다중 replica) 부하
  제한은 Phase 2 의 전용 Celery llm 큐가 담당한다.
- 호출량/지연/토큰 통계를 Redis 에 시간 버킷으로 적재한다 (fail-open —
  Redis 불가 시 통계만 포기하고 호출은 계속).
"""
from __future__ import annotations

import asyncio
import dataclasses
import logging
import time
from contextlib import contextmanager
from contextvars import ContextVar
from datetime import datetime
from typing import Any, AsyncIterator, Optional

from app.config import settings
from app.services.llm.base import LLMProfile, LLMResult, LLMStreamChunk, BaseLLMProvider
from app.services.llm.ollama_provider import OllamaProvider
from app.services.llm.openai_provider import OpenAICompatProvider
from app.services.llm.prompts import get_system_prompt

logger = logging.getLogger(__name__)

LLM_SETTINGS_KEY = "llm_settings"

PURPOSES: tuple[str, ...] = (
    "chat",
    "incident_analysis",
    "review_summary",
    "arch_doc",
    "trends",
    "ops_findings",
    "ops_daily_report",
    "wiki_compile",
    "query_rewrite",
    "rerank",
    "embedding",
)

_SETTINGS_CACHE_TTL_SECONDS = 60
# 다른 프로세스(백엔드 replica·Celery 워커)가 설정을 저장하면 Redis 버전 키를 올린다. 캐시가 살아 있어도
# 이 주기마다 버전을 확인해 바뀌었으면 다시 읽는다 — 저장 후 최대 60초 늦게 반영되던 것을 몇 초로 줄인다.
_SETTINGS_VERSION_KEY = "llm_settings:version"
_SETTINGS_VERSION_CHECK_SECONDS = 5

RAG_MODES = ("hybrid", "vector", "keyword")

# ── 멀티테넌시 4단계: 요청 단위 테넌트 컨텍스트 ─────────────────────────────
# 사용자 요청(예: Agent 채팅)이 LLM 을 부를 때 그 사용자의 테넌트를 담는다. 게이트웨이는
# 이 값이 있으면 (1) 테넌트의 llm_routing 으로 purpose 라우팅을 덮고 (2) 사용량을 테넌트별로도
# 집계한다. 호출 경로(agent_service/analyzers/…)마다 인자를 뚫지 않으려고 ContextVar 로 둔다.
# Celery·배치 등 사용자 없는 호출은 None → 전역 라우팅·전역 집계만.
# {"id": "<tenant uuid>", "name": str, "routing": {purpose: {primary, fallback}}}
_llm_tenant: ContextVar[Optional[dict]] = ContextVar("llm_tenant", default=None)

# 테넌트 오버라이드를 허용하지 않는 purpose — 임베딩 모델이 바뀌면 pgvector 에 저장된
# 기존 벡터와 비교가 깨진다(차원·공간 불일치).
TENANT_ROUTING_EXCLUDED: frozenset[str] = frozenset({"embedding"})


@contextmanager
def llm_tenant_context(tenant: Optional[dict]):
    """``with llm_tenant_context(t): await llm_service.chat_for_purpose(...)`` — t 가 None 이면 no-op."""
    token = _llm_tenant.set(tenant)
    try:
        yield
    finally:
        try:
            _llm_tenant.reset(token)
        except ValueError:
            # 스트리밍 제너레이터가 클라이언트 끊김으로 다른 컨텍스트에서 닫힐 때 — 그 경우
            # 토큰 복원 대신 비워 둔다(요청 태스크 단위라 다른 요청으로 새지 않는다).
            _llm_tenant.set(None)


def current_llm_tenant() -> Optional[dict]:
    return _llm_tenant.get()


def _route_entry(primary: Any, fallback: Any, primary_model: Any, fallback_model: Any,
                 names: set[str], default_primary: str) -> dict:
    """라우트 한 항목 정규화 — 프로필 존재 확인 + 용도별 모델(빈 값 = 프로필 기본 모델).

    같은 프로필을 primary/fallback 에 두고 모델만 다르게 할 수 있다(LiteLLM 하나에 여러 모델).
    프로필·모델이 둘 다 같은 fallback 만 의미가 없어 버린다.
    """
    pm = str(primary_model or "").strip()
    fm = str(fallback_model or "").strip()
    primary = primary if primary in names else default_primary
    if fallback not in names or (fallback == primary and fm == pm):
        fallback, fm = None, ""
    return {"primary": primary, "fallback": fallback, "primary_model": pm, "fallback_model": fm}


def route_candidates(route: dict) -> list[tuple[str, str]]:
    """라우트 → 호출 순서 ``[(프로필 이름, 모델 오버라이드)]`` (모델 "" = 프로필 기본)."""
    out: list[tuple[str, str]] = []
    if route.get("primary"):
        out.append((route["primary"], str(route.get("primary_model") or "")))
    if route.get("fallback"):
        out.append((route["fallback"], str(route.get("fallback_model") or "")))
    return out


def effective_route(cfg: dict, purpose: str) -> dict:
    """전역 라우팅 위에 현재 테넌트의 오버라이드를 얹은 purpose 라우팅.

    오버라이드가 존재하지 않는 프로필을 가리키면(프로필 삭제 등) 무시하고 전역값을 쓴다.
    """
    route = cfg["routing"].get(purpose) or cfg["routing"]["chat"]
    tenant = _llm_tenant.get()
    if not tenant or purpose in TENANT_ROUTING_EXCLUDED:
        return route
    ov = (tenant.get("routing") or {}).get(purpose)
    if not isinstance(ov, dict):
        return route
    names = {p["name"] for p in cfg["profiles"]}
    if ov.get("primary") not in names:
        return route
    return _route_entry(ov.get("primary"), ov.get("fallback"), ov.get("primary_model"),
                        ov.get("fallback_model"), names, route["primary"])


_redis_client = None


def _read_settings_version() -> Optional[int]:
    """Redis 의 설정 버전 — 읽지 못하면 None(fail-open: TTL 캐시만으로 동작)."""
    r = _get_redis()
    if not r:
        return None
    try:
        raw = r.get(_SETTINGS_VERSION_KEY)
        return int(raw) if raw is not None else 0
    except Exception:  # noqa: BLE001
        return None


def _bump_settings_version() -> None:
    r = _get_redis()
    if not r:
        return
    try:
        r.incr(_SETTINGS_VERSION_KEY)
    except Exception:  # noqa: BLE001
        pass


def combine_route_errors(first: Optional[str], first_profile: str, later: Optional[str], later_profile: str) -> str:
    """primary 실패를 앞에 두고 fallback 실패를 덧붙인다 — fallback 의 연결 오류가 진짜 원인을 가리지 않게."""
    head = first or "unknown_error"
    if not later or (later == first and later_profile == first_profile):
        return head
    return f"{head} ; fallback({later_profile}): {later}"


def _get_redis():
    """통계 적재용 Redis — login_rate_limiter 와 동일한 fail-open 패턴."""
    global _redis_client
    if _redis_client is not None:
        return _redis_client
    try:
        import redis as _redis
        _redis_client = _redis.Redis.from_url(
            settings.redis_url, socket_connect_timeout=1, socket_timeout=1,
        )
    except Exception:  # noqa: BLE001
        _redis_client = False
    return _redis_client


def default_llm_settings() -> dict:
    """AppSetting 행이 없을 때 환경변수로 합성하는 기본 설정.

    - ``local-ollama`` 프로필은 항상 존재 (기존 배포 무변경 호환).
    - ``LLM_API_BASE`` 가 설정돼 있으면 ``internal-llm``(openai_compat) 프로필을 추가
      하되, 라우팅 기본값은 보수적으로 local-ollama 유지 — 전환은 운영자가 UI 에서
      명시적으로 한다 (점진 롤아웃 원칙).
    """
    profiles: list[dict] = [{
        "name": "local-ollama",
        "provider": "ollama",
        "base_url": settings.ollama_url.rstrip("/"),
        "model": settings.ollama_model,
        "api_key_ref": "",
        "timeout_seconds": settings.ollama_timeout,
        "max_concurrency": 2,
        "enabled": True,
    }]
    if settings.llm_api_base:
        profiles.append({
            "name": "internal-llm",
            "provider": "openai_compat",
            "base_url": settings.llm_api_base.rstrip("/"),
            "model": settings.llm_model or "",
            "api_key_ref": "env:LLM_API_KEY" if settings.llm_api_key else "",
            "timeout_seconds": settings.llm_timeout,
            "max_concurrency": 4,
            "enabled": True,
        })
    routing = {p: {"primary": "local-ollama", "fallback": None, "primary_model": "", "fallback_model": ""}
               for p in PURPOSES}
    return {
        "language": "ko",
        "analyzer_backend": (settings.analyzer_backend or "rule_based").lower().strip(),
        "embedding_model": settings.embedding_model,
        "profiles": profiles,
        "routing": routing,
        # 근거 검색(RAG) — mode: hybrid(벡터+키워드 순위 합성) | vector | keyword.
        # query_rewrite: 이어지는 질문을 이전 대화로 완결된 검색어로 바꾼다(대화 기록이 있을 때만 LLM 1회).
        # rerank: 검색 후보를 LLM 으로 다시 매긴다(기본 끔 — 응답이 한 번 더 늦어진다).
        "rag": {"mode": "hybrid", "query_rewrite": True, "rerank": False},
        # 챗봇 대화 기억 — summarize: 최근 12개보다 오래된 대화를 LLM 요약으로 넘긴다(기본 끔).
        "chat_memory": {"summarize": False},
    }


def _merge_flags(base: dict, raw: Any) -> dict:
    out = dict(base)
    if isinstance(raw, dict):
        for k, v in base.items():
            if isinstance(v, bool) and isinstance(raw.get(k), bool):
                out[k] = raw[k]
    return out


def merge_llm_settings(stored: Optional[dict]) -> dict:
    """저장값 위에 기본값을 방어적으로 병합 (alert 설정과 동일한 defensive merge).

    - 미지의 purpose 는 기본 라우팅으로 채운다.
    - profiles 가 비면 기본 프로필로 대체한다.
    """
    base = default_llm_settings()
    if not isinstance(stored, dict):
        return base
    out = dict(base)
    if isinstance(stored.get("language"), str) and stored["language"].strip():
        out["language"] = stored["language"].strip().lower()
    if isinstance(stored.get("analyzer_backend"), str) and stored["analyzer_backend"].strip():
        out["analyzer_backend"] = stored["analyzer_backend"].strip().lower()
    if isinstance(stored.get("embedding_model"), str) and stored["embedding_model"].strip():
        out["embedding_model"] = stored["embedding_model"].strip()
    raw_profiles = stored.get("profiles")
    if isinstance(raw_profiles, list) and raw_profiles:
        cleaned: list[dict] = []
        seen: set[str] = set()
        for raw in raw_profiles:
            if not isinstance(raw, dict):
                continue
            try:
                prof = LLMProfile.from_dict(raw)
            except Exception:  # noqa: BLE001
                continue
            if not prof.name or prof.name in seen:
                continue
            if prof.provider not in ("ollama", "openai_compat"):
                continue
            if not prof.base_url:
                continue
            seen.add(prof.name)
            cleaned.append({
                "name": prof.name, "provider": prof.provider, "base_url": prof.base_url,
                "model": prof.model, "api_key_ref": prof.api_key_ref,
                "timeout_seconds": prof.timeout_seconds,
                "max_concurrency": prof.max_concurrency, "enabled": prof.enabled,
                **prof.advanced_dict(),
            })
        if cleaned:
            out["profiles"] = cleaned
    profile_names = {p["name"] for p in out["profiles"]}
    routing = dict(out["routing"])
    raw_routing = stored.get("routing")
    if isinstance(raw_routing, dict):
        for purpose in PURPOSES:
            entry = raw_routing.get(purpose)
            if not isinstance(entry, dict):
                continue
            routing[purpose] = _route_entry(
                entry.get("primary"), entry.get("fallback"),
                entry.get("primary_model"), entry.get("fallback_model"),
                profile_names, routing[purpose]["primary"],
            )
    # primary 가 더 이상 존재하지 않는 프로필을 가리키면 첫 프로필로 복구
    first = out["profiles"][0]["name"]
    for purpose in PURPOSES:
        if routing[purpose]["primary"] not in profile_names:
            routing[purpose]["primary"] = first
    out["routing"] = routing
    rag = _merge_flags(base["rag"], stored.get("rag"))
    raw_rag = stored.get("rag")
    if isinstance(raw_rag, dict) and raw_rag.get("mode") in RAG_MODES:
        rag["mode"] = raw_rag["mode"]
    out["rag"] = rag
    out["chat_memory"] = _merge_flags(base["chat_memory"], stored.get("chat_memory"))
    return out


class LLMService:
    """프로필 × 용도 라우팅 게이트웨이 (module-level singleton ``llm_service``)."""

    def __init__(self) -> None:
        self._cache: Optional[dict] = None
        self._cache_at: float = 0.0
        self._cache_version: Optional[int] = None
        self._version_checked_at: float = 0.0
        # (profile_name, loop_id) → Semaphore. 이벤트 루프별로 분리해야
        # Celery 태스크의 new_event_loop 브리지에서도 안전하다.
        self._semaphores: dict[tuple[str, int], asyncio.Semaphore] = {}

    # ── 설정 로딩 ────────────────────────────────────────────────────

    def resolve_settings(self, db=None) -> dict:
        """현재 유효 설정(defensive merge 적용)을 반환. 60초 TTL 캐시.

        ``db`` 를 넘기지 않으면 자체 세션을 짧게 연다. DB 조회 실패 시 env 기본값
        으로 폴백한다 (fail-safe — LLM 설정 조회가 새로운 장애점이 되면 안 된다).
        """
        now = time.monotonic()
        if self._cache is not None and (now - self._cache_at) < _SETTINGS_CACHE_TTL_SECONDS:
            if (now - self._version_checked_at) < _SETTINGS_VERSION_CHECK_SECONDS:
                return self._cache
            self._version_checked_at = now
            if _read_settings_version() == self._cache_version:
                return self._cache
        version = _read_settings_version()
        stored: Optional[dict] = None
        try:
            if db is not None:
                stored = self._load_stored(db)
            else:
                from app.database import SessionLocal  # 지연 import — 순환 방지
                session = SessionLocal()
                try:
                    stored = self._load_stored(session)
                finally:
                    session.close()
        except Exception as exc:  # noqa: BLE001
            logger.warning("llm_settings 조회 실패 — env 기본값 사용: %s", exc)
        merged = merge_llm_settings(stored)
        self._cache = merged
        self._cache_at = now
        self._cache_version = version
        self._version_checked_at = now
        return merged

    @staticmethod
    def _load_stored(db) -> Optional[dict]:
        from app.models.app_setting import AppSetting  # 지연 import
        row = db.query(AppSetting).filter(AppSetting.key == LLM_SETTINGS_KEY).first()
        return row.value if row is not None else None

    def invalidate_cache(self) -> None:
        """설정 저장 직후 호출 — 이 프로세스는 바로, 다른 프로세스는 Redis 버전 키로 몇 초 안에 반영."""
        self._cache = None
        self._cache_at = 0.0
        _bump_settings_version()

    # ── 프로필/키 해석 ───────────────────────────────────────────────

    def get_profile(self, name: str, cfg: Optional[dict] = None) -> Optional[LLMProfile]:
        cfg = cfg or self.resolve_settings()
        for raw in cfg["profiles"]:
            if raw["name"] == name:
                return LLMProfile.from_dict(raw)
        return None

    def _routed_profile(self, name: str, model: str, cfg: dict) -> Optional[LLMProfile]:
        """라우트 후보 → 호출할 프로필. 용도별 모델이 지정되면 그 모델로 바꾼 사본을 쓴다."""
        profile = self.get_profile(name, cfg)
        if profile is None or not profile.enabled:
            return None
        if model:
            profile = dataclasses.replace(profile, model=model)
        return profile

    def resolve_api_key(self, profile: LLMProfile) -> Optional[str]:
        """``api_key_ref`` 해석 — ``credential:<name>`` | ``env:<VAR>`` | ``""``.

        실패해도 raise 하지 않고 None 반환 (키 없는 호출은 provider 가 401 로 처리).
        """
        ref = (profile.api_key_ref or "").strip()
        if not ref:
            return None
        try:
            if ref.startswith("env:"):
                import os
                var = ref[len("env:"):].strip()
                # config Settings 로 선언된 표준 변수 우선, 그 외는 os.environ
                if var.upper() == "LLM_API_KEY" and settings.llm_api_key:
                    return settings.llm_api_key
                return os.environ.get(var) or None
            if ref.startswith("credential:"):
                name = ref[len("credential:"):].strip()
                from app.database import SessionLocal  # 지연 import
                from app.models.llm_credential import LlmCredential
                session = SessionLocal()
                try:
                    row = (
                        session.query(LlmCredential)
                        .filter(LlmCredential.name == name)
                        .first()
                    )
                    return row.api_key if row is not None else None
                finally:
                    session.close()
        except Exception as exc:  # noqa: BLE001
            logger.warning("api_key_ref '%s' 해석 실패: %s", ref, exc)
        return None

    def explain_missing_key(self, profile: LLMProfile) -> str:
        """키를 못 찾은 이유를 한 줄로 — 진단 화면이 「키 없음」 대신 무엇을 고칠지 알려 주게."""
        ref = (profile.api_key_ref or "").strip()
        if not ref:
            return "프로필의 API 키 참조가 비어 있다 — 프로필 편집에서 저장된 자격증명(credential:<이름>)을 고른다."
        if ref.startswith("credential:"):
            name = ref[len("credential:"):].strip()
            if not name:
                return ("API 키 참조가 'credential:' 로 끝난다(이름 없음) — 'API 키 등록' 으로 키를 저장한 뒤 "
                        "프로필 편집에서 그 이름을 고른다.")
            try:
                from app.database import SessionLocal
                from app.models.llm_credential import LlmCredential
                session = SessionLocal()
                try:
                    names = [r[0] for r in session.query(LlmCredential.name).order_by(LlmCredential.name).all()]
                finally:
                    session.close()
            except Exception:  # noqa: BLE001
                names = None
            if names is not None and name not in names:
                have = ", ".join(names[:10]) if names else "없음"
                return (f"자격증명 '{name}' 이 없다 — 이름은 대소문자까지 같아야 한다. 저장된 자격증명: {have}.")
            return f"자격증명 '{name}' 을 읽지 못했다 — 비어 있거나 SECRET_KEY 가 바뀌어 복호화되지 않았을 수 있다. 다시 등록한다."
        if ref.startswith("env:"):
            var = ref[len("env:"):].strip()
            return (f"환경 변수 {var or '(이름 없음)'} 이 backend·celery 컨테이너에 없다 — 배포 env 에 넣거나 "
                    "'API 키 등록' 으로 자격증명을 저장해 credential:<이름> 으로 바꾼다.")
        return f"API 키 참조 '{ref}' 형식을 모른다 — credential:<이름> 또는 env:<변수> 로 쓴다."

    def build_provider(self, profile: LLMProfile) -> BaseLLMProvider:
        api_key = self.resolve_api_key(profile)
        if profile.provider == "openai_compat":
            return OpenAICompatProvider(profile, api_key=api_key)
        return OllamaProvider(profile, api_key=api_key)

    # ── 핵심 호출 경로 ───────────────────────────────────────────────

    async def chat_for_purpose(
        self,
        purpose: str,
        prompt: str,
        *,
        system: Optional[str] = None,
        options: Optional[dict] = None,
        db=None,
    ) -> LLMResult:
        """용도별 라우팅에 따라 primary → fallback 순서로 호출한다.

        ``system`` 을 넘기지 않으면 purpose × language 기본 시스템 프롬프트를 쓴다.
        절대 raise 하지 않는다 — 모든 프로필 실패 시 마지막 실패 결과를 반환한다.
        """
        cfg = self.resolve_settings(db)
        if system is None:
            system = get_system_prompt(purpose, cfg.get("language", "ko"))
        # 시크릿 마스킹 — 게이트웨이 진입점에서 일괄 적용 (호출부 누락 방지).
        from app.services.llm.masking import mask_secrets
        prompt = mask_secrets(prompt)
        route = effective_route(cfg, purpose)
        first: Optional[LLMResult] = None
        for name, model in route_candidates(route):
            profile = self._routed_profile(name, model, cfg)
            if profile is None:
                continue
            provider = self.build_provider(profile)
            sem = self._semaphore_for(profile)
            async with sem:
                result = await provider.chat(prompt, system=system, options=options)
            self._record_stats(profile.name, purpose, result)
            if result.status == "ok":
                return result
            logger.warning(
                "LLM 호출 실패 (purpose=%s, profile=%s, status=%s, error=%s)%s",
                purpose, profile.name, result.status, result.error,
                " — fallback 시도" if (name, model) == route_candidates(route)[0] and route.get("fallback") else "",
            )
            if first is None:
                first = result
            else:
                first = dataclasses.replace(first, error=combine_route_errors(
                    first.error, first.profile, result.error, result.profile))
        return first or LLMResult(status="offline", error="no_enabled_profile",
                                  profile="", model="")

    async def chat_stream_for_purpose(
        self,
        purpose: str,
        prompt: str,
        *,
        system: Optional[str] = None,
        options: Optional[dict] = None,
        db=None,
    ) -> AsyncIterator[LLMStreamChunk]:
        """스트리밍 버전 — primary → fallback 은 **아직 아무 델타도 방출하지 않았을 때만**
        시도한다. 이미 사용자에게 부분 응답을 보여준 뒤 중간에 끊기면, 다른 프로필로
        다시 시작해 이어붙이면 앞뒤가 안 맞는 답변이 되므로 그 자리에서 오류로 종료한다.

        절대 raise 하지 않는다 — 실패는 항상 ``done=True`` 청크로 알린다.
        """
        cfg = self.resolve_settings(db)
        if system is None:
            system = get_system_prompt(purpose, cfg.get("language", "ko"))
        from app.services.llm.masking import mask_secrets
        prompt = mask_secrets(prompt)
        route = effective_route(cfg, purpose)

        first_error: Optional[LLMStreamChunk] = None
        first_profile = ""
        for name, model in route_candidates(route):
            profile = self._routed_profile(name, model, cfg)
            if profile is None:
                continue
            provider = self.build_provider(profile)
            sem = self._semaphore_for(profile)
            started = False
            start_time = time.monotonic()
            prompt_tokens = completion_tokens = None
            async with sem:
                async for chunk in provider.chat_stream(prompt, system=system, options=options):
                    if not chunk.done:
                        started = True
                        yield chunk
                        continue
                    prompt_tokens = chunk.prompt_tokens
                    completion_tokens = chunk.completion_tokens
                    if chunk.status == "ok" or started:
                        # 이미 델타를 보냈다면 성공/실패와 무관하게 여기서 스트림을 끝낸다
                        # (fallback 이 앞선 부분 응답과 이어붙지 않도록).
                        self._record_stats(profile.name, purpose, LLMResult(
                            status=chunk.status, profile=profile.name, model=chunk.model,
                            latency_ms=int((time.monotonic() - start_time) * 1000),
                            prompt_tokens=prompt_tokens, completion_tokens=completion_tokens,
                            error=chunk.error,
                        ))
                        yield chunk
                        return
                    # 델타 없이 바로 실패 — fallback 후보로 넘어간다.
                    self._record_stats(profile.name, purpose, LLMResult(
                        status=chunk.status, profile=profile.name, model=chunk.model,
                        latency_ms=int((time.monotonic() - start_time) * 1000), error=chunk.error,
                    ))
                    if first_error is None:
                        first_error, first_profile = chunk, profile.name
                    else:
                        first_error = dataclasses.replace(first_error, error=combine_route_errors(
                            first_error.error, first_profile, chunk.error, profile.name))
                    logger.warning(
                        "LLM 스트리밍 실패 (purpose=%s, profile=%s, status=%s, error=%s)%s",
                        purpose, profile.name, chunk.status, chunk.error,
                        " — fallback 시도" if (name, model) == route_candidates(route)[0] and route.get("fallback") else "",
                    )
        yield first_error or LLMStreamChunk(done=True, status="offline", error="no_enabled_profile")

    async def embed(self, text: str, *, db=None) -> Optional[list[float]]:
        """임베딩 — routing.embedding 프로필 + ``embedding_model`` 로 호출.

        모델은 프로필의 chat 모델이 아니라 ``llm_settings.embedding_model``
        (기본 nomic-embed-text, 768차원) 을 쓴다 — pgvector 컬럼 차원과 결합돼
        있어 함부로 바꾸면 기존 임베딩과 비교 불가 (UI 에서 경고).
        """
        if not text or not text.strip():
            return None
        cfg = self.resolve_settings(db)
        route = cfg["routing"].get("embedding") or {}
        embedding_model = cfg.get("embedding_model") or settings.embedding_model
        for name in (route.get("primary"), route.get("fallback")):
            if not name:
                continue
            profile = self.get_profile(name, cfg)
            if profile is None or not profile.enabled:
                continue
            # 임베딩은 짧은 호출 — 전용 타임아웃 사용
            profile.timeout_seconds = settings.embedding_timeout
            provider = self.build_provider(profile)
            vector = await provider.embed(text, model=embedding_model)
            if vector is not None:
                return vector
        return None

    # ── 운영/관리 ────────────────────────────────────────────────────

    async def health_all(self, db=None) -> list[dict]:
        """전 프로필 병렬 health — Settings 탭 상태 pill 데이터."""
        cfg = self.resolve_settings(db)
        profiles = [LLMProfile.from_dict(p) for p in cfg["profiles"]]

        async def _one(profile: LLMProfile) -> dict:
            provider = self.build_provider(profile)
            h = await provider.health()
            return {
                "profile": profile.name,
                "provider": profile.provider,
                "enabled": profile.enabled,
                "base_url": profile.base_url,
                **h,
            }

        return list(await asyncio.gather(*(_one(p) for p in profiles)))

    async def health_for_purpose(self, purpose: str, db=None) -> dict:
        """해당 용도의 primary 프로필 health (기존 /agent/health 호환)."""
        cfg = self.resolve_settings(db)
        route = cfg["routing"].get(purpose) or {}
        profile = self.get_profile(route.get("primary") or "", cfg)
        if profile is None:
            return {"status": "offline", "detail": "no_profile", "model": ""}
        provider = self.build_provider(profile)
        return await provider.health()

    async def list_profile_models(self, name: str, db=None) -> list[str]:
        profile = self.get_profile(name, self.resolve_settings(db))
        if profile is None:
            return []
        return await self.build_provider(profile).list_models()

    async def list_profile_models_detailed(self, name: str, db=None) -> tuple[list[str], Optional[str]]:
        """모델 목록 + 실패 사유 — 프로필 편집 화면의 '목록 조회' 가 사유를 보여 주도록."""
        profile = self.get_profile(name, self.resolve_settings(db))
        if profile is None:
            return [], f"프로필 '{name}' 이 없다."
        return await self.build_provider(profile).list_models_detailed()

    def first_ollama_profile(self, db=None) -> Optional[LLMProfile]:
        """Ollama 전용 기능(pull-model 등)을 위임할 첫 enabled ollama 프로필."""
        cfg = self.resolve_settings(db)
        for raw in cfg["profiles"]:
            if raw.get("provider") == "ollama" and raw.get("enabled", True):
                return LLMProfile.from_dict(raw)
        return None

    # ── 내부 ─────────────────────────────────────────────────────────

    def _semaphore_for(self, profile: LLMProfile) -> asyncio.Semaphore:
        try:
            loop_id = id(asyncio.get_running_loop())
        except RuntimeError:
            loop_id = 0
        key = (profile.name, loop_id)
        sem = self._semaphores.get(key)
        if sem is None:
            sem = asyncio.Semaphore(profile.max_concurrency)
            # 오래된 루프의 세마포어가 무한히 쌓이지 않도록 가볍게 정리
            if len(self._semaphores) > 64:
                self._semaphores.clear()
            self._semaphores[key] = sem
        return sem

    @classmethod
    def record_external_usage(cls, profile_name: str, purpose: str, result: LLMResult) -> None:
        """게이트웨이 밖에서 직접 부른 LLM 호출(예: Claude 분석기)도 같은 사용량 통계·테넌트 귀속에 남긴다."""
        cls._record_stats(profile_name, purpose, result)

    @staticmethod
    def _record_stats(profile_name: str, purpose: str, result: LLMResult) -> None:
        """Redis 시간 버킷 통계 (fail-open). Settings 탭 사용량 대시보드의 데이터 소스."""
        client = _get_redis()
        if not client:
            return
        try:
            bucket = datetime.utcnow().strftime("%Y%m%d%H")
            key = f"llm:stats:{profile_name}:{purpose}:{bucket}"
            pipe = client.pipeline()
            pipe.hincrby(key, "count", 1)
            if result.status != "ok":
                pipe.hincrby(key, "errors", 1)
            pipe.hincrby(key, "latency_ms_sum", max(0, result.latency_ms))
            if result.prompt_tokens:
                pipe.hincrby(key, "prompt_tokens", int(result.prompt_tokens))
            if result.completion_tokens:
                pipe.hincrby(key, "completion_tokens", int(result.completion_tokens))
            pipe.expire(key, 25 * 3600)
            tenant = _llm_tenant.get()
            if tenant and tenant.get("id"):
                # 테넌트별 사용량(멀티테넌시 4단계) — 비용 귀속용. 프로필·purpose 는 합산한다.
                tkey = f"llm:tstats:{tenant['id']}:{bucket}"
                pipe.hincrby(tkey, "count", 1)
                if result.status != "ok":
                    pipe.hincrby(tkey, "errors", 1)
                if result.prompt_tokens:
                    pipe.hincrby(tkey, "prompt_tokens", int(result.prompt_tokens))
                if result.completion_tokens:
                    pipe.hincrby(tkey, "completion_tokens", int(result.completion_tokens))
                pipe.expire(tkey, 25 * 3600)
            pipe.execute()
        except Exception:  # noqa: BLE001
            pass

    @staticmethod
    def usage_stats() -> list[dict]:
        """최근 24h 시간버킷 통계 집계 — ``GET /llm/usage`` 응답 데이터."""
        client = _get_redis()
        if not client:
            return []
        out: list[dict] = []
        try:
            for raw_key in client.scan_iter(match="llm:stats:*", count=500):
                key = raw_key.decode() if isinstance(raw_key, bytes) else str(raw_key)
                parts = key.split(":")
                if len(parts) != 5:
                    continue
                _, _, profile_name, purpose, bucket = parts
                h = client.hgetall(key)
                data = {
                    (k.decode() if isinstance(k, bytes) else k):
                    int(v.decode() if isinstance(v, bytes) else v)
                    for k, v in h.items()
                }
                count = data.get("count", 0)
                out.append({
                    "profile": profile_name,
                    "purpose": purpose,
                    "bucket": bucket,
                    "count": count,
                    "errors": data.get("errors", 0),
                    "avg_latency_ms": (data.get("latency_ms_sum", 0) // count) if count else 0,
                    "prompt_tokens": data.get("prompt_tokens", 0),
                    "completion_tokens": data.get("completion_tokens", 0),
                })
        except Exception:  # noqa: BLE001
            return out
        out.sort(key=lambda x: (x["bucket"], x["profile"], x["purpose"]), reverse=True)
        return out


    @staticmethod
    def tenant_usage_stats() -> dict[str, dict]:
        """최근 24h 테넌트별 합계 — ``GET /tenants/llm-usage`` 응답 데이터 (fail-open)."""
        client = _get_redis()
        if not client:
            return {}
        out: dict[str, dict] = {}
        try:
            for raw_key in client.scan_iter(match="llm:tstats:*", count=500):
                key = raw_key.decode() if isinstance(raw_key, bytes) else str(raw_key)
                parts = key.split(":")
                if len(parts) != 4:
                    continue
                tenant_id = parts[2]
                h = client.hgetall(key)
                agg = out.setdefault(tenant_id, {"count": 0, "errors": 0, "prompt_tokens": 0, "completion_tokens": 0})
                for k, v in h.items():
                    name = k.decode() if isinstance(k, bytes) else k
                    if name in agg:
                        agg[name] += int(v.decode() if isinstance(v, bytes) else v)
        except Exception:  # noqa: BLE001
            return out
        return out


# Module-level singleton
llm_service = LLMService()
