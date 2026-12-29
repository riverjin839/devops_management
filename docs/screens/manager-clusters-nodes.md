# 노드 (`/manager/clusters/:clusterId/nodes`, `/nodes`)

> 화면 명세 — 그룹 「클러스터 — 관리 / 버전 / 실행 콘솔 / LAKE / APM」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **[2026-12-02] 신설(KM 패턴 1차).** 노드 정보(K8S 상태·노드 에이전트·DC 위치)를 노드 한 행/한 칸으로 모으고 **유지보수 모드**를 얹었다.
> K8s 허브 ▸ 리소스 ▸ **노드** 뷰이고 `/nodes` 는 허브로 redirect 된다(D-243 방향, `HUB_ABSORBED_PATHS`).
> 목업: [노드 메뉴 목업](https://claude.ai/artifact/MgrSMH4HwSxafWLS8mSnQ2) (A안 표 + B안 랙 지도 — 둘 다 보기 전환으로 구현).
> 설계 근거: `.claude/skills/km-patterns/modules/04-maintenance-mode.md`(구현), `02`·`06`·`07`(다음 단계).

- **파일**: `frontend/src/pages/NodesPage.tsx` (+ `components/node-hub/{NodeTable,NodeRowMenu,NodeRackMap,NodeDetailPanel,MaintenanceDialog,MaintenanceListCard}.tsx`, `nodeHubShared.ts`, `hooks/useNodeHub.ts`)
- **목적 / UX**: 300+ 노드를 한 화면에서 상태별로 거르고(표), 장애가 한 랙·홀에 몰렸는지 보고(랙 지도), 노드를 고르면 판정 근거·에이전트·위치·유지보수를 오른쪽에서 본다.
  노드 작업 전에 **유지보수**를 걸면 그 동안 알림이 멈춘다(상태 판정은 계속). 실행 버튼이 없는 조회·설정 화면 — cordon·drain·SSH·라벨은 기존 화면으로 연결한다.
- **UI 구성**:
  - `ClusterSidebar` `iconOnly`(허브 안에서는 허브 레일) + `PageHeader`(노드 · 「다시 읽기」= K8S 목록 캐시 건너뛰기) + 요약 한 줄(노드 수 · 비정상 · 경고 · 알 수 없음 · 유지보수 중 · cordon · 에이전트 무응답 · K8S 목록 나이 — KPI 타일 없음).
  - K8S 조회 실패 시 경고 한 줄 — DB 가 아는 노드(에이전트 · DC 장비)만 「알 수 없음」으로 보인다. 허브 안에서는 이 띠 대신 허브 헤더 클러스터 문제 배지(`⚠ N`)가 같은 내용을 보여 준다(2026-12-04).
  - 필터: 검색(노드명·IP·역할, `*`·`?`·`[]` 가 있으면 glob) · 역할 `SegTabs`(전체/컨트롤 플레인/워커/GPU, 건수) · 칩(비정상·경고 / 유지보수 중 / cordon / 에이전트 무응답·없음) · 보기 `SegTabs`(표 / 랙 지도 (위치 연결 수/전체)).
  - **표**: 노드(IP) · 역할 · 상태(정상은 중립 배지, 유지보수·cordon 표시) · 판정 근거 · 메트릭 열(관리자가 「노드 표」 로 고른 메트릭 — 기본 CPU·메모리·디스크, 보고가 끊기면 비움) · 에이전트 보고(무응답·늦음은 경고색) · kubelet · 위치 · `⋯`(`NodeRowMenu` — 노드 인스펙터 · SSH · 노드 라벨 · 유지보수 시작 · cordon · drain, 메뉴는 표 스크롤에 잘리지 않게 화면 고정 위치). 노드 이름 → 상세 패널.
  - **랙 지도**: DC 사이트·홀 → 랙(이름 순) → U(위가 높은 U). 칸 색 = 상태(정상은 중립), 파란 테두리 = 유지보수, 점선 = 알 수 없음, 점 = cordon. 랙 이름은 가장 나쁜 상태 색. 위치 미연결 노드는 아래에 따로 + DC 인벤토리 링크.
  - **상세 패널**(`MacCard` 「선택한 노드」): 상태 배지 · 판정 근거 · 역할 · IP · kubelet · CPU/메모리(사용/용량) · 조건 · 테인트 수 · 위치 · 에이전트(+OS 파라미터 위반·불일치 수) · 진행 중 유지보수(종료) · 「유지보수 시작…」(이 노드로 채움) · 메트릭([노드 메트릭](manager-clusters-node-metrics.md)) / SSH / 라벨 / cordon·drain(K8s 상세 관리) 링크.
  - **유지보수** 카드: 진행 중 · 예정 · 최근 7일 종료 표(상태 · 대상 · 사유 · 기간 · 효과 · 등록/종료자 · 종료 버튼) + 「유지보수 시작…」.
  - **유지보수 시작** 대화상자(`components/ui/dialog`): 범위(노드 / 클러스터 전체) · 대상 glob(쉼표, 일치 노드 미리보기) · 종료 시각(`datetime-local`, 필수, 최대 기간 초과·과거 즉시 경고) · 사유(필수) · 효과(알림 억제 · 일괄 작업 기본 제외 — [노드 일괄 실행](bulk-exec.md)·[이미지 배포](node-images.md)의 모두 선택에서 빠진다).
  - 권한: 시작·종료 버튼은 viewer 에게 숨기지 않고 `useCanOperate` + `withHint` 로 비활성. 종료는 `ConfirmDialog`.
- **URL 상태**: `?view=`(table|rack) · `role` · `q` · `flags`(쉼표) · `node`(선택 노드). 새로고침·공유에서 유지.
- **Frontend**: `useNodeOverview`(30초 refetch, `keepPreviousData`) · `useRefreshNodeOverview`(`?refresh=true` 결과를 같은 캐시 키에) · `useMaintenanceWindows`(60초) · `useStartMaintenance` · `useEndMaintenance`(둘 다 overview·목록 무효화). api.ts `nodeHubApi`.
- **Backend**: `GET /api/v1/clusters/{id}/node-overview`(`routers/node_hub.py` → `services/node_hub.py` — K8S 노드 목록은 `k8s_resources` 목록 캐시 공유 · `NodeParamAgent` 상태(`node_param_watch` 설정의 무응답 기준) · `DcDevice.k8s_node_name` → 랙·열·홀·사이트 · 활성 유지보수 창). 상태 판정: NotReady = 비정상, *Pressure·에이전트 무응답 = 경고, K8S 상태 없음 = 알 수 없음.
  `GET|POST /clusters/{id}/maintenance`, `POST /clusters/{id}/maintenance/{wid}/end`(operator + 클러스터 operate — `_cluster_scoped`, 감사 `maintenance.start`·`maintenance.end`). 모델 `maintenance_windows`. 설정 AppSetting `maintenance.settings`(`max_hours`, 기본 72).
- **핵심 기능**:
  - 흩어진 노드 정보를 노드 한 행 / 한 칸으로 집계, 외부(K8S) 실패에도 화면 유지(fail-safe)
  - 유지보수 모드 — 판정은 계속, 알림만 억제. 종료 시각 필수, 일찍 끝내기 가능, 감사 로그
- **다음 단계(미구현)**: 일괄 작업 화면이 `exclude_bulk` 를 읽어 대상 기본 제외(`/bulk-exec`·서비스 구성 적용) · 재시작 필요(설정 파일 수정 시각 vs 프로세스 시작 시각) · 실행 순서 그래프 일괄 재시작 · 자동 복구 예산.
- **요청사항 (수정 요청)**:
  - _(기본 보기(표/랙 지도), 기존 노드 메뉴(라벨·이미지·SSH·일괄 실행)를 이 화면 탭으로 흡수할지 여부를 여기에 적어주세요)_
