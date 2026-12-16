"""Observability Pydantic 스키마.

주의 — 라벨 키 보존:
`services/api.ts` 의 axios 인터셉터가 응답의 **모든 키**를 snake_case → camelCase 로 바꾼다.
Prometheus 라벨(`job_name`, `kubernetes_namespace` …)을 dict 로 그대로 내보내면 키가 깨지므로,
라벨/어노테이션은 `[{k, v}]` 쌍 배열로, raw 페이로드는 **문자열**로 내보낸다.
"""
from __future__ import annotations

from datetime import datetime
from typing import Any, Optional
from uuid import UUID

from pydantic import AliasChoices, BaseModel, Field


class KV(BaseModel):
    """키 변환에 안전한 라벨 1쌍."""

    k: str
    v: str


def to_kv(mapping: Optional[dict[str, Any]]) -> list[KV]:
    if not isinstance(mapping, dict):
        return []
    return [KV(k=str(key), v="" if val is None else str(val)) for key, val in sorted(mapping.items())]


# ── 모듈 / 지표 카탈로그 ─────────────────────────────────────────────────────

class ObservabilityModuleOut(BaseModel):
    id: UUID
    key: str
    label: str
    description: Optional[str] = None
    icon: Optional[str] = None
    status: str
    enabled: bool
    sort_order: int
    metric_count: int = 0

    class Config:
        from_attributes = True


class ObservabilityMetricOut(BaseModel):
    id: UUID
    module_key: str
    key: str
    label: str
    category: str
    promql: str
    unit: str
    display_type: str
    thresholds: Optional[str] = None
    invert: bool
    help: Optional[str] = None
    doc_url: Optional[str] = None
    sort_order: int
    enabled: bool

    class Config:
        from_attributes = True


class ObservabilityMetricInput(BaseModel):
    module_key: str = Field(min_length=1, max_length=64)
    key: str = Field(min_length=1, max_length=100)
    label: str = Field(min_length=1, max_length=150)
    category: str = Field(default="general", max_length=50)
    promql: str = Field(min_length=1)
    unit: str = Field(default="", max_length=20)
    display_type: str = Field(default="value", max_length=20)
    thresholds: Optional[str] = Field(default=None, max_length=100)
    invert: bool = False
    help: Optional[str] = None
    doc_url: Optional[str] = Field(default=None, max_length=1024)
    sort_order: int = 0
    enabled: bool = True


class ObservabilityMetricUpdate(BaseModel):
    label: Optional[str] = Field(default=None, max_length=150)
    category: Optional[str] = Field(default=None, max_length=50)
    promql: Optional[str] = None
    unit: Optional[str] = Field(default=None, max_length=20)
    display_type: Optional[str] = Field(default=None, max_length=20)
    thresholds: Optional[str] = Field(default=None, max_length=100)
    invert: Optional[bool] = None
    help: Optional[str] = None
    doc_url: Optional[str] = Field(default=None, max_length=1024)
    sort_order: Optional[int] = None
    enabled: Optional[bool] = None


class MetricValueOut(BaseModel):
    """지표 1행의 현재값 — dense 테이블 한 줄에 대응."""

    metric_id: UUID
    key: str
    label: str
    category: str
    unit: str
    display_type: str
    thresholds: Optional[str] = None
    invert: bool = False
    help: Optional[str] = None
    doc_url: Optional[str] = None
    promql: str
    # ok | warning | critical | unknown  (임계값 판정 결과)
    state: str = "unknown"
    value: Optional[float] = None
    labels: list[KV] = Field(default_factory=list)
    # 동일 지표에서 시리즈가 여러 개면 대표값(최댓값/최솟값) 외 나머지 개수
    series_count: int = 0
    status: str = "ok"                 # ok | error | offline  (조회 결과)
    error: Optional[str] = None


class SourceError(BaseModel):
    """조회 실패 1건 — 어느 출처가 실패했는지 화면이 "없음"과 구분하게 한다(D-183)."""

    source: str                        # prometheus | alertmanager | push
    message: str


class MetricValuesResponse(BaseModel):
    module: str
    cluster_id: Optional[UUID] = None
    source: str = "live"               # live | snapshot | offline
    collected_at: Optional[datetime] = None
    detail: Optional[str] = None       # offline 사유 등 화면 안내 문구
    data: list[MetricValueOut] = Field(default_factory=list)
    # D-183 — 조회 실패 출처(정상이면 빈 배열) + push 스냅샷 신선도. 전부 추가 필드(하위 호환).
    errors: list[SourceError] = Field(default_factory=list)
    stale: bool = False
    snapshot_age_sec: Optional[int] = None


class PromRuleOut(BaseModel):
    group: str
    file: Optional[str] = None
    name: str
    type: str = "alerting"             # alerting | recording
    state: Optional[str] = None        # firing | pending | inactive
    severity: Optional[str] = None
    duration: Optional[float] = None   # `for` (초)
    query: str = ""
    health: Optional[str] = None
    last_error: Optional[str] = None
    evaluation_time: Optional[float] = None
    last_evaluation: Optional[str] = None
    active_alerts: int = 0
    labels: list[KV] = Field(default_factory=list)
    annotations: list[KV] = Field(default_factory=list)


class PromTargetOut(BaseModel):
    job: str
    instance: str
    health: str = "unknown"            # up | down | unknown
    scrape_pool: Optional[str] = None
    scrape_url: Optional[str] = None
    last_scrape: Optional[str] = None
    last_scrape_duration: Optional[float] = None
    last_error: Optional[str] = None
    labels: list[KV] = Field(default_factory=list)


class ActiveAlertOut(BaseModel):
    alertname: str
    state: str = "firing"              # firing | pending
    severity: Optional[str] = None
    namespace: Optional[str] = None
    resource: Optional[str] = None
    summary: Optional[str] = None
    active_at: Optional[str] = None
    value: Optional[str] = None
    origin: str = "prometheus"         # prometheus | alertmanager
    labels: list[KV] = Field(default_factory=list)
    annotations: list[KV] = Field(default_factory=list)


class PromViewResponse(BaseModel):
    """규칙/타겟/발화중알람 공통 봉투."""

    cluster_id: Optional[UUID] = None
    # live | snapshot | offline | partial(Prometheus 실패 + Alertmanager 알람만 — 발화 중 알람 전용)
    source: str = "live"
    collected_at: Optional[datetime] = None
    detail: Optional[str] = None
    rules: list[PromRuleOut] = Field(default_factory=list)
    targets: list[PromTargetOut] = Field(default_factory=list)
    alerts: list[ActiveAlertOut] = Field(default_factory=list)
    # D-183 — 조회 실패 출처(정상이면 빈 배열) + push 스냅샷 신선도. 전부 추가 필드(하위 호환).
    errors: list[SourceError] = Field(default_factory=list)
    stale: bool = False
    snapshot_age_sec: Optional[int] = None


# ── 관측 화면 설정 / 카탈로그 편집 보조 ──────────────────────────────────────

class ObservabilitySettingsOut(BaseModel):
    """AppSetting ``observability.settings`` — push 스냅샷 "오래됨" 기준(분)."""

    stale_minutes: int = 15


class ObservabilitySettingsUpdate(BaseModel):
    stale_minutes: int = Field(ge=1, le=1440)


class ObservabilityModuleInput(BaseModel):
    key: str = Field(min_length=1, max_length=64)
    label: str = Field(min_length=1, max_length=100)
    description: Optional[str] = Field(default=None, max_length=500)
    icon: Optional[str] = Field(default=None, max_length=64)
    status: str = Field(default="planned", max_length=16)
    enabled: bool = True
    sort_order: int = 0


class ObservabilityModuleUpdate(BaseModel):
    label: Optional[str] = Field(default=None, min_length=1, max_length=100)
    description: Optional[str] = Field(default=None, max_length=500)
    icon: Optional[str] = Field(default=None, max_length=64)
    status: Optional[str] = Field(default=None, max_length=16)
    enabled: Optional[bool] = None
    sort_order: Optional[int] = None


class MetricPreviewInput(BaseModel):
    """저장 전 PromQL 미리 조회(D-186). ``promql`` 이름으로 보내도 받는다."""

    cluster_id: UUID
    query: str = Field(
        min_length=1, max_length=2000,
        validation_alias=AliasChoices("query", "promql"),
    )


class MetricPreviewSample(BaseModel):
    # 다른 엔드포인트와 같이 [{k, v}] — 프론트 응답 인터셉터가 dict 키를 camelCase 로 바꿔 라벨 이름이 변하지 않게.
    labels: list[KV] = Field(default_factory=list)
    value: Optional[float] = None


class MetricPreviewOut(BaseModel):
    ok: bool
    result_type: Optional[str] = None      # vector | scalar | matrix | string
    samples: list[MetricPreviewSample] = Field(default_factory=list)   # 최대 20개
    series_count: int = 0                  # 잘리기 전 전체 시리즈 수
    error: Optional[str] = None
    duration_ms: int = 0


# ── AI 장애 분석 ─────────────────────────────────────────────────────────────

class IncidentAnalysisOut(BaseModel):
    """AI 장애 분석 결과 (분석 전용 — 실행 가능한 필드 없음).

    ``trigger`` 에 따라 ``alert_event_id`` 또는 ``k8s_event_id`` 중 하나만 채워진다
    (alert|k8s_event|manual — manual 은 둘 다 비어 있을 수 있음)."""
    id: UUID
    alert_event_id: Optional[UUID] = None
    k8s_event_id: Optional[UUID] = None
    cluster_id: Optional[UUID] = None
    namespace: Optional[str] = None
    resource: Optional[str] = None
    trigger: str
    status: str
    severity: Optional[str] = None
    root_cause: Optional[str] = None
    suggested_actions: list[str] = Field(default_factory=list)
    related_runbooks: list[str] = Field(default_factory=list)
    confidence: Optional[float] = None
    # 대체 결과 여부 — null 은 컬럼 도입 전 레코드(화면이 confidence 0 으로 보조 판정).
    degraded: Optional[bool] = None
    citations: list[dict] = Field(default_factory=list)
    analyzed_by: Optional[str] = None
    matched_rule_id: Optional[str] = None
    duration_ms: Optional[int] = None
    error: Optional[str] = None
    created_at: datetime
    finished_at: Optional[datetime] = None


# ── Ingest ───────────────────────────────────────────────────────────────────

class SnapshotIngestInput(BaseModel):
    """push 모드 수집기가 보내는 스냅샷 1건."""

    cluster: Optional[str] = None          # 클러스터 이름 또는 UUID 문자열
    module: str = "kube-prometheus-stack"
    kind: str                              # metrics | rules | targets | alerts | status
    collected_at: Optional[datetime] = None
    payload: Any = None
