# 환경변수 레퍼런스 (Environment Variables)

`backend/app/config.py` 의 `Settings` 클래스가 **코드상 원천**이고, 이 문서는 그 전수 목록이다.
로컬 개발은 `.env.example` → `backend/.env` 로 복사해서 쓴다. pydantic-settings 가 `.env` 를
자동으로 읽으며 변수명은 대소문자를 구분하지 않는다.

> `config.py` 에 변수를 추가/변경하면 **이 문서와 `.env.example` 을 같은 PR 에서 갱신**한다
> (`.claude/skills/docs-sync/SKILL.md` 참고).

---

## Core / DB / Celery

| Variable | Default | Description |
|---|---|---|
| `APP_NAME` | `DEVOPS MANAGEMENT` | 앱 표시 이름 |
| `DEBUG` | `false` | FastAPI debug mode |
| `DATABASE_URL` | `postgresql://postgres:postgres@localhost:5432/k8s_monitor` | PostgreSQL connection string |
| `DB_POOL_SIZE` | `10` | SQLAlchemy 엔진 풀 크기. backend/celery worker/beat 가 같은 engine 코드를 공유하므로, replica 합계 × (pool_size+max_overflow) 가 Postgres `max_connections` 를 넘지 않게 배포별로 오버라이드(worker/beat 는 k8s 매니페스트에서 더 작게 설정됨) |
| `DB_MAX_OVERFLOW` | `20` | SQLAlchemy 엔진 풀의 추가 오버플로 커넥션 수 |
| `WEB_CONCURRENCY` | `2` (backend 이미지) | backend uvicorn 워커 수 — `config.py` 가 아니라 uvicorn 이 직접 읽는다. 워커마다 앱 전체가 떠서 메모리(유휴 약 280MiB/워커)와 DB 풀이 배수로 늘어난다. 메모리 한도가 빠듯하면 배포 매니페스트(k8s base `backend` env, helm `backend.workers`)에서 줄인다 — 이미지 재빌드 불필요 |
| `MEM_WATCH_DELTA_MB` | `100` | 워커 메모리 진단(`services/memory_watch.py`) — 한 요청 동안 워커 RSS 가 이 값(MiB) 이상 늘면 `memory-watch` 경고 로그(메서드·경로·엔드포인트·상태·RSS·소요·동시 처리 수, 쿼리 문자열 제외). OOMKilled 뒤 `kubectl logs --previous` 로 원인 요청을 찾는 용도. 0 = 끔 |
| `MEM_WATCH_RSS_MB` | `450` | 동일 — RSS 가 이 값(MiB) 이상에서 워커의 새 최고치를 찍으면 경고(직전 경고보다 10MiB 이상 높을 때만). 컨테이너 한도 ÷ 워커 수보다 조금 낮게 둔다. 0 = 끔 |
| `REDIS_URL` | `redis://localhost:6379/0` | Redis connection |
| `CELERY_BROKER_URL` | `redis://localhost:6379/0` | Celery broker |
| `CELERY_RESULT_BACKEND` | `redis://localhost:6379/0` | Celery result store |
| `BATCH_JOBS_TIMEZONE` | `Asia/Seoul` | 배치잡 cron 해석 timezone (IANA) |

## 인증 (Auth)

| Variable | Default | Description |
|---|---|---|
| `SECRET_KEY` | *(change in production)* | JWT signing key |
| `ALGORITHM` | `HS256` | JWT 알고리즘 |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `120` (2h) | 액세스 토큰 수명이자 **유휴 타임아웃**. 화면을 쓰는 동안은 프론트가 만료 10분 전 `POST /auth/refresh` 로 자동 재발급한다(R-7). 예전 동작(24h 고정)이 필요하면 `1440` |
| `SESSION_MAX_HOURS` | `24` | 로그인 1회로 재발급을 이어 갈 수 있는 **절대 상한**(시간). 넘으면 refresh 가 401 — 다시 로그인 |
| `MIGRATION_LOCK_TIMEOUT_SECONDS` | `5.0` | 부팅 마이그레이션 DDL 의 lock 대기 상한(초). 넘으면 그 DDL 은 포기하고 대기열을 비켜 준다(다른 요청을 막지 않음) — 포기한 컬럼 추가는 부팅 뒤 30초마다 백그라운드 재시도 |
| `MIGRATION_ADVISORY_WAIT_SECONDS` | `120` | replica 간 부팅 마이그레이션 직렬화(advisory lock) 대기 상한(초). 넘으면 락 없이 진행 |
| `INITIAL_ADMIN_USERNAME` / `INITIAL_ADMIN_PASSWORD` | `admin` / `admin` | 사용자 0명일 때 부트스트랩 관리자 |

## 점검 / K8s

| Variable | Default | Description |
|---|---|---|
| `CHECK_INTERVAL_MINUTES` | `5` | Health check interval |
| `CHECK_TIMEOUT_SECONDS` | `30` | kubectl/HTTP timeout |
| `LOG_STREAM_MAX_CONCURRENT` | `20` | Pod 로그/클러스터 이벤트 SSE(`analyze.py`) 프로세스당 전체 동시 스트림 상한(사용자당 상한 3 은 코드 상수). kubernetes SDK 가 blocking 이라 스트림 하나가 스레드 슬롯을 스트림 수명 동안 점유한다 — 30초 읽기 타임아웃·15초 `: ping` 하트비트로 끊긴 연결을 감지해 슬롯을 반납하고, 초과 요청은 한국어 사유와 함께 429 (D-182) |
| `LOG_STREAM_MAX_DURATION_SECONDS` | `1800` | `follow=True` pod 로그·클러스터 이벤트 스트림 최대 수명(초). 초과 시 `event: end`(`max_duration`)를 보내고 끊는다 — 화면 상태 줄의 "이어 받기"로 `since_seconds` 기준 재개 (D-187) |
| `SYNC_THREADPOOL_SIZE` | `100` | sync 라우트(전체의 대다수)가 공유하는 anyio 스레드풀 총량. 기본값(40)은 kubectl subprocess·SSH·로그 스트림처럼 오래 걸리는 sync 요청 비중이 높은 이 앱에는 작아서 부팅 시 lifespan 에서 이 값으로 올린다 |
| `KUBECONFIG_STORE_DIR` | `/tmp/k8s-monitor/kubeconfigs` | content 방식 kubeconfig 저장 위치 |
| `KUBEWATCH_TOKEN` | *(empty)* | kubewatch 웹훅 Bearer 토큰. **fail-closed** — 미설정 시 웹훅 수신 자체를 503 으로 거부(deep_check ingest 의 `SUPERPOD_INGEST_TOKEN` 과 동일 정책) |
| `ALERT_INGEST_TOKEN` | *(empty)* | 인시던트 알람 수신(Alertmanager webhook · 사내 alert-forwarder) Bearer 토큰. **fail-closed** — 미설정 시 `POST /observability/alerts/ingest` 및 `/observability/snapshot/ingest` 를 503 으로 거부 |
| `NODE_PARAM_INGEST_TOKEN` | *(empty)* | 노드 OS 파라미터 에이전트(DaemonSet) 보고 수신 Bearer 토큰. **fail-closed** — 미설정 시 `POST /node-params/agent/report` 를 503 으로 거부. 에이전트 Secret(`deploy/k8s/node-param-agent/`)에 같은 값을 넣는다. 보고 주기·무응답 기준·에이전트 이미지는 환경변수가 아니라 화면 설정(AppSetting `node_param_watch.settings`) |
| `CILIUM_BPF_AGENT_TOKEN` | *(empty)* | Cilium 데이터패스 Rust 노드 에이전트(pep-bpf-agent, `agents/pep-bpf-agent/`) 보고·작업 수신·로그 Bearer 토큰. **fail-closed** — 미설정 시 `/cilium-datapath/agent/*` 를 503 으로 거부. 에이전트 Secret(`deploy/k8s/cilium-bpf-agent/`)에 같은 값을 넣는다. 임계치·주기·시간 예산·권한(CAP_SYS_ADMIN)·에이전트 이미지는 화면 설정(AppSetting `cilium_datapath.settings`) |
| `MGMT_NAMESPACE` | `k8s-monitor` | 관리 네임스페이스 (K8sEvent 채널) |
| `SUPERPOD_MODE` | `centralized` | `in_cluster` \| `centralized` — deep check 실행 모드 |
| `SUPERPOD_INGEST_URL` / `SUPERPOD_INGEST_TOKEN` | *(empty)* | in-cluster CronJob 결과 push 대상. 토큰은 fail-closed |
| `SUPERPOD_CLUSTER_ID` | *(empty)* | in_cluster 모드에서 자기 클러스터 식별자 |

## AI / LLM / Embedding

| Variable | Default | Description |
|---|---|---|
| `OLLAMA_URL` | `http://ollama:11434` | Ollama base URL (bootstrap 기본 프로필 `local-ollama` 합성용) |
| `OLLAMA_MODEL` | `llama3` | LLM model name (airgap overlay 는 `qwen2.5-coder:7b`) |
| `OLLAMA_TIMEOUT` | `120` | LLM request timeout (s) |
| `LLM_API_BASE` | *(empty)* | 사내 OpenAI-호환 LLM 서비스 base URL. 설정 시 `internal-llm` 프로필이 bootstrap 합성됨 |
| `LLM_API_KEY` | *(empty)* | 사내 LLM API 키 — 프로필 `api_key_ref: "env:LLM_API_KEY"` 로만 참조 (AppSetting 저장 금지) |
| `LLM_MODEL` | *(empty)* | `internal-llm` 프로필 기본 모델명 |
| `LLM_TIMEOUT` | `120` | 사내 LLM request timeout (s) |
| `ANALYZER_BACKEND` | *(empty→`rule_based`)* | 장애 분석 백엔드 bootstrap 폴백 — **운영 설정은 Settings → AI/LLM 탭(AppSetting `llm_settings`)이 우선** |
| `EMBEDDING_MODEL` | `nomic-embed-text` | 임베딩 모델 (WorkItem/WorkGuide 유사 검색) |
| `EMBEDDING_DIM` | `768` | 임베딩 차원 — 모델 교체 시 함께 변경(기존 벡터 재계산 필요) |
| `EMBEDDING_TIMEOUT` | `30` | 임베딩 요청 timeout (s) |

> **LLM 운영 설정의 원천은 UI 다.** 프로필(사내 LLM/Ollama 병행)·용도별 라우팅·분석기 선택은
> AppSetting `llm_settings` (Settings → AI/LLM 탭) 에서 관리하고, 위 env 는 행이 없을 때의
> bootstrap 폴백이다. 구조는 `docs/AIRGAP_LLM_ARCHITECTURE.md` 참고.

## Prometheus / Grafana / Trends

| Variable | Default | Description |
|---|---|---|
| `PROMETHEUS_URL` | `http://prometheus-k8s.monitoring.svc:9090` | Prometheus endpoint |
| `ALERTMANAGER_URL` | `http://alertmanager-operated.monitoring.svc:9093` | Alertmanager endpoint (Observability 대시보드 전역 기본값 — 클러스터별 `clusters.alertmanager_url` 이 우선) |
| `GRAFANA_URL` | `http://grafana.monitoring.svc:3000` | Grafana endpoint |
| `GRAFANA_RENDERER_URL` | `http://grafana-renderer:8081` | 패널 이미지 렌더러 |
| `PROMETHEUS_NODE_LABEL` | `instance` | node-exporter 노드 식별 라벨의 **배포 전역 fallback**. 클러스터별 `clusters.trend_node_label`(클러스터 정보 수정 화면 "추이 노드 라벨 (선택)")이 우선하고, 그 값이 비었거나 `auto` 면 `node` → `kubernetes_node` → `instance` 순으로 자동 탐지한다 — 이 값이 표준 후보 밖의 이름이면 자동 탐지에서 가장 먼저 시도 (D-185) |
| `TRENDS_MAX_NODES` | `30` | 추이 조회 최대 노드 수 |
| `TRENDS_GITHUB_API_URL` | `https://api.github.com` | 트렌드 수집 GitHub API (폐쇄망: 내부 GHE) — **배포 전역 fallback**. 기술 동향 화면 "수집 설정"(AppSetting `trends.settings.github_api_url`, admin 저장)이 우선하고, 비어 있을 때만 이 값을 쓴다. 설정한 API 주소의 호스트는 SSRF 가드의 허용 호스트로 본다(연결은 검사한 IP 로 고정) |
| `TRENDS_GITHUB_TOKEN` | *(empty)* | optional — rate limit 향상. **fallback** — 화면 "수집 설정"에 저장한 토큰(AppSetting `trends.settings`, `secret_box` 암호문·응답 미노출·백업 마스킹)이 우선한다 |
| `TRENDS_COLLECT_HOUR` | `7` | 매일 자동 수집 시각 (KST) |

> 기술 동향 RSS 수집은 매 hop 을 해석·검사한 IP 로 직접 연결해 DNS rebinding 을 막는다. 단 `HTTP(S)_PROXY`/`ALL_PROXY` 가 적용되면 접속 대상을 프록시가 해석하므로 주소 고정이 불가능하다 — **프록시를 쓰는 배포에서는 egress 프록시가 내부 주소(사설·루프백·링크로컬·메타데이터 대역) 차단을 강제해야 한다.**

## 알림 / 기타

| Variable | Default | Description |
|---|---|---|
| `SLACK_WEBHOOK_URL` | *(empty)* | Slack 알림 채널 |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASSWORD` / `SMTP_FROM` / `SMTP_USE_TLS` | port 587, TLS on | 메일 알림 |
| `ANSIBLE_PLAYBOOK_DIR` / `ANSIBLE_INVENTORY_DIR` | `/app/ansible/...` | Ansible 자산 경로 |

---

## ⚠️ `Settings` 밖에서 읽는 변수

아래 변수들은 pydantic-settings 를 거치지 않고 `os.getenv` 로 직접 읽는다 — `config.py` 를 아무리
찾아도 나오지 않으니 주의.

| Variable | Default | 읽는 곳 |
|---|---|---|
| `ALLOWED_ORIGINS` | *(empty)* | `main.py` — 추가 CORS origin (콤마 구분) |
| `LLM_WIKI_PATH_ROOTS` | *(empty)* | `services/llm_wiki/sources.py` — LLM 위키 「서버 경로」 소스가 읽을 수 있는 디렉터리 허용 목록(콤마 구분). 비우면 제한 없음 — 운영에서는 문서 볼륨 마운트 경로만 적는 것을 권장 |
| `PEP_K9S_SSH_ENABLED` | `true` | `routers/k9s_ssh.py` — k9s 콘솔(SSH 웹 터미널) on/off. `false`\|`0`\|`no` 면 WS 를 4403 으로 거부 |
| `PEP_NODE_SSH_ENABLED` | `true` | `routers/node_ssh.py` — 노드 SSH 터미널 on/off (위와 동일 규칙) |
| `K8S_API_TIMEOUT` | `30.0` | `services/k8s_client_pool.py` — 대상 K8s 호출에서 `_request_timeout` 을 지정하지 않은 요청에 주입하는 기본 read timeout(초). watch·로그 follow(`_preload_content=False`)에는 주입하지 않음 |
| `K8S_API_CONNECT_TIMEOUT` | `5.0` | 동일 — 기본 connect timeout(초) |
| `K8S_CLIENT_CACHE_TTL` | `300` (5m) | 동일 — 클러스터별 공유 `ApiClient` 캐시 수명(초). exec/OIDC 토큰 만료보다 짧게 둔다. kubeconfig 내용이 바뀌면 TTL 과 무관하게 즉시 재생성 |
| `K8S_CLIENT_CACHE_MAX` | `64` | 동일 — 캐시할 클러스터(kubeconfig) 수 상한. 초과 시 가장 오래 안 쓴 항목 퇴출 |
| `K8S_CLIENT_POOL_MAXSIZE` | `8` | 동일 — 클러스터 1개당 동시 keep-alive 연결 상한(urllib3 풀 크기) |
| `K8S_CLUSTER_MAX_INFLIGHT` | `8` | `services/k8s_concurrency.py` — 대상 apiserver(host) 1개로 PEP 전체(API replica + Celery 워커)가 동시에 보내는 요청 수 상한(Redis 세마포어, Redis 없으면 프로세스 단위). `0` 이면 비활성. 가이드: `docs/K8S_APISERVER_PROTECTION.md` |
| `K8S_CLUSTER_SLOT_WAIT` | `20` | 동일 — 슬롯 대기 최대 시간(초). 넘으면 요청 포기(목록 API 는 503 + 사유) |
| `K8S_DISPATCH_JITTER_SECONDS` | `20` | `celery_app.py` — 점검 매트릭스·K8S 효율화 수집 디스패처가 같은 분에 due 한 작업을 0~N초 랜덤 지연해 같은 클러스터로 동시에 몰리지 않게 함. `0` 이면 즉시 |
| `K8S_LIST_CACHE_FRESH` | `5` | `services/k8s_list_cache.py` — `/k8s-manage` 목록(`resources/{kind}`·`nodes`·`pods`·객체 이벤트) 서버 캐시를 그대로 응답하는 시간(초) |
| `K8S_LIST_CACHE_STALE` | `30` | 동일 — 이 시간(초)까지는 캐시를 즉시 응답하고 백그라운드에서 1회 갱신(SWR). 넘으면 동기 조회. 풀 클라이언트를 거치는 모든 쓰기(POST/PUT/PATCH/DELETE — 탐색기·효율화 적용·노드 라벨·RBAC 등)와 배치잡의 kubectl 삭제가 해당 apiserver 캐시를 즉시 무효화(Redis 세대 값 — replica·워커 공유) |
| `K8S_LIST_CACHE_MAX` | `256` | 동일 — 프로세스당 캐시 항목 수 상한(apiserver × 종류 × 네임스페이스). STALE 을 넘긴 항목은 저장할 때마다 지운다 |
| `K8S_LIST_READ_TIMEOUT` | `20` | 동일 — 목록 LIST 1회의 read timeout(초) |
| `K8S_LIST_HEAVY_PAGE` | `100` | 동일 — Secret·ConfigMap 목록의 페이지 크기. 개당 클 수 있어(Helm 릴리스 Secret ~1MiB) 작은 페이지로 나눠 받고 행만 남긴다(행 상한 1000 은 그대로) |
| `K8S_ALLOC_OVERVIEW_TTL` | `86400` (24h) | `routers/k8s_allocation.py` — `/k8s-allocation` 전체 스냅샷(노드+네임스페이스) 캐시 수명(초). 완전한 결과에만 적용 — 절단(partial) 결과는 `K8S_ALLOC_PARTIAL_TTL` 이 우선 |
| `K8S_ALLOC_PARTIAL_TTL` | `300` (5m) | 동일 — 부분(절단) 스냅샷의 짧은 캐시 수명(초). apiserver 5xx/`_continue` 토큰 만료로 전량 순회가 끊긴 결과가 24h 짜리 확정 데이터처럼 서빙되지 않도록 자동 재집계를 유도 |
| `K8S_ALLOC_STUCK_TIMEOUT` | `1800` (30m) | 동일 — 백그라운드 집계가 이 시간을 넘겨도 안 끝나면(행업) `refresh` 요청 시 새 계산으로 교체 |
| `K8S_ALLOC_HEARTBEAT_TIMEOUT` | `90` | 동일 — Redis 공유 모드에서 집계 중인 replica 는 heartbeat(meta `heartbeat_at` + 락 TTL 연장)를 뛴다. 이 시간(초) 동안 끊기면(롤링 배포·OOM·liveness 재시작으로 계산 파드가 죽음) 다음 요청이 계산을 인계한다 — 없으면 죽은 계산이 `K8S_ALLOC_STUCK_TIMEOUT` 동안 "집계 중 · 0 Pod 처리됨"으로 멈춰 보인다. 인계당한(느렸을 뿐 살아 있던) 계산은 락을 잃은 걸 알아채고 기록·결과 쓰기를 멈춘다 |
| `K8S_ALLOC_METRICS_TIMEOUT` | `8.0` | 동일 — metrics-server(`metrics.k8s.io`) 조회 read timeout(초). 느리면 usage 생략(best-effort) |
| `K8S_ALLOC_POD_USAGE_MAX` | `6000` | 동일 — **cluster 수집 모드에서만**: cluster-wide Pod usage 조회는 활성 Pod 수가 이 값 이하일 때만 시도(초과 시 생략 — 대형 클러스터에서 metrics 응답이 타임아웃만 반복하는 것을 방지). namespace 모드는 NS 단위 metrics 를 쓰므로 이 상한과 무관하게 실사용량이 나온다 |
| `K8S_ALLOC_COLLECT_MODE` | `auto` | 동일 — 개요 수집 방식. `auto`(노드 수 ≥ `K8S_ALLOC_NS_MODE_MIN_NODES` 면 namespace, 아니면 cluster) · `cluster`(`list_pod_for_all_namespaces` 스트리밍 1회 — 요청 수 최소) · `namespace`(NS 마다 Pod 목록 + NS 단위 Pod metrics 를 병렬 수집 — 대형 클러스터 실사용량 표시, NS 실패 격리(`failed_namespaces`), 집계 파드 인계 시 완료 NS 이어하기) |
| `K8S_ALLOC_NS_MODE_MIN_NODES` | `50` | 동일 — `auto` 일 때 namespace 모드로 전환하는 노드 수 기준 |
| `K8S_ALLOC_NS_WORKERS` | `4` | 동일 — namespace 모드 병렬 워커 수. 워커마다 Pod 목록·metrics 를 호출하므로 `K8S_CLUSTER_MAX_INFLIGHT`(기본 8) 이하로 둔다 |
| `K8S_ALLOC_NS_RESUME_TTL` | `1800` | 동일 — namespace 모드에서 완료한 NS 누적기를 Redis(`allocns:{cluster}:{ns}:acc`)에 보관하는 시간(초). 집계 파드가 죽어 다른 파드가 인계하면 그 계산이 시작된 뒤 저장된 NS 는 다시 조회하지 않는다(롤링 갱신이 꺼져 있으면 일반 새로고침은 항상 전부 새로 조회). 롤링이 켜져 있으면 보존 기간은 `K8S_ALLOC_NS_REUSE_MAX_AGE`×2 이상으로 늘어난다 |
| `K8S_ALLOC_ROLLING` | `viewed` | 동일 — **NS 롤링 갱신**(Celery `k8s-alloc-rolling-dispatcher`, 매분). `viewed`=최근 화면을 연 클러스터만(`K8S_ALLOC_ROLLING_ACTIVE_TTL` 동안), `always`=전 클러스터, `off`=끔. namespace 모드(대형) 클러스터만 대상 — 가장 오래된 NS 부터 다시 모아 Redis NS 누적기를 신선하게 유지하고, 전 NS 가 모이면 개요 스냅샷을 게시한다(웹은 읽기만, 화면은 1분마다 재조회). Redis 공유 스토어가 없으면 동작하지 않는다 |
| `K8S_ALLOC_ROLLING_BUDGET` | `40` | 동일 — 롤링 갱신 1회(클러스터당 매분)의 수집 시간 예산(초). 예산이 끝나면 새 NS 를 시작하지 않는다. NS 수 / (예산 동안 처리 NS 수) 분이 한 바퀴 — 데이터 최대 나이다 |
| `K8S_ALLOC_ROLLING_MIN_AGE` | `60` | 동일 — 이보다 최근에 모은 NS 는 롤링에서 건너뛴다(초). 작은 NS 를 매분 다시 부르는 낭비 방지 |
| `K8S_ALLOC_ROLLING_ACTIVE_TTL` | `900` | 동일 — `viewed` 모드에서 마지막 화면 조회 후 롤링을 유지하는 시간(초). 아무도 보지 않는 클러스터는 API 서버에 부하를 주지 않는다 |
| `K8S_ALLOC_NS_REUSE_MAX_AGE` | `300` | 동일 — 롤링이 켜져 있을 때 웹 새로고침(재집계)이 다시 조회하지 않고 재사용할 NS 누적기의 최대 나이(초). 이보다 오래된 NS 만 새로 모은다 |
| `K8S_ALLOC_API_READ_TIMEOUT` | `12.0` | `services/k8s_paging.py` — LIST 페이지 1개당 read timeout(초). 게이트웨이 타임아웃보다 충분히 짧게 |
| `K8S_ALLOC_PAGE_LIMIT` | `500` | 동일 — LIST `_continue` 페이지네이션 페이지 크기 |
| `K8S_ALLOC_SNAPSHOT_BACKEND` | `auto` | `routers/k8s_allocation.py` / `services/snapshot_jobs.py` — 개요 스냅샷 저장소. `auto`(Redis 연결되면 replica 간 공유, 아니면 프로세스 메모리로 폴백) · `redis` · `memory`. 멀티 replica(HPA) 에서 `memory` 면 1.5초 폴링이 파드마다 다른 진행률/결과를 보고 파드마다 전수 스캔이 중복된다 |
| `K8S_ALLOC_RAW_LIST` | `1` | 동일 — 노드/NS/Pod 전수 순회를 kubernetes 모델 역직렬화 없이 원본 JSON 으로 읽는다(`services/k8s_raw.py`). 모델 변환은 Pod 500개 페이지당 초 단위 CPU 라 3만 Pod 클러스터에서 집계 1회가 수 분 걸리고 웹 파드를 불안정하게 만들었다(원본 JSON 은 약 70배 빠름). `0` 이면 구 동작(롤백용) |
| `K8S_ALLOC_COUNT_TERMINAL_PODS` | `1` | 동일 — Pod 전수 순회에 종료(Succeeded/Failed) 파드까지 포함해 POD 상태 카운트(`/allocation/pods-summary`)를 같은 스냅샷에서 계산. 완료 Job 파드가 수만 개 쌓인 클러스터에서 순회가 너무 길면 `0`(활성 파드만 서버측 필터, succeeded/failed 는 0 표시) |
| `K8S_ALLOC_DRILL_CACHE_MAX` | `256` | 동일 — 네임스페이스 드릴다운(워크로드/파드) 20초 캐시의 항목 상한. 저장할 때마다 만료 항목을 지우고, 그래도 넘으면 가장 오래된 항목부터 퇴출 |
| `K8S_ALLOC_NODE_DRILL_NS_MAX` | `64` | 동일 — 노드 상세(`GET .../allocation/nodes/{node}/pods`)는 노드에 걸린 NS 마다 metrics·ReplicaSet 을 NS 단위로 병렬 조회한다(정확 + NS 드릴다운과 캐시 공유). NS 가 이 수를 넘는 노드만 cluster-wide metrics 1회 + 이름 기반 워크로드 근사로 떨어지고 응답 `owner_approx=true` 로 화면에 안내된다. cluster-wide metrics 는 대형 클러스터에서 타임아웃으로 빈 결과가 되기 쉬우므로 낮추지 않는 것을 권장 |
