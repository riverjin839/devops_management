# CLAUDE.md — DEVOPS MANAGEMENT

매 세션 자동으로 읽히는 문서다 — **전역 규칙과 작업별 진입점만** 둔다. 영역 세부는 디렉터리별 CLAUDE.md
(`backend/`·`frontend/`·`deploy/`, 그 디렉터리 파일을 다룰 때 자동 로드)와 아래 색인의 문서에 있다.

**결정(D-번호)은 `docs/DECISIONS.md` 가 원천이다** — 문서끼리 다르면 결정 대장의 「유효」 행을 따르고, 다른 문서에는 결정을 복사하지 말고 D-번호로 참조한다.

---
## riverjin839  custom 요청 
**"실행" 버튼에 실행 로그 화면(`RunLogPanel`·「로그 보기」 옵션)을 붙이지 않는다 (2026-12-14 변경, D-261).** 실행 결과만 화면에 보이고,
**오류는 toast(공용 `useToast` 오류 토스트 — 제목 + 구체적 사유 한 줄 + 요청 ID 복사)로만** 띄운다. 「실패했습니다」 같은 빈 사유 금지.
- 실행 결과 자체(콘솔 stdout/stderr `ExecOutputTabs`, 점검 결과 표 등)는 로그가 아니라 결과다 — 그대로 보인다.
- 기존 화면의 실행 로그 패널(`RunLogPanel`·「로그 보기」 토글·`ExecLogPanel`)은 전부 걷어냈다(2026-12-14). 실행 중 error/warn 줄은
  `useRunLog` 가 실행 끝에 토스트 한 번으로 모아 띄운다. 저장된 실행 이력 보기(점검 매트릭스 수행 로그·적용 이력)는 기록 화면이라 남긴다. 상세 `DESIGN_SYSTEM.md` §12.9.1.
- 노드·클러스터에 명령을 보내는 새 길목은 그대로 `services/command_trace.py` `record()` 로 기록한다(SSH·subprocess·파드 exec 은
  이미 기록됨) — 화면 로그가 없어도 추적·감사용 기록은 남긴다.

## Project Overview

**PEP (Platform Engineering Portal)** — K8s 클러스터 모니터링·운영(원조 기능)·인프라 관리(서버·네트워크·스토리지·GPU)·
팀 협업(업무·워크플로·멤버)·지식 공유(문서·AI 분석·온톨로지)를 다루는 플랫폼 엔지니어링 도구.
구 "K8s Daily Monitor"(DevOps Management)에서 2026-05 에 재정의됐다.

---

## 작업별 진입점

| 작업 | 먼저 읽을 것 |
|---|---|
| 화면(새 페이지·탭·목업·재구성·디자인 개선) | §UI Design System 진입 순서 → `frontend/CLAUDE.md` |
| 특정 화면 수정·요청사항 반영 | `docs/SCREENS.md` 해당 섹션 (아래 읽는 법) |
| 파일 찾기 · 추가 절차(Recipes) | `CODE_MAP.md` |
| 백엔드(라우터·모델·마이그레이션·Celery·백업·외부 연동) | `backend/CLAUDE.md`, 스킬 `backend-feature` |
| 점검(deep check) 항목 | 스킬 `add-deep-checker`, `docs/CHECK_MATRIX_GUIDE.md` |
| 배포 매니페스트 · CI/CD · 릴리스 이미지 | `deploy/CLAUDE.md`, `docs/DEPLOY_GUIDE.md` |
| 환경변수 | `docs/ENVIRONMENT.md` (코드 원천 `backend/app/config.py`) |
| 디자인 감사 · `DESIGN.md` 운영 | 스킬 `ux-ui-designer` |
| 에디터 · 문서 · 지식관리 | 스킬 `editor-docs`, 참고 프로젝트(아래) |
| 릴리스 · 문서 동기화 | 스킬 `release` · `docs-sync` |

**`docs/SCREENS.md` 읽는 법 — 통째로 Read 하지 말 것.** 수백 KB 라 컨텍스트가 한 번에 소모된다. 화면 섹션은
`### 제목 (`/route`)` 헤딩으로 나뉘고 각 20줄 내외다 — **`grep -n '/route' docs/SCREENS.md` 로 줄번호를 찾아
`offset`/`limit` 으로 해당 섹션만 읽는다.** 화면을 고치기 전에 해당 섹션으로 현재 구조(hook·컴포넌트·API)를 파악하고,
구조가 크게 바뀌면 섹션도 함께 갱신한다. 사용자는 화면별 요청을 이 문서에 적고 "SCREENS.md 의 `<화면명>` 요청 반영해줘"로 가리킨다.

**참고 프로젝트 (Reference Projects)** — 에디터·블록·협업/지식관리 기능의 벤치마킹 기준:
AppFlowy(`https://github.com/AppFlowy-IO/AppFlowy.git`, Flutter+Rust) · AFFiNE(`https://github.com/toeverything/AFFiNE.git`,
TS/React·BlockSuite·Yjs). 세션 스코프 밖이라 코드 분석이 필요하면 세션에 추가하거나 웹에서 가져온다.

**파일 개수(라우터/모델/페이지 N개)는 커밋마다 바뀌므로 CLAUDE.md 에 적지 않는다** — 필요하면 `ls ... | wc -l` 로 직접 센다.

---

## Tech Stack

**버전은 여기 적지 않는다** — `backend/requirements.txt` · `frontend/package.json` 이 원천이다.
아래는 "무엇을 쓰는가"보다 **"무엇을 쓰지 않는가 / 왜 이렇게 갈렸는가"** 만 남긴 것이다.

- **Backend**: FastAPI + Uvicorn · SQLAlchemy · PostgreSQL · Celery + Redis · httpx(async) ·
  pydantic-settings · Python 3.11.
  - **마이그레이션은 `main.py` 의 `_run_migrations()` 인라인 방식 — Alembic CLI 없음.**
  - K8s 점검은 `subprocess` 의 `kubectl` + `kubernetes` SDK 두 경로를 함께 쓴다.
  - Ollama(로컬 LLM)와 Ansible(`ansible-core` 의 `ansible-playbook` CLI) 은 **optional 의존** — 없어도 앱이 떠야 한다.
- **Node agent(Rust)**: `agents/pep-bpf-agent` — Cilium BPF 맵을 읽기 전용(`bpf(2)` 직접 호출, 쓰기 없음)으로 세어 보고하는 DaemonSet.
  **판정·알람·설정은 백엔드**(`services/cilium_datapath/`)에 두고 에이전트는 읽기·요약·전송만 한다(UI-First).
- **Frontend**: React + TypeScript · Vite · Tailwind + shadcn/ui(Base UI 기본, Radix 호환) ·
  axios · Recharts · React Router v6 · lucide-react.
  - **상태는 Zustand(client) / TanStack Query(server) 로 엄격히 분리** — `frontend/CLAUDE.md` §Frontend Architecture.
  - shadcn 컴포넌트는 shadcn MCP(`frontend/.mcp.json`)로 추가한다 (props 를 추측하지 말 것).
- **Infra**: Docker Compose(로컬) · Kustomize base + overlays(dev/prod/airgap/kind) ·
  Helm(`deploy/helm/k8s-daily-monitor/`) · kind(`scripts/deploy/kind-setup.sh`) · Skaffold ·
  GitHub Actions(CI/CD) · ArgoCD · Jenkins(`Jenkinsfile`, phase 3).

---

## Development & Tests

| 목적 | 명령 | 접속 |
|---|---|---|
| **전체 스택 (권장)** | `docker-compose up -d` / `down` | FE `:5173` · API `:8000/docs` |
| 네이티브 | `make install` → `make dev` | 동일 |
| 백엔드만 | `cd backend && uvicorn app.main:app --reload --port 8000` | |
| 프론트만 | `cd frontend && npm run dev` | |
| kind 로컬 K8s | `bash scripts/deploy/kind-setup.sh up｜reload｜destroy` | FE `:30080` · API `:30800/docs` |
| K8s 핫리로드 | `make skaffold-dev` | |

그 외 타깃은 `make help`. Compose 는 postgres+redis+backend+frontend+celery(worker/worker-llm/beat)
+kubewatch+grafana-renderer 를 띄운다.

**머지 전 게이트 (CI 와 동일 — 전부 통과해야 함):**

```bash
cd frontend && npm run lint && npx tsc --noEmit && npm run build   # lint 는 --max-warnings 0
cd backend  && pytest -v                                           # 실행 중인 PostgreSQL 필요
python3 scripts/docs/check_docs_sync.py                            # 문서 동기화 검사
python3 scripts/ui/check_dialogs.py                                # 모달 어댑터 검사(R-2)
```

- 로컬 DB 를 따로 쓰려면 `DATABASE_URL=postgresql://postgres:postgres@localhost:5432/k8s_monitor_test pytest -v`.
- 프론트엔드 단위 테스트(Jest/Vitest)는 없다 — CI 는 lint + type-check + build 로만 검증한다.

---

## 코드 작성 후 슬롭(slop) 정리 (필수 — 커밋·PR 전)

**기능이 동작하는 것과 코드가 끝난 것은 다르다.** 기능 구현을 마치면 커밋·PR 전에 반드시 이번 변경분(`git diff`)을
다시 읽고 AI 가 남기기 쉬운 군더더기를 걷어낸다. 순서는 **구현 → 슬롭 정리 → 머지 전 게이트(§Development & Tests)
→ 커밋/PR** 이다. 정리 후에는 게이트를 다시 돌린다 — 정리가 동작을 바꾸면 안 된다.

점검 항목 (변경분 기준 — 손대지 않은 기존 코드까지 넓히지 않는다):

- [ ] **쓰이지 않는 것 제거** — 미사용 import·변수·함수·props·타입·CSS 클래스, 시도하다 버린 코드, 주석 처리된 코드 덩어리.
- [ ] **불필요한 주석 제거** — 코드를 그대로 읊는 주석(`# 사용자 조회`), 작업 과정 메모(`# 수정됨`, `# 새로 추가`), TODO 남발.
  남길 주석은 "왜"(비직관적 제약·이력·함정)뿐이다.
- [ ] **중복 제거** — 같은 로직을 새로 만들지 않았는지 기존 helper·hook·공용 컴포넌트(`common/`·`ui/`)·서비스를 먼저 찾아 재사용.
  복붙한 블록은 하나로 합친다.
- [ ] **과한 방어 코드 제거** — 일어날 수 없는 경우의 None 체크·try/except·`?.` 남발, 같은 검증의 이중 수행.
  단 외부 연동 fail-safe(§Fail-Safe External Services)와 백업 per-table 격리는 **필수 패턴이므로 남긴다**.
- [ ] **장황한 추상화 걷어내기** — 한 번만 쓰는 wrapper·factory·설정 객체, 의미 없는 중간 변수·래퍼 함수, 미래를 위한 파라미터.
  지금 필요한 만큼만 둔다.
- [ ] **범위 밖 변경 되돌리기** — 요청과 무관한 리포맷·이름 변경·리팩터링이 diff 에 섞였으면 뺀다(필요하면 별도 PR).
- [ ] **디버그 잔재 제거** — `console.log`·`print`·임시 하드코딩 값·테스트용 분기.
- [ ] **화면 슬롭 제거** — `frontend/CLAUDE.md` §UI Design System 조합 규칙(설명 문장은 hover, KPI 타일·카드 그리드·이모지 금지 등) 위반이 없는지
  다시 본다. 일부는 ESLint `SLOP_RE` 가 잡지만 문구·구조는 사람이 봐야 한다.
- [ ] **이름·문구 다듬기** — 모호한 이름(`data2`·`handleStuff`·`temp`), 같은 뜻 중복 라벨, 「실패했습니다」 같은 빈 오류 사유.

- 도구: `/simplify` 스킬(재사용·단순화·효율 정리)을 변경분에 돌리고, 결과는 그대로 받지 말고 위 항목에 비춰 취사선택한다.
  버그 검토는 별개로 `/code-review`.
- 정리 결과 diff 가 줄어드는 것이 정상이다. PR 본문 Test plan 에 "슬롭 정리 후 게이트 재통과"를 적는다.

---

## UI Design System

**화면 작업 진입 순서: 스킬 `pep-ui-design` → `DESIGN_SYSTEM.md` §12 → 해당 화면의 `docs/SCREENS.md` 섹션.**

- 위반 시 리뷰 반려되는 불변 규칙(토큰·MacCard·모서리·ClusterSidebar·콘솔 패턴·실행→결과·조합 규칙·시트 우선)은
  **`frontend/CLAUDE.md` §UI Design System** — `frontend/` 파일을 다룰 때 자동 로드된다. 목업·문서처럼 `frontend/` 밖에서
  화면을 다룰 때도 먼저 읽는다.
- 원천: 규격·구현 표준 `DESIGN_SYSTEM.md` §12 · 토큰 실측값 `frontend/src/index.css` · 감사·백로그 `DESIGN.md`.

---

## Key Conventions

### UI-First 원칙 — 환경 차이는 코드가 아니라 UI 설정으로 (필수)

**PEP 는 운영자가 파이썬 파일을 고치지 않고 화면 안에서 확인·수정할 수 있어야 한다.**
현장 환경은 설치마다 다르다(etcd 가 파드냐 systemd 데몬이냐, env 파일 경로, 네임스페이스,
라벨 셀렉터, 엔드포인트 주소…). 이 차이를 체커/서비스 코드에 하드코딩하면 운영자가 손댈 수
없고, 반영하려면 매번 코드 수정·재배포가 필요해진다.

규칙:

1. **환경에 따라 달라지는 값은 전부 `params`/`thresholds`(또는 `Addon.config`)로 뺀다.**
   체커 코드에 리터럴로 박지 않는다. 예: `namespace`, `label_selector`, `env_file`,
   endpoint 목록, 타임아웃, 실행 경로(`source`) 등.
   - deep checker 는 `DeepCheckTypeSpec.param_fields` / `threshold_fields` 에 선언해야
     UI 가 폼을 그린다(선언하지 않은 값은 화면에서 편집 불가 = 규칙 위반).
   - 필드마다 `label` 과 `help` 를 채운다 — 운영자가 무슨 값인지 화면에서 알아야 한다.
2. **동작 방식이 갈리는 경우 분기도 파라미터로 노출한다.** 코드에 `if` 를 박아 한쪽만
   지원하지 말고 `source: auto|pod|snapshot` 처럼 선택 가능하게 하고, `auto` 로 폴백을 준다.
3. **자격증명은 params 에 저장하지 않는다.** params 는 JSONB 이고 런북·실행 로그에 노출된다.
   SSH 등 인증이 필요한 수집은 기존 UI 흐름(요청 시에만 자격증명 사용, 미저장)으로
   스냅샷을 남기고, 체커는 그 스냅샷을 읽는다 (예: `etcd_defrag` 의 snapshot 경로가
   점검 런북 패널·서비스 구성의 SSH 수집 모달이 남긴 `etcdctl_config:{host}` 를 읽는 구조).
4. **가시화가 편집보다 먼저다.** 무슨 명령이 나가는지 화면에서 볼 수 없으면 편집은 무의미하다
   — 새 체커/실행 경로를 추가하면 `services/check_matrix_runbook.py` 의 명령 목록도 같은
   커밋에서 갱신한다(테스트가 전 타입 커버리지를 검사한다).
5. **편집 지점**: 점검 매트릭스 셀 → **실행 방식** 탭 → **설정 편집**, 또는 운영 점검
   (Ops Checks) 화면의 정의 편집. 둘 다 같은 `DeepCheckDefinition` 을 고친다.

> 새 기능을 넣을 때 "이건 나중에 코드에서 바꾸면 되지"라고 판단했다면 그건 규칙 위반이다.
> 운영자 화면에 노출할 방법을 먼저 찾는다. 상세는 `docs/CHECK_MATRIX_GUIDE.md` §환경 차이 대응.

### Fail-Safe External Services (필수 패턴)

외부 의존(Ollama·Prometheus·Alertmanager 등)을 호출하는 서비스는 **모든 예외를 잡아 구조화된
offline/error dict 를 반환**하고 HTTP 500 을 올리지 않는다 (`agent_service.py`,
`prometheus_service.py` 가 레퍼런스). 외부 서비스가 죽어도 대시보드는 계속 떠야 하고, 카드가
"offline" 로 표시되는 것이 정상 동작이다. 새 외부 연동도 같은 패턴을 따른다.

### Git / PR

브랜치·커밋·PR 규칙의 원천은 **`CONTRIBUTING.md`** (+ 상세 전략 `docs/branch-tag-strategy.md`).
요약: `main` 은 직접 push 금지(PR 로만 병합), 작업 브랜치는 `feat/` `fix/` `docs/` `refactor/`
`chore/` `hotfix/`, 커밋은 Conventional Commits — 이 prefix 가 SemVer·CHANGELOG 의 근거다.

PR 본문은 `.github/PULL_REQUEST_TEMPLATE.md` 의 **Summary / Changes / Test plan** 을 반드시
채운다(빈 본문 금지). 사용자가 PR 을 명시적으로 요청하지 않았으면 만들지 않는다.

### 자주 하는 작업 (Recipes)

새 엔드포인트/페이지/컬럼/체커 추가 절차는 **`CODE_MAP.md` §Recipes** 가 원천이고, 더 긴
플레이북은 `.claude/skills/` 에 있다(`backend-feature`, `frontend-page`, `add-deep-checker`,
`editor-docs`, `release`, `docs-sync`). 여기서 절차를 재서술하지 않는다.

---

## 버전 관리 / CHANGELOG (필수 — 기능·패치 추가 시마다)

**`feat:`/`fix:` PR 은 `CHANGELOG.md` `## [Unreleased]` 에 항목을 추가한다.** 이미 릴리스된 `## [X.Y.Z]` 섹션은
고치지 않는다(CI 가 막는다). 버전 자동화·릴리스 노트 패널·실패한 `chore(release)` PR 처리 등 세부는 `release` 스킬.

---

## 문서 동기화 규칙 (필수 — 모든 기능 변경 시)

**코드가 바뀌면 문서도 같은 PR 에서 바뀐다.** CI 의 `docs-sync` job 이
`scripts/docs/check_docs_sync.py` 로 기계 검사를 하며, 어긋나면 PR 이 실패한다.
절차 상세와 "변경 유형 → 갱신 문서" 매핑표는 **`.claude/skills/docs-sync/SKILL.md`** 참고.

핵심 매핑 (요약):

| 코드 변경 | 갱신할 문서 |
|---|---|
| 새 페이지 / App.tsx 라우트 | `docs/SCREENS.md` (헤딩에 `` `/route` `` 포함), `CODE_MAP.md` |
| 새 라우터 / 모델 | `CODE_MAP.md` (+ 주요 그룹이면 `backend/CLAUDE.md` API/DB 인덱스) |
| `config.py` 환경변수 | `docs/ENVIRONMENT.md`, `.env.example` |
| Celery Beat 스케줄 | `backend/CLAUDE.md` §Celery Tasks 표 (전수 기재 — CI 가 엔트리 이름 대조) |
| UI 구현 표준(컴포넌트·레이아웃) | `DESIGN_SYSTEM.md` §12 (`frontend/CLAUDE.md` 는 불변 규칙 요약만) |
| `feat:` / `fix:` | `CHANGELOG.md` `[Unreleased]` (+ 사용자 노출 기능이면 README 핵심 기능표) |
| `docs/` 새 문서 | `docs/README.md` 인덱스 |
| 새 스킬 | `.claude/skills/README.md` |
| 배포 매니페스트·CI 워크플로 규칙 | `deploy/CLAUDE.md` |

- 로컬 선검사: `python3 scripts/docs/check_docs_sync.py`
- 의도된 예외(redirect alias 등)는 검사 스크립트의 `EXEMPT_*` 목록에 **사유 주석과 함께** 등록.
- feat/fix PR 이 앱 코드를 바꾸면서 CHANGELOG/문서를 하나도 안 건드리면 CI 가 실패한다
  (예외는 PR 제목에 `[skip-docs]`).
