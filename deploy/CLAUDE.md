# deploy/CLAUDE.md — 배포·K8S 작업 시 로드

루트 `CLAUDE.md` 의 배포·CI/CD 세부. 전체 절차는 `docs/DEPLOY_GUIDE.md`.

## Tech Stack (Infra)

- **Infra**: Docker Compose(로컬) · Kustomize base + overlays(dev/prod/airgap/kind) ·
  Helm(`deploy/helm/k8s-daily-monitor/`) · kind(`scripts/deploy/kind-setup.sh`) · Skaffold ·
  GitHub Actions(CI/CD) · ArgoCD · Jenkins(`Jenkinsfile`, phase 3).

## Deployment

**전체 절차는 `docs/DEPLOY_GUIDE.md`.** 3단계 요약:

| Phase | 대상 | 진입 명령 | 설정 |
|---|---|---|---|
| 1 | 로컬 kind | `bash scripts/deploy/kind-setup.sh up｜reload｜destroy` | `deploy/k8s/overlays/kind/` |
| 2 | 폐쇄망(air-gap) | `bash scripts/deploy/deploy-airgap.sh all` (registry·CLI·인증정보 대화형 입력, 앱 Secret 은 설치 시 생성·재사용 — 저장소에 값 없음) | `values-airgap.yaml` · `deploy/k8s/overlays/airgap/` |
| 3 | 프로덕션 | `helm install k8s-monitor ./deploy/helm/k8s-daily-monitor -f .../values-prod.yaml -n k8s-monitor` (앱 Secret `k8s-monitor-app-secret` 을 먼저 만든다 — `secrets.existingSecret`) | `values-prod.yaml` · Jenkins + ArgoCD |

네임스페이스: dev = `k8s-monitor-dev`, prod = `k8s-monitor-prod`.
Makefile 타깃(`make k8s-dev`, `make docker-rebuild` 등)은 `make help` 로 확인한다.

## CI/CD

워크플로 정의는 `.github/workflows/` 가 원천이다. 작업 시 알아야 할 것만:

- **CI (`ci.yml`, push/PR → `main`·`develop`)**: frontend lint → `tsc --noEmit` → 모달 어댑터 검사(`scripts/ui/check_dialogs.py`) → 시트 상수 검사(`scripts/ui/check_sheets.py`) → build,
  backend `pytest`(PostgreSQL·Redis 서비스 컨테이너 필요), 그리고 `docs-sync` job.
  머지 전 로컬 게이트는 루트 `CLAUDE.md` §Development & Tests 와 동일하다 — **CI 에서 처음 확인하지 말 것.**
- **Rust audit (`agent-audit.yml`, 매주·`agent-rs`·`build-reporter-rs` 의존성 PR)**: `cargo audit` 로 알려진 취약점을 검사한다. 새 권고가 무관한 PR·자동 릴리스를 막지 않게 `ci.yml` 과 나눴다.
- **A11y scan (`a11y.yml`, 수동 실행)**: Postgres·Redis·백엔드·vite 를 띄워 `scripts/a11y/axe_scan.py` 로 20 라우트 × 선택 테마를 axe(WCAG 2.1 A/AA) 검사하고 `--fail-on`(기본 serious) 이상이면 실패한다. 결과는 job summary + `a11y-report` 아티팩트. PR 게이트가 아니다.
- **Visual diff (`visual.yml`, `frontend/**` 를 바꾼 PR)**: 백엔드 하나에 base(`:5174`)·head(`:5173`) vite 를 붙여 `scripts/visual/screenshot_diff.py` 로
  13 라우트 × `manager`·`dark` 를 찍고 비교한다. 바뀐 화면은 job summary, 원본·diff 이미지는 `visual-diff` 아티팩트. **보고만 하고 막지 않는다**
  — 기준 이미지를 저장소에 두지 않으므로 갱신 절차도 없다. 대상 화면은 `scripts/visual/routes.json`.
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
- **앱 Secret 은 저장소에 값을 두지 않는다**: prod overlay 는 렌더링하지 않고(`cd.yml` 이 배포 전 `k8s-monitor-secret` 의 키·SECRET_KEY 강도 확인),
  Helm prod/airgap 은 `secrets.existingSecret` 으로 미리 만든 Secret 을 참조한다. 절차 `docs/DEPLOY_GUIDE.md` §운영 앱 Secret · §Helm 앱 Secret.
