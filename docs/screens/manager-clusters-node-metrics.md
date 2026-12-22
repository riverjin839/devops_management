# 노드 메트릭 (`/manager/clusters/:clusterId/node-metrics`)

> 화면 명세 — 그룹 「클러스터 — 관리 / 버전 / 실행 콘솔 / LAKE / APM」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **[2026-12-22] 신설(D-297).** Cloudera Manager 호스트 메트릭 82개(CPU·부하, 메모리·스왑, 파일시스템, 디스크 입출력, 네트워크, TCP 연결, 시스템, 에이전트, 보고 전송)와
> K8S 노드에서 자주 보는 값 9개를 노드 에이전트로 모은다. 상태 판정 이력과 알림은 다음 단계.

- **파일**: `frontend/src/pages/NodeMetricsPage.tsx` (+ `components/node-metrics/{StatusTab,MetricsTab,SourcesTab,SettingsTab,EditorBar,ProcessSteps,RawText,MetricTrend}.tsx`, `metricFormat.ts`, `hooks/useNodeMetrics.ts`)
- **목적 / UX**: 노드 값을 보고, 그 값이 **어떤 명령의 어느 숫자에서 어떤 식으로** 나왔는지 따라가고, 관리자는 그 자리에서 고치거나 새로 만든다. 정의는 모든 클러스터가 함께 쓴다.
- **UI 구성** (`SegTabs` 4개, `?scope=`):
  - **현황**: 좌 노드 시트(표에 보이는 메트릭 · 문제 · 보고 — 기준을 넘은 노드 먼저, 메트릭 없는 노드 뒤) / 우 고른 노드의 메트릭 전부(영역별). 디스크·NIC 처럼 대상이 5개 이상이면 접힌 행에는 나쁜 순으로 3개만 보인다. 메트릭을 누르면 대상 전부와 추이(Recharts, 기준선, 값이 큰 8개)와 과정(명령 → 원문 → 꺼낸 값(지금·직전) → 계산 → 결과 → 노드 셸 확인 명령)이 펼쳐진다.
  - **메트릭**: 좌 정의 시트(명령 · 계산 · 단위 · 기준, 검색·영역) / 우 편집기. 원문의 숫자를 누르면 꺼낼 값에 들어가고, 「줄마다」를 켜면 원문의 줄마다 값이 하나씩 나온다(NIC마다 한 줄). 고치는 동안 고른 노드의 마지막 원문으로 계산한 결과가 버튼 위에 보인다. 추가 · 복제 · 기본값 · 삭제(추가한 것만) · 수집 끄기 · 노드 표 열.
  - **명령**: 에이전트가 읽는 명령 시트 / 편집기(쓸 수 있는 명령 예시, 마지막 원문, 쓰는 메트릭). 새 명령은 메트릭을 만들기 전에도 다음 보고부터 읽는다.
  - **설정**: 수집 켜기 · 보고 주기(노드 에이전트 공통) · 이력 보관 시간 · 에이전트 설치 매니페스트 받기.
  - 권한: 조회는 누구나, 고치기·시험은 관리자(그 밖에는 비활성 + 사유).
- **URL 상태**: `?scope=`(status|metrics|sources|settings) · `node` · `metric` · `source`(`__new__` = 새로 만들기).
- **Backend**: `routers/node_metrics.py` → `services/node_metrics/`. `GET /node-metrics/definitions` · `POST|PUT|DELETE /node-metrics/{metrics|sources}/{key}` · `POST …/{key}/reset` · `PUT /node-metrics/settings`(감사 `node_metrics.*`) ·
  `GET /node-metrics/clusters/{id}/nodes[/{node}[/history|/raw|/process]]` · `POST …/{node}/process`(저장 전 정의 시험).
  수신은 `POST /node-params/agent/report` 의 `metrics`, 응답 `metric_sources` 가 읽을 목록이다. 모델 `node_metric_sources`·`node_metric_defs`(설정)·`node_metric_states`(최근 원문)·`node_metric_samples`(이력). 설정 AppSetting `node_metrics.settings`.
- **핵심 기능**:
  - 명령은 `cat`·`grep '^…'`(`/proc`·`/sys`), `sysctl`, `stat -f`, `getent hosts`, `nproc`, `pep-agent clock|tcp|self` 만. 서버와 에이전트가 각각 막는다.
  - 대상이 여러 개인 값은 두 가지로 나뉜다 — 경로의 `*` 자리(`/sys/block/*/stat` 의 디스크)와 `per_line`(줄의 N번째 단어, `/proc/net/dev` 의 NIC). 꺼낼 값의 0번째는 그 줄 머리로 시작하는 줄의 수(본딩 회선).
  - TCP 연결 수는 에이전트가 netlink `sock_diag`(`ss` 와 같은 조회)로 센다. 네트워크·TCP 값은 노드 네트워크 네임스페이스 기준이라 파드 안의 연결은 들어가지 않는다.
  - 계산식은 꺼낸 값과 사칙연산, `rate`·`delta`(직전 보고와 비교)·`abs`·`min`·`max`·`round`. 재부팅·명령 변경 뒤 첫 보고는 비교하지 않는다.
- **요청사항 (수정 요청)**:
  - _(더할 메트릭·기준값을 여기에 적어주세요)_
