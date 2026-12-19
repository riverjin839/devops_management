# 일일 점검 리뷰 (`/daily-check/review`, `/daily-check/review/:clusterId`)

> 화면 명세 — 그룹 「클러스터 — 운영 점검 / 로그·분석 / 파드 병목」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **허브로 통합(2026-10-22, D-240)**: 이 화면은 K8s 클러스터 허브 `/manager/clusters/:clusterId/review` 의 서브뷰로 마운트된다. 옛 URL 은 그 뷰로 redirect(클러스터·쿼리 보존). 레일·h1·`PageShell` 은 허브가 그리고(`lib/k8sHub.ts` 컨텍스트), 아래 설명의 나머지는 그대로다.

> **2026-10-14 (D-128) → 2026-12-14 D-261 로 대체**: 기본 점검·심층 점검 실행은 결과를 폴링해 보여 주고, 오류·경고는 토스트로 한 번 알린다.
> 리소스 추이 "지금 스냅샷" 도 수집 완료를 폴링한다.

- **파일**: `frontend/src/pages/DailyCheckReview.tsx` (+ `components/daily-check/{AiSummaryCard,TrendChart,DiffPanel,DeepCheckGrid,NotificationSettingsPanel,ResourceTrendChecklist}`)
- **목적 / UX**: 클러스터별 daily check 회차(점검 회차 선택 드롭다운)를 고르면, 그 회차의 AI 요약/원격조치 제안, deep-check 항목별 결과 그리드, 이전 회차와의 diff, 최근 7일 트렌드 차트를 한 화면에서 확인한다. 상단 버튼으로 기본 헬스체크와 등록된 심층 점검 정의 실행을 각각 트리거할 수 있다.
- **UI 구성**:
  - `ClusterSidebar` — `iconOnly` + 단일 선택(`allowAll` 없음), URL 파라미터로 클러스터 지정, 없으면 첫 클러스터로 자동 리다이렉트.
  - 헤더 — "기본 점검 실행"/"심층 점검 실행" 버튼(**[2026-09-15, D-062]** 이전엔 "Daily Check 실행"/"Deep Check 실행"으로 구현 용어가 그대로 버튼 문구였다), "체크 정의"(→`/daily-check/settings`) 링크.
  - MacCard "점검 회차 선택" — 최근 20개 로그 드롭다운(상태 이모지 마커 + 스케줄 타입 한글 라벨).
  - `ResourceTrendChecklist` — 리소스 추세 체크리스트(클러스터 단위, 별도 hook).
  - 로그 미선택 시 안내 카드, 선택 시 `AiSummaryCard` / `DeepCheckGrid` / `DiffPanel` / `TrendChart` / `NotificationSettingsPanel` 순서로 렌더.
- **Frontend**: `useClusters`, `useLatestDailyCheckLog(clusterId)`(404 시 null), `useDeepCheckReview(dailyCheckLogId)`, `useDailyCheckTrend(clusterId, 7)`, `useRunDeepCheckNow()`, `useRunDailyCheckNow()`(성공 시 daily/deep 캐시 동시 무효화), `useDailyCheckLogs(clusterId, 20)`. URL `?log=` 쿼리 파라미터로 회차 선택 상태 관리. api.ts: `dailyCheckApi.latestLog/listLogs/runNow`, `deepCheckApi.review/trend/runNow`.
- **Backend**: `GET /api/v1/daily-check/results/{cluster_id}/latest`, `GET /api/v1/daily-check/results/{cluster_id}`, `POST /api/v1/daily-check/run/{cluster_id}` — `backend/app/routers/core_bundle_router.py`. `GET /api/v1/deep-check/review/{daily_check_log_id}`, `GET /api/v1/deep-check/trend/{cluster_id}`, `POST /api/v1/deep-check/run/{cluster_id}` — `backend/app/routers/check_results_router.py` (`DeepCheckService`, `ReviewService`). 모델: `DailyCheckLog`(`core_bundle_snapshot.py`), `DeepCheckResult`(`check_definitions.py`, `ai_summary`/`ai_diff`/`ai_trend` 필드는 `DailyCheckLog` 레벨).
- **핵심 기능**:
  - 회차(daily_check_log) 단위로 AI 요약(`ai_summary`)·원격조치(`ai_remediation`)·이전 회차 대비 diff(`ai_diff`) 노출.
  - Deep Check 실행은 최신 daily 회차에 결과를 묶어(`daily_check_log_id`) 저장 — Daily Check 실행(기본 헬스체크)과는 별개 파이프라인.
  - 회차 선택 드롭다운에서 상태 마커(🟢/🟡/🔴/⚪)와 스케줄 타입(아침/점심/저녁/수동) 함께 표시.
  - 7일 트렌드 차트(`GET /deep-check/trend/{cluster_id}`).
  - 알림 채널 설정 패널(`NotificationSettingsPanel`)을 리뷰 화면에도 노출.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
