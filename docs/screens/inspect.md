# K8S 점검 (`/inspect` · `/inspect/clusters/:clusterId/:view?`)

> 화면 명세 — 그룹 「클러스터 — 운영 점검 / 로그·분석 / 파드 병목」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/InspectPage.tsx`(+ `components/manager/{ZoneSheet,LevelHeadRow}.tsx`, `common/PageTabs`). 클러스터 화면은 운영과 같은 `pages/ManagerClusterPage.tsx`([`manager-clusters.md`](manager-clusters.md)).
- **목적 / UX**: K8S 를 점검하러 들어오는 첫 화면(DevOps 홈·레일 「K8S 점검」). 지역 → 클러스터 → 점검 도구 순서로 내려간다. 상태를 보고 조치하는 일은 K8S 운영([`manager.md`](manager.md)).
- **UI 구성**:
  - 탭 「점검 현황 | 히트맵 | 점검 항목」(`?tab=heatmap|items`, 없으면 현황). 히트맵은 접근 제어 `/check-heatmap`, 점검 항목은 관리자에게만 보인다. 본문은 [`check-heatmap.md`](check-heatmap.md) · [`daily-check-settings.md`](daily-check-settings.md).
  - 지역 표 — 지역 · 클러스터 · 실패 · 경고 · 문제 클러스터 · 최근 점검, 맨 아래 「전체」(`?zone=all`). 지역이 하나뿐이면 건너뛴다. 히트맵·점검 항목 탭은 지역으로 거르지 않는다.
  - 클러스터 표(`?zone=<지역>`) — 운영 레벨별 묶음, 실패 많은 순. 클러스터(→ 인스펙터) · 단계(DAY) · 통과 n/m · 실패 · 경고 · AI 진단(닫히지 않은 이슈 수 → AI 진단) · 최근 점검.
  - 숫자는 클러스터의 **지금 단계** 그룹에 대한 인스펙터 저장 결과다. 「해당 없음」은 통과로 센다. 다시 읽기는 저장된 결과를 다시 읽을 뿐 점검을 실행하지 않는다.
  - 클러스터 화면 탭: 인스펙터 · AI 진단 · 장애 분석 · TCPDUMP.
- **Frontend**: `useInspectOverview()`(`lifecycleApi.overview`), `useZones()`.
- **Backend**: `GET /api/v1/lifecycle/overview`(`lifecycle.py` — `region`·`open_findings` 포함, 볼 수 있는 클러스터만).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
