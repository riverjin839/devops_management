# Radar (Kubernetes UI) 기능 설명서

> 출처: `skyhook-io/radar` 저장소 README (2026-12-20 기준) · 원 소개글 computingforgeeks.com/radar-kubernetes-ui
> 마지막 열 「PEP」는 이 저장소에 같은 기능이 있는지 표시한다.
> - ● 있음
> - ◐ 일부만 있음
> - ○ 없음

## 개요

| 항목 | 내용 |
|---|---|
| 정체 | 오픈소스 Kubernetes UI + 내장 MCP 서버(AI 에이전트용) |
| 만든 곳 | Skyhook (YC W23) |
| 라이선스 | Apache-2.0, 무료. 오픈소스판이 전 기능을 담고 있다 |
| 구조 | Go 단일 바이너리. 내 kubeconfig 로 API 서버에 직접 붙는다 |
| 실행 형태 | ① `kubectl` 플러그인(노트북) ② 데스크톱 앱 ③ Helm 으로 클러스터 안에 설치(팀 공유) |
| 클러스터 설치물 | 로컬 실행이면 **없음**. 감사(Audit)도 캐시 데이터로 판정한다 |
| 규모 | 파드 수만 개 규모에서 테스트했다. informer 로 감시하고 SSE 로 브라우저에 실시간 반영한다 |
| 데이터 | 계정·클라우드 동기화 없음. 사용 통계는 opt-in. 폐쇄망(외부 egress 차단)에서도 동작한다 |
| 지원 환경 | GKE · EKS · AKS · minikube · kind · k3s · 표준 준수 클러스터 전반 |
| 유료판 | Radar Cloud: 호스팅 멀티 클러스터, 플릿 뷰, 알림, 공유 링크 |

---

## 1. 설치 · 실행

| 방법 | 명령 |
|---|---|
| 빠른 설치 | `curl -fsSL https://get.radarhq.io \| sh && kubectl radar` |
| Homebrew | `brew install kubectl-radar` (또는 `brew install skyhook-io/tap/radar`) |
| Krew | `kubectl krew install radar` |
| Windows | `scoop install radar` 또는 `irm https://get.radarhq.io/install.ps1 \| iex` |
| 데스크톱 앱 | macOS cask · `.deb` · `.rpm` · AppImage · Windows. macOS 13 이상 필요 |
| 클러스터 내 | `helm repo add skyhook https://skyhook-io.github.io/helm-charts` → `helm install radar skyhook/radar -n radar --create-namespace` |

- 실행: `kubectl radar` 또는 `radar`. 브라우저가 자동으로 열리고 기본 포트는 `9280` 이다.

### 주요 플래그

| 플래그 | 기본값 | 용도 |
|---|---|---|
| `--kubeconfig` | `~/.kube/config` | 쓸 kubeconfig |
| `--namespace` | 컨텍스트 값 | 처음 열 네임스페이스. 권한이 좁은 사용자에게는 RBAC 대체 범위로도 쓴다 |
| `--port` / `--listen-address` | `9280` / `127.0.0.1` | 루프백이 아닌 주소에 바인딩하면 인증이 필요하다 |
| `--timeline-storage` | `memory` | `memory` · `sqlite` · `postgres`. 재시작 후에도 이력을 보존하려면 sqlite 나 postgres |
| `--disable-exec` | false | 파드 터미널·디버그 셸·파일 탐색·MCP `exec_pod` 끄기 |
| `--auth-mode` | `none` | `none` · `proxy` · `oidc` |
| `--no-mcp` / `--mcp-read-only` | false | MCP 전체 끄기 / 읽기 전용 MCP 만 열기 |

- 이 밖에 플래그가 29개 더 있다. 예: Prometheus 주소·헤더, Helm 쓰기 끄기, Secret 접근 수준, 자동 포트포워드 끄기, 디버그 이미지, OpenCost 통화.
- CLI 보조 명령:
  - `radar diagnose <리소스>`: AI 조사.
  - `radar cloud status`
  - `radar check java4shell`

---

## 2. 화면(View)별 기능

### 2.1 Issues: 지금 고장 난 것 [PEP ◐]

- 지금 문제인 대상을 순위가 매겨진 대기열 하나로 모아 보인다.
- 다루는 문제:
  - CrashLoop · 이미지 Pull 실패 · 멈춘 롤아웃 · 스케줄 불가 파드.
  - 끊긴 참조. 예: selector 에 맞는 파드가 없는 Service.
  - Argo CD · Flux 실패 상태.
- 행마다 **Investigate**(AI 조사) 버튼이 있다.

### 2.2 Topology: 리소스 관계 그래프 [PEP ◐]

- 두 가지 모드:
  - **Resources**: 소유 관계 전체 계층.
  - **Architecture**(베타): 앱·도메인 단위 서비스 지도. 플랫폼 배관은 숨기고, 라우트·정적 설정 추론·실시간 트래픽을 합친다.
- 묶음: 네임스페이스 · app 라벨 · 묶지 않음. 종류별 필터를 둔다.
- 노드를 누르면 상세가 열린다.
- 진행 중인 변경을 표시한다:
  - 롤아웃·GitOps 동기화 중이면 노드가 회전한다.
  - 승인 대기(Argo Rollout promote, Flagger 게이트)는 황색이다.
  - 새 리비전이 뜨지 못하면 적색이다.
- 레이아웃은 ELK.js 로 자동 배치하고, SSE 로 실시간 갱신한다.

### 2.3 Resources: 리소스 브라우저 [PEP ●]

- CRD 를 포함한 모든 종류를 종류별 맞춤 열로 보인다.
- CRD 정의·버전·인스턴스를 보고, 스키마를 검색할 수 있다.
- 이름 검색과 상태·문제 필터(CrashLoopBackOff 등)를 둔다.
- **라벨·어노테이션으로 사용자 열을 추가**할 수 있다. 정렬·필터·폭 조절이 된다.
- 상세 서랍에서 YAML · 연관 리소스 · 로그 · 이벤트를 본다.
- 로그:
  - ReplicaSet 에서 **Logs**(단축키 `L`)를 열면 그 리비전의 파드 로그를 롤아웃 중에 따라간다.
  - 파드 로그 목록에 init 컨테이너를 포함한다. 파드가 init 단계에서 멈춰 있으면 그 컨테이너가 바로 열린다.
- Deployment · StatefulSet · DaemonSet · Argo Rollout 의 이미지를 바로 바꿀 수 있다. 롤아웃 진행률을 실시간으로 보인다.
- Overview 에서 워크로드의 보존 리비전끼리 비교한다. Helm·GitOps 배포 기록이 있는 앱에는 Deploys 탭이 붙는다.

### 2.4 Image Filesystem Viewer: 이미지 파일 탐색 [PEP ○]

- 파드 화면에서 컨테이너 **이미지 안의 파일**을 탐색·검색·다운로드한다. 이미지를 받거나 exec 할 필요가 없다.
- 공개 레지스트리(Docker Hub · Quay · GHCR)와 사설 레지스트리(GCR · ECR · ACR)를 지원한다. 사설은 클러스터의 ImagePullSecret 을 쓴다.

### 2.5 Timeline: 이벤트 + 변경 이력 [PEP ●]

- K8s 이벤트와 리소스 변경을 한 시간축에 보인다.
- 이벤트 종류 필터: 전체 또는 Warning 만.
- 변경 diff 를 보인다(replicas · 이미지 등).
- 기본 저장은 메모리다. 재시작 후에도 남기려면 sqlite 나 postgres 를 쓴다.

### 2.6 Helm: 릴리스 관리 [PEP ●]

- values 와 렌더된 매니페스트를 보고, 리비전끼리 diff 한다.
- 업그레이드·훅 실패 원인을 보인다.
- 업그레이드 · 롤백 · 삭제를 실행한다.
- 등록된 저장소나 OCI 레지스트리 기준으로 **새 차트 버전**을 추적한다.

### 2.7 Compare Resources: 리소스 비교 [PEP ●]

- 같은 종류의 두 리소스를 YAML 로 좌우 비교한다. 예: staging 과 prod Deployment.
- `managedFields` · `resourceVersion` · last-applied 같은 서버 잡음은 빼고 비교한다.
- 「다른 곳만」 · 「spec 만」 모드를 둔다.

### 2.8 TLS 인증서 [PEP ◐]

- 전 네임스페이스의 인증서 정보와 만료일을 본다.
- Secret 의 키별 PEM 을 해석한다. Opaque Secret 안의 CA 번들도 포함한다.
- 대시보드에서 만료 현황을 한눈에 보인다.

### 2.9 GitOps: Argo CD · Flux [PEP ◐ (ArgoCD 공통 서비스 수집만)]

- 플릿 뷰와 앱별 상세 화면을 둔다.
- 지원 종류:
  - Argo: Application · ApplicationSet · AppProject.
  - Flux: GitRepository · OCIRepository · HelmRepository · Bucket · Kustomization · HelmRelease 등.
- Flux Operator: FluxInstance · FluxReport · ResourceSet 화면을 둔다.
- 진단:
  - 필드 단위 drift 와 리소스별 최근 이벤트를 보인다.
  - 반복 drift 를 감지하고, 작업 실패를 해석한다.
  - 원클릭 조치를 제공한다.
- Sync · Suspend · Resume · Reconcile · Rollback 을 UI 와 MCP 양쪽에서 실행한다.

### 2.10 Traffic: 실시간 서비스 트래픽 [PEP ◐]

- 데이터 소스를 자동 감지한다: Hubble(Cilium) · Istio · Calico 3.30 이상(Goldmane) · Caretta · Grafana Beyla.
  - 아무것도 없으면 Beyla 를 권한다.
  - Beyla 는 `network` 기능이 켜져 있어야 하고, 포트별 간선을 보려면 `dst.port` · `transport` 속성도 필요하다. 부족하면 화면에 명시한다.
- 서비스 사이 초당 요청 수를 애니메이션 흐름 그래프로 그린다.
- 네임스페이스 · 프로토콜 · 상태 코드로 거른다.
- 워크로드 하나에 집중해 볼 수 있다. 집중 대상이 URL 에 들어가므로 링크로 공유된다.

### 2.11 Workload Metrics [PEP ●]

- Deployment · StatefulSet · DaemonSet 의 **Metrics** 탭에서 볼 수 있는 지표:
  - 요청률 · HTTP 오류 · 지연.
  - CPU · 메모리 · throttling.
- 기존 Prometheus 호환 백엔드를 읽는다.
- 요청 지표는 Beyla 나 Istio 관측이 있어야 나온다.

### 2.12 Capacity (Karpenter) [PEP ○]

- Karpenter 운영을 읽기 전용으로 진단한다:
  - 파드가 Pending 인 이유와, 받아 줄 NodePool.
  - 노드가 합류하지 않는 이유.
  - disruption 현황.
- 화면은 Overview · NodePool 상세 · Demand · Activity 로 나뉜다.
- 수치마다 확실성(`= ≥ ≤ ?`)을 붙인다. 모르는 값을 0 으로 보이지 않는다.

### 2.13 Cost Insights [PEP ◐]

- 비용 데이터는 OpenCost 지표나 Kubecost 3 Aggregator 에서 가져온다.
- 워크로드 할당 비용을 네임스페이스·워크로드별로 보이고, 효율 점수를 매긴다.
- 노드 비용과 추세도 보인다.
- 호환 데이터를 감지하면 자동으로 나타난다.

### 2.14 Cluster Audit: 모범 사례 점검 [PEP ○]

- **48개 점검**을 한다. Polaris · Kubescape · Trivy · NSA/CISA 지침을 참고했다.
- 클러스터에 설치하는 것 없이 캐시 데이터로 즉시 판정한다.
- 분류별 항목:
  - 보안: 특권 · 권한 상승 · 호스트 네임스페이스 · 런타임 소켓 마운트 · ConfigMap 안 비밀값 등.
  - 안정성:
    - probe 없음 · `latest` 태그 · 단일 replica · PDB/topology spread 없음 · 폐기 예정 API.
    - CloudNativePG 백업·WAL 아카이빙 없음.
  - 효율:
    - requests/limits 없음 · 고아 ConfigMap/Secret · 쓰이지 않는 PVC.
    - 오래 Pending 인 PVC · Released/Failed PV.
- 항목마다 조치 안내와 NSA/CISA · CIS 라벨을 붙인다.
- 예외 처리: `radarhq.io/ignore-checks` 어노테이션으로 리소스나 네임스페이스 단위로 끈다.

### 2.15 Network Path Diagnose: 경로 진단 [PEP ◐]

- 대상: Service · Ingress · HTTPRoute · GRPCRoute · Gateway.
- 트래픽이 정상 프로세스까지 닿는지, 닿지 않는다면 **처음 끊기는 구간**이 어디인지 순서대로 판정한다.
- 끊긴 구간을 재현하는 kubectl 명령을 함께 준다.
- NetworkPolicy 에 막힐지 **예측**한다.
- 선택 사항으로 DNS · TCP · TLS · HTTP 실제 프로브를 노트북이나 클러스터 안에서 실행한다.
- 화면 위치: 리소스 상세의 **Reachability** 탭.

### 2.16 Kubernetes Upgrade Impact: 업그레이드 영향 [PEP ◐ (제거 API·kubelet)]

- 위치: **Checks → Upgrade impact**.
- 목표 minor 버전 기준으로 점검하고, 필요한 조치 순으로 정렬한다.
- 점검 항목:
  - 제거되는 API.
  - kubelet·kube-proxy 버전 차이.
  - 겹치는 PDB.
  - 제거되는 feature gate.
  - 그 밖에 admission · drain · 런타임 · 설정 점검.
- 근거로 쓰는 데이터: 실시간 리소스, Helm 매니페스트, last-applied, **API 서버 메트릭**(실제 호출 이력).
- k3s · RKE2 에서는 system-upgrade-controller Plan 도 보인다.

### 2.17 Vulnerabilities: 배포 이미지 취약점 [PEP ○]

- Trivy Operator 의 VulnerabilityReport 를 **지금 실행 중인 이미지** 기준으로 모은다.
- 보기 방식: 이미지별 · CVE별 · 워크로드별.
  - Critical·High CVE 와 수정 가능 여부, 그 이미지를 쓰는 워크로드를 보인다.
  - **By fix** 는 올릴 패키지 목록이다. 각 행에 어떤 버전으로 올리면 어떤 CVE 들이 사라지는지 보인다.
- 리포트가 없는 이미지는 「clean」이 아니라 「not scanned」로 표시한다.

### 2.18 Access Control: RBAC 가시화 [PEP ◐ (발급·편집 화면, 실효 권한·영향 반경 없음)]

- ServiceAccount · Role · 바인딩을 보인다. 직접·상속 바인딩, 실효 권한, 그 SA 를 쓰는 파드까지 포함한다.
- 파드·워크로드 권한 탭은 가장 넓은 규칙을 보이고 **영향 반경(blast radius) 경고**를 낸다. 경고 대상:
  - 와일드카드 · cluster-admin · 권한 상승 동사.
  - 클러스터 전역 `create pods`.
- **My Permissions**: 현재 사용자의 `SelfSubjectRulesReview` 결과를 보인다. "왜 X 를 못 하지?"를 바로 확인한다.

### 2.19 Authentication: 인증 [PEP ●]

- 클러스터 안에 공유 설치할 때만 쓰고, 로컬 실행은 인증이 없다.
- 인증 방식:
  - **Proxy**: oauth2-proxy · Pomerium · Cloudflare Access 등이 넘기는 헤더를 쓴다.
  - **OIDC**: Google · Okta · Dex · Keycloak 등.
- 사용자별 네임스페이스 범위와 쓰기 권한을 K8s impersonation 으로 적용한다.
- 권한 없는 버튼은 자동으로 숨긴다.

---

## 3. AI 연동

### 3.1 내장 MCP 서버 [PEP ◐ (조회 19·실행 7, 클러스터 변경 도구 없음)]

- UI 와 같은 포트에서 기본으로 켜진다.

| 엔드포인트 | 내용 |
|---|---|
| `/mcp-readonly` | 읽기 도구만 있다. 권장 |
| `/mcp` | 쓰기 도구 포함(restart · scale · apply · rollback · GitOps sync · node drain). destructive 표시가 붙어 클라이언트가 실행 전에 확인을 받는다 |

- 연결 예:
  - `claude mcp add --transport http radar http://localhost:9280/mcp-readonly`
  - Codex · Cursor · VS Code Copilot · Claude Desktop · Gemini CLI 등도 연결할 수 있다.
- 도구 범위:
  - 리소스와 토폴로지 · Issues · 이벤트와 변경 · 로그.
  - Helm · 감사 · 업그레이드 준비도 · RBAC · 비용 · Prometheus.
- 원본 YAML 대신 관계 · 상태 판정 · 중복 제거된 이벤트 · diff 를 **압축해서** 주므로 컨텍스트를 아낀다.
- `diagnose` 도구는 `/mcp` 에서 짧게 사는 파드를 띄워 도달성 프로브도 실행할 수 있다.
- 비밀값 처리:
  - Secret 의 `.data` · `.stringData` 는 돌려주지 않는다.
  - env · Helm values · 로그는 알려진 비밀 패턴을 가린다.
- 권한: 로컬에서는 내 kubeconfig 를, 인증을 켰으면 사용자별 RBAC 를 따른다.

### 3.2 AI Investigations: AI 조사 [PEP ○]

- 이미 쓰고 있는 에이전트 CLI(Claude Code · Codex · Cursor · OpenCode)를 내 계정으로 실행한다. Radar 자체 API 키는 필요 없다.
- 시작하는 곳:
  - 리소스나 Issue 의 **Investigate**.
  - AI investigations 화면에서 증상 서술.
  - CLI: `radar diagnose deploy/checkout -n shop [--json]`.
- 결과는 항상 같은 **Findings** 화면에 모이고, 주장마다 근거를 붙인다.
- 실행 제약:
  - 조사 도구는 읽기만 한다. 수정은 사용자가 승인해야 적용된다.
  - Claude Code · Codex 는 「Radar safeguards」로 다른 MCP 와 쓰기를 차단한다.
  - Cursor · OpenCode 는 에이전트 자체 설정 그대로 돌아서 Radar 가 제약할 수 없다.
- 조건: 로컬 실행이고, MCP 가 켜져 있고, 인증이 꺼져 있어야 한다. 클러스터 내 설치에서는 동작하지 않는다.

### 3.3 벤치마크 (제작사 자체 측정, SREGym 장애 시나리오, EKS 3노드)

| 비교 | 결과 |
|---|---|
| Radar MCP vs kubectl (같은 에이전트) | 진단 64초 vs 191초(약 3배). 2분 안 정답률 86% vs 60% |
| K8s MCP 서버들 비교 | Radar 57초로 다음 순위보다 2.3배 빠름 |
| AI SRE 도구 비교 | Claude Code + Radar MCP: 정확도 44/50, 79초, 장애당 $0.27로 가장 좋음 |

---

## 4. 통합(자동 인식)

- 클러스터의 **모든 CRD 를 자동 인식**한다.
- 아래 도구에는 전용 화면 · 토폴로지 · AI 컨텍스트가 붙는다.
- 「basic」 표시는 목록·상세 수준의 기본 지원이다.

| 영역 | 도구 |
|---|---|
| GitOps·배포 | Argo CD · Flux · Flux Operator · Argo Rollouts · Argo Workflows · Flagger · k3s Helm controller · System Upgrade Controller |
| 네트워크 | Gateway API · Istio · Traefik(라우트별 경로·백엔드 준비·인증서 만료) · Contour · Calico · MetalLB(주소 고갈) |
| 서버리스 | Knative Serving · Eventing · Sources · Flows · Networking |
| 보안·비밀 | cert-manager · Trivy(7종 리포트) · Kyverno · Sealed Secrets · External Secrets · Secrets Store CSI · Reflector · Vault(로컬 수집) |
| 저장·백업 | Velero · Longhorn(복제본 상태·재빌드) · CSI VolumeSnapshot · CloudNativePG(전용 화면) |
| 스케일 | KEDA · Karpenter · HPA · VPA |
| 관측 | Prometheus Operator · OpenTelemetry Operator · OpenCost · Kubecost |
| 메시징 | Strimzi(KafkaConnector) · RabbitMQ · NATS(로컬 수집) |
| 인프라 | Crossplane · DRA(ResourceClaim 등, 1.32+) · NVIDIA GPU Operator |
| AI/배치(basic) | Kueue · KubeRay · KServe · Inference Gateway · LeaderWorkerSet · JobSet · Volcano · Kubeflow · KAI Scheduler · KAITO · NVIDIA NIM · AMD GPU Operator |
| 에이전트 런타임 | Agent Sandbox · Agent Substrate · kagent |

- **로컬 런타임 증거 수집**: 로컬로 실행 중이면 리소스 상세에서 파드를 골라 상태를 직접 수집한다.
  - RabbitMQ: 디스크·메모리 알람.
  - NATS: JetStream 적체.
  - Vault: seal 상태.
  - 수집 결과로 Issue 를 자동 생성하지는 않는다.

---

## 5. 사용성 · 보안

- **키보드 중심**으로 쓴다 [PEP ◐ (⌘K 팔레트 있음, `g` 이동 단축키 없음)]:
  - `?` 단축키 목록 · `⌘K` 명령 팔레트 · `/` 검색.
  - `g i` Issues · `g t` Topology · `g l` Timeline · `g r` Resources.
- **보안**:
  - 사용자 자격증명으로만 읽는다.
  - 매니페스트 · 로그 · 이벤트 · 메트릭을 Skyhook 으로 보내지 않는다.
  - AI 에이전트를 연결하면, 그 에이전트가 받은 데이터는 해당 모델 제공사로 간다.
- **HTTP API** 가 공개되어 있어 자동화에 쓸 수 있다.

---

## 6. PEP 대비 요약

| 구분 | 기능 |
|---|---|
| PEP 에 있음 ● | 리소스 브라우저 · Timeline(변경 기록) · Helm · 리소스 비교(클러스터 간 포함) · 워크로드 지표 · 인증(OIDC·LDAP·SSO) |
| 일부만 ◐ | Issues 대기열 · 토폴로지 · TLS 만료 · 트래픽(Cilium/Hubble 중심) · 비용 · 업그레이드 영향(제거 API·kubelet 만) · 경로 진단(프로브·HTTPRoute·Gateway 없음) · MCP(조회 19·실행 7, 클러스터 변경 없음) · GitOps(ArgoCD 수집만) · RBAC(발급 화면만) · 단축키(⌘K 만) |
| 없음 ○ | 모범 사례 감사 · 이미지 파일 탐색 · Flux · Karpenter · 배포 이미지 취약점(Trivy) · 실효 권한·영향 반경 · AI 조사(Investigate) · 라벨·어노테이션 사용자 열 · 워크로드 이미지 바로 변경 |
