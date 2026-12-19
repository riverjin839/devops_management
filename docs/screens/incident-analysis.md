# K8s 로그 — AI 장애 분석 (`/incident-analysis`, `/incident-analysis/:clusterId`)

> 화면 명세 — 그룹 「클러스터 — 운영 점검 / 로그·분석 / 파드 병목」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **허브로 통합(2026-10-22, D-240)**: 이 화면은 K8s 클러스터 허브 `/manager/clusters/:clusterId/incident` 의 서브뷰로 마운트된다. 옛 URL 은 그 뷰로 redirect(클러스터·쿼리 보존). 레일·h1·`PageShell` 은 허브가 그리고(`lib/k8sHub.ts` 컨텍스트), 아래 설명의 나머지는 그대로다.

- **파일**: `frontend/src/pages/IncidentAnalysisPage.tsx` (+ `components/common/SearchableSelect`)
- **목적 / UX**: 클러스터 → namespace → pod 를 드릴다운으로 선택하고, `kubectl logs`/`events`/`describe` 를 자동 수집(또는 직접 붙여넣기)한 뒤 LLM(또는 rule-based) 분석기에 보내 근본 원인·신뢰도·조치 방안을 받는다. 실시간 로그 스트리밍(폴링), 로그 라인 필터도 제공한다.
- **UI 구성**:
  - 좌측 `ClusterSidebar iconOnly`(K8s 로그 화면과 같은 console 밀도 레이아웃) + 드릴다운 카드의 `SearchableSelect`(namespace/pod) 2열로 대상 선택. 선택은 URL 에 담긴다 — `/incident-analysis/:clusterId?namespace=&pod=`(딥링크·공유 가능, 클러스터를 바꾸면 namespace/pod 초기화). (D-113)
  - "대상 선택" 패널 — "이슈 있는 항목만 보기(느림)" 토글, glob 패턴(`nsPattern`/`podPattern`)으로 스캔 범위 축소, "자동 채우기" 버튼.
  - 컨테이너 선택기(`analyzeApi.podContainers`, init 구분, 기본 "서버 추천") — 자동 채우기·실시간 로그가 같은 컨테이너를 쓴다.
  - 이벤트 테이블(최대 20건, `kubectl get events` 헤더를 인식하는 붙여넣기 파서), 로그/Describe textarea 3개(현재 로그/이전 로그/describe) + 로그 라인 필터(필터 결과는 `LogViewer`).
  - "실시간 로그" 카드 — `PodLogStream`(SSE, `logs/stream`) 으로 선택 Pod 를 따라 본다(예전 LIVE 폴링 대체, D-112).
  - 대상(cluster/ns/pod/container)이 바뀌면 입력·결과를 비우고, 다른 대상의 입력이면 분석 시작을 막는다(D-110). 분석 중 "중지"(150초 타임아웃, D-109).
  - 결과 패널(`ResultPanel`) — 분석 대상·시각, severity 배지, 근본 원인, confidence bar, 조치 방안 순번 리스트, 관련 런북, RAG 근거 목록. 분석기 실패 대체 결과(`degraded`)는 경고 배너(D-115). 실패는 결과 영역에 오류로 표시.
  - 파드 로그 화면과의 전환은 허브 "로그" 카테고리의 2행 탭이 한다 — 탭을 바꿔도 선택한 클러스터를 이어 간다.
- **Frontend**: `useAnalyzerHealth()`, `useAnalyzeIncident()`(mutation), `useAnalyzeNamespaces(clusterId, onlyWithIssues, withCounts, nsPattern, podPattern)`(300ms 디바운스), `useAnalyzePods(clusterId, namespace, onlyWithIssues)`, `useFetchIncidentContext()`(mutation, 자동채우기/스트리밍 공용). `useClusters()`, `useClusterRouteParam('/incident-analysis', clusters)`(클러스터), `useSearchParams`(namespace/pod). 로컬 state 다수(`onlyIssues`/로그 텍스트/`streaming`/`logFilter` 등). api.ts: `analyzeApi.health`, `analyzeApi.analyze`, `analyzeApi.listNamespaces`, `analyzeApi.listPods`, `analyzeApi.fetchContext`.
- **Backend**: `POST /api/v1/analyze/incident`, `GET /api/v1/analyze/health`, `GET /api/v1/analyze/clusters/{cluster_id}/namespaces`, `GET /api/v1/analyze/clusters/{cluster_id}/namespaces/{namespace}/pods`, `GET /api/v1/analyze/clusters/{cluster_id}/namespaces/{namespace}/pods/{podName}/context` — `backend/app/routers/analyze.py`. `kubernetes` SDK(`CoreV1Api`)로 실시간 조회, `app/services/analyzers.py`(`get_analyzer()` — `ANALYZER_BACKEND` env 로 Claude/Local LLM/Rule-based 선택).
- **핵심 기능**:
  - 대용량 클러스터 대응 fast/slow path 분리(`onlyIssues`/`withCounts` 미지정 시 이름만 빠르게 조회, 큰 클러스터에서 axios 타임아웃 최대 150s).
  - "자동 채우기" 로 logs/previous logs/events/describe 한 번에 수집.
  - 실시간 로그는 SSE 스트림(`PodLogStream`) — 분석 입력은 자동 채우기·붙여넣기로만 채운다.
  - 분석 요청에 `clusterId` — 서버가 클러스터 read 접근을 확인하고 테넌트 LLM 라우팅·감사 로그(`incident.analyze`)·입력 길이 제한을 적용한다(D-114).
  - severity(critical/warning/info)별 색상 결과 패널 + confidence bar + 조치 방안/런북.
  - 로그 라인 필터(클라이언트 사이드 텍스트 매칭).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
