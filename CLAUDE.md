# CLAUDE.md — DEVOPS MANAGEMENT

This file provides essential context for AI assistants (Claude and others) working on this codebase.

**결정(D-번호)은 `docs/DECISIONS.md` 가 원천이다** — 문서끼리 다르면 결정 대장의 「유효」 행을 따르고, 다른 문서에는 결정을 복사하지 말고 D-번호로 참조한다.

---
## riverjin839  custom 요청 
**실행 로그는 옵션이다 (2026-12-30 변경, D-375).** 사용자가 켜면 상세 로그를 볼 수 있게 할 수 있고(기본 꺼짐, K8S 인스펙터 실행 탭만 기본 켜짐 D-384), 켜도 **실행하는 메인 화면 내용은 최대한 가리지 않는다.** 기본 화면에는 실행 결과만 보이고,
**오류는 toast(공용 `useToast` 오류 토스트 — 제목 + 구체적 사유 한 줄 + 요청 ID 복사)로만** 띄운다. 「실패했습니다」 같은 빈 사유 금지.
- 적용된 곳: K8S 인스펙터 실행 탭의 「로그」(실행 조건과 결과 사이의 단계별 로그, D-384). 다른 화면은 요청이 있을 때 같은 방식으로 붙인다.
- 실행 결과 자체(콘솔 stdout/stderr `ExecOutputTabs`, 점검 결과 표 등)는 로그가 아니라 결과다 — 그대로 보인다.
- 화면을 차지하던 옛 로그 패널(`RunLogPanel`·`ExecLogPanel`)은 걷어낸 그대로다(2026-12-14). 실행 중 error/warn 줄은
  `useRunLog` 가 실행 끝에 토스트 한 번으로 모아 띄운다. 저장된 실행 이력 보기(인스펙터 실행 이력·적용 이력)는 기록 화면이라 남긴다. 상세 `DESIGN_SYSTEM.md` §12.9.1.
- 노드·클러스터에 명령을 보내는 새 길목은 그대로 `services/command_trace.py` `record()` 로 기록한다(SSH·subprocess·파드 exec·K8S API 쓰기는
  이미 기록됨) — 화면 로그가 없어도 추적·감사용 기록은 남긴다.

## Project Overview

**PEP (Platform Engineering Portal)** is a platform engineering tool covering:
- K8s cluster monitoring and operations (original core)
- Infrastructure management (servers, network, storage, GPU roadmap)
- Team collaboration (work items, workflows, members)
- Knowledge sharing (documentation, AI analysis, LLM wiki)

Originally "K8s Daily Monitor" (DevOps Management), redefined as Platform Engineering Portal in May 2026.

## 화면 단위 명세서 (Screens Reference)

프론트엔드의 모든 화면(라우트)을 UX/UI/Frontend/Backend/핵심 기능으로 정리한 명세가 **화면 1개 = 파일 1개**로
**`docs/screens/<slug>.md`** 에 있고, **`docs/SCREENS.md`** 는 그 색인(화면명·라우트·파일)이다. 사용자가 화면 파일 맨 아래
「요청사항」에 개선 요청을 적어두고 "SCREENS.md 의 `<화면명>` 요청사항 반영해줘" 처럼 가리켜 작업을 요청한다.
특정 화면을 수정하기 전에 그 화면 파일을 읽어 현재 구조(사용 hook/컴포넌트/API 엔드포인트)를 파악하고 시작할 것.
화면 구조가 크게 바뀌면 그 파일도 함께 갱신한다.

**찾는 법**: 색인 표에서 화면명을 보거나 `grep -rln '/route' docs/screens/` — 화면 파일은 수 KB 라 통째로 읽어도 된다.
전 화면 공통의 앱 셸(레일·상단바·flyout) 설명은 `docs/screens/shell.md`.

화면 파일(`frontend/src/pages|components/**/*.tsx`)을 처음 고칠 때 프로젝트 훅(`.claude/settings.json` →
`.claude/hooks/design-docs-reminder.py`)이 세션당 한 번 `DESIGN_SYSTEM.md` §12 · `DESIGN.md` 열린 백로그 ·
해당 화면 파일 · `pep-ui-design` 스킬 확인을 컨텍스트에 붙인다(막지는 않는다).

**화면 작업 진입 순서: 스킬 `pep-ui-design` → `DESIGN_SYSTEM.md` §12 → 해당 화면의 `docs/screens/<slug>.md`.** UI 불변 규칙은 `frontend/CLAUDE.md` §UI Design System.

## Tech Stack

**버전은 여기 적지 않는다** — `backend/requirements.txt` · `frontend/package.json` 이 원천이다.
아래는 "무엇을 쓰는가"보다 **"무엇을 쓰지 않는가 / 왜 이렇게 갈렸는가"** 만 남긴 것이다.

- **Backend**: FastAPI + Uvicorn · SQLAlchemy · PostgreSQL · Celery + Redis · httpx(async) ·
  pydantic-settings · Python 3.11.
- **Frontend**: React + TypeScript · Vite · Tailwind + shadcn/ui(Base UI 기본, Radix 호환) ·
  axios · Recharts · React Router v6 · lucide-react.

## Repository Layout

**기능 → 파일 매핑은 `CODE_MAP.md` 가 원천이다** (라우터·페이지 전수 나열 + 자주 하는 작업
Recipes). 디렉터리 골격은 `ls` 로 보고, 파일을 찾는 중이라면 `CODE_MAP.md` 를 본다.

> 파일 개수(라우터/모델/페이지 N개)는 커밋마다 바뀌므로 이 문서에 적지 않는다. 필요하면
> `ls backend/app/routers/*.py | wc -l` 처럼 직접 센다.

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
+grafana-renderer 를 띄운다.

**머지 전 게이트 (CI 와 동일 — 전부 통과해야 함):**

```bash
cd frontend && npm run lint && npx tsc --noEmit && npm run build   # lint 는 --max-warnings 0
cd backend  && pytest -v                                           # 실행 중인 PostgreSQL 필요
python3 scripts/docs/check_docs_sync.py                            # 문서 동기화 검사
python3 scripts/ui/check_dialogs.py                                # 모달 어댑터 검사(R-2)
python3 scripts/ui/check_sheets.py                                 # 표 공용 시트 상수 검사(D-267)
python3 scripts/ui/check_page_pattern.py                           # 기본 화면 패턴 검사(D-311)
```

- 브랜치에 변경이 있으면 Claude 가 작업을 끝낼 때 프로젝트 훅(`.claude/hooks/stop-gates.py`)이 빠른 정적 검사(문서·모달·표·화면 패턴·버전·CHANGELOG)를
  돌리고, 실패하면 한 번 되돌린다. lint·tsc·build·pytest 는 직접 돌린다.
- 작업 브랜치에 최신 `main` 을 병합할 때는 `sync-main` 스킬을 따른다.
- 로컬 DB 를 따로 쓰려면 `DATABASE_URL=postgresql://postgres:postgres@localhost:5432/k8s_monitor_test pytest -v`.
- 프론트엔드 단위 테스트(Jest/Vitest)는 없다 — CI 는 lint + type-check + build 로만 검증한다.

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
  단 외부 연동 fail-safe(`backend/CLAUDE.md` §Fail-Safe External Services)와 백업 per-table 격리는 **필수 패턴이므로 남긴다**.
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

## 버전 관리 / CHANGELOG (필수 — 기능·패치 추가 시마다)

**`feat:`/`fix:` PR 은 `CHANGELOG.md` `## [Unreleased]` 에 항목을 추가한다.** 이미 릴리스된 `## [X.Y.Z]` 섹션은
고치지 않는다(CI 가 막는다). 버전 자동화·릴리스 노트 패널·실패한 `chore(release)` PR 처리 등 세부는 `release` 스킬.

## 문서 동기화 규칙 (필수 — 모든 기능 변경 시)

**코드가 바뀌면 문서도 같은 PR 에서 바뀐다.** CI 의 `docs-sync` job 이
`scripts/docs/check_docs_sync.py` 로 기계 검사를 하며, 어긋나면 PR 이 실패한다.
절차 상세와 "변경 유형 → 갱신 문서" 매핑표는 **`.claude/skills/docs-sync/SKILL.md`** 참고.

- 로컬 선검사: `python3 scripts/docs/check_docs_sync.py`
- 의도된 예외(redirect alias 등)는 검사 스크립트의 `EXEMPT_*` 목록에 **사유 주석과 함께** 등록.
- feat/fix PR 이 앱 코드를 바꾸면서 CHANGELOG/문서를 하나도 안 건드리면 CI 가 실패한다
  (예외는 PR 제목에 `[skip-docs]`).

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
   - 내장 점검(`registered_checks`)은 `DeepCheckTypeSpec.param_fields` / `threshold_fields` 에 선언해야
     UI 가 폼을 그린다(선언하지 않은 값은 화면에서 편집 불가 = 규칙 위반).
   - 필드마다 `label` 과 `help` 를 채운다 — 운영자가 무슨 값인지 화면에서 알아야 한다.
2. **동작 방식이 갈리는 경우 분기도 파라미터로 노출한다.** 코드에 `if` 를 박아 한쪽만
   지원하지 말고 `source: auto|pod|snapshot` 처럼 선택 가능하게 하고, `auto` 로 폴백을 준다.
3. **자격증명은 params 에 저장하지 않는다.** params 는 JSONB 이고 런북·실행 로그에 노출된다.
   SSH 등 인증이 필요한 수집은 기존 UI 흐름(요청 시에만 자격증명 사용, 미저장)으로
   스냅샷을 남기고, 체커는 그 스냅샷을 읽는다 (예: `etcd_defrag` 의 snapshot 경로가
   점검 런북 패널·서비스 구성의 SSH 수집 모달이 남긴 `etcdctl_config:{host}` 를 읽는 구조).
   로그인 세션 동안의 SSH 계정 자동 입력은 예외다(D-304, `services/ssh_session.py`).
4. **가시화가 편집보다 먼저다.** 무슨 명령이 나가는지 화면에서 볼 수 없으면 편집은 무의미하다
   — 실행 명령은 인스펙터 항목 상세와 실행 결과의 「명령」에 그대로 보인다. 새 실행 경로는 `command_trace.record()` 로 남긴다.
5. **편집 지점**: K8S 인스펙터(`/inspect`) **그룹** 탭 → 항목 상세 → **수정**. 클러스터마다 다른 기준은 같은 창의
   클러스터별 값(`spec.cluster_params`)에, 주기는 **정기 실행** 탭에서 고친다.

> 새 기능을 넣을 때 "이건 나중에 코드에서 바꾸면 되지"라고 판단했다면 그건 규칙 위반이다.
> 운영자 화면에 노출할 방법을 먼저 찾는다. 상세는 `docs/DEEP_CHECKER_GUIDE.md`.

### Git / PR

브랜치·커밋·PR 규칙의 원천은 **`CONTRIBUTING.md`** (+ 상세 전략 `docs/branch-tag-strategy.md`).
요약: `main` 은 직접 push 금지(PR 로만 병합), 작업 브랜치는 `feat/` `fix/` `docs/` `refactor/`
`chore/` `hotfix/`, 커밋은 Conventional Commits — 이 prefix 가 SemVer·CHANGELOG 의 근거다.

PR 본문은 `.github/PULL_REQUEST_TEMPLATE.md` 의 **Summary / Changes / Test plan** 을 반드시
채운다(빈 본문 금지). 사용자가 PR 을 명시적으로 요청하지 않았으면 만들지 않는다.

### 자주 하는 작업 (Recipes)

새 엔드포인트/페이지/컬럼/체커 추가 절차는 **`CODE_MAP.md` §Recipes** 가 원천이고, 더 긴
플레이북은 `.claude/skills/` 에 있다(`backend-feature`, `frontend-page`, `add-deep-checker`,
`editor-docs`, `release`, `docs-sync`). 큰 기능은 설계 전에 `capture-intent` 로 intent 를 먼저 남긴다. 여기서 절차를 재서술하지 않는다.

## 상세 문서 색인 (루트에서 옮긴 내용)

작업 영역의 하위 `CLAUDE.md` 는 그 디렉터리 파일을 읽을 때 자동 로드된다. 아래는 루트에서 옮긴 섹션의 위치다.

- Tech Stack 백엔드 세부(Alembic 없음·kubectl/SDK·optional 의존) · Node agent(Rust) → `backend/CLAUDE.md` §Tech Stack
- Tech Stack 프론트 세부(Zustand/TanStack Query 분리·shadcn MCP) → `frontend/CLAUDE.md` §Tech Stack
- Tech Stack Infra → `deploy/CLAUDE.md` §Tech Stack
- Environment Variables → `backend/CLAUDE.md` §Environment Variables
- Database / Migrations(`_safe_*` 헬퍼) → `backend/CLAUDE.md` §Database / Migrations
- Fail-Safe External Services(필수 패턴) → `backend/CLAUDE.md` §Fail-Safe External Services
- AI Agent (Ollama) → `backend/CLAUDE.md` §AI Agent (Ollama)
- API Reference(비인증 마운트 예외) → `backend/CLAUDE.md` §API Reference
- Database Schema → `backend/CLAUDE.md` §Database Schema
- Python 컨벤션 → `backend/CLAUDE.md` §Python
- UI Design System(불변 규칙) → `frontend/CLAUDE.md` §UI Design System
- Frontend Architecture Details → `frontend/CLAUDE.md` §Frontend Architecture Details
- TypeScript / React 컨벤션 → `frontend/CLAUDE.md` §TypeScript / React
- Deployment → `deploy/CLAUDE.md` §Deployment
- CI/CD → `deploy/CLAUDE.md` §CI/CD
- Celery Tasks(beat 표 — CI 검사 대상) → `docs/BACKEND_REFERENCE.md` §Celery Tasks
- Health Check Logic → `docs/BACKEND_REFERENCE.md` §Health Check Logic
- PromQL Metric Cards · 카테고리 추가 → `docs/BACKEND_REFERENCE.md`
- 도메인별 모델 지도(Additional Model Families) → `docs/BACKEND_REFERENCE.md` §Model Families
- Troubleshooting → `docs/TROUBLESHOOTING.md`
- 참고 프로젝트(AppFlowy·AFFiNE) → `docs/REFERENCE_PROJECTS.md`
