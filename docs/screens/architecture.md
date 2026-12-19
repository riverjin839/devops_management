# 서비스 모듈 관계도 (`/architecture`)

> 화면 명세 — 그룹 「서버·인프라 / 네트워크 / 스토리지」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/ArchitecturePage.tsx` (+ `components/architecture/{FlowDiagram,pepArchitecture}.tsx`)
- **목적 / UX**: PEP 자체 서비스 모듈(Frontend/Backend/PostgreSQL/Redis/Celery Beat·Worker/K8s/Ollama/Prometheus)의 관계와 실시간 헬스를 흐름도로 보여주거나(PEP 탭), 선택 클러스터의 애드온 hub-spoke 관계도(클러스터 탭)를 보여준다.
- **UI 구성**:
  - 탭(PEP 아키텍처 / 클러스터 토폴로지). `ClusterSidebar`(`iconOnly` 단일선택)는 **클러스터 토폴로지 탭일 때만 조건부 렌더**.
  - `MacCard` 안에 `FlowDiagram`(SVG 노드/엣지) + 상태 범례(정상/경고/위험/라이브 상태 미지원).
- **Frontend**: `usePepArchitectureGraph`(`frontend/src/hooks/useArchitecture.ts`) — `useSummary`(클러스터 요약), `agentApi.health`, `promqlApi.health`를 조합해 정적 레이아웃(`PEP_NODES/PEP_EDGES`)에 상태를 매핑; `useClusterAddonGraph` — `useAddons(clusterId)`로 hub(클러스터)-spoke(애드온) 그래프 생성.
- **Backend**: **전용 아키텍처 라우터 없음** — 기존 엔드포인트 조합: `GET /api/v1/health/summary`(또는 clusters summary), `GET /api/v1/agent/health`, `GET /api/v1/promql/health`, `GET /api/v1/clusters/{id}/addons`. Redis/Celery Beat/Worker 노드는 라이브 상태 API가 없어 `neutral`(구조만 표시) 고정.
- **핵심 기능**:
  - PEP 내부 모듈 상태를 기존 헬스 엔드포인트 3종 조합으로 실시간 매핑(백엔드=DB 신호 공유).
  - 클러스터 애드온(Nexus/Keycloak 등)을 hub-spoke 그래프로 상태와 함께 표시.
  - 라이브 신호가 없는 컴포넌트(Redis/Celery)는 회색 처리로 명확히 구분.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
