# Observability 지표 대시보드 (`/observability`, `/observability/:clusterId`)

> 화면 명세 — 그룹 「클러스터 — 모니터링 / 리소스 관리」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **허브로 통합(2026-10-22, D-240)**: 이 화면은 K8s 클러스터 허브 `/manager/clusters/:clusterId/metrics` 의 서브뷰로 마운트된다. 옛 URL 은 그 뷰로 redirect(클러스터·쿼리 보존). 레일·h1·`PageShell` 은 허브가 그리고(`lib/k8sHub.ts` 컨텍스트), 아래 설명의 나머지는 그대로다.

- **파일**: `frontend/src/pages/ObservabilityPage.tsx` (+ `components/observability/{MetricsTable,RulesTable,TargetsTable,ActiveAlertsTable,MetricEditModal,DisabledMetricsSection,ObservabilitySettingsDialog,shared}`).
- **목적 / UX**: 클러스터에 깔린 관측 스택(`kube-prometheus-stack`, 이후 `alert-forwarder`/`opensearch-stack`/`fluent-operator`)의 **개별 지표를 dense 리스트 테이블**로 한 화면에서 훑는다. 하단의 PromQL 카드(`MetricCardsPanel`)와 달리 수십 개 지표를 스캔하는 용도.
- **UI 구성**:
  - `ClusterSidebar` — `iconOnly` 단일 선택(클러스터별 Prometheus 를 봐야 하므로 `allowAll` 없음).
  - 상단 `PageHeader` "관측 지표"(2026-10-14, D-117) — 예전 "Observability 모듈" 카드 제목을 페이지 제목으로 올렸다.
  - 모듈 탭(카드 래퍼 없는 pill 줄, `aria-pressed`) — 지표가 없는 "준비 중" 모듈도 선택할 수 있고, 본문 `EmptyState` 에서 첫 지표를 추가하면 활성화된다(D-186 ③).
  - 뷰 탭(`role=tablist/tab`) — **계층 / 지표 / 알람 규칙 / 스크레이프 대상 / 발화 중 알람** (계층은 K8S 7계층 모듈에서만, 규칙·대상·알람은 kube-prometheus-stack 에서만). 기본은 K8S 7계층 모듈의 계층 보기(2026-12-18).
  - 계층 시트(`LayerMatrix`, 계층 목록 `shared.tsx` `OSI_LAYERS`) — L7→L1 행, 상태(가장 나쁜 신호)·이상/신호 `n/m`·대표 이상 값·신호 이름. 이상 계층은 처음부터 펼침, 신호 행은 값·임계·편집(연필 → `MetricEditModal`). 카테고리가 L1~L7 이 아닌 지표는 「미분류」. 같은 `metrics/values` 응답을 카테고리로 묶을 뿐 새 API 없음. 계획 `docs/OBSERVABILITY_7LAYER_PLAN.md`. 뷰·규칙 상태·대상 상태·모듈·검색어는 URL(`useUrlParams` — `view`·`state`·`health`·`module`·`q`)에 남는다.
  - 툴바 — `SourceBadge`(실시간 vs 스냅샷 n분 전, 오래됨 표시, 갱신이 실패하면 "갱신 실패 · 마지막 성공 n분 전"), 지표 추가, 새로고침, 설정(톱니 — `ObservabilitySettingsDialog`, push 스냅샷 "오래됨" 기준 분, admin 만 저장). 쓰기 버튼은 viewer 에게 숨기지 않고 `useCanOperate` 로 비활성 + 사유.
  - 상태 분기 — 클러스터 미선택 → 로딩 → 조회 실패 `ErrorState`(다시 시도) → `offline` `OfflineState`(서버 사유 + 연동 꺼짐이면 클러스터 정보 수정 링크) → 빈 배열. 일부 소스 실패(`errors[]`)·오래된 스냅샷(`stale`)·`source=partial` 은 표 위 `ObservabilityNotice` 로 "목록이 불완전" 안내(빈 문구 대신 사유).
  - 지표 테이블 — 상태 dot(색 + 라벨) · 지표 · 카테고리 · 현재값 · 임계 · 대상(라벨) · PromQL · 편집. 행 첫 셀 `ExpandButton`(`aria-expanded`, 키보드)으로 설명/전체 라벨/PromQL/참고문서 펼침(알람 규칙·스크레이프 대상·발화 중 알람 표도 같음). 상단에 정상·경고·심각·수집 불가 요약 pill. 표 아래 **사용 안 함 N개** 접힘 섹션(`DisabledMetricsSection`) — 꺼 둔 지표를 편집·다시 켬.
  - 지표 편집 모달(`MetricEditModal`) — **미리 조회** 버튼으로 저장 전 PromQL 을 선택 클러스터에서 시험 조회(샘플 최대 20개, 인라인 결과 — 실행 로그 대상 아님), 지표 삭제는 `ConfirmDialog`(danger), 지표 정의 로딩 중엔 편집 버튼 비활성(사유 표시). 서버에는 단건 조회 `GET /metrics/{id}` 도 있다.
  - 표기 — 상태값 라벨 맵(발화·대기·비활성·기록 규칙 / 정상·중단·알 수 없음 / 심각·경고·정보, 원문은 `title`), 빈 값 `—`.
  - 하단 MacCard "PromQL 카드"(`components/dashboard/MetricCardsPanel.tsx`, 2026-10-22 구 `/cluster-overview` 에서 이관) — `metric_cards` 전역 카드(클러스터 선택과 무관, `PROMETHEUS_URL` 기준) 조회·추가·편집·삭제. 추가/편집 `AddMetricCardModal`(공유 범위 `TenantScopeSelect` 포함), 삭제 `ConfirmDialog`. 쓰기는 `useCanOperate` 비활성 + 사유. 훅 `useMetricCards`/`useMetricResults`/`useDeleteMetricCard`, 백엔드 `routers/promql.py`.
- **Frontend**: `useObservabilityModules`, `useObservabilityMetrics`(`include_disabled=true`), `useMetricValues`, `usePromRules`, `usePromTargets`, `usePromActiveAlerts`(`hooks/useObservability.ts`, 30초 `refetchInterval`), `useCreateMetric`/`useUpdateMetric`/`useDeleteMetric`, `usePreviewMetric`, `useObservabilitySettings`/`useUpdateObservabilitySettings`, `useCanOperate`. `useClusterRouteParam('/observability')`, `useUrlParams`. api.ts: `observabilityApi.*`(`previewMetric`·`settings`·`updateSettings` 포함).
- **Backend**: 라우터 `backend/app/routers/observability.py`.
  - 조회: `GET /api/v1/observability/{modules,metrics,metrics/values,metrics/{id}}`(`?include_disabled`), `GET /observability/prometheus/{rules,targets,active-alerts}`. 조회 4종(`metrics/values`·`rules`·`targets`·`active-alerts`)은 **캐시를 보기 전에** `_visible_cluster` 로 클러스터 read 권한을 확인한다 — `cluster_id` 생략(전역 Prometheus)은 admin 만, 그 외 422(D-181). 응답에 `errors[]`(소스별 실패 사유)·`stale`·`snapshot_age_sec`, 발화 중 알람은 `source=partial` 가능(D-183).
  - 카탈로그(`require_operator`, 감사 `observability.module.*`·`observability.metric.*` — id·이름만): 모듈 `POST`·`PUT`·`DELETE /observability/modules`, 지표 `POST`·`PUT`·`DELETE /observability/metrics`, `POST /observability/metrics/preview`(`{cluster_id, query}` → 샘플 `[{labels:[{k,v}], value}]` 최대 20, fail-safe).
  - 설정: `GET /observability/settings` · `PUT`(admin) — AppSetting `observability.settings.stale_minutes`(기본 15, 1~1440), 서비스 `services/observability/view_settings.py`.
  - 모델: `models/observability.py`(`ObservabilityModule`/`ObservabilityMetric`/`ObservabilitySnapshot`). 서비스: `services/prometheus_service.py`(rules/targets/status 확장) · `services/alertmanager_service.py`.
- **핵심 기능**:
  - 지표 카탈로그가 **DB 행**이라 PromQL·임계값·표시형식을 화면에서 편집(CLAUDE.md §UI-First) — 저장 전 미리 조회, 삭제 확인, 사용 안 함 지표 재활성. 새 모듈도 지표 행 추가만으로 활성화.
  - 수집 경로 2종 — `pull`(PEP 가 직접 조회) / `push`(in-cluster 수집기 스냅샷). 클러스터의 `observability_mode` 로 결정하고 응답의 `source`/`collectedAt`/`stale` 로 신선도 표시("오래됨" 기준은 화면 설정).
  - Prometheus/Alertmanager 미도달 시 500 이 아니라 `offline` + 안내 문구(fail-safe 계약) — 화면은 미도달·조회 실패·부분 실패를 "없음"과 구분해 보여준다.
  - 테넌트 격리 — 다른 테넌트 클러스터의 지표·규칙·대상·알람은 캐시가 데워져 있어도 403.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
