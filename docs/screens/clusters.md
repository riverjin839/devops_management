# 클러스터 상세 (`/clusters`, `/clusters/:clusterId`)

> 화면 명세 — 그룹 「클러스터 — 운영 점검 / 로그·분석 / 파드 병목」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **제거됨(2026-12-19)**: 2026-12-02 클러스터 화면 「개요」 탭에서 빠진 뒤 어디서도 열리지 않던 `ClusterDetailPage.tsx` 와 그 화면만 쓰던 코드(`components/ops-check/` 실행 진행 카드·항목 상세 모달, `components/dashboard/` 애드온·현황 아이템 카드·점검 이력 히트맵, `hooks/useClusterItems.ts`, 관련 hook·API 함수·타입)를 지웠다. `/clusters`·`/clusters/:clusterId` 는 클러스터 화면 노드 탭으로 redirect 된다. 백엔드 API(`/clusters/{id}/status-breakdown`·`/ops-checks/*`)는 남아 있다.
