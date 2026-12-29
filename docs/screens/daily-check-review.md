# 리소스 추세 (`/manager/clusters/:clusterId/resource-trend`, 옛 `/daily-check/review`·`/daily-check/review/:clusterId`)

> 화면 명세 — 그룹 「클러스터 — 운영 점검 / 로그·분석」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **[2026-12-23] 점검 결과 리뷰 제거(D-319)** — 옛 자동 점검의 회차별 AI 요약·심층 점검 결과·7일 추이는 엔진과 함께 지웠다. 남은 리소스 수 비교만 이 화면이 보여 준다.
> 점검 결과는 [K8S 인스펙터](manager-clusters-inspector.md), AI 분석은 「AI 진단」에서 본다.

- **파일**: `frontend/src/pages/ResourceTrendPage.tsx` + `components/daily-check/ResourceTrendChecklist.tsx`
- **목적 / UX**: 클러스터의 리소스 수(노드·네임스페이스·파드 등)를 오늘·어제·7일·2주·4주 값으로 나란히 비교하고 확인 표시를 남긴다. K8s 클러스터 화면의 숨은 뷰라 탭에는 없고 옛 주소가 여기로 온다.
- **UI 구성**: `PageShell density="console"` 안에 `ResourceTrendChecklist` 하나 — 비교 시트 · 「지금 스냅샷」 · 항목 관리 · 수집 시각.
- **Backend**: `backend/app/routers/metric_trend.py` — `GET /metric-trend/{cluster_id}` · `POST …/snapshot` · `PUT …/check` · `PUT /metric-trend/snapshots/{id}` · `GET|PUT /metric-trend/schedule` · `/metric-trend/items`. 수집 `services/resource_count_service.py`.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
