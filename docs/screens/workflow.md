# 워크플로 보드 (`/workflow`)

> 화면 명세 — 그룹 「업무 관리 그룹 — 업무 관리 게시판 / 스프린트 / 워크플로우」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/WorkflowBoardPage.tsx` (캔버스·단계 카드는 페이지에, 좌측 목록 `WorkflowSidebar`·도구 모음 `WorkflowToolbar`·자동 배치는 `components/workflow-board/`)
- **목적 / UX**: 운영 프로세스(장애 대응, 배포 절차 등)를 트리거→액션→조건→대기→알림 단계로 이루어진 노드-엣지 다이어그램으로 시각 설계하는 "기획용" 워크플로우 보드. 실행 엔진이 아니라 절차를 문서화·추적(할일/진행중/막힘/완료/제외 상태)하는 용도.
- **UI 구성**:
  - 좌측: 워크플로우 목록(생성/이름 인라인 편집/삭제), 선택 시 상태별(할일/진행중/막힘/완료/제외) 카운트
  - 캔버스: SVG 기반 노드-엣지 에디터 — 단계 카드(드래그 이동, 포트 드래그로 엣지 연결), 자동 배치(`handleAutoLayout`, BFS 깊이 기반), ctrl+wheel 줌(0.25~2.0), 단계 유형별 색상(trigger/action/condition/wait/notification)
  - 단계 카드 편집: 제목/설명, 참조 타입(클러스터/플레이북/이슈/작업/작업가이드/메트릭카드) + 참조 ID 선택 드롭다운, 상태/유형 드롭다운
- **Frontend**: `useQuery(['workflows'], workflowsApi.getAll)` 직접 TanStack Query 사용(전용 hooks 파일 없음), `useMutation`으로 `createWorkflow`/`updateWorkflow`/`deleteWorkflow`/`addStep`/`updateStep`/`deleteStep`/`createEdge`/`deleteEdge` 각각 정의 후 `workflows` 쿼리 invalidate. 참조 선택용으로 `useClusters`, `useWorkItems`, `usePlaybooks`, `useWorkGuides`, `useMetricCards` 호출.
- **Backend**: `GET/POST /api/v1/workflows`, `PUT/DELETE /api/v1/workflows/{id}`, `POST/PUT/DELETE /api/v1/workflows/{id}/steps[/{step_id}]`, `POST/DELETE /api/v1/workflows/{id}/edges[/{edge_id}]` — `backend/app/routers/workflows.py`. 모델: `backend/app/models/workflow.py` (`Workflow`, `WorkflowStep`, `WorkflowEdge`).
- **핵심 기능**:
  - 노드 드래그 배치 + 포트 드래그로 엣지(화살표) 연결, Escape로 연결 취소
  - 자동 배치(위상정렬 기반 depth 계산) — 다건 위치 갱신을 `Promise.all`로 병렬 처리 후 한 번만 invalidate
  - 레거시 상태값(idle/running/success/failed) → 신규 어휘(todo/in-progress/blocked/done/skipped) 자동 정규화(`normalizeStatus`)
  - 단계에 클러스터/플레이북/이슈/작업/작업가이드/메트릭카드 참조 연결
  - 줌/팬 가능한 대형 캔버스(3200×2000)
- **12차 감사(2026-10-20)**: 화면 용어는 "워크플로". viewer 는 읽기 전용(`useCanOperate` — 쓰기 버튼 비활성 + 사유, 드래그·연결·인라인 편집 차단, 툴바 안내). 쓰기 8종 실패는 토스트, 카드 위치 저장 실패 시 서버 위치로 원복. 워크플로·단계 삭제는 `ConfirmDialog`(함께 지워지는 단계·연결 수). 비운 값은 `null`, 단계 설명은 HTML 을 벗겨 120자.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
