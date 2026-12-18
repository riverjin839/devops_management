# K8s 실시간 이벤트 (`/k8s-events`)

> 화면 명세 — 그룹 「클러스터 — 모니터링 / 리소스 관리」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **허브로 통합(2026-10-22, D-240)**: 이 화면은 K8s 클러스터 허브 `/manager/clusters/:clusterId/events` 의 서브뷰로 마운트된다. 옛 URL 은 그 뷰로 redirect(클러스터·쿼리 보존). 레일·h1·`PageShell` 은 허브가 그리고(`lib/k8sHub.ts` 컨텍스트), 아래 설명의 나머지는 그대로다.

- **파일**: `frontend/src/pages/K8sEventsPage.tsx`.
- **목적 / UX**: kubewatch 웹훅으로 수집된 K8s 이벤트(Pod/Node/Deployment/PVC 등)를 심각도(critical/warning/info)별로 필터링해 확인하고 필요 시 삭제하는 이벤트 로그 화면. 클러스터별 필터 또는 전체 클러스터 통합 조회 지원.
- **UI 구성**:
  - `ClusterSidebar` — `iconOnly` + `allowAll`(`allLabel="전체 클러스터"`) 단일 선택.
  - 심각도 필터 탭(전체/Critical/Warning/Info) + 새로고침 버튼.
  - 요약 카운터(critical/warning/info 건수) — 심각도 필터·페이지와 무관한 서버 집계(`GET /events/stats`, D-111). 표시 건수/총 건수.
  - 이벤트 테이블(시각/심각도/Kind/이름/네임스페이스/Reason/메시지) — 이름 셀 버튼(키보드·`aria-expanded`)이나 행 클릭으로 raw JSON(`LogViewer`) 펼침, 행별 삭제 버튼. 목록 아래 "N / 총 M건" + **더 보기**(100건 단위, D-111).
  - 조회 실패는 "이벤트 없음" 대신 오류+다시 시도, 30초 갱신만 실패하면 목록 위 경고 한 줄(D-104).
- **Frontend**: `useK8sEventsPaged({clusterId, severity})`(`useInfiniteQuery`, 30초 `refetchInterval`), `useK8sEventStats(clusterId)`, `useDeleteK8sEvent`(`hooks/useK8sEvents.ts`). `useClusters`. api.ts: `k8sEventsApi.{list,stats,delete}`.
- **Backend**: `GET /api/v1/events/` (`response_model=K8sEventListResponse`, `has_more`·`next_cursor` — "더 보기"는 키셋 `cursor`, `services/list_cursor.py`), `GET /api/v1/events/stats`(심각도별 건수, `/{id}` 보다 먼저 선언), `DELETE /api/v1/events/{id}`(operator + 클러스터 operate, 안 보이는 이벤트는 404 — D-102) — 라우터 `backend/app/routers/k8s_events.py`(조회용 `router`, prefix `/events`; 별도 `ingest_router`가 kubewatch 웹훅 수신 담당, `/api/v1` 최상위 마운트로 인증 미들웨어 제외). 모델: `models/k8s_event.py`(`K8sEvent` — `event_type`, `resource_kind`, `resource_name`, `namespace`, `reason`, `message`, `severity`, `raw` JSONB, `received_at`).
- **핵심 기능**:
  - 클러스터별/전체 이벤트 조회, 심각도 필터.
  - 30초 주기 자동 새로고침 + 수동 새로고침.
  - 이벤트 상세(raw JSON) 인라인 펼침.
  - 이벤트 개별 삭제(확인 창, viewer 는 사유와 함께 비활성, 실패 토스트).
  - **클러스터 귀속(D-101)**: kubewatch 페이로드엔 클러스터가 없어 웹훅 URL 에 `?cluster=<이름|id>` 를 붙여 귀속한다(못 찾으면 미지정 저장+`warning`). 미지정 이벤트는 "전체 클러스터"에만 보이고, 클러스터를 골랐는데 비어 있으면 설정 방법을 안내한다. critical 알림은 그 클러스터를 볼 수 있는 사용자에게만.
- **URL 상태(D-029)**: `?cluster=` · `sev`. 새로고침·공유·뒤로가기에서 유지(`hooks/useUrlParams`, replace). 모달은 뒤로가기로 닫힌다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
