# 점검 항목 관리 (`/inspect?tab=items`, 옛 `/daily-check/settings`) — admin 전용

> 화면 명세 — 그룹 「클러스터 — 운영 점검 / 로그·분석 / 파드 병목」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **[2026-12-22] K8S 점검의 탭(D-305)** — 「점검 항목」 `/inspect?tab=items`(관리자에게만 보임). 옛 `/daily-check/settings` 는 이 탭으로 넘어간다. 「정의 추가」는 필터 줄 오른쪽 끝.

- **파일**: `frontend/src/pages/DeepCheckSettings.tsx` (+ `components/daily-check/{DeepCheckDefinitionForm,DeepCheckDefinitionList,DeepCheckRunHistory,NotificationSettingsPanel}`)
- **목적 / UX**: 인증서 만료, OS 파라미터, 스토리지/네트워크 등 deep-check 항목의 "정의"(check_type, 임계값, cron, params)를 admin 이 CRUD 하는 화면. 클러스터별 전용 정의와 전체 클러스터 공용(글로벌, `cluster_id=NULL`) 정의를 함께 관리하고, **커스텀 체커 3종(`custom_http`/`custom_kubectl`/`custom_promql`)으로 코드 없이 새 점검을 직접 만들 수 있다**. 정의별 실행 이력(개별 로그)도 이 화면에서 확인한다. 라우트는 `RequireAdmin` 가드로 보호.
- **UI 구성**:
  - `ClusterSidebar` — `iconOnly` + `allowAll`(`allLabel="글로벌 + 전체"`) + 단일 선택. 선택된 클러스터로 정의 목록을 필터링(글로벌 정의는 항상 포함). 글로벌 정의의 "즉시 실행" 대상 클러스터로도 사용.
  - 검색 입력 + 카테고리 필터 칩(전체/K8s/OS/스토리지/네트워크/앱 — check-types 의 `category` 기준).
  - 헤더 "정의 추가" 토글 버튼 → MacCard "새 정의"(`DeepCheckDefinitionForm`). Check Type 셀렉트는 "커스텀 (UI 에서 직접 정의)" / "내장 체커" optgroup 으로 구분(`seed_default` 플래그).
  - 행 편집 버튼 → MacCard "편집 — {name}"(같은 폼 재사용, `initial` prop). 폼은 boolean 체크박스 / list 줄바꿈 textarea / 라벨 `(a|b)` 패턴 자동 select / cron 프리셋 + 직접 입력을 지원하고, **"미리 실행"**(저장 전 폼 값 그대로 ad-hoc 실행)과 "Test now"(저장된 값 실행) 버튼이 있다. 결과는 `ExecutionStepsTimeline` + 상세 JSON 으로 표시. "활성" 옆에 **"클러스터 종합 상태에 반영"** 토글(`affectsClusterStatus`, 기본 꺼짐) — 켜면 이 정의의 최신 결과가 클러스터 카드/대시보드 종합 상태 판정에 들어간다(`/clusters/:id` 섹션 참고).
  - `DeepCheckDefinitionList` — sortOrder → name 순 정렬. 행마다 최근 실행 상태 dot(`with_status` 요약)·최근 실행 시각/소요·즉시 실행(이력 기록)·실행 이력·복제·편집·삭제·활성 토글 버튼.
  - `DeepCheckRunHistory` — 실행 이력 버튼으로 여는 MacCard 패널: 상태 필터 칩 + 페이지네이션 목록(상태/시각/클러스터/메시지/소요), 행 펼치면 step 타임라인(`details._steps`)과 상세 JSON. "지금 실행" 버튼 포함.
  - `NotificationSettingsPanel` 하단 배치.
- **Frontend**: `useClusters`, `useCheckTypes`, `useDeepCheckDefinitions(clusterId, includeGlobal, withStatus=true)`, `useCreateDefinition`/`useUpdateDefinition`/`useDeleteDefinition`/`useDuplicateDefinition`/`useRunDefinition`/`useTestDefinition`/`usePreviewCheck`, `useDefinitionResults(definitionId)`. 로컬 state: `selectedClusterId`, `editing`, `adding`, `historyOf`, `search`, `category`. api.ts: `deepCheckDefinitionsApi.list(withStatus)/create/update/remove/duplicate/test/run/preview/results` — 쿼리 파라미터는 수동 snake_case, thresholds/params 는 응답 camelize 를 폼에서 필드명(snake)으로 재정규화.
- **Backend**: `backend/app/routers/check_definitions_router.py` — `GET/POST /api/v1/deep-check/definitions`(`with_status` 시 정의별 최신 결과 요약 포함), `PUT/DELETE /definitions/{id}`(admin, 삭제 시 이력은 `definition_id=NULL` 로 보존), `POST /definitions/{id}/duplicate`(admin, 비활성 복제), `POST /definitions/{id}/test`(operator, 무기록), `POST /definitions/{id}/run`(operator, `DeepCheckResult` 영속), `GET /definitions/{id}/results`(이력 페이지네이션 + status 필터), `POST /definitions/preview`(operator, 저장 전 ad-hoc), `GET /check-types`. `check_type` 은 `app/services/registered_checks/REGISTRY` 화이트리스트 검증, `schedule_cron` 은 `validate_cron_min_interval`(5분 미만 거부). 모델: `DeepCheckDefinition`(+`last_run_at`), `DeepCheckResult`.
- **핵심 기능**:
  - `cluster_id=None` 정의는 모든 클러스터에 적용되는 글로벌 정의로 취급.
  - **커스텀 점검 생성**: `custom_http`(URL/host:port 프로브 — 기대 status/본문 정규식/지연 임계), `custom_kubectl`(읽기전용 verb 화이트리스트 kubectl + lines/number/regex_count 파싱, gte/lte 임계), `custom_promql`(instant 쿼리 + max/min/sum/avg/count 집계). `seed_default=False` 라 자동 시드/체크매트릭스에서 제외되고 admin 이 인스턴스를 직접 만든다.
  - **정의별 개별 로그**: 모든 실행(자동/수동)이 `DeepCheckResult` 로 남고 `details._steps` 에 단계별 로그 저장 → 실행 이력 패널에서 회차별 확인.
  - **`schedule_cron` 배선됨**: 값을 주면 매분 check-matrix 디스패처가 이 정의만 due 평가해 자동 실행(글로벌 정의는 전 클러스터). 비우면 기존처럼 홈 "플랫폼 현황" 매트릭스의 `CheckMatrixSchedule` cron 만 적용(내장 체커의 기본 경로). 둘 다 최소 5분 간격.
  - `sort_order` 로 UI 표시 순서 제어.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
  - **[2026-09-08, D-063·D-064·D-065]** 이 화면을 `/checks/:itemId` 항목 상세로 흡수: 탭을 라이프사이클(정의·테스트·적용·실행방식·로그·히스토리) 순으로 재구성, 클러스터별 오버라이드 표(글로벌 값 vs 클러스터 값)를 추가하고 편집 시 클러스터 전용 정의를 copy-on-write 로 자동 생성(요청 당시엔 클러스터 전용 정의가 없으면 글로벌 정의를 직접 수정했다 — 이후 셀 상세 "실행 방식" 탭의 자동 사본과 `/checks/:itemId` 의 "전용으로 분리"·"글로벌로 복귀"로 반영 완료. 이 화면은 전 항목 검색·일괄 관리용으로 유지). "미리 실행" 버튼을 매트릭스 항목 등록 마법사의 테스트 단계로도 재사용. 설계안: [점검 체계 통합 설계안](https://claude.ai/code/artifact/9d204e4a-c106-48e8-91b8-4d0b37ebc250) §1·§3·§8
