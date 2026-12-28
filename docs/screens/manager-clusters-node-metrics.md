# 노드 메트릭 (`/manager/clusters/:clusterId/node-metrics`)

> 화면 명세 — 그룹 「클러스터 — 관리 / 버전 / 실행 콘솔 / LAKE / APM」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **[2026-12-22] 신설(D-297).** Cloudera Manager 호스트 메트릭 82개(CPU·부하, 메모리·스왑, 파일시스템, 디스크 입출력, 네트워크, TCP 연결, 시스템, 에이전트, 보고 전송)와
> K8S 노드에서 자주 보는 값 9개를 노드 에이전트로 모은다. 
>
> **[2026-12-22] 상태 판정 기록과 알림(D-299).** 「상태」·「알림」 탭과 상태 비율·이벤트·알림 수 메트릭 9개(CM 호스트 메트릭과 같은 이름)를 더했다 — CM 과 같은 것은 모두 91개.
>
> **[2026-12-22] containerd·kubelet 설정 변경 알림(D-308).** 「알림」의 규칙 「설정 변경」과 「상태」 기록의 「변경」을 더했다.
>
> **[2026-12-23] 파드·etcd 메트릭(D-320).** 파드 17개, etcd 19개를 더했다(에이전트 2.3.0 이상).
>
> **[2026-12-23] 클러스터별 정의(D-321)** — 메트릭·명령 탭 머리의 「이 클러스터 | 공통」(`?defs=common`)으로 고칠 곳을 고른다. 이 클러스터에서 고치면 다른 값만 저장되고 이름 옆에 「다름」, 이 클러스터에만 있으면 「전용」. 「공통값」으로 되돌린다. 추가는 공통에서만 한다. GitLab 버튼은 [`manager-clusters-gitlab.md`](manager-clusters-gitlab.md) 로 간다.

> **[2026-12-23] 「노드」 탭의 하위 메뉴에서 클러스터 화면의 독립 탭 「메트릭」으로 옮겼다.** 주소와 접근 권한(노드와 같은 키)은 그대로다.

- **파일**: `frontend/src/pages/NodeMetricsPage.tsx` (+ `components/node-metrics/{StatusTab,HealthTab,MetricsTab,SourcesTab,AlertsTab,SettingsTab,AgentDefaultsCard,ManifestCard,EditorBar,ProcessSteps,RawText,MetricTrend}.tsx`, `metricFormat.ts`, `hooks/useNodeMetrics.ts`)
- **목적 / UX**: 노드 값을 보고, 그 값이 **어떤 명령의 어느 숫자에서 어떤 식으로** 나왔는지 따라가고, 관리자는 그 자리에서 고치거나 새로 만든다. 정의는 공통 한 벌이고 클러스터마다 다른 값만 따로 저장한다(D-321).
- **UI 구성** (`SegTabs` 6개, `?scope=`):
  - **현황**: 좌 노드 시트(표에 보이는 메트릭 · 문제 · 보고 — 기준을 넘은 노드 먼저, 메트릭 없는 노드 뒤) / 우 고른 노드의 메트릭 전부(영역별). 15초마다 갱신되면 바뀐 자리만 밀려 바뀐다(`MorphText`, 「문제」 열은 제외). 디스크·NIC 처럼 대상이 5개 이상이면 접힌 행에는 나쁜 순으로 3개만 보인다. 메트릭을 누르면 대상 전부와 추이(Recharts, 기준선, 값이 큰 8개, 「차트」 = 같은 메트릭의 노드별 차트를 차트메이커에서 열기)와 과정(명령 → 원문 → 꺼낸 값(지금·직전) → 계산 → 결과 → 노드 셸 확인 명령)이 펼쳐진다. 값이 하나도 없는 영역(워커 노드의 etcd)은 보이지 않고, 에이전트가 오래돼 읽지 못하는 메트릭이 있으면 위에 안내가 보인다.
  - **상태**: 좌 노드 시트(문제 · 시작 · 기록(시간대 막대) · 정상 비율 · 보낸 알림 수, 24시간|7일|30일 — 위험·경고 먼저) / 우 기록(발생·악화·완화·복구와 설정 변경, 종 표시 = 알림을 보냄). 노드를 고르면 그 노드의 지금 문제와 기록만 보이고, 메트릭 문제를 누르면 현황의 과정으로 간다. 판정이 3분 넘게 멈추거나 설정 파일을 읽지 못한 노드가 있으면 위에 사유가 보인다.
  - **메트릭**: 좌 정의 시트(명령 · 계산 · 단위 · 기준, 검색·영역) / 우 편집기. 원문의 숫자를 누르면 꺼낼 값에 들어가고, 「줄마다」를 켜면 원문의 줄마다 값이 하나씩 나온다(NIC마다 한 줄). 고치는 동안 고른 노드의 마지막 원문으로 계산한 결과가 버튼 위에 보인다. 추가 · 복제 · 기본값 · 삭제(추가한 것만) · 수집 끄기 · 노드 표 열 · 알림(기준을 넘으면 노드 상태에 넣을지).
  - **명령**: 에이전트가 읽는 명령 시트 / 편집기(쓸 수 있는 명령 예시, 마지막 원문, 쓰는 메트릭). 새 명령은 메트릭을 만들기 전에도 다음 보고부터 읽는다.
  - **알림**: 보내기(처음에는 꺼짐 — 기록만) · 받는 역할 · 연속(회) · 묶기(대) · 규칙 시트(켜기·경고·위험). 「내 채널」은 알림 화면의 메일·메신저 선택으로 간다.
  - **설정**: 좌 수집 켜기 · 보고 주기(노드 에이전트 공통) · 이력 보관 시간, 에이전트 기본값(이미지(처음 값은 매니페스트에 PEP 와 같은 버전 태그가 붙는다) · 네임스페이스 · PEP 주소 · 인증서 검증 — 모든 클러스터 공통, `GET|PUT /node-params/settings`) / 우 에이전트 설치 매니페스트 — 화면에서 보고 고쳐 복사하거나 파일로 받는다(되돌리기 = 처음 내용). 토큰을 붙여 넣을 수 있어 고친 내용은 PEP·브라우저에 저장하지 않으며, 클러스터·탭을 바꾸면 사라진다.
  - 권한: 조회는 누구나, 고치기·시험은 관리자(그 밖에는 비활성 + 사유).
- **URL 상태**: `?scope=`(status|health|metrics|sources|alerts|settings) · `hours`(24|168|720) · `node` · `defs`(common = 공통) · `metric` · `source`(`__new__` = 새로 만들기).
- **Backend**: 클러스터별 정의는 `GET /node-metrics/clusters/{id}/definitions` · `PUT|DELETE …/{metrics|sources}/{key}`. `routers/node_metrics.py` → `services/node_metrics/`. `GET /node-metrics/definitions` · `POST|PUT|DELETE /node-metrics/{metrics|sources}/{key}` · `POST …/{key}/reset` · `PUT /node-metrics/settings`(감사 `node_metrics.*`) ·
  `GET /node-metrics/clusters/{id}/nodes[/{node}[/history|/raw|/process]]` · `POST …/{node}/process`(저장 전 정의 시험).
  상태: `services/node_health/`(`settings` 규칙 · `observe` K8S 노드 목록 · `config_change` 설정 변경 기록 · `judge` 판정·알림 · `view` 조회) — `GET /node-metrics/clusters/{id}/health?hours=` · `GET …/health/events?node=&before=&limit=` · `GET|PUT /node-metrics/alerts`(감사 `node_metrics.alerts.update`).
  beat `node-health-judge`(30초)·`node-health-observe-dispatcher`(매분). 모델 `node_health_clusters`·`node_health_states`·`node_health_spans`·`node_health_events`. 설정 AppSetting `node_health.settings`.
  수신은 `POST /node-params/agent/report` 의 `metrics`, 응답 `metric_sources` 가 읽을 목록이다. 모델 `node_metric_sources`·`node_metric_defs`(설정)·`node_metric_states`(최근 원문)·`node_metric_samples`(이력). 설정 AppSetting `node_metrics.settings`.
- **핵심 기능**:
  - 명령은 `cat`·`grep '^…'`(`/proc`·`/sys`), `sysctl`, `stat -f`, `getent hosts`, `nproc`, `pep-agent clock|tcp|self`, `pep-agent pods <보기>`, `curl -s http://127.0.0.1:<포트>/metrics | grep '^…'`(127.0.0.1·localhost·`{host_ip}` 의 http 만) 만. 서버와 에이전트가 각각 막는다.
  - 대상이 여러 개인 값은 두 가지로 나뉜다 — 경로의 `*` 자리(`/sys/block/*/stat` 의 디스크)와 `per_line`(줄의 N번째 단어, `/proc/net/dev` 의 NIC). 꺼낼 값의 0번째는 그 줄 머리로 시작하는 줄의 수(본딩 회선).
  - TCP 연결 수는 에이전트가 netlink `sock_diag`(`ss` 와 같은 조회)로 센다. 네트워크·TCP 값은 노드 네트워크 네임스페이스 기준이라 파드 안의 연결은 들어가지 않는다.
  - 파드는 API 서버(이 노드의 파드 목록)와 kubelet(`/stats/summary`)에서 읽어 상태별 개수와, 문제가 있거나 많이 쓰는 파드만 이름별로 보낸다(보기마다 10~50개). 파드 이름·상태·사용량만 보내고 환경 변수 같은 spec 은 보내지 않는다.
    배치할 노드를 찾지 못한 파드는 어느 노드에도 속하지 않아 여기 나오지 않는다. 메모리 한도 사용률은 알림을 꺼 두었다(늘 한도 가까이 쓰는 프로그램이 많다).
  - etcd 는 그 노드에서 여는 메트릭 주소를 읽는다. 원문 첫 줄 `up` 이 응답 여부다. 응답한 적이 없는 노드는 etcd 가 없는 것으로 보고 비우고, 응답하던 노드가 끊기면 「응답」이 0 이 되어 위험으로 판정한다. etcd 를 다른 노드로 옮겼으면 에이전트 목록에서 그 노드를 지우면 처음 상태로 돌아간다.
  - 파드·etcd 를 읽지 못한 보고(API 서버·etcd 장애)에서는 앞서 난 문제를 지킨다 — 값이 없는 것을 복구로 알리지 않는다.
  - 계산식은 꺼낸 값과 사칙연산, `rate`·`delta`(직전 보고와 비교)·`abs`·`min`·`max`·`round`. 재부팅·명령 변경 뒤 첫 보고는 비교하지 않는다.
  - 메트릭 기준은 보고가 연속 N회 넘어야 문제로, N회 내려가야 복구로 본다. 새 자료가 없는 규칙(K8S 를 못 읽음, 에이전트 무응답 중의 메트릭)은 앞 판정을 지킨다.
  - 알림은 등급마다 한 번, 악화하면 다시, 풀리면 복구를 보낸다. 유지보수 중에는 기록만 하고, 끝난 뒤에도 문제가 남아 있으면 그때 보낸다. 못 보낸 알림은 복구까지 다음 판정에서 다시 보낸다. PEP 가 5분 넘게 멈췄던 구간은 「미확인」으로 두고 무응답으로 세지 않는다.
  - 문제가 있던 노드를 클러스터에서 빼거나 에이전트 목록에서 지우면 「노드 제거」로 닫고, 이미 알린 문제면 `[제거]` 알림을 한 번 보낸다. 유지보수 중에 뺀 노드는 기록만 남긴다.
  - 함께 보고하던 에이전트(2대 이상)가 모든 클러스터에서 한꺼번에 끊기면 PEP 수신 문제로 본다(D-315) — 노드는 「미확인」, 알림은 위험 횟수에 닿을 때 「모든 노드 에이전트 보고 끊김」 한 건, 다시 받으면 복구 한 건. 그동안의 무응답은 노드 탓으로 세지 않는다. 보고하던 에이전트가 한 대뿐이면 그 노드의 무응답으로 알린다.
  - 설정 변경은 에이전트가 읽은 파일(기본 `/etc/containerd/config.toml`·`/var/lib/kubelet/config.yaml`, 경로는 서비스 구성의 적용 설정)을 직전 내용과 비교해 바뀐 항목을 모두 센다.
    파일이 저장되면 보고 주기를 기다리지 않고 바로 보낸다. 노드 상태는 바꾸지 않고 기록과 알림만 남긴다. PEP 가 적용한 변경은 「PEP 적용」으로 기록만 하고, 알림이 꺼져 있거나 유지보수 중이던 때의 변경은 나중에 보내지 않는다.
    비밀번호·토큰은 값 없이 「바뀜」으로만 적는다. containerd `imports` 로 불러오는 파일, `certs.d`, kubelet 실행 인자와 drop-in 은 보지 않는다.
  - 감지까지는 보고 주기 × 횟수 + 최대 30초 — 무응답 경고 기본값(3회)은 주기 15초면 약 1분, 60초면 약 3분 30초.
  - `pep health <N>h` 는 에이전트가 아니라 PEP 서버가 판정 기록에서 읽는 명령이다. 이 메트릭은 노드 상태를 다시 정하지 않는다. 에이전트 2.2.0 미만인 노드는 값이 없고(상태 탭은 보인다), 2.3.0 미만이면 파드·etcd 만 없다.
- **요청사항 (수정 요청)**:
  - _(더할 메트릭·기준값을 여기에 적어주세요)_
