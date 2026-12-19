# 클러스터 추이 (`/cluster-trends`, `/cluster-trends/:clusterId`)

> 화면 명세 — 그룹 「클러스터 — 모니터링 / 리소스 관리」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **허브로 통합(2026-10-22, D-240)**: 이 화면은 K8s 클러스터 허브 `/manager/clusters/:clusterId/trends` 의 서브뷰로 마운트된다. 옛 URL 은 그 뷰로 redirect(클러스터·쿼리 보존). 레일·h1·`PageShell` 은 허브가 그리고(`lib/k8sHub.ts` 컨텍스트), 아래 설명의 나머지는 그대로다.

- **파일**: `frontend/src/pages/ClusterTrendsPage.tsx` (+ `components/k8s/NodeMultiSelect.tsx`, `components/common/EmptyState.tsx`(`EmptyState`·`ErrorState`), `lib/chartTokens.ts`(`CHART_TOOLTIP_PROPS`·`chartAxisTick`), Recharts `LineChart`).
- **목적 / UX**: 선택한 노드×지표(CPU·메모리·디스크·디스크 I/O·네트워크·네트워크 오류) 조합의 Prometheus 시계열을 (노드 × 지표) 카드 그리드로 나란히 비교해 시간대별 추이를 훑는 화면. 노드/지표를 최소 1개씩 선택해야 조회(과수집 방지).
- **UI 구성**:
  - `ClusterSidebar` — `iconOnly` 단일 선택, URL 파라미터 동기화.
  - 컨트롤 바 MacCard — 시간창(30m/1h/6h/24h/7d) 토글(`aria-pressed`), 지표 토글 버튼, `NodeMultiSelect`(상한 = 응답 `max_nodes`, listbox + 방향키·Esc, `key={clusterId}` 로 클러스터마다 재마운트), 이름/최신값 정렬, 카드 열 수(1/5/10/20 — 정적 `grid-cols-*` 맵), **새로고침** 버튼, **자동 갱신** 토글(30m·1h 창은 60초 기본 켬, 6h 이상 끔, 탭이 숨겨지면 멈춤 — D-184 ⑤).
  - 시간창·지표·열 수는 URL(`useUrlParams` — `range`·`metrics`·`cols`)에 남는다. 노드 선택은 **클러스터별로 따로** 기억한다(`nodesByCluster` — 클러스터를 바꿔도 이전 클러스터 노드로 질의하지 않음).
  - 상태: 조회 실패 → `ErrorState`(다시 시도), offline·데이터 없음 → `EmptyState`(서버 `hint` + 클러스터 정보 수정 링크 `/cluster-manage/:id/edit`), dropped(상한 초과 노드 제외) 안내.
  - 차트 그리드 — 셀 = `{node}__{metric}`, 각 셀에 최신값(`text-foreground`, 선 색만 `--chart-*`) + `LineChart`(recharts, `connectNulls`, 툴팁은 팝오버 토큰). 지표별 실패는 셀에 "조회 실패 — 사유"(값 없음과 구분), 셀마다 sr-only 요약(노드·지표·최신값·구간 최소/최대). 빈 값은 `—`.
- **Frontend**: `useClusterTrends` (`hooks/useClusterTrends.ts` — `placeholderData` 는 **같은 클러스터일 때만** 이전 결과, `enabled: nodes>0 && metrics>0`, `autoMs` 주기 갱신 + `refetchIntervalInBackground: false`). `useClusters`. api.ts: `clusterTrendsApi.get(clusterId, {range, metrics, nodes})`(timeout 35초).
- **Backend**: `GET /api/v1/k8s/{clusterId}/trends` — 라우터 `backend/app/routers/cluster_trends.py`(prefix `/k8s`, `_cluster_scoped` read). 클러스터별 Prometheus(`Cluster.prometheus_url`/`prometheus_enabled`, 없으면 전역 `PROMETHEUS_URL` fallback)로 PromQL 질의 — 지표 6종을 **병렬**로, 전체 예산 25초(`_TRENDS_BUDGET_SECONDS`). 응답 `{range, step, status, error, hint, dropped, max_nodes, node_label, metrics: {<m>: {unit, error, series}}}`. 노드 라벨은 클러스터 컬럼 `trend_node_label`(클러스터 정보 수정 "추이 노드 라벨 (선택)"), 비었거나 `auto` 면 `node` → `kubernetes_node` → `instance` 순으로 시리즈가 나오는 첫 라벨을 자동 탐지(10분 캐시) — env `PROMETHEUS_NODE_LABEL` 은 표준 후보 밖 이름일 때 자동 탐지 첫 후보로 쓰는 배포 전역 fallback(D-185). 노드 상한은 `settings.trends_max_nodes` → 응답 `max_nodes`.
- **핵심 기능**:
  - 노드×지표 매트릭스 시계열 카드 그리드, 컬럼 수/정렬 커스터마이즈.
  - 시간창 5종, 지표 6종 토글 조합, 수동 새로고침 + 시간창별 자동 갱신.
  - 조회 실패·부분 실패·연동 꺼짐·라벨 불일치를 "데이터 없음"과 구분해 원인과 고칠 위치(`hint`)를 보여준다.
  - `%`/`B/s` 단위 자동 포맷팅 및 값 없음(`null` → `—`) 처리.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
