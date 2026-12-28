# K8S 노드 라벨 (`/node-labels`)

> 화면 명세 — 그룹 「클러스터 — 관리 / 버전 / 실행 콘솔 / LAKE / APM」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **허브 뷰로(2026-11-23, D-243)**: `/node-labels` 는 허브 구성 ▸ 노드 라벨 뷰로 redirect 된다. "전체 클러스터" 모드는 그 뷰 툴바의 범위 토글(「이 클러스터 / 전체 클러스터 N」, `?scope=all`)로 옮겼다. 아래 단독 화면 설명(`ClusterSidebar allowAll`)은 아일랜드 패널 렌더에만 해당한다.

> **허브로 통합(2026-10-23, D-240 2단계)**: K8s 클러스터 허브 `/manager/clusters/:clusterId/node-labels`(구성 카테고리)에도 같은 화면이 뷰로 들어 있다 — 허브에서는 고른 클러스터 하나만 보인다. 이 단독 화면은 redirect 하지 않고 "전체 클러스터" 모드(여러 클러스터의 노드를 한 표로)를 위해 그대로 둔다.

- **파일**: `frontend/src/pages/NodeLabelsPage.tsx` (+ `components/node-labels/NodeLabelEditorModal.tsx`, `NodeLabelsTable.tsx`, `nodeLabelsShared.ts`, `components/common/ExportMenu`)
- **목적 / UX**: 클러스터(또는 전체 클러스터)의 모든 노드에 붙은 K8s 라벨을 노드 기준 / 레이블 기준 두 뷰로 조회하고, 특정 노드를 골라 라벨을 추가·삭제(patch)한다. 여러 클러스터를 한 화면에서 취합해 라벨 표준화 여부를 점검하는 용도.
- **UI 구성**:
  - `ClusterSidebar` — `allowAll` + `allLabel="전체 클러스터"` + `iconOnly` (단일 선택 + 전체 옵션 패턴)
  - 검색창(클러스터/노드명/라벨 key·value), 노드 기준 ↔ 레이블 기준 뷰 토글
  - 우측 툴바: 화면 캡처(`ExportMenu`), CSV 내보내기, 수동 새로고침, 자동새로고침(60초) on/off
  - 일부 클러스터 조회 실패 시 경고 배너(부분 실패 허용) + 노드 라벨 편집 모달(`NodeLabelEditorModal`)
- **Frontend**: `useClusters()` (클러스터 목록), `useClustersNodes(targetClusters, {autoRefresh})` — 클러스터별 독립 `useQueries`로 병렬 조회 후 취합(부분 실패 허용, `keepPreviousData`), `usePatchNodeLabels()` mutation. 로컬 state: `selectedClusterId`(undefined=미선택→첫 클러스터, null=전체), `viewMode`, `searchQuery`, `autoRefresh`. 호출 함수: `nodeLabelsApi.getNodes`, `nodeLabelsApi.patchNodeLabels`.
- **Backend**: `GET /api/v1/clusters/{cluster_id}/nodes` (raw kubectl/K8s SDK 노드 목록+라벨), `PATCH /api/v1/clusters/{cluster_id}/nodes/{node_name}/labels` (add/remove 라벨) — `backend/app/routers/node_labels.py`, 서비스는 `app/services/k8s_node_label_service.py`(`NodeLabelService`, `map_k8s_error`), `kubernetes` Python SDK 직접 사용. DB 모델 관여 없음(순수 K8s API 프록시).
- **핵심 기능**:
  - 다중 클러스터 병렬 취합 + 부분 실패 시 나머지 표시
  - 노드 기준 / 레이블 기준(태그별로 노드 그룹핑) 뷰 전환
  - 라벨 add/remove patch (`NodeLabelEditorModal`)
  - 현재 뷰·검색 결과 CSV 내보내기, 화면 캡처 내보내기
  - 60초 자동 새로고침 토글
- **권한·감사(2026-10-20, D-155)**: 라벨 변경 `PATCH /clusters/{id}/nodes/{node}/labels` 는 operator 이상(viewer 403) + 감사 `node.labels.patch`(노드·추가·삭제 키, 실패 사유). 편집 버튼은 행 단위 `useCanOperate(clusterId)`, 적용 전 `ConfirmDialog` danger(`+키=값`/`-키`), 오류·경고는 토스트(D-261). 클러스터·노드 조회 실패는 `ErrorState`.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
