# 파드 병목 진단 (`/pod-bottleneck`)

> 화면 명세 — 그룹 「클러스터 — 운영 점검 / 로그·분석 / 파드 병목」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **허브로 통합(2026-10-23, D-240 3단계)**: 이 화면은 K8s 클러스터 허브 `/manager/clusters/:clusterId/bottleneck`(진단 카테고리)의 서브뷰로 마운트된다. 옛 URL 은 그 뷰로 redirect(`?cluster=` 는 경로로, `?ns=&src=&dst=&svc=` prefill 은 보존). 허브 안에서는 허브가 고른 클러스터로만 실행·목록을 보인다("전체 클러스터" 목록은 아일랜드 패널 임베드에서만).

- **파일**: `frontend/src/pages/PodBottleneckPage.tsx` (+ `components/common/{NamespaceSingleSelect,PodSingleSelect}`)
- **목적 / UX**: 두 pod 사이의 네트워크 병목을 4개 축(TCP 상태/TCP 성능/DNS 지연/K8s endpoints)으로 진단하는 폼과 최근 진단 이력 목록을 제공한다. `PacketFlowPage` 등 다른 화면에서 `?cluster=&ns=&src=&dst=&svc=` 쿼리로 넘어와 폼을 prefill 할 수 있다.
- **UI 구성**:
  - `ClusterSidebar` — `iconOnly` + `allowAll`(`allLabel="전체 클러스터"`) + 단일 선택.
  - MacCard "진단 폼" — Namespace/출발 파드/도착 파드 (`NamespaceSingleSelect`/`PodSingleSelect`) + Dest Service(옵션, endpoints probe용) + "지금 진단" 버튼.
  - MacCard "최근 진단 결과" — `overallStatus` 별 좌측 색상 바 + namespace/src→dst pod + 시각 + 소요시간(ms) 리스트, 행 클릭 시 상세 페이지 이동.
- **Frontend**: `useClusters`, `useBottleneckRunsPaged({clusterId})`(offset 페이지 무한 조회 — "더 보기"), `useRunBottleneckAnalysis()`(mutation, 성공 시 `['bottleneckRuns']` 무효화). 로컬 state: `selectedClusterId`/`namespace`/`sourcePod`/`destPod`/`destService`/`submitError`(URL prefill 은 초기 state 로만 — 클러스터 변경 시 namespace·pod 선택 초기화). api.ts: `podBottleneckApi.listRuns`, `podBottleneckApi.runAnalysis`.
- **Backend**: `GET /api/v1/pod-bottleneck/runs`, `POST /api/v1/pod-bottleneck/run` — `backend/app/routers/bottleneck.py`. `POST /run` 은 `require_operator` 권한 필요, `app/services/bottleneck_probes.py`(`BOTTLENECK_PROBE_REGISTRY`)의 4개 probe 를 `asyncio.gather` 로 병렬 실행 후 `worst_status()` 로 종합 상태 산출, `audit_logger.record` 로 감사 로그 기록. 모델: `BottleneckRun`(`backend/app/models/bottleneck_run.py`, `probes` JSONB 1컬럼에 4 probe 결과 통합 저장).
- **핵심 기능**:
  - "지금 진단"은 SSE(`POST /pod-bottleneck/run/stream`)로 probe 가 끝나는 순서대로 진행하고 완료되면 `/pod-bottleneck/:id` 로 이동한다(오류·경고는 토스트(D-261)).
  - namespace 변경 시 source/dest pod 선택 초기화(선택 일관성 보장). 클러스터를 바꾸면 namespace·pod 까지 초기화(D-094).
  - 진단 이력은 50건씩 "더 보기"로 이어 받고(`n / 총건` 표시), "전체 클러스터" 보기에서는 행마다 클러스터명 배지를 붙인다(D-094).
  - 다른 화면(PacketFlowPage)에서 cross-link 로 폼 prefill.
  - `overallStatus`(healthy/warning/critical/pending) 별 시각 구분(border+text 색상 맵).
  - 진단 이력은 `cluster_id`(선택 시) 필터, `namespace`+`source_pod`+`dest_pod` 페어 단위 인덱스로 조회 가능(백엔드).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
