# Chart Maker — 차트 9종 + 편집 화면 (간트 · 캔들스틱 · 이중 축 · 잔차 플롯 · 호라이즌 · 덴드로그램 · 아크 다이어그램 · 코드 다이어그램 · 카토그램)

Grafana 기본 패널로는 그리기 어렵거나 문서·이벤트와 엮어야 하는 차트를 자체 렌더러로 그리는 기능의 구현입니다 (계획서의 1~3단계 차트 9종).
**차트 스펙(JSON) → 서버가 K8s·Prometheus·Argo CD 에서 데이터 조회·변환 → D3 렌더러** 구조입니다.

```
src/
  core/spec.ts         차트 스펙 스키마(zod) + 렌더러 입력 타입 — 서버·클라이언트 공용
  core/frame.ts        공통 틀: 제목, 범례, 툴팁, 표 보기, 크기 변화 대응
  core/theme.ts        색 토큰 (색각 이상 검증 팔레트, 라이트/다크)
  core/format.ts       단위별 값·눈금·시간 포맷
  editor/              편집 화면 정의 — 유형 목록·시작 스펙(fields), 경로 읽기·쓰기·비교(path)
  transforms/          intervals(간트 구간·겹침), ohlc, align(시간 격자), residuals(잔차·통계·표본)
                       horizon(격자·띠·정렬), tree(ownerReferences 계층), text(TF-IDF·코사인),
                       cluster(계층 군집), docs(Markdown·Confluence 파싱, 링크 그래프),
                       flows(흐름 행렬·기타 묶기·NetworkPolicy), regions(클라우드 리전 좌표·노드 집계·Dorling 배치)
  charts/              gantt, candlestick, dualAxis, residual, horizon, dendrogram, arc, chord, cartogram 렌더러
server/
  connectors/          prometheus(query_range·instant·$namespace 범위 제한), kubernetes(Job·Pod·ReplicaSet·Node·NetworkPolicy·Event·Argo CD·VPA·RBAC 확인),
                       documents(Git Markdown 디렉터리, Confluence Cloud v2)
  resolvers.ts         스펙 → 데이터, PromQL 결과 라벨 확인
  specStore.ts         저장된 차트 · 버전 (파일 / 메모리)
  app.ts / main.ts     /api/charts/data, /api/specs, /api/promql/labels, /api/meta
editor/                편집 화면 (유형 선택 · 필드 매핑 · 미리보기 · 저장 · 버전 이력)
demo/                  샘플 데이터 데모 (?live 로 실서버 연결)
tests/                 변환·조회·커넥터·API·렌더·편집 화면·저장소 테스트 (vitest, 163개)
```

## 실행

```bash
npm install
```

```bash
npm test
```

```bash
npm run dev
```

`npm run dev` 는 샘플 데이터로 9종 차트를 띄웁니다 (http://localhost:5173). 문서 차트는 `demo/sampleDocs.ts` 의 샘플 문서를 실제 파이프라인(링크 파싱, TF-IDF, 계층 군집)에 넣어 그립니다.

API 서버 (클러스터 안에서는 서비스어카운트, 밖에서는 `~/.kube/config` 사용):

```bash
PROM_URL=http://prometheus.monitoring:9090 npm run server
```

문서 원천은 환경 변수로 켭니다: `DOCS_GIT_DIR`(문서 저장소 체크아웃 경로), `DOCS_GIT_URL_BASE`, `CONFLUENCE_URL`·`CONFLUENCE_AUTH`·`CONFLUENCE_SPACES` (자세한 내용은 `server/main.ts` 머리말).

개발 중 게이트웨이 없이 서버 자신의 권한으로 조회하려면 `REQUIRE_USER_TOKEN=false` 를 주고, 데모를 `http://localhost:5173/?live` 로 엽니다.

## 편집 화면

```bash
npm run editor
```

http://localhost:5173 (포트가 겹치면 vite 가 다음 포트를 씁니다). API 서버가 함께 떠 있으면 서버에 저장하고 실데이터로 미리 봅니다 (vite 가 `/api/` 를 `localhost:8080` 으로 넘김). 로컬에서 서버까지 띄우려면 다른 터미널에서 `REQUIRE_USER_TOKEN=false PROM_URL=http://<prometheus>:9090 npm run server` 를 먼저 실행하세요. 서버가 없으면 **이 브라우저에만 저장 · 샘플 데이터** 로 동작합니다 (화면 위 배지에 표시).

| 단계 | 화면 |
|---|---|
| 1. 차트 유형 | 9종 중 선택 (방향키 이동). 유형을 바꿔도 클러스터 · 네임스페이스 · 기간은 이어받고, 저장 전에는 유형별 입력값을 기억 |
| 2. 기본 | 제목 · 부제목 · 클러스터 · 네임스페이스 · 기간 (최근 1시간~7일, 최근 N(m·h·d) 직접 입력, 고정 기간) |
| 3. 데이터 · 필드 매핑 · 표시 옵션 | 유형별 입력. PromQL 아래 **결과 라벨 확인** 을 누르면 쿼리를 한 번 실행해 라벨 목록(값 수 · 예시)을 보여 주고, 계열 · 출발 · 도착 · region · 노드 라벨을 눌러서 고름. 결과에 없는 라벨을 적으면 경고 |
| 미리보기 | 샘플 데이터는 입력할 때마다 다시 그림. 실데이터는 쿼리 비용 때문에 버튼을 눌러 조회 (스펙이 바뀌면 "다시 그리기" 안내) |
| 검증 | 스펙 스키마(zod) 오류를 해당 입력칸 아래에 한국어로 표시, 오류가 있으면 저장 안 됨 |
| 저장 · 버전 | 저장할 때마다 새 버전(변경 설명 선택), Ctrl/⌘+S. 다른 사람이 먼저 저장했으면 덮어쓰지 않고 "새 차트로 저장 / 최신 버전 불러오기" 중 선택 |
| 버전 이력 | 버전별 작성자 · 시각 · 설명, **지금과 비교**(바뀐 항목 표), **이 버전 불러오기**(저장하면 새 버전으로 되돌림) |
| 스펙 JSON | API 요청 본문 그대로. 직접 고쳐 "양식에 반영" 가능 |

저장된 차트 주소는 `?id=<id>` 라 그대로 공유할 수 있습니다. 스펙에는 "무엇을 조회할지" 만 있어서, 받은 사람이 열면 **그 사람의 권한으로** 다시 조회합니다.

배포: `npm run build:editor` 결과(`dist/editor`)를 `EDITOR_DIR` 로 주면 API 서버가 같은 주소에서 편집 화면도 제공합니다. 저장소는 `SPEC_STORE_DIR` (PersistentVolume 경로, 없으면 메모리 — 재시작 시 사라짐).

![편집 화면](docs/editor.png)

## API

`POST /api/charts/data` — 본문 `{ "spec": <ChartSpec> }`, 헤더 `Authorization: Bearer <사용자 K8s 토큰>`

응답 `{ spec(기본값 채움), data, generatedAt }` 의 `data` 를 그대로 `renderChart(el, spec, data)` 에 넘기면 됩니다.
오류: 400 스펙 오류(issues 포함) · 401 토큰 없음 · 403 권한 없음 · 500 조회 실패.

스펙의 `range` 는 고정 기간 `{ "start", "end" }` 또는 상대 기간 `{ "last": "24h" }` (숫자 + m·h·d). 상대 기간은 조회 시각 기준으로 바꿔 응답 `spec.range` 에 절대 기간으로 돌려줍니다.

| 편집 화면용 API | |
|---|---|
| `GET /api/meta` | 사용자 이름, 저장소 종류(file·memory), 설정된 문서 원천 |
| `POST /api/promql/labels` `{ expr, namespaces?, range? }` | 쿼리를 instant 로 한 번 실행해 라벨 이름 · 값 수 · 예시 5개 (값은 돌려주지 않음, `$namespace` 규칙 동일) |
| `GET /api/specs` · `POST /api/specs` `{ spec, message? }` | 목록 · 새 차트(v1) |
| `GET /api/specs/:id` · `GET /api/specs/:id/versions/:v` | 최신 스펙 + 버전 목록 · 특정 버전 |
| `PUT /api/specs/:id` `{ spec, baseVersion, message? }` | 새 버전. `baseVersion` 이 최신이 아니면 409 `{ latestVersion }` |
| `DELETE /api/specs/:id` | 처음 만든 사람만 (403) |

### 스펙 예시

```jsonc
// 간트: Job·CronJob + Argo CD 배포 + 노드 cordon~uncordon
{ "chart": "gantt", "title": "변경 작업 타임라인",
  "range": { "start": "2026-12-11T00:00:00+09:00", "end": "2026-12-12T00:00:00+09:00" },
  "sources": ["jobs", "argocd", "nodeMaintenance"] }

// 캔들스틱: 1분 샘플을 1시간 OHLC 로, limit 기준선
{ "chart": "candlestick", "title": "payment CPU", "namespaces": ["payment"], "range": { ... },
  "query": { "expr": "sum(rate(container_cpu_usage_seconds_total{namespace=~\"$namespace\",container!=\"\"}[5m]))",
             "sampleStepSec": 60, "bucketSec": 3600, "unit": "cores" },
  "referenceLines": [{ "label": "CPU limit", "expr": "sum(kube_pod_container_resource_limits{namespace=~\"$namespace\",resource=\"cpu\"})" }] }

// 이중 축: 기본 분리 패널 (options.layout = "dual" 로 이중 축)
{ "chart": "dualAxis", "title": "요청량과 p95 지연", "namespaces": ["api"], "range": { ... }, "stepSec": 3600,
  "left":  { "label": "요청 수", "unit": "rps", "mark": "bar",  "expr": "sum(rate(istio_requests_total{destination_workload_namespace=~\"$namespace\"}[5m]))" },
  "right": { "label": "p95 지연", "unit": "ms", "mark": "line", "expr": "histogram_quantile(0.95, sum by (le) (rate(istio_request_duration_milliseconds_bucket{destination_workload_namespace=~\"$namespace\"}[5m])))" } }

// 잔차: VPA target(예측) vs 기간 중 최대 working set(실측)
{ "chart": "residual", "title": "메모리 예측 잔차", "range": { ... }, "prediction": { "kind": "vpa", "resource": "memory" } }
```

```jsonc
// 호라이즌: 노드별 CPU 사용률 (라벨별 한 줄, 0~100% 를 3단계로 접음)
{ "chart": "horizon", "title": "노드별 CPU", "range": { ... },
  "query": { "expr": "100 * (1 - avg by (instance) (rate(node_cpu_seconds_total{mode=\"idle\"}[5m])))", "seriesLabel": "instance", "stepSec": 1800, "unit": "percent" },
  "scale": { "kind": "percent" }, "options": { "bands": 3, "maxSeries": 50, "sort": "peak" } }

// 덴드로그램: 자원 계층 / 문서 유사도 군집
{ "chart": "dendrogram", "title": "워크로드 계층", "range": { ... }, "source": { "kind": "resources" } }
{ "chart": "dendrogram", "title": "문서 군집", "range": { ... },
  "source": { "kind": "documents", "docs": { "source": "git", "scope": "runbook" }, "linkage": "average", "cutHeight": 0.85 } }

// 아크: 문서 상호 참조 (Confluence 는 scope = space key)
{ "chart": "arc", "title": "운영 문서 참조", "range": { ... }, "docs": { "source": "confluence", "scope": "OPS" },
  "options": { "maxNodes": 40, "minWeight": 1, "order": "category" } }
```

```jsonc
// 코드 다이어그램: 네임스페이스 간 트래픽 ($range = 조회 기간 초, 8개 초과 시 "기타" 로 묶음)
{ "chart": "chord", "title": "네임스페이스 간 트래픽", "range": { ... },
  "query": { "expr": "sum by (source_workload_namespace, destination_workload_namespace) (rate(istio_requests_total{destination_workload_namespace=~\"$namespace\"}[$range]))",
             "sourceLabel": "source_workload_namespace", "targetLabel": "destination_workload_namespace", "unit": "rps" },
  "checkNetworkPolicies": true, "options": { "maxGroups": 8, "minValue": 0 } }

// 카토그램 ① 현재 클러스터: 노드 region 라벨 + Pod 배치 (클러스터 전체 권한 필요)
{ "chart": "cartogram", "title": "리전별 Pod", "range": { ... },
  "source": { "kind": "kubernetes", "size": "pods",
              "colorExpr": "100 * (1 - avg by (nodename) (rate(node_cpu_seconds_total{mode=\"idle\"}[5m]) * on (instance) group_left (nodename) node_uname_info))", "colorNodeLabel": "nodename" },
  "coordinates": { "onprem-dc1": [127.1, 37.4] } }

// 카토그램 ② 멀티 클러스터: Thanos 등 전역 Prometheus 에서 region 라벨 벡터
//   (region 은 클러스터마다 Prometheus external_labels 로 붙인 라벨이라고 가정)
{ "chart": "cartogram", "title": "리전별 Pod", "range": { ... },
  "source": { "kind": "promql", "regionLabel": "region", "sizeExpr": "count by (region) (kube_pod_info)", "sizeLabel": "Pod 수" } }

// 카토그램 ③ external_labels 가 없을 때: 노드 region 라벨을 kube_node_labels 로 붙임
//   (kube-state-metrics --metric-labels-allowlist=nodes=[topology.kubernetes.io/region] 필요)
{ "chart": "cartogram", "title": "리전별 Pod", "range": { ... },
  "source": { "kind": "promql", "regionLabel": "label_topology_kubernetes_io_region",
              "sizeExpr": "count by (label_topology_kubernetes_io_region) (kube_pod_info * on (node) group_left (label_topology_kubernetes_io_region) kube_node_labels)" } }
```

## 데이터 출처와 변환

| 차트 | 출처 | 변환 |
|---|---|---|
| 간트 | `batch/v1 Job` (startTime·completionTime·Failed 조건, CronJob ownerReference), `argoproj.io Application.status.history`·`operationState`, Node Event `NodeNotSchedulable`→`NodeSchedulable` | 구간 정규화, 기간 자르기, 유지보수×배포 겹침 검출 |
| 캔들스틱 | Prometheus `query_range` | 시계열 합산 → 버킷 OHLC (결측 버킷 표시) → 상한 초과 시 재집계 |
| 이중 축 | Prometheus `query_range` ×2 | 같은 시간 격자로 구간 평균 정렬, 상관계수(보조 정보) |
| 호라이즌 | Prometheus `query_range` (계열 라벨별) | 같은 라벨 시계열을 격자 칸 평균, 기준 최대값(percent·max·fixed)으로 띠 분할, 최고값 기준 정렬·상한 |
| 덴드로그램 (자원) | Pod · ReplicaSet · Job (ownerReferences) | Pod→ReplicaSet→Deployment, Pod→Job→CronJob 으로 최상위 워크로드까지 올라가 Cluster→Namespace→워크로드 트리, 잎 = Pod 수 |
| 덴드로그램 (문서) | Git Markdown / Confluence 본문 | TF-IDF(한글 2-gram) 코사인 거리 → 병합 계층 군집 (average·complete·single), cutHeight 군집 색. 300건 초과 시 scope 로 좁히도록 거부 |
| 아크 | Git Markdown 링크(`[..](상대경로.md)`, `[[제목]]`), Confluence `ri:page`·pageId 링크 | 무방향 가중 간선(양방향 합), 분류·참조 수 정렬, 상한·분류 필터, 참조 없는 문서 표시 |
| 코드 다이어그램 | Prometheus instant 벡터 (Istio·Linkerd·Cilium Hubble 등 출발·도착 라벨이 있는 지표), `networking.k8s.io NetworkPolicy` | 출발→도착 합산 행렬, 자기 흐름 제외(옵션), 상위 7개 + "기타", Ingress 정책 없는 도착 네임스페이스 표시 |
| 카토그램 | Node 라벨 `topology.kubernetes.io/region` + Pod `spec.nodeName`, 또는 region 라벨 PromQL 벡터 | 규모는 리전별 합계, 지표는 리전별 평균(노드·클러스터 단위 값), 내장 AWS·GCP·Azure 리전 좌표(+ `coordinates`), Dorling 배치(겹침 제거), 좌표 없는 리전·라벨 없는 노드는 별도 표시 |
| 잔차 | `autoscaling.k8s.io VerticalPodAutoscaler` target + `max_over_time(container_memory_working_set_bytes)` 또는 임의 PromQL 2개 | 잔차·평균·σ, ±kσ 이상치, 예측값 구간별 평균(편향·분산 증가), 표본 추출(이상치 유지) |

## 권한 · 보안

- 서버는 **요청자 토큰으로 kube-apiserver 를 호출**하므로 K8s RBAC 가 그대로 적용됩니다. 지정한 네임스페이스는 `SelfSubjectAccessReview` 로 먼저 확인합니다.
- 노드 유지보수 구간(클러스터 범위 자원)은 클러스터 전체 조회 권한이 있는 사용자에게만 보입니다.
- PromQL 은 `$namespace` 를 허용 네임스페이스로 치환합니다. 권한이 제한된 사용자의 쿼리에 `$namespace` 가 없으면 거부합니다. 운영 환경에서는 **prom-label-proxy 로 강제하는 것을 함께 권장**합니다 (임의 PromQL 의 다른 경로를 서버 치환만으로 완전히 막을 수는 없음).
- 응답 캐시(기본 30초)는 사용자 토큰 해시를 키에 포함합니다.
- 문서 본문은 메모리에서 링크·유사도 계산에만 쓰고 응답·디스크에 남기지 않습니다 (응답에는 제목·분류·링크만).
- 문서 원천은 K8s RBAC 와 별개입니다. Git 은 서버가 체크아웃한 저장소 전체, Confluence 는 `CONFLUENCE_SPACES` 에 허용한 space 만 조회합니다. **사용자별 문서 권한 연동(사용자 Confluence 토큰 위임 등)은 아직 구현하지 않았습니다** — 공개 범위가 같은 문서만 원천으로 설정하세요.
- Git `scope` 는 저장소 밖 경로(`../`)를 거부합니다.
- 편집 화면의 사용자 이름은 게이트웨이가 넣는 헤더(`USER_HEADER`, 기본 `x-forwarded-user`)를 믿습니다. **게이트웨이를 거치지 않고 서버에 직접 닿을 수 있으면 이름을 속일 수 있으므로** (삭제 권한이 이 이름 기준) 서버는 게이트웨이 뒤에만 두세요. 헤더가 없으면 요청자 토큰으로 `SelfSubjectReview` 를 호출해 K8s 사용자 이름을 씁니다 (K8s 1.28+, 10분 캐시). 그것도 안 되면 `token:<해시>` 로 구분하는데, 토큰이 바뀌면 다른 사용자로 보이므로 자기 차트를 지우지 못할 수 있습니다.
- 네임스페이스를 비우면 **클러스터 전체** 를 조회합니다. 클러스터 전체 조회 권한(list pods)이 없으면 403 이므로, 권한이 좁은 사용자는 네임스페이스를 지정해야 합니다.
- 저장된 스펙은 같은 서버를 쓰는 사용자 모두가 읽고 새 버전을 저장할 수 있습니다 (데이터는 여는 사람 권한으로 조회되므로 스펙 공유로 데이터가 새지는 않음). 쿼리 문자열 자체에 민감한 내용을 넣지 마세요.
- 파일 저장소는 **서버 1대 기준**입니다 (같은 프로세스 안 동시 저장만 줄 세움). 여러 대로 늘리려면 DB 저장소 구현이 필요합니다. 차트마다 최근 100개 버전만 남깁니다.
- 카토그램 `kubernetes` 원천은 Node(클러스터 범위 자원)를 읽으므로 클러스터 전체 조회 권한이 없으면 403 입니다. 권한이 제한된 사용자는 `promql` 원천을 쓰세요.
- 코드 다이어그램의 NetworkPolicy 경고는 **K8s 표준 NetworkPolicy 만** 봅니다 (CiliumNetworkPolicy·Calico GlobalNetworkPolicy 등은 평가하지 않음). 권한 밖 네임스페이스는 경고 대상에서 빼고, NetworkPolicy 조회 권한이 없으면 차트는 그리되 경고는 "확인 안 함" 으로 둡니다. 정책이 "있다" 는 것만 볼 뿐 그 정책이 실제로 트래픽을 막는지는 판단하지 않습니다.
- 카토그램 배경 지도는 `world-atlas` 110m 육지 윤곽을 번들에 포함해 외부 타일 서버를 호출하지 않습니다.

## 데이터 원천의 한계 (화면에도 표시)

- **노드 유지보수(간트)**: K8s Event 는 기본 1시간(`--event-ttl`)만 보관됩니다. 그보다 오래된 cordon/uncordon 은 보이지 않습니다. 시작 이벤트가 사라진 uncordon 은 시작 시각을 지어내지 않고 막대에서 뺀 뒤 메모로 알립니다. 지금 cordon 상태인 노드(`spec.unschedulable`)도 시작 시각을 모르면 메모로만 알립니다. 장기 이력이 필요하면 event-exporter 로 Event 를 따로 보관해야 합니다.
- **Job(간트)**: 끝난 Job 은 `ttlSecondsAfterFinished`, CronJob `successfulJobsHistoryLimit`(기본 3)·`failedJobsHistoryLimit`(기본 1)에 따라 지워지므로 과거 실행이 빠질 수 있습니다.
- **Argo CD(간트)**: `status.history` 는 `revisionHistoryLimit`(기본 10)건만 남습니다. Application 조회 권한이 없으면 배포만 빼고 그리고 메모로 알립니다.
- **잔차(VPA)**: Pod 은 컨트롤러별 이름 규칙(Deployment·Rollout `<이름>-<hash>-<5자>`, StatefulSet `<이름>-<번호>` 등)으로 짝짓습니다. 규칙을 모르는 targetRef 종류는 제외합니다.
- **호라이즌·이중 축**: 원 표본은 1분 간격(칸이 짧으면 칸의 1/4)으로 받아 칸마다 평균합니다. 칸 안의 순간 최대값은 평균에 묻힐 수 있습니다.
- **문서(아크·덴드로그램)**: Git 2,000건·Confluence 1,000페이지를 넘으면 일부만 그리지 않고 scope 를 좁히라고 거부합니다. 512KB 를 넘는 Markdown 파일은 건너뜁니다. 코드 블록 안의 링크는 참조로 세지 않습니다.

## 차트 설계 원칙

- 범주색은 고정 순서 팔레트, 상태(실패·이상치·겹침)는 항상 기호·라벨과 함께 (색만으로 구분하지 않음).
- 이중 축은 기본 분리 패널, 두 축 모두 0 기준 고정, 축 제목에 범례 기호.
- 모든 차트에 hover 툴팁과 **표로 보기** 제공, 라이트/다크 모드 별도 색 단계.

## 다음 단계로 남긴 것

- 스펙 저장소를 DB 로 (서버 여러 대), 차트별 공유 범위 · 편집 권한
- 편집 화면에서 여러 차트를 묶는 대시보드
- Grafana 패널 플러그인 패키징, PNG·SVG 내보내기
- 변경관리 문서(일정) 커넥터 — 간트에 계획 일정과 실제 실행을 겹쳐 보기
- 기본 시간대 표시는 브라우저 로컬 시간 (클러스터 표준 시간대 옵션 미구현)
- 문서 유사도는 TF-IDF 기본 구현 — 사내 임베딩 모델로 바꾸려면 `src/transforms/text.ts` 의 `Embedder` 인터페이스 구현 후 `resolveDendrogram` 에서 `denseCosineDistance` 사용
- 사용자별 문서 접근 권한 연동
- 코드 다이어그램의 워크로드 단위 보기(네임스페이스 → 워크로드 드릴다운), CNI 전용 정책 평가
- 리전 내 가용 영역(zone) 단위 카토그램
