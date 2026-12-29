# K8s 실시간 이벤트 (`/k8s-events`)

> 화면 명세 — 그룹 「클러스터 — 모니터링 / 리소스 관리」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **제거됨(2026-12-15)**: 상단 메뉴 「차트」와 함께 화면을 지웠다. 옛 주소·`/manager/clusters/:id/events` 는 클러스터 상태 탭으로 redirect 된다. kubewatch 수신·이벤트 API(`/events`)·자동 분석도 2026-12-23 에 지웠다(D-325 — 쌓인 기록은 보관 기간까지 남는다). 실시간 이벤트는 네임스페이스 대시보드의 이벤트 스트림이 K8S API 에서 바로 읽는다.
