# 운영 점검 콘솔 (`/ops-checks`, `/ops-checks/:clusterId`)

> 화면 명세 — 그룹 「클러스터 — 운영 점검 / 로그·분석 / 파드 병목」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **제거됨(2026-12-15)**: 클러스터 화면 점검 ▸ 점검 항목 뷰(`OpsCheckConsolePage`)를 지웠다. 옛 주소·`/manager/clusters/:id/checks` 는 K8S 인스펙터로 redirect 된다. `/ops-checks/*` API 도 2026-12-23 에 지웠다 — 클러스터 상태 아이콘은 `GET /inspector/summary` 를 읽는다.
