# 운영 점검 콘솔 (`/ops-checks`, `/ops-checks/:clusterId`)

> 화면 명세 — 그룹 「클러스터 — 운영 점검 / 로그·분석 / 파드 병목」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **허브로 통합(2026-10-23, D-240 3단계)**: 레거시 콘솔 — 옛 URL 은 같은 점검 카탈로그를 종합 상태와 함께 보여 주는 K8s 클러스터 허브 개요 뷰(`/manager/clusters/:clusterId/overview`)로 redirect 된다. 페이지 컴포넌트는 아일랜드 패널 호환으로만 남는다.

> **점검 ▸ 점검 항목 뷰(2026-11-23, D-242)**: 이 페이지가 K8s 클러스터 허브 `/manager/clusters/:clusterId/checks` 로 마운트된다(허브 안에서는 h1·레일을 허브가 그리고 「클러스터 상세」·「결과 리뷰」 링크는 탭이 대신해 숨긴다). 옛 `/ops-checks(/:clusterId)` 는 이 뷰로 redirect(아래 개요 redirect 기록은 이력). `?run=<id>` 쿼리가 있으면 그 실행 묶음의 진행 카드를 연다(개요 「전체 점검」의 「점검 항목에서 보기」). 실행 진행 카드·항목 상세 모달은 `components/ops-check/OpsRunProgressCard.tsx`·`OpsRunItemDetailModal.tsx` 로 분리돼 개요와 공유하고, 표의 실행 버튼은 `useCanOperate` 로 viewer 비활성 + 사유.

> **레거시(2026-10-13, D-129)** — 사이드바 「클러스터 · 점검」그룹에서 제외됐다. 같은 패널을 종합 상태까지 포함해 보여주는 클러스터 상세가 정본이다(지금은 K8s 클러스터 허브 개요 `/manager/clusters/:clusterId/overview`). 이 라우트는 2026-10-23(D-240 3단계)부터 허브 개요로 redirect 되고, 페이지 컴포넌트는 아일랜드 패널 호환으로만 남는다.

- **파일**: `frontend/src/pages/OpsCheckConsolePage.tsx` (+ `components/common/ClusterSidebar`, `components/common/LogViewer`, `components/common/StatusBadge`)
- **목적 / UX**: 클러스터 하나를 골라 `deep_check`/`addon`/`batch_job(SSH)`/`playbook(Ansible)` 등 소스가 다른 점검 항목을 하나의 카탈로그 테이블에 모아 놓고, 카테고리(OS/K8s/Storage/Network/앱서비스)·이름 검색으로 필터링해 개별 실행 또는 체크박스 다중 선택 후 일괄 실행할 수 있게 한다. 실행 중 진행 상황을 실시간(폴링)으로 보여주고, 완료된 항목은 모달로 상세 로그(JSON)를 연다.
- **UI 구성**:
  - `ClusterSidebar` — `iconOnly` + 단일 선택(`selectedId`/`onSelect`), `allowAll` 없음(반드시 특정 클러스터 URL로 리다이렉트).
  - MacCard "점검 항목" — 카테고리 필터 pill 바 + 검색창 + 전체선택 체크박스 + 선택 실행 버튼 + 카탈로그 테이블(이름/분류/실행기술(`ExecTechBadge`, D-062)/상태/작업).
  - MacCard "실행 진행" — 활성 run 이 있을 때만 표시, 항목별 상태(대기/실행중/완료/실패/취소)와 총계(정상/경고/위험/실패) 라이브 업데이트. 헤더에 실행 중 「취소」(`POST /api/v1/ops-checks/runs/{id}/cancel` — 남은 항목 건너뜀, 실행 중 항목은 끝까지).
  - 항목 상세 모달 — `LogViewer` 로 `details` JSON 렌더.
  - 헤더에 `/daily-check/review/:clusterId`, `/daily-check/settings` 로의 바로가기 링크.
- **Frontend**: `useClusters`(cluster 목록), `useOpsCheckCatalog(clusterId)`, `useStartOpsRun()`, `useOpsRun(activeRunId)`(2초 폴링, 완료 시 정지), `useOpsRunItems(runId, isRunning)`(실행 중일 때만 2초 폴링). 로컬 state: `selected`(Set), `category`, `search`, `activeRunId`, `detail`. api.ts: `opsCheckApi.catalog`, `opsCheckApi.run`, `opsCheckApi.getRun`, `opsCheckApi.getRunItems`.
- **Backend**: `GET /api/v1/ops-checks/catalog/{cluster_id}`, `POST /api/v1/ops-checks/run`, `GET /api/v1/ops-checks/runs/{run_id}`, `GET /api/v1/ops-checks/runs/{run_id}/items` — `backend/app/routers/ops_check.py`. 서비스는 `backend/app/services/ops_check_service.py`(`OpsCheckService.build_catalog`/`create_run`/`execute_run`). 실행은 `POST /run` 에서 Celery(`run_ops_check_batch.delay`) 로 enqueue 하고 브로커 부재 시 동기 폴백. 모델: `OpsCheckRun`/`OpsCheckRunItem` (`backend/app/models/ops_check.py`).
- **핵심 기능**:
  - 소스가 다른 4가지 점검(deep_check/addon/batch_job/playbook)을 단일 카탈로그로 통합 표시.
  - 개별 실행(`runOne`)과 다중 선택 일괄 실행(`runSelected`) 모두 동일한 `OpsCheckRun` 묶음으로 생성.
  - 실행 중 폴링 기반 진행률 표시(`ok/warn/crit/error` 카운트).
  - `enabled === false`(비활성 — cron 미실행) 항목도 카탈로그에 노출하되 뱃지로 구분, 수동 실행은 허용.
  - 항목별 상세 로그(JSON details) 모달.
  - 카탈로그 항목에 `view`(허브 보기 id)가 있으면 작업 칸에 「결과 보기」 링크(`/manager/clusters/:id/<view>`) — 지금은 `node_inspector` 심층 점검 → 노드 인스펙터 탭. 이 행의 마지막 상태는 인스펙터 탭에서 직접 돌린 가장 최근 완료 실행(정기·업그레이드 전)과 비교해 더 최근 것을 쓴다(클러스터 상태 아이콘에도 반영).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
  - **[2026-09-08, D-063·D-066]** 이 화면을 `/clusters/:id` 클러스터 상세로 승격: 헤더에 종합 상태+원인 카드 추가, 카탈로그에 core_bundle(기본 점검) 행 포함, 카탈로그 소스에 배치잡(SSH)·플레이북(Ansible) 편입(`ops_check_service.py` 의 "단계 1 이후" 미구현 어댑터), 행별 설정 편집 딥링크. 설계안: [점검 체계 통합 설계안](https://claude.ai/code/artifact/9d204e4a-c106-48e8-91b8-4d0b37ebc250) §1·§5
    - **[2026-09-09, 로드맵 3단계 완료분]** "승격"은 기존 화면을 고치는 대신 카탈로그·실행·로그 UI 를
      `components/ops-check/ClusterOpsCheckPanel.tsx` 로 추출해 신규 `/clusters/:id`(아래 섹션)와
      공유하는 방식으로 구현했다 — `/ops-checks/:clusterId` 는 당시 레거시 링크·북마크·아일랜드 패널
      호환을 위해 남겨 뒀다(내용은 동일한 패널 — 2026-10-23 D-240 3단계부터 허브 개요로 redirect). 종합 상태+원인 카드, core_bundle 행 포함은
      `/clusters/:id` 쪽에만 추가됐다.
    - **[2026-09-15, D-066 완료]** 배치잡(SSH)·플레이북(Ansible) 카탈로그 편입 처리 —
      `OpsCheckService._catalog_batch_jobs`/`_catalog_playbooks` 가 그 클러스터의 등록된
      `BatchJob`/`Playbook` 행을 카탈로그에 추가하고, `_run_batch_job`/`_run_playbook` 이 개별·일괄
      실행을 지원한다. 자격증명은 배치잡에 저장된 스케줄용 자격증명만 쓰며(무인 실행), 없으면
      그 사유가 결과 메시지에 남는다. `SOURCE_LABEL`/`OpsCheckSource` 는 이번 작업 전부터 이미
      4-way 로 준비돼 있었다(프론트가 백엔드보다 먼저 만들어져 있던 상태).
    - **[2026-09-15, D-062 배지 통일]** "소스" 컬럼이 `SOURCE_LABEL`(점검/애드온/SSH/Ansible)
      대신 매트릭스와 같은 `ExecTechBadge` 를 쓰도록 교체 — `OpsCheckService.build_catalog()` 가
      항목마다 `exec_tech`(K8s API/kubectl/HTTP/PromQL/SSH bash/SSH python/Ansible 등)를 계산해
      `CatalogItem.execTech` 로 내려준다. `SOURCE_LABEL` 자체는 exec_tech 를 못 구하는 예외
      상황의 폴백으로만 남아 있다.
