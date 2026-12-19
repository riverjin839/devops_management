# 클러스터 주요 링크 (`/links`)

> 화면 명세 — 그룹 「서버·인프라 / 네트워크 / 스토리지」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/ClusterLinksPage.tsx`
- **헤더(2026-10-14, D-117/D-118)**: 헤더를 감싸던 MacCard 와 아이콘 타일을 걷어내고 `PageHeader`(보기 전환은 `actions`) + 공용 `StatTileRow` 3칸으로 바꿨다.
- **목적 / UX**: 클러스터별 대시보드/모니터링/관리 콘솔 URL과, 모든 클러스터에 공통되는 링크(예: Jira, Wiki)를 한곳에 모아 빠르게 접근할 수 있게 하는 즐겨찾기 허브.
- **UI 구성**:
  - **`ClusterSidebar` 미사용** — 모든 클러스터의 링크를 동시에 비교/열람하는 것이 목적이라 사이드바 대신 표/카드 매트릭스 레이아웃 사용.
  - `ViewModeBar`(표/종/횡 3가지 레이아웃), 검색, 통계 타일(전체 링크/클러스터 수/공통 링크).
  - **표 모드**: 클러스터별 열 + 공통 링크 열의 CSS Grid 매트릭스(컬럼 드래그 리사이즈, 인라인 추가/편집 폼).
  - **카드 모드**(종/횡): `dnd-kit`로 클러스터 그룹 드래그 정렬(손잡이 버튼 + `KeyboardSensor`, 순서는 서버에 저장), `LinkCard` 그리드.
  - 삭제된 클러스터에 남은 "고아 그룹" 링크는 admin 에게만, 클러스터·링크 두 조회가 모두 로드된 뒤 읽기 전용으로 별도 표시.
  - 편집(추가·수정·삭제·공통 링크·정렬)은 **admin 전용** — 다른 사용자는 버튼 비활성 + 사유("관리자만 링크를 편집할 수 있습니다"). 조회 전·조회 실패 중에는 편집을 막고 `ErrorState`. 삭제는 `ConfirmDialog`.
- **Frontend**: `useClusters`/`useClusterStore`; `useClusterLinks`/`useUpdateClusterLinks`(`frontend/src/hooks/useUiSettings.ts`, `uiSettingsApi` 래핑 — 저장 성공 뒤에 화면에 반영, 실패는 `formatApiError` 토스트, 409 는 "다른 곳에서 바뀌었습니다" + 새로고침); `useTableViewStore`(표 스타일: 폰트크기/밀도/줄무늬/헤더테마, 로컬 Zustand).
- **Backend**: `GET/PUT /api/v1/ui-settings/cluster-links` — 라우터 `backend/app/routers/ui_settings.py`, `AppSetting`(`backend/app/models/app_setting.py`) JSON 값에 `clusterGroups`+`commonLinks` 로 저장. GET 은 누구나(응답 `version` = 저장 시각) — 클러스터 그룹은 사용자의 클러스터 가시 범위로 거르고 고아 그룹은 admin 에게만. PUT 은 `require_admin` — 보낸 `version` 이 현재와 다르면 409("다른 곳에서 링크가 바뀌었습니다…"), 요청자가 볼 수 없는 그룹은 저장값에 다시 합치며, 배열 순서를 그대로 저장, URL 은 http(s) 절대 주소만(그 외 422). 테스트 `test_cluster_links_round15.py`.
- **핵심 기능**:
  - 클러스터별 링크 + 공통 링크 이중 구조, 3가지 뷰(표/종형카드/횡형카드) 전환.
  - 드래그 정렬(클러스터 그룹 순서 — 서버 저장), 컬럼 너비 드래그 리사이즈(localStorage 영속화).
  - 라벨/설명/URL 통합 검색.
  - 클러스터 삭제 후에도 남은 링크를 "고아 그룹"으로 보존 표시(admin).
- **15차 감사(2026-10-22, D-195·D-196·D-203·D-209)**: 화면은 서버의 admin 전용 저장과 맞췄다. 문서 `version` 409 로 통째 덮어쓰기를 막는다. 다른 테넌트 그룹은 노출하지 않는다. 링크 폼 입력에 라벨을 달았다. 헤더 `StatTileRow` 3칸(§12.12-2 KPI 타일 행)은 남아 있다(후속).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
