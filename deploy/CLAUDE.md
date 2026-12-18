# deploy/CLAUDE.md — 배포 매니페스트 작업 시 로드

루트 `CLAUDE.md` 의 배포 세부. 디렉터리 지도는 `deploy/README.md`·`deploy/k8s/README.md`, 절차 원천은 `docs/DEPLOY_GUIDE.md`,
운영 점검은 `docs/K8S_OPS_CHECKLIST.md`, 백업·복구는 `docs/BACKUP_RESTORE_GUIDE.md`.

## 매니페스트 작업 규칙

- **환경 공통은 `deploy/k8s/base/`, 환경 차이는 `overlays/<env>/`(`dev`·`prod`·`airgap`·`kind`·`vagrant`)와 `components/` 로.**
  base 에 특정 환경 값을 넣지 않는다.
- **ConfigMap·Secret 값은 각 `kustomization.yaml` 의 `configMapGenerator`/`secretGenerator` 가 원천이다.**
  `base/configmap.yaml`·`base/secret.yaml` 은 미사용 레거시 참고본이라 고쳐도 반영되지 않는다.
- **새 비밀 값(비밀번호·키·토큰)을 overlay 에 평문으로 추가하지 않는다.** git 에는 키 이름만 두고 값은 설치 시 주입한다.
  기존 `airgap` 평문 값·`prod` 자리표시자(`CHANGE_ME_IN_PRODUCTION`)는 AUDIT-2026-12 F-7 에서 따로 정리한다.
- **변경 후 렌더로 먼저 확인한다** — 고친 overlay 마다 `kustomize build deploy/k8s/overlays/<env>`(또는 `kubectl kustomize`)가
  오류 없이 나오는지 보고, 클러스터가 있으면 `kubectl apply --dry-run=server -k ...` 로 검증한다. `cd.yml` 도 같은 `kustomize build` 로 배포한다.
- **같은 설정이 Helm 차트(`deploy/helm/k8s-daily-monitor/values*.yaml`)에도 있는지 확인한다** — Phase 3(프로덕션) 경로는 Helm 이다.
- `deploy/k8s/target-cluster/` 는 PEP 배포 overlay 가 아니라 **PEP 가 조회하는 대상 클러스터**에 적용하는 매니페스트다
  (`docs/K8S_APISERVER_PROTECTION.md`).
- ArgoCD `Application` 의 `spec.source.path` 를 바꾸면 이미 클러스터에 적용된 Application 도 다시 apply 해야 한다(`deploy/README.md`).

## 배포 경로

**전체 절차는 `docs/DEPLOY_GUIDE.md`.** 3단계 요약:

| Phase | 대상 | 진입 명령 | 설정 |
|---|---|---|---|
| 1 | 로컬 kind | `bash scripts/deploy/kind-setup.sh up｜reload｜destroy` | `deploy/k8s/overlays/kind/` |
| 2 | 폐쇄망(air-gap) | `bash scripts/deploy/deploy-airgap.sh all` (registry·CLI·인증정보 대화형 입력) | `values-airgap.yaml` · `deploy/k8s/overlays/airgap/` |
| 3 | 프로덕션 | `helm install k8s-monitor ./deploy/helm/k8s-daily-monitor -f .../values-prod.yaml -n k8s-monitor --create-namespace` | `values-prod.yaml` · Jenkins + ArgoCD |

네임스페이스: dev = `k8s-monitor-dev`, prod = `k8s-monitor-prod`.
Makefile 타깃(`make k8s-dev`, `make docker-rebuild` 등)은 `make help` 로 확인한다.

## CI/CD

워크플로 정의는 `.github/workflows/` 가 원천이다. 작업 시 알아야 할 것만:

- **CI (`ci.yml`, push/PR → `main`·`develop`)**: frontend lint → `tsc --noEmit` → 모달 어댑터 검사(`scripts/ui/check_dialogs.py`) → build,
  backend `pytest`(PostgreSQL·Redis 서비스 컨테이너 필요), 그리고 `docs-sync` job.
  머지 전 로컬 게이트는 루트 `CLAUDE.md` §Development & Tests 와 동일하다 — **CI 에서 처음 확인하지 말 것.**
- **A11y scan (`a11y.yml`, 수동 실행)**: Postgres·Redis·백엔드·vite 를 띄워 `scripts/a11y/axe_scan.py` 로 20 라우트 × 선택 테마를 axe(WCAG 2.1 A/AA) 검사하고 `--fail-on`(기본 serious) 이상이면 실패한다. 결과는 job summary + `a11y-report` 아티팩트. PR 게이트가 아니다.
- **이미지 빌드 = `release.yml` 한 곳**: 릴리스 태그가 push 되면 GHCR 에 `:X.Y.Z`·`:X.Y`·`:latest` 를 만든다
  (main push 마다 `:<sha>`/`:main` 을 만들던 빌드는 없앴다).
- **CD (`cd.yml`, 배포 전용)**: 이미지를 빌드하지 않는다. `release.yml` 이 dev 배포를 호출하고, prod 배포·롤백은
  Actions 에서 `cd.yml` 을 수동 실행(environment + version 입력)한다. `kustomize edit set image` 로 **숫자 버전
  태그(`1.86.0`)에만** 고정하고 apply → rollout status(backend·frontend·celery-worker·celery-beat).
  SHA·`main`·`latest` 로는 배포하지 않는다 — `validate-version` 잡이 `X.Y.Z` 형식이 아니면 실패시킨다.
- **AI 개발 리포트 (`ai-dev-report.yml`, 매월 1일 + 수동 실행)**: `scripts/report/` 로 git 이력을 다시 집계해
  `docs/reports/ai-dev-report.html` 갱신 PR 을 연다. PR 제목 `chore(report)` 는 `decide_bump.py` 가 릴리스에서
  제외한다. 문구·진척도·세대 구간 같은 판단 값은 `scripts/report/ai_dev_report_narrative.json` 을 직접 고친다.
- 필요한 GitHub secrets: `KUBECONFIG_DEV`, `KUBECONFIG_PROD`.
