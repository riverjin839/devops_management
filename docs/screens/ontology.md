# 온톨로지 그래프 (`/ontology`, `/ontology/:clusterId`)

> 화면 명세 — 그룹 「지식 허브」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/OntologyPage.tsx` (3D 그래프는 `react-force-graph-3d` + `three` 직접 사용, 별도 하위 컴포넌트 없이 `NodeDetailPanel`/`ImpactPanel`을 페이지 내부에 정의)
- **목적 / UX**: 클러스터 내 인프라 구성요소(노드/하드웨어/OS/커널 파라미터/네트워크/K8s·Cilium 컴포넌트/워크로드/서비스/설정 항목)와 그 관계를 3D 그래프로 시각화하고, 설정 변경(config_item/kernel_param)이 다른 엔티티에 미치는 파급 범위(blast radius)를 분석하는 화면.
- **UI 구성**:
  - 좌측 `ClusterSidebar iconOnly` 레일로 클러스터 선택(`/ontology/:clusterId`, 지식 허브 탭 안에서는 URL 대신 로컬 선택 — `embedded` prop) (D-113)
  - 상단 툴바: 노드 검색, 노드/관계 수 통계, 범례 토글, 필터 초기화, 새로고침, **"목록 보기"** 토글(엔티티 표 — 행에서 상세·영향 분석), **"엔티티 추가"**(`CreateEntityDialog`) — 쓰기 버튼은 `useCanOperate(clusterId)` 비활성 + 사유
  - 엔티티 타입별 chip 필터 바(10종, 색상 구분 — `--chart-*` 8토큰 + 같은 계열 명도 변형 2종, `lib/chartTokens.ts` `cssVarColor`, 배경·링크도 테마 토큰)
  - 중앙 3D 포스 그래프(구체 크기=연결 수, 파티클=관계 방향, 링크 굵기=가중치)
  - 좌상단 범례 패널, 우상단 노드 상세 패널(속성 + "변경 영향 분석" 버튼 + **"관계 추가"**(`CreateRelationDialog`)), 좌하단 영향 분석 결과 패널(영향 반경 점수, 영향 엔티티, 영향 경로). 엔티티 타입 라벨은 한국어(노드·하드웨어·OS·커널 파라미터·네트워크·K8s 구성요소·Cilium·워크로드·서비스·설정 항목).
  - 툴팁(`nodeLabel`·`linkLabel`)은 사용자 저장 값을 `lib/html.ts` `escapeHtml` 로 이스케이프한다(float-tooltip 은 문자열을 HTML 로 넣음).
- **Frontend**: `useClusters()`(클러스터 목록), `frontend/src/hooks/useOntology.ts`의 `useOntologyGraph(clusterId)`(`useQuery`), `useAnalyzeImpact()`(`useMutation` — 그래프를 invalidate 하지 않음, 응답이 올 때 클러스터·엔티티가 바뀌었으면 결과를 버림), `useCreateOntologyEntity()`/`useCreateOntologyRelationship()`(성공 시 그래프 invalidate). 조회 실패는 `ErrorState`, 클러스터가 없으면 `SelectClusterEmptyState`.
- **Backend**: `GET /api/v1/ontology/graph/{cluster_id}`, `POST /api/v1/ontology/impact`(클러스터 read), `POST /api/v1/ontology/entities`·`/relationships`(operator + 클러스터 operate, 감사 `ontology.entity.create`·`ontology.relationship.create`, 엔티티 이름의 `<`·`>`·제어문자는 422) — `backend/app/routers/ontology.py`. 모델은 `backend/app/models/ontology.py`의 `OntologyEntity`/`OntologyRelationship`/`OntologyEvent`. 영향 분석 알고리즘은 `backend/app/services/ontology_service.py`의 `calculate_blast_radius`(그래프 탐색으로 blast score·경로 계산), 분석 결과는 `OntologyEvent`(`category="impact_simulation"`, `severity="info"`)로 기록되고 RAG 근거 검색에서 제외된다(RAG 의 온톨로지 이벤트는 사용자 클러스터 범위로 거름 — Agent 채팅·`/llm-settings/rag-search` 가 범위를 넘김). 테스트 `test_ontology_round15.py`.
- **핵심 기능**:
  - 엔티티 타입별 표시 on/off, 이름 검색 필터
  - 노드 클릭 시 카메라 포커스 이동 + 상세 속성 패널
  - config_item/kernel_param 노드에서 "변경 영향 분석" 실행 → blast radius score, 영향받는 엔티티, 영향 경로(최대 4단계 depth) 표시
  - 데이터 없는 클러스터에는 원인 + 다음 행동 빈 상태("엔티티 추가" 안내 — API 경로는 노출하지 않음)
- **15차 감사(2026-10-22, D-192·D-193·D-203·D-207·D-208·D-212·D-215)**: 쓰기·분석 권한 판정과 툴팁 XSS 를 고쳤다. 화면 생산 경로(엔티티·관계 추가)와 목록 대안을 넣었다. 영향 분석을 시뮬레이션으로 분리하고, 오래된 분석 결과를 버린다. 메뉴는 숨기지 않았다(정책 결정). 이전에 `config_change` 로 저장된 분석 행은 재분류하지 않았다(후속).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
