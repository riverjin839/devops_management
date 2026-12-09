"""LLM 게이트웨이 설정 라우터 — Settings → AI/LLM 탭의 백엔드.

- 설정(프로필/라우팅/analyzer_backend/언어)은 AppSetting ``llm_settings`` 에 저장.
- API 키 원문은 절대 반환하지 않는다 — ``llm_credentials`` (암호화 테이블) 의
  이름 목록과 마스킹 힌트만 노출한다.
- 쓰기 계열은 admin 전용.
"""
from __future__ import annotations

import logging
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth.deps import get_cluster_scope, get_tenant_scope, require_admin
from app.config import settings
from app.database import get_db
from app.models.app_setting import AppSetting
from app.models.llm_credential import LlmCredential
from app.models.user import User
from app.services.llm import llm_service, LLM_SETTINGS_KEY, PURPOSES
from app.services.llm.base import LLMProfile
from app.services.llm.diagnostics import diagnose_profile
from app.services.llm.service import merge_llm_settings
from app.services.sse import stream_async_job

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/llm", tags=["llm-settings"])


# ── Schemas ───────────────────────────────────────────────────────────

class LlmProfileSchema(BaseModel):
    name: str = Field(..., min_length=1, max_length=64)
    provider: str = Field(..., pattern="^(ollama|openai_compat)$")
    base_url: str = Field(..., min_length=1)
    model: str = Field(default="")
    api_key_ref: str = Field(default="")
    timeout_seconds: int = Field(default=120, ge=5, le=600)
    max_concurrency: int = Field(default=2, ge=1, le=32)
    enabled: bool = True
    # 게이트웨이(HTTPRoute/Ingress) 뒤 모델 서버용 고급 옵션 — 기본값은 기존 동작.
    api_path: str = Field(default="/v1", max_length=128)
    tls_verify: bool = True
    ca_bundle: str = Field(default="", max_length=512)
    use_env_proxy: bool = True
    host_header: str = Field(default="", max_length=253)
    auth_header: str = Field(default="Authorization", max_length=64)
    auth_scheme: str = Field(default="Bearer", max_length=32)
    # [{"name": "x-model", "value": "qwen3"}] — 비밀 아닌 값만(키는 api_key_ref).
    extra_headers: list[dict[str, str]] = Field(default_factory=list)


class LlmRouteSchema(BaseModel):
    primary: str
    fallback: Optional[str] = None
    # 용도별 모델 — LiteLLM 처럼 한 프로필(주소)에 여러 모델이 있을 때. 비우면 프로필 기본 모델.
    primary_model: str = Field(default="", max_length=200)
    fallback_model: str = Field(default="", max_length=200)


class LlmRagSchema(BaseModel):
    mode: str = Field(default="hybrid", pattern="^(hybrid|vector|keyword)$")
    query_rewrite: bool = True
    rerank: bool = False


class LlmChatMemorySchema(BaseModel):
    summarize: bool = False


class LlmSettingsPayload(BaseModel):
    language: str = Field(default="ko", pattern="^(ko|en)$")
    analyzer_backend: str = Field(default="rule_based", pattern="^(claude|local_llm|rule_based)$")
    embedding_model: str = Field(default="")
    profiles: list[LlmProfileSchema]
    routing: dict[str, LlmRouteSchema]
    rag: LlmRagSchema = Field(default_factory=LlmRagSchema)
    chat_memory: LlmChatMemorySchema = Field(default_factory=LlmChatMemorySchema)


class LlmTestRequest(BaseModel):
    profile: str
    prompt: str = Field(
        default="한국어로 한 문장으로 답하세요: 정상적으로 연결되면 '연결 확인 완료' 라고 답하십시오.",
        max_length=500,
    )


class LlmProbeModelsRequest(BaseModel):
    """저장 전 프로필(편집 중 값)로 모델 목록 조회 — 키는 api_key_ref 로만 해석한다."""
    profile: LlmProfileSchema


class LlmDiagnoseRequest(BaseModel):
    profile: str


class LlmCredentialCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=64)
    api_key: str = Field(..., min_length=1, max_length=4096)


# ── Settings CRUD ─────────────────────────────────────────────────────

@router.get("/settings")
def get_llm_settings(db: Session = Depends(get_db)):
    """현재 유효 설정 (defensive merge 적용, 키 원문 없음)."""
    cfg = llm_service.resolve_settings(db)
    return {"data": cfg, "purposes": list(PURPOSES)}


@router.put("/settings")
def update_llm_settings(
    payload: LlmSettingsPayload,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    if not payload.profiles:
        raise HTTPException(status_code=400, detail="프로필이 최소 1개 필요합니다.")
    names = [p.name.strip() for p in payload.profiles]
    if len(set(names)) != len(names):
        raise HTTPException(status_code=400, detail="프로필 이름이 중복됩니다.")
    name_set = set(names)
    for purpose, route in payload.routing.items():
        if purpose not in PURPOSES:
            raise HTTPException(status_code=400, detail=f"알 수 없는 용도(purpose): {purpose}")
        if route.primary not in name_set:
            raise HTTPException(
                status_code=400,
                detail=f"용도 '{purpose}' 의 primary 프로필 '{route.primary}' 이 존재하지 않습니다.",
            )
        if route.fallback and route.fallback not in name_set:
            raise HTTPException(
                status_code=400,
                detail=f"용도 '{purpose}' 의 fallback 프로필 '{route.fallback}' 이 존재하지 않습니다.",
            )
    # credential 참조 유효성 (경고 수준 — 저장은 허용하되 알려준다)
    warnings: list[str] = []
    # 모델 미지정 경고 — 용도별 모델도, 프로필 기본 모델도 비면 그 용도 호출은 서버가 거부한다.
    default_models = {p.name.strip(): p.model.strip() for p in payload.profiles}
    for purpose, route in payload.routing.items():
        if purpose == "embedding":
            continue
        if not route.primary_model.strip() and not default_models.get(route.primary, ""):
            warnings.append(f"용도 '{purpose}' 의 모델이 비어 있습니다 — 라우팅 표에서 모델을 고르거나 "
                            f"프로필 '{route.primary}' 의 기본 모델을 지정하세요.")
    for p in payload.profiles:
        ref = (p.api_key_ref or "").strip()
        if ref.startswith("credential:"):
            cred_name = ref[len("credential:"):].strip()
            exists = db.query(LlmCredential).filter(LlmCredential.name == cred_name).first()
            if exists is None:
                warnings.append(f"프로필 '{p.name}' 이 참조하는 자격증명 '{cred_name}' 이 없습니다.")
    # 임베딩 모델 변경 경고 — pgvector 차원 결합 (기존 임베딩 재계산 필요)
    current = llm_service.resolve_settings(db)
    new_embedding_model = payload.embedding_model.strip() or settings.embedding_model
    if new_embedding_model != current.get("embedding_model"):
        warnings.append(
            "임베딩 모델이 변경됩니다 — 기존에 저장된 임베딩(work_items/work_guides)과 "
            "비교할 수 없게 되므로 전체 재계산이 필요합니다. 차원(embedding_dim)이 다르면 "
            "저장 자체가 실패합니다."
        )

    value = {
        "language": payload.language,
        "analyzer_backend": payload.analyzer_backend,
        "embedding_model": new_embedding_model,
        "profiles": [p.model_dump() for p in payload.profiles],
        "routing": {k: v.model_dump() for k, v in payload.routing.items()},
        "rag": payload.rag.model_dump(),
        "chat_memory": payload.chat_memory.model_dump(),
    }
    row = db.query(AppSetting).filter(AppSetting.key == LLM_SETTINGS_KEY).first()
    if row is None:
        row = AppSetting(key=LLM_SETTINGS_KEY, value=value)
        db.add(row)
    else:
        row.value = value
    db.commit()
    llm_service.invalidate_cache()
    return {"data": merge_llm_settings(value), "warnings": warnings}


# ── Health / Models / Test ────────────────────────────────────────────

@router.get("/health")
async def llm_health(db: Session = Depends(get_db)):
    """전 프로필 병렬 health — Settings 탭 상태 pill."""
    return {"data": await llm_service.health_all(db)}


@router.get("/profiles/{name}/models")
async def llm_profile_models(name: str, db: Session = Depends(get_db)):
    """프로필 엔드포인트의 모델 목록 (ollama: /api/tags, openai_compat: {api_path}/models).

    실패 사유(``error``)를 함께 돌려 화면이 "오프라인?" 대신 실제 원인(HTTP 404·TLS·프록시)을 보여 준다.
    """
    if llm_service.get_profile(name, llm_service.resolve_settings(db)) is None:
        raise HTTPException(status_code=404, detail=f"프로필 '{name}' 이 없습니다.")
    models, error = await llm_service.list_profile_models_detailed(name, db)
    return {"data": models, "error": error}


@router.post("/probe-models")
async def llm_probe_models(
    body: LlmProbeModelsRequest,
    _: User = Depends(require_admin),
):
    """편집 중(저장 전) 프로필 값으로 모델 목록을 조회한다 — 새 프로필도 저장 없이 모델을 고를 수 있게.

    실패해도 500 을 내지 않고 ``error`` 에 사유(HTTP 코드·TLS·프록시)를 담는다.
    """
    profile = LLMProfile.from_dict(body.profile.model_dump())
    models, error = await llm_service.build_provider(profile).list_models_detailed()
    return {"data": models, "error": error}


@router.post("/test")
async def llm_test(
    body: LlmTestRequest,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    """짧은 프롬프트 1회 호출로 프로필 연결을 검증한다 (라우팅 우회, 해당 프로필 직접)."""
    profile = llm_service.get_profile(body.profile, llm_service.resolve_settings(db))
    if profile is None:
        raise HTTPException(status_code=404, detail=f"프로필 '{body.profile}' 이 없습니다.")
    provider = llm_service.build_provider(profile)
    result = await provider.chat(body.prompt, system="간결하게 한국어로 답하십시오.")
    return {
        "status": result.status,
        "latency_ms": result.latency_ms,
        "model": result.model,
        "answer_preview": (result.text or "")[:300],
        "error": result.error,
    }


@router.post("/diagnose")
async def llm_diagnose(
    body: LlmDiagnoseRequest,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    """프로필 연결을 계층별로 진단한다 — SSE(log/step/result).

    설정 원천 → DNS → TCP → 서버 → 모델 목록·이름 해석 → 모델 정보 → 실제 생성 순서로
    확인하고, 단계마다 조치 힌트를 로그로 남긴다(``services/llm/diagnostics.py``).
    """
    cfg = llm_service.resolve_settings(db)
    profile = llm_service.get_profile(body.profile, cfg)
    if profile is None:
        raise HTTPException(status_code=404, detail=f"프로필 '{body.profile}' 이 없습니다.")
    stored = db.query(AppSetting).filter(AppSetting.key == LLM_SETTINGS_KEY).first() is not None
    api_key = llm_service.resolve_api_key(profile)
    route_models = _route_models_for(profile.name, cfg)
    key_problem = "" if api_key else llm_service.explain_missing_key(profile)

    async def job(_sdb, emit):
        return await diagnose_profile(profile, emit, settings_stored=stored, api_key=api_key,
                                      route_models=route_models, key_problem=key_problem)

    return stream_async_job(job, name="llm-diagnose")


_PURPOSE_LABELS = {
    "chat": "챗봇", "incident_analysis": "장애 분석", "review_summary": "점검 리뷰/요약",
    "arch_doc": "아키텍처 문서", "trends": "트렌드", "ops_findings": "AI 진단", "ops_daily_report": "운영 점검 리포트",
    "wiki_compile": "위키 초안", "query_rewrite": "질문 재작성", "rerank": "검색 재순위",
}


def _route_models_for(profile_name: str, cfg: dict) -> list[tuple[str, str]]:
    """이 프로필을 쓰는 라우팅의 (용도 라벨, 모델) — 진단이 실제로 쓸 모델로 응답을 시험하게."""
    out: list[tuple[str, str]] = []
    for purpose, route in (cfg.get("routing") or {}).items():
        if purpose == "embedding" or not isinstance(route, dict):
            continue
        label = _PURPOSE_LABELS.get(purpose, purpose)
        for slot, key in (("primary", "primary_model"), ("fallback", "fallback_model")):
            model = (route.get(key) or "").strip()
            if route.get(slot) == profile_name and model and (label, model) not in out:
                out.append((label if slot == "primary" else f"{label} fallback", model))
    return out


@router.get("/usage")
def llm_usage(_: Session = Depends(get_db)):
    """프로필 × 용도별 최근 24h 사용량 (Redis 시간버킷 집계, fail-open)."""
    return {"data": llm_service.usage_stats()}


# ── RAG (근거 검색) ───────────────────────────────────────────────────

@router.get("/rag-search")
async def rag_search(
    q: str,
    k: int = 5,
    db: Session = Depends(get_db),
    scope=Depends(get_cluster_scope),
    tscope=Depends(get_tenant_scope),
):
    """사내 지식(작업 가이드/업무 이력/운영 노트) 유사 검색 — 정보요청 칩의
    '트러블슈팅 이력 첨부' 모달 + 근거 탐색용. fail-safe (실패 시 빈 목록)."""
    from app.services import rag_service
    citations = await rag_service.retrieve(db, q, k=min(max(k, 1), 20), cluster_scope=scope, tenant_scope=tscope)
    return {"data": citations}


@router.post("/backfill-embeddings")
def backfill_embeddings_endpoint(_: User = Depends(require_admin)):
    """embedding 이 NULL 인 지식 문서 전수 백필 — 전용 llm 큐에서 실행 (admin)."""
    try:
        from app.celery_app import backfill_embeddings
        backfill_embeddings.apply_async(queue="llm")
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"백필 큐잉 실패: {e}")
    return {"ok": True, "detail": "백필이 llm 큐에서 실행됩니다. 시간이 걸릴 수 있습니다."}


# ── 자동 분석 범위 (scope) ────────────────────────────────────────────

@router.get("/analysis-scope")
def get_llm_analysis_scope(db: Session = Depends(get_db)):
    """알람 → AI 자동 분석 범위 규칙 (AppSetting `llm_analysis_scope`)."""
    from app.services.observability.analysis_hook import get_analysis_scope
    return {"data": get_analysis_scope(db, use_cache=False)}


@router.put("/analysis-scope")
def update_llm_analysis_scope(
    payload: dict,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    """자동 분석 범위 저장. 활성화 시 llm 큐 소비자(전용 워커) 존재를 검사해 경고한다."""
    from app.services.observability.analysis_hook import set_analysis_scope
    scope = set_analysis_scope(db, payload if isinstance(payload, dict) else {})
    warnings: list[str] = []
    if scope["enabled"]:
        try:
            from app.celery_app import celery_app
            active = celery_app.control.inspect(timeout=1.0).active_queues() or {}
            has_llm = any(
                q.get("name") == "llm"
                for queues in active.values() for q in (queues or [])
            )
            if not has_llm:
                warnings.append(
                    "llm 큐를 소비하는 워커가 감지되지 않았습니다 — 분석 요청이 큐에 쌓이기만 합니다. "
                    "celery-worker-llm (`celery -A app.celery_app worker -Q llm`) 배포를 확인하세요."
                )
        except Exception:  # noqa: BLE001
            warnings.append("llm 큐 워커 상태를 확인하지 못했습니다 (브로커 응답 없음).")
    return {"data": scope, "warnings": warnings}


# ── Credentials ───────────────────────────────────────────────────────

def _mask_key(key: str) -> str:
    if len(key) <= 8:
        return "****"
    return f"{key[:3]}****{key[-4:]}"


@router.get("/credentials")
def list_credentials(db: Session = Depends(get_db), _: User = Depends(require_admin)):
    rows = db.query(LlmCredential).order_by(LlmCredential.name).all()
    return {"data": [
        {
            "name": r.name,
            "hint": _mask_key(r.api_key or ""),
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]}


@router.post("/credentials")
def create_credential(
    body: LlmCredentialCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    existing = db.query(LlmCredential).filter(LlmCredential.name == body.name).first()
    if existing is not None:
        # upsert — 같은 이름이면 키 교체 (회전 용도)
        existing.api_key = body.api_key
        db.commit()
        return {"data": {"name": existing.name, "hint": _mask_key(body.api_key)}, "updated": True}
    row = LlmCredential(name=body.name, api_key=body.api_key)
    db.add(row)
    db.commit()
    return {"data": {"name": row.name, "hint": _mask_key(body.api_key)}, "updated": False}


@router.delete("/credentials/{name}")
def delete_credential(
    name: str,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    row = db.query(LlmCredential).filter(LlmCredential.name == name).first()
    if row is None:
        raise HTTPException(status_code=404, detail=f"자격증명 '{name}' 이 없습니다.")
    # 참조 중인 프로필이 있으면 경고와 함께 거부
    cfg = llm_service.resolve_settings(db)
    ref = f"credential:{name}"
    users = [p["name"] for p in cfg["profiles"] if (p.get("api_key_ref") or "").strip() == ref]
    if users:
        raise HTTPException(
            status_code=400,
            detail=f"프로필 {users} 이 이 자격증명을 참조 중입니다. 먼저 프로필에서 참조를 제거하세요.",
        )
    db.delete(row)
    db.commit()
    return {"ok": True}
