# 파드 병목 진단 상세 (`/pod-bottleneck/:id`)

> 화면 명세 — 그룹 「클러스터 — 운영 점검 / 로그·분석 / 파드 병목」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **허브로 통합(2026-10-23, D-240 3단계)**: 단독 화면 유지(실행 1건 상세). "목록"·삭제 후 이동은 그 실행 클러스터의 허브 병목 뷰(`/manager/clusters/:clusterId/bottleneck`)로 돌아간다.

- **파일**: `frontend/src/pages/PodBottleneckDetailPage.tsx` (+ `components/pod-bottleneck/ProbeResultCard`, `components/common/ConfirmDialog`)
- **목적 / UX**: 특정 진단 run 1건의 4개 probe(`tcp_state`/`tcp_perf`/`dns_latency`/`endpoints`) 결과를 카드 그리드로 상세히 보여주고, 필요 시 해당 진단 결과를 삭제할 수 있다.
- **UI 구성**:
  - 별도 `ClusterSidebar` 없음(단일 run 상세 화면) — 상단에 목록으로 돌아가기 링크, `namespace/src→dst(svc)` 제목, 전체 상태 배지, 삭제 버튼.
  - 4-probe 고정 순서(`tcp_state`, `tcp_perf`, `dns_latency`, `endpoints`) grid — 결과 없는 probe 는 "실행되지 않음" 안내 MacCard, 있으면 `ProbeResultCard`(probe별 label/axis/result).
  - 삭제 확인은 `ConfirmDialog`(danger 스타일).
- **Frontend**: `useBottleneckRun(id)`, `useBottleneckProbes()`(probe 메타 카탈로그, 10분 staleTime), `useDeleteBottleneckRun()`(성공 시 `/pod-bottleneck` 로 navigate). 로컬 state: `confirmDelete`. api.ts: `podBottleneckApi.getRun`, `podBottleneckApi.listProbes`, `podBottleneckApi.deleteRun`.
- **Backend**: `GET /api/v1/pod-bottleneck/runs/{run_id}`, `GET /api/v1/pod-bottleneck/probes`, `DELETE /api/v1/pod-bottleneck/runs/{run_id}` — `backend/app/routers/bottleneck.py`. 삭제는 `require_operator` 권한 + `audit_logger.record(action="bottleneck.delete")`. 모델: `BottleneckRun.probes`(JSONB, 각 probe 는 `status`/`message`/`details`/`manual_fallback`/`recommendation` 구조).
- **핵심 기능**:
  - 상단에 비정상 probe 를 심각도 순으로 모은 "원인 후보" 칩 요약(D-099).
  - `probeMetaMap`(probeKey→메타)으로 카탈로그 label/axis 를 실제 결과와 매핑.
  - probe 4축을 항상 고정 순서로 표시(존재하지 않아도 placeholder 카드).
  - 삭제 시 확인 다이얼로그 후 목록으로 리다이렉트.
  - `triggeredByUser`/`durationMs` 등 메타 정보 헤더에 노출.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
