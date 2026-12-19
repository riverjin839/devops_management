# 예전 홈 대시보드 (라우트 없음 — `HomeDashboard`)

> 화면 명세 — 그룹 「홈 / 인증 / 시스템」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **제거됨(2026-12-19)**: 어느 라우트에도 연결되지 않던 `pages/HomeDashboard.tsx` 와 그 화면만 쓰던 코드(`components/platform-status/` 점검 매트릭스 표·항목 등록 마법사·설정·도움말·수행 로그 창, `components/dashboard/` 당일 스케줄·주간 진행 현황·월간 달력·담당자별 할일, `stores/homeStore.ts`, `hooks/useServiceCatalog.ts`, `ui/Sparkline.tsx`, `i18n/format.ts`, `lib/statusColors.ts`, 관련 hook·API 함수·타입)를 지웠다. 이 화면을 꾸미던 설정(기본 홈 탭·스케줄 배경색·주간 막대 색·실행 로그 표시)도 설정 화면에서 뺐다. 첫 화면은 「DevOps 홈」([`home.md`](home.md)), 점검 결과는 점검 히트맵(`/check-heatmap`)·점검 항목 상세가 보여준다. 백엔드 `/check-matrix/*` API 는 남아 있다.
