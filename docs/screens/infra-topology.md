# 인프라 토폴로지 (`/infra-topology`)

> 화면 명세 — 그룹 「서버·인프라 / 네트워크 / 스토리지」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/InfraTopologyPage.tsx` (+ `components/infra/NodeVerifyModal.tsx`)
- **목적 / UX**: 클러스터의 물리 노드를 스위치→랙→노드 계층으로 시각화해 물리 배치를 파악하고, 노드 CRUD·K8s 자동 동기화·신규노드 SSH/API 검증·Pod/Service→Switch 경로 추적(Trace)까지 한 화면에서 처리한다.
- **UI 구성**:
  - `ClusterSidebar`는 `iconOnly` 단일선택(`allowAll` 없음) — 기존 상단 가로 버튼 탭에서 CLAUDE.md 표준 패턴으로 마이그레이션.
  - role별(Master/Worker/Storage/Infra) 요약 통계 카드, "K8s 동기화" / "노드 추가" 버튼.
  - Pod/Service → Switch Trace 패널(namespace/target type/name 입력 → hop 리스트 + 병목 의심 홉 하이라이트).
  - 스위치 헤더 → 랙 카드 → `NodeCard`(role 배지, CPU/RAM/Disk, 스위치명, OS, auto-synced 배지) 계층 렌더링.
  - 노드 추가/수정 모달, 삭제 확인 모달, `NodeVerifyModal`(검증 결과).
- **Frontend**: `useClusters`; `useInfraNodes/useCreateInfraNode/useUpdateInfraNode/useDeleteInfraNode/useSyncInfraNodes/useVerifyInfraNode`(`frontend/src/hooks/useInfraNodes.ts` — 조회·CRUD 는 `infraNodesApi`, 동기화·검증은 `infraNodeStream` SSE 를 `postSse` 로 소비); Trace는 `topologyTraceApi.trace`를 페이지에서 직접 호출(전용 훅 없음).
- **Backend**: `GET/POST /api/v1/infra-nodes`, `GET/PUT/DELETE /api/v1/infra-nodes/{id}`, `POST /api/v1/infra-nodes/{id}/verify`(+SSE `/verify/stream`), `POST /api/v1/infra-nodes/sync/{cluster_id}`(+SSE `/stream`) — 라우터 `backend/app/routers/infra_nodes.py`, 모델 `backend/app/models/infra_node.py`(`InfraNode`). Trace는 `POST /api/v1/topology-trace` — 라우터 `backend/app/routers/topology_trace.py`. **권한(D-087)**: 변경(`POST`/`PUT`/`DELETE`/`verify`/`sync`)은 `require_operator` + 레거시 `X-API-Scopes` 헤더 스코프(클라이언트 자기 신고라 보조 수단일 뿐) 를 함께 요구하고, `node_id` 경로(`PUT`/`DELETE`/`verify`)와 본문 `cluster_id`(`POST`)는 핸들러가 `require_cluster_access(…, "operate")` 로 테넌트 바인딩을 직접 판정한다. 프론트는 `useCanOperate(activeClusterId)` 로 동기화·노드 추가·검증·편집·삭제 버튼을 viewer 에게 `disabled`+사유로 보인다.
- **핵심 기능**:
  - Trace 패널은 기본 접힘(D-099). 병목 의심 홉은 지연·오류 근거가 있을 때만 표시하고 hop 0개면 "경로를 찾지 못했다" 안내. 랙은 줄바꿈 그리드.
  - 실행 결과(D-089 → D-261): K8s 동기화·노드 검증은 서버 SSE 로 진행하고 결과만 보이며, 오류·경고는 토스트로 한 번 알린다. kubeconfig 는 `resolve_kubeconfig` 로 해석(DB 에만 저장된 kubeconfig 도 동작)한다.
  - 노드 값 지우기(D-100): 편집에서 CPU/RAM/Disk·랙·스위치 등을 비우면 `null` 로 보내 실제로 지워진다. 서버 스키마도 공백 문자열을 `NULL` 로 정규화하고(부팅 마이그레이션이 기존 `''` 값도 정리), `hostname`/`role` 에 온 `null` 은 무시한다. 클러스터 관리정보(first_host·description) 자동입력은 **첫 노드에만** 적용한다(두 번째 노드부터 hostname 중복 409·메모 복제 방지). hostname 중복 409 는 한국어 사유로 응답.
  - 클러스터를 바꾸면 이전 클러스터의 동기화·Trace 결과를 지우고, 바꾸기 전에 보낸 요청의 늦은 응답은 버린다(D-094).
  - 스위치/랙 기반 계층형 물리 토폴로지 시각화(role 우선순위 정렬).
  - **DC 인벤토리 연결**: 노드 추가·수정·K8s 동기화 시 같은 호스트명의 DC 인벤토리 장비(`device_id`)에 연결된다(없으면 생성). 랙 이름은 장비와 같은 값으로 맞춰지고, 장비에 케이블이 등록돼 있으면 스위치 이름이 연결된 leaf 호스트명으로 채워진다.
  - K8s 동기화 시 신규 노드 자동 검증 결과를 배너로 요약 노출.
  - 실패는 삼키지 않는다(D-086/D-088): 동기화 결과(생성·갱신·실패·오류 목록·재시도·검증 절단)를 요약 배너로, 삭제 실패는 확인 모달 안에 사유와 함께 유지, 노드 목록 조회 실패는 빈 상태가 아니라 오류 상태+"다시 시도", 낙관적 락 충돌(409)은 안내 문구("다른 사용자가 먼저 수정했습니다")로 표시.
  - 노드별 수동 "추가 검증"(SSH/API) 및 실패 시 사유 표시.
  - namespace + service/pod 기준 스위치까지의 hop 추적, latency/error 기반 병목 홉 강조.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요 — 예: `ClusterSidebar iconOnly` 표준 패턴으로 마이그레이션 필요)_
