# 파드 로그 (`/k8s-logs`, `/k8s-logs/:clusterId`)

> 화면 명세 — 그룹 「클러스터 — 모니터링 / 리소스 관리」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **2026-11-04 (NS 선택 기억)**: 딥링크(`?namespace=`)가 없으면 마지막으로 고른 NS(하나일 때)가 기본 선택되고, 여기서 고른 NS 도 기억된다. NS 선택 아래에 최근 선택 NS 칩(기본 3개)을 보인다 — `K8s 상세 관리` 섹션 참고.

> **허브로 통합(2026-10-22, D-240)**: 이 화면은 K8s 클러스터 허브 `/manager/clusters/:clusterId/logs` 의 서브뷰로 마운트된다. 옛 URL 은 그 뷰로 redirect(클러스터·쿼리 보존). 레일·h1·`PageShell` 은 허브가 그리고(`lib/k8sHub.ts` 컨텍스트), 아래 설명의 나머지는 그대로다.

- **파일**: `frontend/src/pages/K8sLogsPage.tsx` (+ `components/common/{NamespaceSingleSelect,PodSingleSelect,SearchableSelect}`, `components/k8s/PodLogStream.tsx`).
- **목적 / UX**: 특정 클러스터의 특정 네임스페이스/파드 로그를 실시간 스트리밍으로 확인하는 화면(OpenLens 파리티). 메뉴·페이지 제목은 "파드 로그"(화면 안 탭 이름만 "실시간 로그" — D-191). K8s 관리 콘솔의 파드 목록 "로그" 버튼에서 `?namespace=&pod=&container=` 쿼리로 딥링크 진입 시 자동으로 스트림이 시작된다.
- **UI 구성**:
  - `ClusterSidebar` — `iconOnly` 단일 선택, URL 파라미터 동기화. 클러스터 목록 조회 실패는 `ErrorState`(다시 시도) — "파드를 고르세요" 빈 상태로 보이지 않는다(D-188).
  - 로그 화면 종류 전환(파드 로그 ↔ AI 분석)은 허브 "로그" 카테고리의 2행 탭이 한다(옛 `LogViewTabs` 는 3단계에서 삭제).
  - `로그 스트림` MacCard — `<label htmlFor>` 로 연결된 `NamespaceSingleSelect` + `PodSingleSelect`(목록 실패 시 공용 `SearchableSelect` 의 `error`·`onRetry` 로 `ErrorState compact`, combobox 의미) 대상 선택 → `PodLogStream`(네임스페이스+파드 선택 시에만 렌더, `key`로 재마운트).
  - `PodLogStream` 컨트롤 — 컨테이너 선택(바꾸면 스트림 재시작), **마지막 N줄**, **따라가기**(follow — D-191 권장 "계속 받기" 대신 채택), previous/timestamps, 검색, 다운로드. 로그 영역 **밖** 상태 줄: 종료(`role="status"` — 사유: 끝까지 읽음·최대 스트림 시간 초과·전송 한도 10MB 잘림) / 오류(`role="alert"`, 429 동시 한도 사유 포함) + **처음부터 다시**(화면 비우고 재시작) · **이어 받기**(줄 유지, 마지막 수신 시각 기준 `since_seconds` + 타임스탬프 중복 제거). 다운로드가 잘리면(`X-Log-Truncated: 1`) 안내.
- **Frontend**: 페이지는 `useClusters` + `useTerminalEnvSync(clusters, clusterId)`(로그 색 프로파일을 이 화면 클러스터 등급으로); 네임스페이스/파드 목록은 `NamespaceSingleSelect`/`PodSingleSelect` 내부에서 처리. 로그 스트림은 `PodLogStream` 이 SSE(`fetch` + `ReadableStream`, `k8sStreamUrls.logsStream` — `sinceSeconds` 옵션)로 소비하며 이름 있는 이벤트(`end`·`error`)와 `: ping` 주석을 구분한다. 수신 줄은 2만 줄 링 버퍼(`LineRing`, 넘치면 오래된 줄부터 덮어씀) + 100ms 묶음 반영, react-virtuoso 가상화. 중지·언마운트·대상 변경 시 `AbortController` 로 abort. 로컬 state: `namespace`, `pod`(쿼리 파라미터로 초기화, 클러스터 변경 시 리셋).
- **Backend**: 스트리밍은 `GET /api/v1/analyze/clusters/{clusterId}/namespaces/{ns}/pods/{pod}/logs/stream`(SSE, `since_seconds`), 다운로드는 `.../logs/download`(10MB 상한, 잘리면 `X-Log-Truncated: 1`) — 라우터 `backend/app/routers/analyze.py`(prefix `/analyze`, `_cluster_scoped` read). SSE 계약: 로그 `data:` · 종료 `event: end` `{"reason": "eof"|"max_duration"|"truncated"}` · 오류 `event: error` `{"message"}` · 15초 `: ping` 하트비트. 30초 읽기 타임아웃으로 깨어나 끊김을 감지하고 이어 읽으며, 최대 `LOG_STREAM_MAX_DURATION_SECONDS`(30분) 뒤 `end`(max_duration). 동시 스트림은 사용자당 3·전체 `LOG_STREAM_MAX_CONCURRENT`(20, 프로세스당) — 초과는 한국어 `detail` 429, 슬롯은 `finally` 에서 반납(D-182). 클러스터 이벤트 SSE(`/analyze/clusters/{id}/events/stream`, `/k8s-manage` 이벤트 탭의 `EventsStream`)도 같은 계약. 네임스페이스/파드 목록은 같은 라우터의 `GET /analyze/clusters/{id}/namespaces`, `GET /analyze/clusters/{id}/namespaces/{ns}/pods`.
- **핵심 기능**:
  - 네임스페이스/파드 선택 후 실시간 로그 스트림(따라가기) 시작/중지, 종료·오류를 로그 줄과 분리해 표시.
  - 이어 받기(끊긴 지점부터) / 처음부터 다시.
  - 딥링크(`namespace`/`pod`/`container` 쿼리 파라미터)로 자동 스트림 시작.
  - 컨테이너 선택(멀티 컨테이너 파드 — 변경 시 재시작), previous/timestamps 옵션(`PodLogStream` 내부).
  - 로그 전체 다운로드(non-follow, 잘림 안내).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
