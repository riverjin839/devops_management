# 서비스 토폴로지 (`/service-topology`)

> 화면 명세 — 그룹 「서버·인프라 / 네트워크 / 스토리지」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/ServiceTopologyPage.tsx` (+ `components/topology/{TopologyCanvas,Topology3D,TopologyTable,NodeDetailPanel,ManualLinkDialog,AddExternalNodeDialog}.tsx`)
- **목적 / UX**: 네임스페이스 단위 또는 클러스터 전체 범위에서 Service/Pod/ConfigMap/Secret/PVC 등 리소스 간 연계와 실시간 트래픽을 2D/3D 그래프로 시각화하고, 자동 탐지되지 않는 연계(외부 시스템 등)를 수동으로 추가할 수 있다.
- **UI 구성**:
  - `ClusterSidebar`는 `iconOnly` 단일선택(`allowAll` 없음).
  - 컨트롤 바: scope 토글(네임스페이스/전체 클러스터), 네임스페이스 선택(`NamespaceSingleSelect`, namespace scope) 또는 요약/상세 토글(cluster scope), 2D/3D/표 보기 토글, Pod표시/미참조설정/실트래픽 pill 토글, 외부노드 추가, 링크 편집 모드.
  - 캔버스: `TopologyCanvas`(2D) / `Topology3D`(3D) / `TopologyTable`(표 — 노드·연결·실트래픽, D-092 대체 뷰), 클러스터 전체 집계 중이면 `SnapshotProgressCard`(polling), 선택 노드 `NodeDetailPanel`, 범례.
  - 편집 모드에서 노드 2개 클릭 → `ManualLinkDialog`로 수동 링크 추가/삭제, `AddExternalNodeDialog`로 외부 노드 등록.
- **Frontend**: `useClusters`; `useServiceTopologyGraph`(namespace 그래프)/`useClusterTopologyGraph`(computing 시 1.5s 폴링)/`useServiceTopologyTraffic`(수동 트리거)/`useCreateTopologyLink`/`useDeleteTopologyLink`/`useCreateExternalNode`/`useDeleteExternalNode`(`frontend/src/hooks/useServiceTopology.ts`, `serviceTopologyApi` 래핑); `analyzeApi.listNamespaces`.
- **Backend**: `GET /api/v1/service-topology/{cluster_id}/graph`, `GET .../cluster-graph`, `GET .../traffic`, `GET/POST .../links`, `PATCH/DELETE /api/v1/service-topology/links/{id}`, `POST /api/v1/service-topology/{cluster_id}/external-nodes`, `DELETE /api/v1/service-topology/external-nodes/{id}` — 라우터 `backend/app/routers/service_topology.py`, 모델 `backend/app/models/service_topology.py`(`ServiceTopologyLink`, `ServiceTopologyExternalNode`). **권한(D-090)**: 링크·외부 노드 생성/수정/삭제 5개 엔드포인트는 `require_operator`, `link_id`/`node_id` 경로(`PATCH`/`DELETE`)는 소유 클러스터를 조회해 `require_cluster_access(…, "operate")` 로 테넌트 바인딩을 판정한다(경로에 `cluster_id` 가 없어 `enforce_cluster_access` 가 못 보던 구멍). 프론트는 `useCanOperate(clusterId)` 로 외부 노드·링크 편집·삭제 버튼을 `disabled`+사유 처리. **삭제·조작 UX(D-091/D-092)**: 링크·외부 노드 삭제는 `ConfirmDialog` 확인 후에만 실행, 2D 캔버스는 5px 미만 이동을 클릭으로 취급(드래그 직후 click 무시), 노드는 `role=button`+Tab/Enter/Space·Esc, 줌은 HTML `<button aria-label>`. **표 대체 뷰·3D 접근성(D-092 잔여)**: "표" 보기는 노드·연결·실트래픽을 표로 보여주고 노드 이름 버튼으로 선택/해제·링크 편집 출발·도착을 고른다(검색 시 일치 노드와 그 연결만). 3D 는 그룹 라벨(노드·연결 수)+조작법 `sr-only` 설명, "표로 보기"·"화면 맞춤" 버튼을 둔다. **상태 정합(D-094)**: 클러스터를 바꾸면 선택·링크 편집·namespace 를 초기화하고, 그래프를 다시 받아도 사용자가 옮긴 노드 배치는 노드 id 기준으로 유지(사라진 노드만 버림). 새로고침은 실트래픽도 함께 refetch 하며 상태 줄에 그래프 조회 시각을 표시. **실트래픽 수집(D-089 → D-261)**: 수집 오류·경고는 토스트로 알린다. **접근성·테마(D-095~D-098)**: 상태 점에 글자 병행, 범례는 실제 선 패턴(`edgeStyleToken`, 3D 는 hex `edgeStyle` 유지), "동작 줄이기" 시 트래픽 애니메이션·3D 파티클 정지(`usePrefersReducedMotion`), 토글 `aria-pressed`. **탐색(D-099)**: 노드 검색(일치 개수·비일치 흐림·Enter 선택), 경고 펼침 목록, 오류 "다시 시도", 링크 편집은 2D·표에서 가능(3D 토글만 비활성).
- **핵심 기능**:
  - 자동 탐지 그래프(routes/exposes/uses_config/uses_secret/mounts_pvc) + 수동 링크/외부노드 병합.
  - 클러스터 전체 스캔은 백그라운드 집계(`status==='computing'`) 진행률 폴링.
  - Hubble→conntrack 기반 실트래픽 엣지 오버레이(온디맨드).
  - Prometheus 오프라인 시 requests/limits만 표시하는 경고 배지, 노드 상한 초과(truncated) 경고.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
