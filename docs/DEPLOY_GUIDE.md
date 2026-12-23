# DEVOPS MANAGEMENT - 배포 가이드

## 배포·실험 환경 지도 (어디에 무엇이 있나)

| 하고 싶은 것 | 위치 | 진입점 |
|---|---|---|
| 운영 매니페스트 (Kustomize base/overlays/components) | `deploy/k8s/` | `kubectl apply -k deploy/k8s/overlays/<env>` |
| Helm 차트 / ArgoCD 앱 | `deploy/helm/` · `deploy/argocd/` | `helm install ... -f values-<env>.yaml` |
| 이미지 빌드 정의 (pgvector, ollama) | `docker/` | CI/`scripts/deploy/` 가 사용 |
| 배포 스크립트 (kind, 폐쇄망, 재배포, 모니터링 스택) | `scripts/deploy/` | `kind-setup.sh` · `deploy-airgap.sh` · `redeploy.sh` · `setup-monitoring.sh` |
| 로컬 테스트 보조 (Cilium kind, 클러스터 등록, 샘플 데이터) | `scripts/lab/` | `local-cilium-kind.sh` · `register-local-cluster.sh` · `seed-test-data.sh` |
| 릴리스·버전 도구 | `scripts/release/` | `bump_version.py` · `version-tag.sh` |
| **로컬 테스트 클러스터 (Vagrant/Windows)** | **`labs/`** | `labs/vagrant/up.sh` · `labs/vagrant/deploy-pep.sh` — `labs/README.md` |

원칙: **운영에 쓰는 것은 `deploy/ docker/`, 사람이 PC 에서 돌려 보는 것은 `labs/` + `scripts/lab/`.**


> 로컬 개발 → 폐쇄망 검증 → CI/CD 운영 배포까지 3단계 가이드

## 배포 전략 개요

```
┌──────────────────────────────────────────────────────────────────────┐
│  Phase 1: 로컬 개발 (집/사무실, 인터넷 환경)                          │
│  ┌─────────┐    ┌──────────────┐    ┌─────────────────┐             │
│  │ VSCode  │───▶│ kind 클러스터 │───▶│ 로컬 Registry   │             │
│  │ git clone│    │ (3-node)     │    │ localhost:5001  │             │
│  └─────────┘    └──────────────┘    └─────────────────┘             │
│       │                                                              │
│       ▼  git commit & push                                           │
├──────────────────────────────────────────────────────────────────────┤
│  Phase 2: 폐쇄망 검증 (회사 내부망)                                   │
│  ┌─────────┐    ┌──────────────┐    ┌─────────────────┐             │
│  │ 로컬 PC │───▶│ podman/docker│───▶│ Private Registry│             │
│  │ git copy │    │ /nerdctl     │    │ (proxy 연동)     │             │
│  └─────────┘    └──────────────┘    └────────┬────────┘             │
│                                              │                       │
│                                        ┌─────▼──────┐               │
│                                        │  dev K8s   │               │
│                                        │ helm/kustomize             │
│                                        └────────────┘               │
├──────────────────────────────────────────────────────────────────────┤
│  Phase 3: CI/CD 자동화 (운영)                                        │
│  ┌─────────┐    ┌──────────┐    ┌──────────┐    ┌────────────┐     │
│  │ Git Push│───▶│ Jenkins  │───▶│ Registry │───▶│  ArgoCD    │     │
│  │         │    │ (CI)     │    │ (Push)   │    │ (CD → K8s) │     │
│  └─────────┘    └──────────┘    └──────────┘    └────────────┘     │
└──────────────────────────────────────────────────────────────────────┘
```

---

## 로컬 개발 빠른 시작 (K8s 없이)

K8s 클러스터 없이 앱만 띄워 개발할 때는 **Docker Compose** 가 가장 빠르다.

```bash
git clone <repo-url> && cd devops_management
cp .env.example backend/.env
docker network create kind  # backend/celery 가 kind 네트워크(external)를 참조하므로 먼저 생성
docker-compose up -d        # postgres + redis + backend + frontend + celery(worker/beat)
# Frontend  http://localhost:5173   (컨테이너 80 → 호스트 5173)
# Backend   http://localhost:8000/docs
docker-compose down         # 정리
```

> `docker-compose.yml` 의 `networks.kind` 는 `external: true` 다. 위 네트워크를 먼저
> 만들지 않으면 `docker-compose up` 이 "network kind ... not found" 로 실패한다.
> Phase 1(kind) 을 먼저 진행했다면 kind 가 이미 이 네트워크를 만들어 두므로 생략 가능.

네이티브 실행(핫리로드)·Makefile 단축 명령:

```bash
make install   # backend pip + frontend npm 설치
make dev       # uvicorn(:8000) + vite(:5173) 병렬 기동
make test      # backend pytest + frontend lint
make help      # 전체 타깃
```

> kubectl 기반 점검(노드/파드/이벤트)은 컨테이너 안에 kubeconfig 가 없으면 동작하지 않는다.
> 실제 클러스터를 붙여 테스트하려면 OS 별 가이드를 따른다:
> **Mac** → [MAC_LOCAL_TEST_GUIDE.md](MAC_LOCAL_TEST_GUIDE.md) · **Windows** → [WIN_LOCAL_TEST_GUIDE.md](WIN_LOCAL_TEST_GUIDE.md)

---

## Phase 1: 로컬 개발 (kind 클러스터)

집이나 인터넷 되는 환경의 Mac/Linux에서 git clone 후 바로 K8s 환경을 띄워서 테스트합니다.

### 사전 설치

```bash
# Mac
brew install docker kind kubectl helm
# Docker Desktop 실행 필요
```

### 한 줄로 전체 환경 구축

```bash
git clone <repo-url>
cd devops_management

bash scripts/deploy/kind-setup.sh up   # kind 노드 이미지 v1.34.0, 기본 CNI(kindnet)
```

> kind 는 기본 CNI(kindnet)로 뜬다. **Cilium/Hubble 딥 트러블슈팅**까지 로컬에서 검증하려면
> 별도 워크플로(`scripts/lab/local-cilium-kind.sh`)나 Vagrant 클러스터를 쓴다 —
> [MAC_LOCAL_TEST_GUIDE.md](MAC_LOCAL_TEST_GUIDE.md) 참고.

이 명령이 수행하는 작업:

| 단계 | 내용 |
|------|------|
| 1 | 로컬 Docker Registry 생성 (`localhost:5001`) |
| 2 | kind 3노드 클러스터 생성 (control-plane 1 + worker 2) |
| 3 | Backend/Frontend 이미지 빌드 & Push |
| 4 | Kustomize로 K8s 배포 (`deploy/k8s/overlays/kind`, namespace `k8s-monitor`) |
| 5 | Pod 상태 대기 및 접속 URL 안내 |

### 접속 확인

| 서비스 | URL |
|--------|-----|
| Frontend (대시보드) | `http://localhost:30080` |
| Backend API | `http://localhost:30800` |
| Swagger UI | `http://localhost:30800/docs` |

### 개발 사이클

```bash
# 1. 코드 수정 (VSCode에서)

# 2. 재빌드 & 재배포
bash scripts/deploy/kind-setup.sh reload

# 3. 로그 확인
bash scripts/deploy/kind-setup.sh logs backend
bash scripts/deploy/kind-setup.sh logs frontend

# 4. 상태 확인
bash scripts/deploy/kind-setup.sh status
```

### 검증 후 커밋

```bash
# API 테스트
curl http://localhost:30800/health
curl http://localhost:30800/api/v1/clusters/

# 브라우저에서 http://localhost:30080 확인

# 문제 없으면 커밋
git add -A
git commit -m "feat: 기능 설명"
git push origin main
```

### 환경 정리

```bash
bash scripts/deploy/kind-setup.sh destroy
```

### 스크립트 전체 명령어

```bash
bash scripts/deploy/kind-setup.sh up       # 전체 환경 구축 (최초 1회)
bash scripts/deploy/kind-setup.sh build    # 이미지 빌드만
bash scripts/deploy/kind-setup.sh deploy   # K8s 배포만
bash scripts/deploy/kind-setup.sh reload   # 코드 수정 후 재빌드 & 재배포
bash scripts/deploy/kind-setup.sh status   # Pod 상태 확인
bash scripts/deploy/kind-setup.sh logs <name>  # 로그 확인 (backend/frontend/celery-worker)
bash scripts/deploy/kind-setup.sh destroy  # 전체 환경 삭제
```

---

## Phase 2: 폐쇄망 검증

회사 폐쇄망 환경에서 실제 K8s 클러스터에 배포 테스트합니다.

### 전제 조건

- Git 소스가 폐쇄망 PC에 복사됨
- 컨테이너 런타임 설치됨 (podman, nerdctl, docker 중 하나)
- Private Registry 존재 (proxy로 외부 이미지 pull 가능)
- kubectl로 타겟 K8s 클러스터 접근 가능

### 방법 A: 스크립트로 배포 (Kustomize)

```bash
cd /path/to/k8s_daily_monitor

# 전체 수행: CLI 선택 → 레지스트리 입력 → 로그인 → 빌드 → 푸시 → 배포
bash scripts/deploy/deploy-airgap.sh all
```

대화형으로 진행됩니다:

```
========================================
 컨테이너 런타임 선택
========================================
사용 가능한 컨테이너 런타임:
  1) podman  (podman version 4.x.x)
  2) nerdctl (nerdctl version 1.x.x)
선택 [1-2] (기본: 1): 1

========================================
 Private 레지스트리 설정
========================================
레지스트리 주소 (예: harbor.local:5000): registry.company.internal:5000

========================================
 레지스트리 로그인
========================================
로그인이 필요합니까? [Y/n]: Y
사용자명: admin
비밀번호: ****
✓ 로그인 성공
```

환경변수로 한 줄에 실행도 가능:

```bash
CTR_CLI=podman REGISTRY=registry.company.internal:5000 REGISTRY_USER=admin REGISTRY_PASS=xxxx \
  bash scripts/deploy/deploy-airgap.sh all
```

- **버전 고정**: `IMAGE_TAG=<릴리스 버전>` 을 붙인다. 빼면 `latest` 라 이미 떠 있는 파드가 새 이미지로 바뀌지 않는다.
- **공개 이미지**(postgres·redis·모니터링·kubewatch 등 9개): `push`·`all` 이 레지스트리에 없는 것만 원본에서 받아 올린다. 이미 있으면 건드리지 않고,
  받지 못한 이미지는 이름을 알려 준다. 목록은 스크립트의 `BASE_IMAGES`.
- **이미 운영 중인 곳**: DB 이미지가 `library/postgres` 에서 `k8s-monitor/postgres-pgvector:pg15` 로 바뀌었다. `deploy` 전에 `push` 로 새 이미지를 먼저 올린다
  (없으면 postgres 파드가 뜨지 않는다). DB 가 한 번 재시작하므로 백업해 둔다. PostgreSQL 메이저 버전이 같아 기존 데이터는 그대로 쓴다.
- **저장소 파일은 고치지 않는다**: 레지스트리 주소와 태그는 적용할 때만 바꾸므로 배포 뒤에도 바로 다른 버전을 checkout 할 수 있다.

직접 빌드할 때 외부 사이트가 막혀 있으면 사내 미러를 환경변수로 준다:

| 환경변수 | 대신하는 곳 |
|---|---|
| `ALPINE_MIRROR_URL` · `PIP_INDEX_URL`(+`PIP_TRUSTED_HOST`) · `NPM_REGISTRY` | Alpine 패키지 · PyPI · npm |
| `KUBECTL_MIRROR_URL` | `https://dl.k8s.io/release` — 뒤에 `/v1.30.0/bin/linux/amd64/kubectl` 이 붙는다 |
| `HUBBLE_MIRROR_URL` | `https://github.com/cilium/hubble/releases/download` — 뒤에 `/v1.16.3/hubble-linux-amd64.tar.gz` 가 붙는다 |
| `HELM_MIRROR_URL` | `https://get.helm.sh` — 못 받으면 빌드는 되고 Helm 롤백만 안 된다 |

#### 앱 Secret (SECRET_KEY·DB 비밀번호)

airgap overlay 는 앱 Secret(`k8s-monitor-secret`)을 렌더링하지 않는다 — 값을 저장소에 두지 않고, `deploy`·`all` 이
`kubectl apply` 직전에 설치 시 만든다. overlay 는 `DEBUG=false` 라 SECRET_KEY 가 기본값이거나 32자 미만이면 backend 가 기동하지 않는다.

| 상황 | 스크립트 동작 |
|---|---|
| 처음 설치 (Secret 없음) | SECRET_KEY(48자)·DB 비밀번호(24자)를 무작위로 만들어 Secret 을 생성. 직접 정하려면 `SECRET_KEY=… DATABASE_PASSWORD=…` 환경변수 |
| 재배포 (Secret 있음) | 그대로 재사용 — DB 볼륨은 처음 비밀번호로 초기화돼 있으므로 바꾸지 않는다 |
| 기존 Secret 의 SECRET_KEY 가 약함 (예전 overlay 의 `airgap-secret-key-change-this`) | 배포를 멈춘다. `ROTATE_SECRET_KEY=1` 로 다시 실행하면 SECRET_KEY 만 새로 만들고 파드를 재시작한다 |

- **SECRET_KEY 를 바꾸면** 로그인이 풀리고, 화면에 저장한 자격증명(Jira·Isilon·LLM 키 등 — SECRET_KEY 로 암호화)은 다시 입력해야 한다.
- **노드 에이전트 토큰**(`NODE_PARAM_INGEST_TOKEN`)도 `deploy`·`all` 이 없을 때만 만들어 넣는다(예전에 만든 Secret 포함). 값 확인은 [`NODE_AGENT_GUIDE.md`](NODE_AGENT_GUIDE.md).
- 값은 클러스터에만 있다. 재설치·이관에 대비해 `kubectl get secret k8s-monitor-secret -n k8s-monitor -o yaml` 로 백업해 둔다.
- `kubectl apply -k deploy/k8s/overlays/airgap` 를 직접 쓸 때는 위 Secret 을 먼저 만들어야 한다(없으면 파드가 `CreateContainerConfigError`).
  이때 `kustomization.yaml` 의 예시 레지스트리 주소(`registry.company.internal:5000`)도 실제 주소로 바꾼다. `deploy-airgap.sh` 는 적용할 때 `REGISTRY` 값으로 바꿔 준다.

### 방법 B: Helm으로 배포

```bash
# 이미지 빌드 & 푸시 (방법 A와 동일)
bash scripts/deploy/deploy-airgap.sh build
bash scripts/deploy/deploy-airgap.sh push

# 앱 Secret 을 먼저 만든다 (values-airgap 은 Secret 을 렌더링하지 않는다 — §Helm 앱 Secret)
kubectl create namespace k8s-monitor
kubectl create secret generic k8s-monitor-app-secret -n k8s-monitor --from-env-file=app-secret.env

# Helm으로 배포
helm install k8s-monitor ./deploy/helm/k8s-daily-monitor \
  -f ./deploy/helm/k8s-daily-monitor/values-airgap.yaml \
  -n k8s-monitor

# 업그레이드
helm upgrade k8s-monitor ./deploy/helm/k8s-daily-monitor \
  -f ./deploy/helm/k8s-daily-monitor/values-airgap.yaml \
  -n k8s-monitor
```

### 방법 C: 이미지 파일 전송 (Registry 접근 불가 시)

인터넷 되는 PC에서:
```bash
bash scripts/deploy/deploy-airgap.sh save
# → images/ 디렉토리에 tar.gz 약 12개 생성 (받지 못한 이미지는 건너뛰고 이름을 알려 준다)
#   (앱: backend, frontend, node-agent + DB: postgres-pgvector, redis
#    + 모니터링 스택: prometheus, grafana, grafana-image-renderer, node-exporter, blackbox-exporter, kube-state-metrics
#    + K8S 이벤트: kubewatch / Ollama 를 쓰면 수 GB 1개 추가)
# USB 등으로 폐쇄망 전송
```

**노드 에이전트 이미지(node-agent)** 는 정적 Rust 바이너리라 수 MB 입니다. 폐쇄망에는 crates.io 가 없어 `agent-rs/` 를 직접 빌드할 수 없으므로,
인터넷 되는 PC 에서 릴리스된 공개 이미지(1.107.1 이상 — 1.107.0 이전 릴리스에는 node-agent 이미지가 없다)를 지정해 받아 두세요(`build` 와 `save` 모두 같은 변수를 씁니다):

```bash
NODE_AGENT_SOURCE_IMAGE=ghcr.io/riverjin839/devops_management/node-agent:<릴리스 버전> \
  bash scripts/deploy/deploy-airgap.sh build   # pull 후 ${REGISTRY}/k8s-monitor/node-agent:${IMAGE_TAG} 로 태깅
bash scripts/deploy/deploy-airgap.sh save      # images/node-agent.tar.gz 포함
```

- 예전 Python 에이전트(backend 이미지)만 쓰면 `SKIP_NODE_AGENT=1` 로 건너뛸 수 있습니다. 이미지가 없거나 pull 이 실패해도 나머지 흐름은 계속 진행합니다(경고만).
- 반입 뒤 매니페스트의 `image` 를 `${REGISTRY}/k8s-monitor/node-agent:${IMAGE_TAG}` 로 바꿔 설치합니다([`NODE_AGENT_GUIDE.md`](NODE_AGENT_GUIDE.md)).
  이미지를 backend 이미지로 두면 Python 에이전트 방식으로 렌더됩니다. 전환 절차는 `deploy/k8s/node-param-agent/README.md` 의 "Python → Rust 전환(canary)".

폐쇄망에서:
```bash
bash scripts/deploy/deploy-airgap.sh load   # tar.gz → 이미지 로드
bash scripts/deploy/deploy-airgap.sh push   # 레지스트리에 푸시
bash scripts/deploy/deploy-airgap.sh deploy # K8s 배포
```

### 배포 확인

```bash
# Pod 상태
kubectl get pods -n k8s-monitor -w

# 전체 리소스
kubectl get all -n k8s-monitor

# 헬스 체크
curl http://<NODE_IP>:30800/health
curl http://<NODE_IP>:30800/health/ready

# 브라우저 접속
# http://<NODE_IP>:30080
```

### 스크립트 전체 명령어

```bash
bash scripts/deploy/deploy-airgap.sh build    # 이미지 빌드
bash scripts/deploy/deploy-airgap.sh push     # 레지스트리 푸시 (로그인 포함)
bash scripts/deploy/deploy-airgap.sh save     # tar.gz 저장 (오프라인 전송용)
bash scripts/deploy/deploy-airgap.sh load     # tar.gz 로드
bash scripts/deploy/deploy-airgap.sh deploy   # K8s 배포
bash scripts/deploy/deploy-airgap.sh all      # 빌드 → 로그인 → 푸시 → 배포
bash scripts/deploy/deploy-airgap.sh status   # 배포 상태
bash scripts/deploy/deploy-airgap.sh check    # K8s API 서버 헬스 체크
```

### values-airgap.yaml 설정 항목

`deploy/helm/k8s-daily-monitor/values-airgap.yaml`에서 환경에 맞게 수정:

| 항목 | 기본값 | 설명 |
|------|--------|------|
| `global.imageRegistry` | `registry.company.internal:5000` | Private Registry 주소 — **반드시 자기 환경 값으로 변경** (`--set` 도 가능) |
| `secrets.existingSecret` | `k8s-monitor-app-secret` | 앱 Secret 이름 — 차트가 만들지 않고 미리 만든 Secret 을 참조한다(§Helm 앱 Secret). `DEBUG=false` 라 SECRET_KEY 가 기본값·32자 미만이면 기동하지 않는다 |
| `nodePort.frontend` | `30080` | Frontend NodePort |
| `nodePort.backend` | `30800` | Backend NodePort |
| `ollama.model` | `qwen2.5-coder:7b` | 폐쇄망 LLM 모델(사전 적재 커스텀 이미지 기준). AI 점검/요약 사용 시 |
| `backend.extraVolumes` · `backend.extraVolumeMounts` | `[]` | 백엔드 파드에 덧붙일 볼륨. 사내 IAM 이 사내 CA 를 쓰는 https 면 CA Secret 을 마운트하고 사내 토큰 SSO 설정의 「CA 번들」에 파일 경로를 넣는다(D-264) — 예시는 `values-airgap.yaml` 주석 |

> 폐쇄망에서 **Ollama 모델을 Nexus/오프라인으로 적재**하는 방법(docker-proxy / raw repo / tar.gz)은
> [AIRGAP_LLM_NEXUS.md](AIRGAP_LLM_NEXUS.md) 참고. LLM 미설정 시 AI 기능만 offline 으로 우아하게 비활성화된다.

---

## Phase 3: CI/CD 자동화 (운영)

**기본(인터넷 연결 가능한 환경) 파이프라인은 GitHub Actions** 다 —
`.github/workflows/ci.yml`(프론트 lint/tsc/build + 백엔드 pytest) →
`auto-release.yml`(SemVer 자동 태깅) → `release.yml`(GHCR 이미지 빌드·푸시 `:X.Y.Z`/`:X.Y`/`:latest` +
GitHub Release) → `cd.yml`(Kustomize 배포 — **숫자 버전 태그로만** 배포, 빌드는 하지 않음).
상세는 [branch-tag-strategy.md](branch-tag-strategy.md). prod 배포·롤백은 Actions 에서 `cd.yml` 을 수동 실행하고
`environment`·`version`(예: `1.86.0`)을 입력한다.
필요 GitHub secrets: `KUBECONFIG_DEV`, `KUBECONFIG_PROD`.

### 운영 앱 Secret (Kustomize prod)

prod overlay 는 앱 Secret 을 렌더링하지 않는다 — 값이 저장소에 남지 않고, `cd.yml` 의 apply 가 클러스터에 만든 Secret 을
덮어쓰지 않는다. `k8s-monitor-prod` 에 **`k8s-monitor-secret`**(prefix 없음)을 한 번 만들어 두면 `cd.yml` 이 배포 전에
있는지·필수 키·SECRET_KEY 강도(기본값 아님, 32자 이상)를 확인하고, 아니면 배포를 멈춘다.

```bash
# app-secret.env — 저장소에 커밋하지 않는다
DATABASE_USER=postgres
DATABASE_PASSWORD=<24자 이상 무작위>
SECRET_KEY=<openssl rand -hex 32 등 32자 이상>
DATABASE_URL=postgresql://postgres:<DATABASE_PASSWORD>@prod-postgres:5432/k8s_monitor
REDIS_URL=redis://prod-redis:6379/0
CELERY_BROKER_URL=redis://prod-redis:6379/0
CELERY_RESULT_BACKEND=redis://prod-redis:6379/0
NODE_PARAM_INGEST_TOKEN=<openssl rand -hex 32 — 노드 에이전트를 쓸 때만>
```

```bash
kubectl create secret generic k8s-monitor-secret -n k8s-monitor-prod --from-env-file=app-secret.env
```

- **기존 설치 이관**: 예전 overlay 는 `prod-k8s-monitor-secret` 을 `CHANGE_ME_IN_PRODUCTION` 값으로 렌더링했다. 값을
  확인해 위 이름으로 새로 만들고(DB 볼륨이 이미 있으면 `DATABASE_PASSWORD` 는 기존 값을 유지), 다음 배포 후 예전 Secret 은
  지운다. SECRET_KEY 를 바꾸면 로그인이 풀리고 화면에 저장한 자격증명(Jira·Isilon·LLM 키 등)은 다시 입력해야 한다.

**폐쇄망/온프레미스 대안**으로 Jenkins(CI) + ArgoCD(CD) 조합을 아래에 설명한다 —
외부 GitHub Actions 러너 접근이 불가한 환경에서 사용한다.

### 아키텍처 (Jenkins + ArgoCD 대안)

```
개발자                Jenkins (CI)                    ArgoCD (CD)
  │                      │                               │
  │  git push            │                               │
  ├─────────────────────▶│                               │
  │                      │  1. Backend pytest             │
  │                      │  2. Frontend lint + tsc        │
  │                      │  3. Docker 이미지 빌드 (병렬)   │
  │                      │  4. Private Registry Push      │
  │                      │  5. Helm lint                  │
  │                      │  6. ArgoCD sync 트리거 ────────▶│
  │                      │                               │  7. Helm values 업데이트
  │                      │                               │  8. 타겟 K8s 배포
  │                      │                               │  9. selfHeal 활성화
```

### 필요 파일

| 파일 | 용도 |
|------|------|
| `Jenkinsfile` | CI 파이프라인 정의 |
| `deploy/helm/k8s-daily-monitor/` | Helm Chart (배포 패키지) |
| `deploy/argocd/application.yaml` | ArgoCD Application 정의 |
| `deploy/argocd/project.yaml` | ArgoCD AppProject (선택) |

### Jenkins 설정

#### 1. Credentials 등록

Jenkins 관리 → Credentials에 다음 등록:

| ID | 타입 | 용도 |
|----|------|------|
| `registry-credentials` | Username/Password | Private Registry 로그인 |
| `git-credentials` | Username/Password | 폐쇄망 Git 접근 |
| `argocd-auth-token` | Secret text | ArgoCD API 토큰 |

#### 2. Pipeline Job 생성

- New Item → Pipeline
- Pipeline → Definition: Pipeline script from SCM
- SCM: Git → Repository URL: `https://git.company.internal/devops/k8s_daily_monitor.git`
- Script Path: `Jenkinsfile`
- Branch: `*/main`

#### 3. Jenkinsfile 주요 단계

```
Checkout → Backend Test → Frontend Lint → Build Images (병렬) → Push → Helm Lint → ArgoCD Sync
```

`Jenkinsfile`에서 환경에 맞게 수정할 변수:

```groovy
environment {
    REGISTRY       = 'registry.company.internal:5000'     // Private Registry 주소
    ARGOCD_SERVER  = 'argocd.company.internal' // ArgoCD 서버
    ARGOCD_APP     = 'k8s-daily-monitor'       // ArgoCD App 이름
}
```

### ArgoCD 설정

#### 1. Git Repository 등록

```bash
argocd repo add https://git.company.internal/devops/k8s_daily_monitor.git \
  --username <user> --password <pass>
```

#### 2. Application 생성

```bash
kubectl apply -f deploy/argocd/application.yaml
```

`deploy/argocd/application.yaml` 수정 필요 항목:

```yaml
spec:
  source:
    repoURL: https://git.company.internal/devops/k8s_daily_monitor.git  # Git 주소
    helm:
      parameters:
        - name: global.imageRegistry
          value: "registry.company.internal:5000"   # Registry 주소
  destination:
    server: https://kubernetes.default.svc  # 타겟 K8s API
    namespace: k8s-monitor
```

#### 3. 동기화 정책

`application.yaml`에 설정된 자동 동기화:

| 정책 | 설정 | 설명 |
|------|------|------|
| `automated.prune` | true | Git에서 삭제된 리소스 자동 삭제 |
| `automated.selfHeal` | true | K8s에서 수동 변경 시 자동 복원 |
| `retry.limit` | 3 | 실패 시 3회 재시도 |

#### 4. 확인

```bash
# ArgoCD 앱 상태
argocd app get k8s-daily-monitor

# Sync 히스토리
argocd app history k8s-daily-monitor

# 수동 Sync (필요 시)
argocd app sync k8s-daily-monitor
```

### Helm Chart 사용법

#### 환경별 values 파일

| 파일 | 용도 | 주요 차이 |
|------|------|-----------|
| `values.yaml` | 기본값 | 2 replicas, Ingress 활성화, HPA 활성화 |
| `values-dev.yaml` | 로컬 kind | 1 replica, NodePort, HPA 비활성화 |
| `values-airgap.yaml` | 폐쇄망 | Private Registry, 1 replica, NodePort |
| `values-prod.yaml` | 운영 | 2+ replicas, Ingress, HPA 활성화 |

#### Helm 앱 Secret

`values-prod.yaml`·`values-airgap.yaml` 은 `secrets.existingSecret: k8s-monitor-app-secret` 이라 차트가 Secret 을
만들지 않고, 설치 전에 만든 Secret 을 참조한다(값이 values 파일에 남지 않는다). `values.yaml`·`values-dev.yaml` 은
지금처럼 차트가 개발용 값으로 `k8s-monitor-secret` 을 만든다.

Secret 에 넣을 키 — 차트 `templates/secret.yaml` 이 만드는 키와 같다:

| 키 | 비고 |
|---|---|
| `DATABASE_USER` · `DATABASE_PASSWORD` | postgres StatefulSet 도 이 값으로 DB 를 초기화한다 |
| `SECRET_KEY` | 32자 이상, 기본값 금지 (`openssl rand -hex 32`) |
| `DATABASE_URL` | `postgresql://<user>:<password>@postgres:5432/k8s_monitor` |
| `REDIS_URL` · `CELERY_BROKER_URL` · `CELERY_RESULT_BACKEND` | `redis://redis:6379/0` |
| `SLACK_WEBHOOK_URL` · `SMTP_HOST` · `SMTP_PORT` · `SMTP_USER` · `SMTP_PASSWORD` · `SMTP_FROM` · `SMTP_USE_TLS` | 쓰지 않으면 빈 값 |
| `NODE_PARAM_INGEST_TOKEN` | 노드 에이전트를 쓸 때만 ([`NODE_AGENT_GUIDE.md`](NODE_AGENT_GUIDE.md)) |
| `LLM_API_KEY` | `llm.apiKey` 를 쓰던 경우만 |

```bash
kubectl create secret generic k8s-monitor-app-secret -n k8s-monitor --from-env-file=app-secret.env
```

- **기존 Helm 설치 이관**: 업그레이드하면 Helm 이 차트가 만들던 `k8s-monitor-secret` 을 지운다. 업그레이드 **전에**
  그 값을 복사해 `k8s-monitor-app-secret` 을 만든다(DB 비밀번호를 유지해야 기존 볼륨에 접속된다):
  `kubectl get secret k8s-monitor-secret -n k8s-monitor -o json | jq '.metadata={name:"k8s-monitor-app-secret"}' | kubectl apply -f -`
  — 단, SECRET_KEY 가 `CHANGE_ME_IN_PRODUCTION`·`airgap-secret-key-change-this` 이면 새 값으로 바꾼다(기동 가드).
- 다른 이름을 쓰려면 `--set secrets.existingSecret=<이름>`.

#### Helm 명령어

```bash
# 설치 (앱 Secret 을 먼저 만든다 — 위 §Helm 앱 Secret)
helm install k8s-monitor ./deploy/helm/k8s-daily-monitor \
  -f ./deploy/helm/k8s-daily-monitor/values-prod.yaml \
  -n k8s-monitor

# 업그레이드
helm upgrade k8s-monitor ./deploy/helm/k8s-daily-monitor \
  -f ./deploy/helm/k8s-daily-monitor/values-prod.yaml \
  -n k8s-monitor

# 롤백
helm rollback k8s-monitor 1 -n k8s-monitor

# 삭제
helm uninstall k8s-monitor -n k8s-monitor

# 템플릿 미리보기 (dry-run)
helm template k8s-monitor ./deploy/helm/k8s-daily-monitor \
  -f ./deploy/helm/k8s-daily-monitor/values-prod.yaml

# 검증
helm lint ./deploy/helm/k8s-daily-monitor \
  -f ./deploy/helm/k8s-daily-monitor/values-prod.yaml
```

---

## Gateway API(Cilium)로 노출

ingress-nginx 는 2026년 3월로 유지보수가 끝났다. Cilium 을 CNI 로 쓰는 클러스터라면 별도 컨트롤러 없이
Cilium 의 Gateway API 구현(Envoy)으로 PEP 를 노출할 수 있다. 저장소에는 두 경로가 준비돼 있다.

| 배포 방식 | 켜는 방법 | 파일 |
|---|---|---|
| Helm | `gateway.enabled=true` (+ 검증 후 `ingress.enabled=false`) | `deploy/helm/k8s-daily-monitor/templates/gateway.yaml` |
| Kustomize | overlay 에 `components: [../../components/gateway-api]` | `deploy/k8s/components/gateway-api/` |

### 라우팅 구조

```
Client ─▶ Cilium Gateway(:80/:443) ─▶ HTTPRoute "/" ─▶ frontend(nginx :80)
                                                         ├─ /api/*, WebSocket, SSE ─▶ backend:8000
                                                         └─ 그 외 ─▶ SPA 정적 파일
```

- HTTPRoute 는 **모든 경로를 frontend 로** 보낸다. `/api`·`/health`·WebSocket(`k8s_exec`·`k9s_ssh`·`node_ssh`)·SSE 는
  frontend nginx 가 backend 로 프록시하고, 거기에 이미 실행 한도(3600s) timeout 이 걸려 있다.
- 기존 Ingress 처럼 `/api` 를 Gateway 에서 backend 로 직접 나누지 않는다 — 그러면 timeout 을 맞출 곳이 하나 더 늘어난다.
- nginx 어노테이션 대응: timeout → HTTPRoute `timeouts.request: 3600s` + Cilium Envoy idle timeout,
  body-size → Envoy 는 스트리밍 요청에 기본 한도가 없어 불필요, CORS → 같은 호스트(same-origin)라 불필요.

### 사전 조건 (클러스터 1회)

```bash
# 1) Gateway API CRD (standard channel) — Cilium 버전이 지원하는 Gateway API 버전에 맞춘다
kubectl apply -f https://github.com/kubernetes-sigs/gateway-api/releases/download/<버전>/standard-install.yaml

# 2) Cilium Gateway API 활성화 + Envoy idle timeout 상향
helm upgrade cilium cilium/cilium -n kube-system --reuse-values \
  --set kubeProxyReplacement=true \
  --set gatewayAPI.enabled=true \
  --set envoy.streamIdleTimeoutDurationSeconds=3600
kubectl -n kube-system rollout restart deploy/cilium-operator ds/cilium
kubectl -n kube-system rollout restart ds/cilium-envoy   # 독립 Envoy DaemonSet 을 쓰는 경우

# 3) GatewayClass 확인 — ACCEPTED=True 여야 한다
kubectl get gatewayclass cilium
```

> **`envoy.streamIdleTimeoutDurationSeconds` 를 빼먹으면** Envoy 기본값 300초에 걸려 실시간 실행 로그(SSE)·
> 수 분 걸리는 동기 실행·SSH 터미널이 5분에 끊긴다. HTTPRoute `timeouts.request` 만으로는 막히지 않는다.

### Helm 으로 전환

```bash
# 1단계 — Ingress 와 병행 (다른 컨트롤러·다른 IP 라 충돌 없음)
helm upgrade k8s-monitor ./deploy/helm/k8s-daily-monitor \
  -f ./deploy/helm/k8s-daily-monitor/values-prod.yaml -n k8s-monitor \
  --set gateway.enabled=true \
  --set gateway.host=k8s-monitor.company.internal

# 2단계 — Gateway 주소로 검증한 뒤 DNS 를 Gateway IP 로 바꾸고 Ingress 를 끈다
helm upgrade k8s-monitor ./deploy/helm/k8s-daily-monitor \
  -f ./deploy/helm/k8s-daily-monitor/values-prod.yaml -n k8s-monitor \
  --set gateway.enabled=true --set gateway.host=k8s-monitor.company.internal \
  --set ingress.enabled=false
```

| values | 기본값 | 설명 |
|---|---|---|
| `gateway.enabled` | `false` | Gateway·HTTPRoute 생성 |
| `gateway.create` | `true` | `false` 면 Gateway 를 만들지 않고 `gateway.parentRefs` 의 공용 Gateway 에 HTTPRoute 만 붙인다 |
| `gateway.className` | `cilium` | GatewayClass 이름 |
| `gateway.host` | `""` | 비우면 `ingress.host` 를 쓴다 |
| `gateway.requestTimeout` | `3600s` | HTTPRoute 요청 timeout. 컨트롤러가 미지원이면 `""` 로 뺀다 |
| `gateway.tls.enabled` / `secretName` | `false` / `""` | HTTPS 리스너(Terminate). Secret 은 같은 네임스페이스의 `kubernetes.io/tls` |
| `gateway.tls.redirectHttp` | `true` | TLS 사용 시 80 → 443 301 리다이렉트 |
| `gateway.parentRefs` | `[]` | `create=false` 일 때 붙을 Gateway (`name`·`namespace`·`sectionName`) |

공용 Gateway 를 쓰는 경우, 그 Gateway 리스너의 `allowedRoutes.namespaces` 가 PEP 네임스페이스를 허용해야 한다.

### Kustomize 로 전환

overlay(예: `deploy/k8s/overlays/prod/kustomization.yaml`)에 component 를 추가하고 호스트를 patch 한다.
component 가 base Ingress 를 지우므로, overlay 의 기존 **Ingress host/TLS patch 는 함께 지운다**(대상이 없어 빌드가 실패한다).

```yaml
components:
  - ../../components/gateway-api
patches:
  - patch: |-
      - op: replace
        path: /spec/listeners/0/hostname
        value: k8s-monitor.example.com
    target: { kind: Gateway, name: k8s-monitor-gw }
  - patch: |-
      - op: replace
        path: /spec/hostnames/0
        value: k8s-monitor.example.com
    target: { kind: HTTPRoute, name: k8s-monitor }
```

TLS 가 필요하면 Gateway 에 HTTPS 리스너를 patch 로 추가한다(Helm 템플릿의 `gateway.tls` 렌더 결과를 참고).

### 점검

```bash
kubectl get gateway,httproute -n <ns>
# Gateway: PROGRAMMED=True, ADDRESS 에 IP — 비어 있으면 LB IPAM(CiliumLoadBalancerIPPool)·L2 announcement 확인
# HTTPRoute: status.parents[].conditions 의 Accepted / ResolvedRefs 가 True 인지
kubectl describe httproute k8s-monitor -n <ns>

GW_IP=$(kubectl get gateway k8s-monitor-gw -n <ns> -o jsonpath='{.status.addresses[0].value}')
curl -sI -H 'Host: k8s-monitor.company.internal' http://$GW_IP/            # 200 (SPA)
curl -s  -H 'Host: k8s-monitor.company.internal' http://$GW_IP/health      # {"status":"healthy"}
```

| 증상 | 원인 | 조치 |
|---|---|---|
| Gateway `ADDRESS` 비어 있음 | LoadBalancer IP 를 줄 수단이 없음 | `CiliumLoadBalancerIPPool` + L2/BGP announcement 설정 |
| HTTPRoute `Accepted=False` (`NotAllowedByListeners`) | 리스너 hostname 불일치 또는 공용 Gateway 가 네임스페이스를 허용 안 함 | `gateway.host` 와 리스너 hostname 일치, 공용 Gateway `allowedRoutes` 확인 |
| `ResolvedRefs=False` | frontend Service 이름·포트 불일치 | `kubectl get svc frontend -n <ns>` |
| 실행 로그·터미널이 정확히 5분에 끊김 | Envoy stream idle timeout 기본 300초 | Cilium `envoy.streamIdleTimeoutDurationSeconds=3600` |
| 503 `no healthy upstream` | frontend/backend 파드 미Ready (부팅 마이그레이션 중 등) | `kubectl get endpointslices -n <ns>`, backend startupProbe 진행 확인 |

---

## 컨테이너 보안 설정 (hardening 컴포넌트)

`deploy/k8s/components/hardening/` 은 권한 축소와 빠진 probe 를 채우는 opt-in 컴포넌트다. 지금은 **dev·kind overlay 만** 켠다 —
dev 에서 문제없으면 prod·airgap(`components:` 에 한 줄)과 Helm 으로 넓힌다. 앱 이미지는 바꾸지 않는다.

- 공통: 파드 `seccompProfile: RuntimeDefault`, 모든 컨테이너(init 포함) `allowPrivilegeEscalation: false` + `capabilities.drop: [ALL]`.
- init `wait-for-db`·`wait-for-redis` 는 65534 로 돈다.

| 컨테이너 | 실행 사용자 | 남긴 capability | 쓰기 경로 | probe 보강 |
|---|---|---|---|---|
| backend · celery-* · ollama | root (이미지) | 없음 | 이미지 안 root 소유 경로 | celery-worker·llm: 자기 노드만 ping(`-d celery@$HOSTNAME`) liveness + 같은 readiness |
| frontend (nginx) | root → nginx(101) | CHOWN · SETUID · SETGID · NET_BIND_SERVICE | `/var/cache/nginx` | — |
| postgres | root → postgres(70) | CHOWN · DAC_OVERRIDE · FOWNER · SETUID · SETGID | PVC | — |
| redis | 999 | 없음 | `/data`(fsGroup 999) | — |
| grafana | 472, 읽기 전용 루트 | 없음 | `/var/lib/grafana`(fsGroup 472) · `/tmp` | — |
| grafana-renderer | 472, 읽기 전용 루트 | 없음 | `/tmp` | liveness `/` |
| prometheus | 65534, 읽기 전용 루트 | 없음 | `/prometheus`(fsGroup 65534) | — |
| node-exporter | 65534, 읽기 전용 루트 | 없음 | 없음 | liveness·readiness `/` |
| blackbox-exporter | root (이미지), 읽기 전용 루트 | NET_RAW (ICMP probe) | 없음 | liveness·readiness `/-/healthy` |
| kube-state-metrics | 65534, 읽기 전용 루트 | 없음 | 없음 | — |
| kubewatch | 1001 | 없음 | 없음 | 없음 (HTTP 엔드포인트 없음) |

- celery-beat 는 확인할 엔드포인트가 없어 probe 를 두지 않는다. 예전 celery-worker liveness(`inspect ping`, `-d` 없음)는 다른 워커가 대신 답해 멈춘 워커도 통과했다.
- 파드가 `CreateContainerConfigError`(runAsNonRoot) 나 권한 오류로 뜨지 않으면 해당 컨테이너 행의 capability·사용자부터 확인한다. 이미지를 바꿔 실행 사용자가 달라졌으면 이 표와 `components/hardening/*.yaml` 을 같이 고친다.
- backend·celery 의 비루트 전환은 이미지 변경과 함께 후속으로 한다.

## 데이터 백업 / 복구

애플리케이션 데이터(클러스터·업무·점검 정의·지식 문서·설정 등)는 **Settings → 백업 / 복구** 탭에서
JSON 단일 파일로 내보내고 되돌릴 수 있다(테이블별 fault-tolerant, 민감 컬럼 기본 마스킹).
배포·업그레이드 전 백업 권장. 상세 절차·옵션·API 는 [BACKUP_RESTORE_GUIDE.md](BACKUP_RESTORE_GUIDE.md).

> 인프라 차원(PV 스냅샷, `pg_dump`)은 별도 병행을 권장한다.

---

## 트러블슈팅

### 공통

| 증상 | 원인 | 해결 |
|------|------|------|
| `ImagePullBackOff` | 레지스트리에서 이미지 못 가져옴 | `kubectl describe pod <pod>` → 이미지 경로/태그 확인 |
| `CrashLoopBackOff` (backend) | DB 연결 실패 | postgres Pod Ready 확인, Secret의 DATABASE_URL 확인 |
| `Init:0/1` (backend) | init container에서 postgres 대기 | postgres가 먼저 올라올 때까지 대기 (정상) |
| Frontend 빈 화면 | Backend API 연결 실패 | nginx-config ConfigMap의 proxy_pass 주소 확인 |
| Celery 작업 미실행 | Redis 연결 실패 | redis Pod 상태 확인, CELERY_BROKER_URL 확인 |

### Phase 1 (kind)

```bash
# kind 클러스터 상태 확인
kind get clusters
kubectl cluster-info --context kind-k8s-monitor-dev

# 이미지가 kind에 로드되었는지 확인
docker exec kind-k8s-monitor-dev-control-plane crictl images
```

### Phase 2 (폐쇄망)

```bash
# 레지스트리 접속 확인
curl -k https://registry.company.internal:5000/v2/_catalog

# insecure registry 설정 (podman)
# /etc/containers/registries.conf 에 추가:
# [[registry]]
# location = "registry.company.internal:5000"
# insecure = true
```

### Phase 3 (CI/CD)

```bash
# Jenkins 빌드 로그
# Jenkins UI → Job → Build → Console Output

# ArgoCD 동기화 상태
argocd app get k8s-daily-monitor
argocd app diff k8s-daily-monitor

# ArgoCD 로그
kubectl logs -l app.kubernetes.io/name=argocd-application-controller -n argocd
```

---

## 프로젝트 디렉토리 구조

```
k8s_daily_monitor/
├── backend/                        # FastAPI Backend
├── frontend/                       # React Frontend
│
├── deploy/k8s/                     # Kustomize 매니페스트 (Phase 1, 2)
│   ├── base/                       # 기본 리소스
│   └── overlays/
│       ├── dev/                    # 개발 환경
│       ├── prod/                   # 운영 환경
│       └── airgap/                 # 폐쇄망
│
├── deploy/helm/k8s-daily-monitor/         # Helm Chart (Phase 2, 3)
│   ├── Chart.yaml
│   ├── values.yaml                 # 기본값
│   ├── values-dev.yaml             # kind/개발
│   ├── values-airgap.yaml          # 폐쇄망
│   ├── values-prod.yaml            # 운영
│   └── templates/                  # K8s 템플릿
│
├── scripts/
│   ├── kind-setup.sh               # Phase 1: kind 로컬 개발
│   ├── deploy-airgap.sh            # Phase 2: 폐쇄망 배포
│   └── init-cluster.sh             # 클러스터 초기 등록
│
├── Jenkinsfile                     # Phase 3: CI 파이프라인
│
├── deploy/argocd/
│   ├── application.yaml            # Phase 3: ArgoCD Application
│   └── project.yaml                # Phase 3: ArgoCD Project
│
├── docker-compose.yml              # 로컬 Docker 개발
├── skaffold.yaml                   # Skaffold 개발
└── Makefile                        # 빌드 명령어
```
