# CLAUDE.md — DEVOPS MANAGEMENT

This file provides essential context for AI assistants (Claude and others) working on this codebase.

---
## riverjin839  custom 요청 
**"실행" 버튼에 실행 로그 화면(`RunLogPanel`·「로그 보기」 옵션)을 붙이지 않는다 (2026-12-14 변경).** 실행 결과만 화면에 보이고,
**오류는 toast(공용 `useToast` 오류 토스트 — 제목 + 구체적 사유 한 줄 + 요청 ID 복사)로만** 띄운다. 「실패했습니다」 같은 빈 사유 금지.
- 실행 결과 자체(콘솔 stdout/stderr `ExecOutputTabs`, 점검 결과 표 등)는 로그가 아니라 결과다 — 그대로 보인다.
- 기존 화면의 실행 로그 패널(`RunLogPanel`·「로그 보기」 토글·`ExecLogPanel`)은 전부 걷어냈다(2026-12-14). 실행 중 error/warn 줄은
  `useRunLog` 가 실행 끝에 토스트 한 번으로 모아 띄운다. 저장된 실행 이력 보기(점검 매트릭스 수행 로그·적용 이력)는 기록 화면이라 남긴다. 상세 `DESIGN_SYSTEM.md` §12.9.1.
- 노드·클러스터에 명령을 보내는 새 길목은 그대로 `services/command_trace.py` `record()` 로 기록한다(SSH·subprocess·파드 exec 은
  이미 기록됨) — 화면 로그가 없어도 추적·감사용 기록은 남긴다.


## Project Overview

**PEP (Platform Engineering Portal)** is a platform engineering tool covering:
- K8s cluster monitoring and operations (original core)
- Infrastructure management (servers, network, storage, GPU roadmap)
- Team collaboration (work items, workflows, members)
- Knowledge sharing (documentation, AI analysis, ontology)

Originally "K8s Daily Monitor" (DevOps Management), redefined as Platform Engineering Portal in May 2026.

---

## 화면 단위 명세서 (Screens Reference)

프론트엔드의 모든 화면(라우트)을 화면 단위로 UX/UI/Frontend/Backend/핵심 기능으로 정리한 문서가
**`docs/SCREENS.md`** 에 있다. 사용자가 화면별 개선 요청을 그 문서에 직접 적어두고, 이후 세션에서
"docs/SCREENS.md 의 `<화면명>` 요청사항 반영해줘" 처럼 가리켜 작업을 요청하는 용도로 관리된다.
특정 화면을 수정하기 전에 먼저 해당 화면 섹션을 확인해 현재 구조(사용 hook/컴포넌트/API
엔드포인트)를 파악하고 시작할 것. 화면 구조가 크게 바뀌면 해당 섹션도 함께 갱신해준다.

**⚠️ 읽는 방법 — 통째로 Read 하지 말 것.** 이 문서는 수백 KB 라 전체를 읽으면 컨텍스트가
한 번에 소모된다. 화면 섹션은 라우트가 백틱으로 박힌 `### 제목 (`/route`)` 헤딩으로
구분돼 있고 각 20줄 내외이므로, **`grep -n '/route' docs/SCREENS.md` 로 줄번호를 찾아
`offset`/`limit` 으로 해당 섹션만 읽는다.**

---

## 참고 프로젝트 (Reference Projects)

PEP 의 문서·에디터·블록·협업/지식관리 기능을 발전시킬 때 **벤치마킹/응용 기준**으로 삼는 오픈소스 Notion 계열 프로젝트. 관련 요청(에디터 아키텍처, 블록/문서 모델, 협업/동기화, 지식베이스 UX 등)이 오면 이 두 레포를 참고 기준으로 활용한다.

| 프로젝트 | Git URL | 비고 |
|---|---|---|
| **AppFlowy** | `https://github.com/AppFlowy-IO/AppFlowy.git` | Flutter(Dart) + Rust core, grid/board/calendar DB, AppFlowy-Cloud |
| **AFFiNE** | `https://github.com/toeverything/AFFiNE.git` | TypeScript/React, 자체 BlockSuite 블록 에디터, Yjs(CRDT) 로컬-퍼스트 |

- 이 두 레포는 기본 세션 스코프(`riverjin839/devops_management`)에 없으므로, 코드 레벨 분석이 필요하면 세션에 추가하거나 웹에서 직접 가져와 분석한다.

---

## Tech Stack

**버전은 여기 적지 않는다** — `backend/requirements.txt` · `frontend/package.json` 이 원천이다.
아래는 "무엇을 쓰는가"보다 **"무엇을 쓰지 않는가 / 왜 이렇게 갈렸는가"** 만 남긴 것이다.

- **Backend**: FastAPI + Uvicorn · SQLAlchemy · PostgreSQL · Celery + Redis · httpx(async) ·
  pydantic-settings · Python 3.11.
  - **마이그레이션은 `main.py` 의 `_run_migrations()` 인라인 방식 — Alembic CLI 없음.**
  - K8s 점검은 `subprocess` 의 `kubectl` + `kubernetes` SDK 두 경로를 함께 쓴다.
  - Ollama(로컬 LLM)와 Ansible(`ansible-core` 의 `ansible-playbook` CLI) 은 **optional 의존** — 없어도 앱이 떠야 한다.
- **Node agent(Rust)**: `agents/pep-bpf-agent` — Cilium BPF 맵을 읽기 전용으로 세어 보고하는 DaemonSet 바이너리.
  libbpf/aya 없이 `bpf(2)` 직접 호출(쓰기 명령 없음), HTTP 는 `ureq`+rustls(scratch 이미지). **판정·알람·설정은 백엔드**
  (`services/cilium_datapath/`)에 두고 에이전트는 읽기·요약·전송만 한다 — 운영 중 바꿔야 할 규칙을 바이너리에 넣지 않는다(UI-First).
- **Frontend**: React + TypeScript · Vite · Tailwind + shadcn/ui(Base UI 기본, Radix 호환) ·
  axios · Recharts · React Router v6 · lucide-react.
  - **상태는 Zustand(client) / TanStack Query(server) 로 엄격히 분리** — §Frontend Architecture.
  - shadcn 컴포넌트는 shadcn MCP(`frontend/.mcp.json`)로 추가한다 (props 를 추측하지 말 것).
- **Infra**: Docker Compose(로컬) · Kustomize base + overlays(dev/prod/airgap/kind) ·
  Helm(`deploy/helm/k8s-daily-monitor/`) · kind(`scripts/deploy/kind-setup.sh`) · Skaffold ·
  GitHub Actions(CI/CD) · ArgoCD · Jenkins(`Jenkinsfile`, phase 3).

---

## Repository Layout

**기능 → 파일 매핑은 `CODE_MAP.md` 가 원천이다** (라우터·페이지 전수 나열 + 자주 하는 작업
Recipes). 아래는 디렉터리 골격만 — 파일을 찾는 중이라면 여기가 아니라 `CODE_MAP.md` 를 본다.

```
devops_management/
├── backend/app/
│   ├── main.py          # FastAPI app, lifespan, CORS, _run_migrations, 라우터 마운트
│   ├── config.py        # pydantic-settings Settings (전체 변수 → docs/ENVIRONMENT.md)
│   ├── database.py      # SQLAlchemy engine + SessionLocal + Base
│   ├── celery_app.py    # Celery app + Beat 스케줄 + 태스크 (§Celery Tasks)
│   ├── models/          # SQLAlchemy ORM — 도메인 그룹은 §Database Schema
│   ├── routers/         # APIRouter — 전부 /api/v1 마운트, 그룹 인덱스는 §API Reference
│   ├── schemas/         # Pydantic 스키마
│   └── services/        # 서비스 모듈 + 하위 패키지:
│       #  checkers/(애드온 점검)  registered_checks/(심층 점검)  lake_checkers/(LAKE 프로브)
│       #  bottleneck_probes/  analyzers/(claude|local_llm|rule_based)  batch_jobs/  trends/
├── backend/tests/       # pytest (pytest.ini: testpaths=tests, asyncio_mode=auto)
├── frontend/src/
│   ├── App.tsx          # React Router — `/` = DevOps Manager(로그인 첫 화면), 클러스터 화면 `/manager/clusters/:id/:view`(옛 /k8s redirect),
│   │                    #   레거시 경로 redirect, RequireAdmin·RequireFeature 가드
│   ├── services/api.ts  # axios 기반 API 레이어 — 모든 백엔드 호출의 단일 창구
│   ├── types/index.ts   # 공용 TypeScript 인터페이스
│   ├── stores/          # Zustand (client state)      hooks/  # TanStack Query (server state)
│   ├── pages/           # 화면별 명세는 docs/SCREENS.md
│   └── components/      # common/(ClusterSidebar) ui/(MacCard, shadcn)
│                        #   layout/(Sidebar, navConfig.ts) + 도메인 폴더
├── deploy/              # 운영 배포 정의 — k8s/(Kustomize base + overlays(dev/prod/kind/airgap/vagrant) + superpod/(CronJob)) · helm/k8s-daily-monitor/(values / -dev / -prod / -airgap) · argocd/
├── scripts/             # deploy/(kind-setup·deploy-airgap·redeploy·setup-monitoring·init-cluster — 배포),
│                        #   lab/(local-cilium-kind·register-local-cluster·seed-test-data — 로컬 테스트),
│                        #   release/{version-tag.sh,bump_version,decide_bump,changelog_sections,check_changelog_sections,check_versions}.py,
│                        #   docs/check_docs_sync.py, report/(AI 개발 리포트 집계·HTML 빌드),
│                        #   a11y/(axe 접근성 스캔), ui/check_dialogs.py(모달 어댑터 검사 — CI)
├── agents/pep-bpf-agent/ # Rust 노드 에이전트(Cilium BPF 맵 수집) — Cargo crate + Dockerfile
├── ansible/playbooks/  docker/
├── labs/                # 로컬 테스트 클러스터 — vagrant/(Mac VirtualBox·AlmaLinux)·windows-docker/ (운영 배포물 아님, labs/README.md)
├── docs/                # 인덱스는 docs/README.md (02-design/ 03-analysis/ 하위 폴더 포함)
├── docker-compose.yml  skaffold.yaml  Makefile  Jenkinsfile
├── CODE_MAP.md          # 기능 → 파일 지도 (여기부터 볼 것)
├── DESIGN_SYSTEM.md     # UI 규격·구현 표준 원천 (§12 구현 표준)
├── DESIGN.md            # UX/UI 운영 — 백로그·로드맵·점검 이력 (ux-ui-designer 가 관리)
└── .env.example         # backend 환경변수 템플릿 (전체 목록은 docs/ENVIRONMENT.md)
```

> 파일 개수(라우터/모델/페이지 N개)는 커밋마다 바뀌므로 이 문서에 적지 않는다. 필요하면
> `ls backend/app/routers/*.py | wc -l` 처럼 직접 센다.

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
- [ ] **화면 슬롭 제거** — §UI Design System 조합 규칙(설명 문장은 hover, KPI 타일·카드 그리드·이모지 금지 등) 위반이 없는지
  다시 본다. 일부는 ESLint `SLOP_RE` 가 잡지만 문구·구조는 사람이 봐야 한다.
- [ ] **이름·문구 다듬기** — 모호한 이름(`data2`·`handleStuff`·`temp`), 같은 뜻 중복 라벨, 「실패했습니다」 같은 빈 오류 사유.

- 도구: `/simplify` 스킬(재사용·단순화·효율 정리)을 변경분에 돌리고, 결과는 그대로 받지 말고 위 항목에 비춰 취사선택한다.
  버그 검토는 별개로 `/code-review`.
- 정리 결과 diff 가 줄어드는 것이 정상이다. PR 본문 Test plan 에 "슬롭 정리 후 게이트 재통과"를 적는다.

---

## Environment Variables

로컬 개발은 `.env.example` → `backend/.env` 로 복사. pydantic-settings 가 자동 로드하며 변수명은
대소문자를 구분하지 않는다.

**전체 목록·기본값·설명은 `docs/ENVIRONMENT.md`, 코드상 원천은 `backend/app/config.py` 의
`Settings` 클래스다.** 자주 건드리는 것만 추리면:

| Variable | Default | Note |
|---|---|---|
| `DATABASE_URL` | `postgresql://postgres:postgres@localhost:5432/k8s_monitor` | |
| `SECRET_KEY` | *(운영에서 반드시 교체)* | JWT 서명키 |
| `DB_POOL_SIZE` / `DB_MAX_OVERFLOW` | `10` / `20` | replica 합계 × (pool+overflow) ≤ Postgres `max_connections` 이 되게 배포별 오버라이드 |
| `OLLAMA_URL` / `OLLAMA_MODEL` | `http://ollama:11434` / `llama3` | 폐쇄망 overlay 는 `qwen2.5-coder:7b` |
| `PROMETHEUS_URL` | `http://prometheus-k8s.monitoring.svc:9090` | 미도달 시 카드가 offline 표시 |
| `KUBEWATCH_TOKEN` · `SUPERPOD_INGEST_TOKEN` · `ALERT_INGEST_TOKEN` | *(empty)* | **fail-closed** — 미설정 시 웹훅 수신을 503 으로 거부 |
| `ALERTMANAGER_URL` | `http://alertmanager-operated.monitoring.svc:9093` | Observability 대시보드용. 클러스터별 `clusters.alertmanager_url` 이 우선 |
| `SUPERPOD_MODE` | `centralized` | `in_cluster` \| `centralized` — deep check 실행 모드 |

⚠️ `ANALYZER_BACKEND`(`services/analyzers/factory.py`) 와 `ALLOWED_ORIGINS`(`main.py`) 는
`Settings` 가 아니라 `os.getenv` 로 직접 읽는다 — `config.py` 에서 찾으면 안 나온다.

---

## Backend Architecture Details

### Database / Migrations

- Tables are created automatically at startup via `Base.metadata.create_all(bind=engine)` in the `lifespan` context manager (`main.py`).
- Schema additions use a lightweight `_run_migrations()` function that inspects existing columns and runs `ALTER TABLE` as needed. **There is no Alembic migration workflow.**
- **모든 schema 변경은 반드시 `_safe_*` 헬퍼 (`main.py` 의 `_safe_add_column`, `_safe_exec`, `_safe_create_index`) 를 사용**:
  - `_safe_add_column(table, col, type)` → `ALTER TABLE ... ADD COLUMN IF NOT EXISTS ...` + 개별 try/except + 로깅. raw `ALTER` 금지.
  - `_safe_exec(sql, label=)` → `DROP NOT NULL` / `SET NOT NULL` / `ALTER TYPE ... USING` / `ADD CONSTRAINT` / backfill `UPDATE` 처럼 IF NOT EXISTS 가 없는 위험 SQL 격리용.
  - `_safe_create_index(name, table, expr)` → `CREATE INDEX IF NOT EXISTS` 단축.
- 한 마이그레이션이 실패해도 부팅이 막히지 않도록 lifespan 단계(`create_all` / `_run_migrations` / 각 `_seed_*`) 가 try/except 로 격리되어 있다. 부팅 로그에 `migration: ensured X.Y exists` / `migration: ... skipped (사유)` 로 흔적이 남는다.
- On first startup `_seed_default_metric_cards()` inserts 6 default PromQL cards if the `metric_cards` table is empty.

### Backup / Restore (DB Schema Compatibility)

JSON 기반 애플리케이션 백업이 `backend/app/services/backup_service.py` 에 있고 Settings 페이지에서 export/import 한다. 이 서비스는 **per-table fault-tolerant** 로 설계돼야 한다 — prod DB 의 한 테이블이 model 과 어긋나도 (누락된 컬럼/타입 mismatch) 전체 백업이 500 으로 죽지 않도록.

**규칙** (스키마 변경 시 반드시 함께 점검):
1. 모든 테이블 순회는 `_safe_select_rows(db, t)` 같이 per-table try/except + `db.rollback()` 패턴. 한 테이블 실패는 envelope 의 `errors` / `skipped_tables` 에 사유 기록하고 다음 테이블로 진행.
2. `export_all` / `iter_export_json` / `compute_diff`(`_safe_select_pks`) / `current_meta` 모두 위 패턴을 따른다. 새 helper 추가 시 같은 패턴 강제.
   **export 엔드포인트는 `iter_export_json` 스트리밍만 쓴다** — 전체 DB 를 한 워커 메모리에 올리는 `export_all`/
   `export_to_bytes` 는 테스트·소규모 전용(운영 DB 에서 backend OOMKilled 이력, 210MB 백업에 피크 1.6GiB → 스트리밍 131MiB).
   **import 도 업로드를 통째로 읽지 않는다** — 라우터는 `open_backup_file(file.file)`(디스크 임시 파일 색인,
   `services/backup_reader.py`)로 소스를 만들고 `compute_diff`/`apply_import` 는 `source.rows(table)` 로 행을 흘려 읽는다.
   `await file.read()` + `parse_backup`(`json.loads`) 경로를 라우터에 다시 넣지 않는다. 미리보기의 기존 행 조회는 PK 만.
3. Router 엔드포인트 (`backend/app/routers/backup.py`) 는 서비스 호출을 try/except 로 감싸 `HTTPException(500, detail=...)` 로 구체적 사유 노출. **빈 500 금지**.
4. 새 컬럼/테이블을 model 에 추가하면:
   - `_run_migrations()` 에 `_safe_add_column` 으로 보강 (구버전 DB 호환).
   - 민감 정보면 `SENSITIVE_COLUMNS` 에 등록해 default export 에서 마스킹.
   - 대용량 로그성이면 `LOG_TABLES` 에 등록해 `include_logs=False` 일 때 제외.
   - Restore (`apply_import`) 의 PK 기반 upsert / replace 로직이 새 PK / FK 변경에 영향 받는지 확인.
5. 운영자가 export 결과의 `errors` / `skipped_tables` 를 확인할 수 있도록 Settings UI 가 노출해야 함 (스키마 드리프트 조기 감지).

### Router Registration

All routers are imported from `app/routers/__init__.py` and mounted under `/api/v1` in `main.py`. To add a new router:
1. Create `backend/app/routers/my_router.py` with an `APIRouter`.
2. Export it from `backend/app/routers/__init__.py`.
3. Include it in `main.py` with `app.include_router(...)`.

### Celery Tasks

구 아침/점심/저녁(09/13/18) 하드코딩 스케줄은 **check-matrix cron 디스패처로 완전 대체**됐다.
`celery_app.py` 의 `beat_schedule` 엔트리 (전수 — 추가 시 여기도 갱신):

| Beat 엔트리 | 주기 | 역할 |
|---|---|---|
| `check-matrix-dispatch` | 매분 | 각 클러스터의 `check_cron_expr`(core 번들) + `CheckMatrixSchedule` cron 평가 → due 점검 실행 |
| `check-matrix-log-purge` | 03:00 | 점검 결과 로그 정리 |
| `deep-check-results-purge` | 03:10 | 심층 점검 결과 보존기간 초과분 정리 |
| `log-tables-purge` | 03:20 | 대용량 로그성 테이블 정리 |
| `daily-trend-collect` | 07:00 | 기술 트렌드(GitHub/RSS) 수집 |
| `work-item-due-reminder` | 08:40 | 업무 마감 알림 — 담당자에게 내일 마감·오늘 마감·지연 전환(어제가 기준일) 개인 알림, `dedupe_key` 로 하루 1회 (`services/work_alarms.run_due_reminders`) |
| `user-notify-delivery` | 매분 | 개인 알림 외부 발송 — `external_status=pending` 알림을 사용자 설정(즉시/하루 요약·방해 금지)대로 관리자가 지정한 메일·메신저(webhook) 채널로 (`services/user_notify_delivery.deliver_pending`, AppSetting `user_notify.delivery`) |
| `resource-count-snapshot-dispatcher` | 매분 | 리소스 카운트 스냅샷 디스패치 |
| `batch-job-dispatcher` | 매분 | 등록된 배치잡 cron 평가·실행 |
| `cluster-item-dispatcher` | 매시 :00 | 클러스터 아이템 점검 |
| `arch-doc-sync-dispatcher` | 매분 | 서비스 아키텍처 문서 현행화 (AppSetting cron 평가 → `sync_all_architecture_docs`) |
| `weekly-report-dispatcher` | 매분 | 주간보고 자동 생성·Confluence 게시 (AppSetting cron 평가, 기본 금 17:00) |
| `k8s-efficiency-dispatcher` | 매분 | K8S 자원 효율화 — 클러스터별 cron(AppSetting `k8s_efficiency.schedule`, 기본 10분) 평가 → NS/워크로드 request·usage·quota 샘플 수집 + 추천 생성 + opt-in NS 자동화 팬아웃 |
| `k8s-alloc-rolling-dispatcher` | 매분 | K8S 자원 관리 NS 롤링 갱신 — `K8S_ALLOC_ROLLING`(viewed 기본: 최근 화면을 연 클러스터) 대상 팬아웃 → 대형(namespace 모드) 클러스터의 NS 누적기를 오래된 순으로 시간 예산만큼 다시 수집, 전 NS 가 모이면 개요 스냅샷 게시(`refresh_k8s_alloc_rolling_one`, 클러스터당 Redis 락) |
| `daily-report-rollup` | 00:20 | 일일 리포트 NS 롤업 — 어제·그제 `k8s_ns_samples` 를 NS 일 단위(`k8s_ns_daily_reports`)로 재계산 + 보관 일수(AppSetting `daily_report.settings`) 밖 롤업 삭제 |
| `node-param-agent-watchdog` | 5분 | 노드 OS 파라미터 에이전트 무응답 감시 — 마지막 보고가 AppSetting `node_param_watch.settings.offline_minutes`(기본 10분)를 넘긴 노드에 `NodeParamAgentOffline` 알람(열려 있으면 그대로, 다음 보고 때 닫힘) |
| `service-config-watch-dispatcher` | 매분 | 서비스 구성 변경 감지 — AppSetting `service_config.watch`(기본 5분, 켜기/끄기) 주기가 지난 opt-in(설정 버전이 있는) 클러스터를 `collect_service_config_watch_one` 으로 팬아웃 → 정적 파드·cilium-config K8S API 수집 → `service_config_changes` 변경 이력 + `ServiceConfigChanged`/`ServiceConfigDrift` 알람(containerd·kubelet 파일은 노드 파라미터 에이전트가 보고) |
| `common-services-watch-dispatcher` | 매분 | 공통 서비스(LDAP AD·KEYCLOAK·JENKINS·ARGOCD·NEXUS) 변경 감지 — AppSetting `common_services.watch`(기본 30분, 켜기/끄기) 주기가 지난 `watch_enabled` 인스턴스를 `collect_common_service_one` 으로 팬아웃 → 저장된(암호화) 접속 정보로 배포·앱 설정 수집 → 스냅샷·`common_service_changes` 변경 이력·`CommonServiceConfigChanged`/`CommonServiceUnreachable` 알람 |
| `external-services-dispatcher` | 매분 | 외부 서비스(도메인·IP:Port) 정기 수집 — AppSetting `external_services.settings.schedule_cron`(기본 매시) 평가 → `collect_external_services_one`(Service/Ingress 추출 + backend PTR 역조회, 노드 nslookup 결과 캐시는 유지) |
| `llm-ops-report-dispatcher` | 매분 | 운영 점검 리포트 — AppSetting `llm_ops.settings.report_cron`(기본 07:30 Asia/Seoul) 평가 → `run_llm_ops_report`(llm 큐, 설정에 따라 클러스터별 AI 진단 먼저 → 결정적 집계 + LLM 요약 → 전체·클러스터별 리포트, 관리자 앱 알림). 앵커 `llm_ops.state.report_last_run_at` |
| `llm-wiki-sync-dispatcher` | 매분 | LLM 위키 주기 동기화 — `schedule_cron` 이 있는 켜진 소스(git·서버 경로)를 평가 → `sync_llm_wiki_source`(llm 큐, sha 증분·청크·임베딩, 설정 시 위키 초안 제안). 첫 동기화는 화면에서 수동 |

태스크 성격별로 디스패처류(`run_check_matrix_dispatch`, `run_batch_job_dispatcher`,
`dispatch_resource_count_snapshot`, `run_cluster_item_dispatcher`,
`dispatch_architecture_doc_sync`), 수집류(`collect_resource_counts`, `run_trend_collect`,
`sync_all_architecture_docs`, `collect_k8s_efficiency_one` — 태스크 단위 `time_limit=900`), 실행류(`run_single_check`, `run_batch_job`, `run_ops_check_batch`, `run_k8s_efficiency_run`(적용/롤백/쿼터/CR 스케일), `run_k8s_efficiency_recommend`, `run_auto_incident_analysis` — 전용 `llm` 큐),
AI/임베딩(`run_review_and_notify`, `compute_work_item_embedding`, `compute_work_guide_embedding`,
`compute_ops_note_embedding`, `backfill_embeddings`, `generate_arch_doc_llm`), 정리류(purge)가 있다 — 전수는 `celery_app.py` 의 `@celery_app.task`.
async 서비스는 `asyncio.new_event_loop()` + `loop.run_until_complete()` 로 브리지한다.

### Health Check Logic (`services/core_bundle_checker.py`)

`DailyChecker.run_daily_check()` 가 API server / componentstatuses / nodes / kube-system pods 를
순회한다. **종합 상태 우선순위는 `critical` > `warning` > `healthy`** — 하나라도 critical 이면
전체가 critical 이다. 서브 체크 구성은 파일을 읽는다.

### Fail-Safe External Services (필수 패턴)

외부 의존(Ollama·Prometheus·Alertmanager 등)을 호출하는 서비스는 **모든 예외를 잡아 구조화된
offline/error dict 를 반환**하고 HTTP 500 을 올리지 않는다 (`agent_service.py`,
`prometheus_service.py` 가 레퍼런스). 외부 서비스가 죽어도 대시보드는 계속 떠야 하고, 카드가
"offline" 로 표시되는 것이 정상 동작이다. 새 외부 연동도 같은 패턴을 따른다.

### AI Agent (Ollama)

- 모델 auto-pull 은 startup 에서 하지 않는다 — `POST /api/v1/agent/pull-model` 로만 트리거.
- 장애 분석은 별도 분석기 스택(`services/analyzers/` — `claude`/`local_llm`/`rule_based`,
  `ANALYZER_BACKEND` 로 선택)이 담당하며 **분석 전용(조치 실행 없음)** 이다. 분석기가 클러스터를
  변경하는 코드를 넣지 않는다.
- 폐쇄망 LLM 구성·아키텍처는 `docs/AIRGAP_LLM_ARCHITECTURE.md`, 모델 반입은
  `docs/AIRGAP_LLM_NEXUS.md` 참고.

### PromQL Metric Cards

`metric_cards` 테이블 행이라 **카드 추가·수정은 코드가 아니라 UI/DB 에서 한다** (UI-First 원칙).
`display_type` 은 `value|gauge|list`, `thresholds` 는 `"warning:70,critical:90"` 형식의 문자열
컬럼이다. 쿼리 실행 엔드포인트와 나머지 컬럼은 `models/metric_card.py` · `routers/promql.py` 참고.

---

## UI Design System

바탕 테마 17종(`manager` Manager 클래식 **기본** / `light` 슬레이트 / `dark` / `comfort` 화이트+딥그린 / `high-contrast` 고대비 /
`umber`·`umber-light` 유화 팔레트(움버+오커) / `plaster` 크림+슬레이트 블루 /
`journal` 〈아침 식사〉 검정+코발트 / `relief` 스톤+슬레이트 / `harlequin` 〈할리퀸과 목걸이를 한 여인〉 은회색+콘플라워 /
`ozenfant` 〈오장팡 자개〉 펄 그레이+스틸 블루 / `whanki` 김환기 〈창〉 회녹색+프러시안 블루 /
`picasso-girl` 〈소녀의 머리〉 회백+움버 / `picasso-portrait` 〈소녀의 초상〉 에메랄드+페리윙클(다크) /
`picasso-violin` 〈바이올린〉 분필 흰색+바이올렛 / `gris-guitar` 후안 그리스 〈기타〉 민트+데님 블루 + `system`, `manager` 는 흰 바탕+링크 블루)과 강조색 6종(`blue`·`teal`·`green`·`amber`·`coral`·`violet`, `<html data-accent>` — 라이트·다크에만 적용) + 토큰 기반 시스템이다.

- **규격·구현 표준의 원천 = `DESIGN_SYSTEM.md` §12 구현 표준** — 테마 매트릭스, radius 토큰,
  MacCard props, ClusterSidebar 사용 패턴 3종 + 레이아웃 규칙, 콘솔 패턴 5개 항목이 전부 거기 있다.
- 토큰 **실측값** 은 `frontend/src/index.css` (테마별 상이), 운영(감사·백로그)은 `DESIGN.md`.

아래는 **위반 시 리뷰 반려되는 불변 규칙**이다. props·예시 코드·세부 레이아웃이 필요하면
`DESIGN_SYSTEM.md` §12 를 읽는다.

- **토큰만 쓴다.** JSX 내 raw hex 금지, 고정 팔레트(`text-white`, `bg-gray-*`) 금지 —
  `text-foreground` / `text-muted-foreground` / `bg-card` / `bg-secondary` 등 테마 토큰을 쓴다.
  차트·캔버스는 `--chart-*` 우선. 색과 라운딩은 테마마다 값이 달라지므로 고정값이 곧 버그다.
- **카드는 `MacCard`(flat).** 페이지에서 `bg-card border` div 를 직접 조합하지 않는다
  (DESIGN.md D-004). 카드 제목을 본문 `<h2>` 로 중복하지 않는다.
- **모서리**: **기본은 각진(square) 패턴**(D-258) — 모든 `rounded-*` 가 `--corner` 배율(기본 0)을 곱하고, 설정 > 화면 「모서리」에서 둥근 모서리를 고를 수 있다.
  코드는 토큰 클래스만 쓴다: 카드 `rounded-md` · 버튼/입력 `rounded-xl` · 글자 칩 `rounded`(알약형 `rounded-full` 은 점·아바타·스위치 전용). `rounded-none`·`rounded-[Npx]` 로 직접 정하지 않는다.
  전 단계(`rounded`·`sm`·`md`·`lg`·`xl`·`2xl`)가 `--radius` 기준 theme-aware 다(P3).
- **per-cluster 페이지는 `ClusterSidebar` `iconOnly` 필수.** 페이지 내 `<select>` 클러스터
  선택기 금지, `seq` 노출 금지, `onReorder` 금지. 보조 사이드바는 메인 사이드바에 flush
  (좌측 공백 0) — 행 전체에 좌측 패딩이나 `mx-auto` 를 주지 않는다.
- **SSH/exec 콘솔은 콘솔 패턴 필수.** 좌(컨트롤)/우(결과) 한 로우, stdout/stderr 는
  `ExecOutputTabs`, 로그는 `LogViewer`(plain `<pre>` 금지), 최상단에서 `useTerminalEnvSync` 호출.
  적용 화면: `/bulk-exec` `/mc` `/etcdctl` `/cilium-trace` `/isilon-nfs`
  (+ 신규 콘솔 전부). 세부 예외(`/isilon-nfs` 의 `ExecOutputTabs` 미적용 등)는 `DESIGN_SYSTEM.md` §12.6.
- **실행 → 결과 화면(`DESIGN_SYSTEM.md` §12.6.1).** 좌 제어(≤320px, 하단 고정 실행 바) / 우 결과. **실행 로그 영역은 두지 않고
  오류는 toast**(§riverjin839 custom 요청). 조회 명령은 확인 없이 실행·변경 명령만 danger 확인, 입력 중 위험 배지, 결과는 모드별 보관.
  신규 실행형 화면은 이 패턴으로 시작하고 기존 화면은 재구성할 때 이 패턴으로 옮긴다.
- **접근성**: 아이콘 전용 버튼은 `title` + `aria-label` 병행. 셸 flyout 안의 항목은 `FlyoutLink`/`FlyoutAction`
  만 쓴다(`DESIGN_SYSTEM.md` §12.8 — plain 버튼은 키보드 내비에서 빠진다).
- **권한 UX**: 서버가 operator 이상을 요구하는 실행/추가/수정/삭제/저장 버튼은 viewer 에게 숨기지 않고
  `useCanOperate()` 로 `disabled` + 사유(`withHint`)를 붙인다 (`DESIGN_SYSTEM.md` §12.9).
- **Tailwind 만.** 인라인 스타일·CSS modules·styled-components 금지.
- **조합 규칙(`DESIGN_SYSTEM.md` §12.12 — AI 템플릿 티 방지).** 페이지 `<h1>` 1개(공용 PageHeader, 아이콘 타일 금지) ·
  KPI 타일 행 금지 · 정상 상태는 중립색(상태색은 비정상에만) · 카드는 1단
  `rounded-md`(단일 요소 래핑·카드 안 카드·수제 헤더 금지 — 헤더는 MacCard `actions` 등 슬롯) · 본문 컨테이너는 `PageShell`
  밀도 3종(콘솔/허브/문서, 그 외 `max-w-[NNNNpx]` 금지) · 글꼴은 시스템 스택(웹폰트 CDN 금지) ·
  빈 상태는 `common/EmptyState` 만 · 카테고리 색은 `--chart-*` 만 · 이모지·⚠✓✗ 문자 아이콘 금지 ·
  모달 머리 아이콘 타일·측면 강조선(`border-l-4`)·`font-bold`·`text-3xl`+·focus 없는 hover 전용 버튼 금지(`.eslintrc.cjs` `SLOP_RE`) · 용어는 한국어 표준어(K8s·Pod·체크·Settings ✗ — 화면 표기는 K8S) ·
  **설명은 hover**(§12.12.1 — 화면엔 값·상태·결과·오류만, "무엇/어떻게" 설명 문장·용어 설명은 `common/InfoHint`(ⓘ)·`Tooltip` 뒤로, 목록 행은 식별자만 보이고 설명은 hover.
  휴대폰 앱처럼 **핵심 단어와 버튼만** — 라벨·버튼은 명사 1~2단어/동사 1개, 같은 뜻 중복 표시 금지).
- **영역 패턴 먼저(`DESIGN_SYSTEM.md` §12.12.3).** 새 화면은 같은 영역 기존 화면 2~3개를 먼저 읽고 그 영역의 공용 컴포넌트·스타일 상수를
  재사용한다(예: DevOps Manager 목록 = 문제 먼저·「정상 N개」 접기·`LevelIcon`·`BTN`). 목업은 옆 화면과 나란히 스크린샷으로 비교한다.
- **카드 말고 시트(`DESIGN_SYSTEM.md` §12.12.4).** 여러 대상은 엑셀 시트형 표(행 = 대상, 열 = 속성) — 대상마다 카드·카드 그리드 금지,
  `MacCard` 는 영역 틀 1장(안은 시트)과 키=값 블록에만. 새 화면·목업은 그리기 전에 스킬 `pep-ui-design` 을 읽는다.

---

## Frontend Architecture Details

### State Management

- **Zustand stores** (`stores/`) manage client-only state (selected cluster, etc.).
- **TanStack Query hooks** (`hooks/`) manage all server state with caching and background refetching.
- Do not mix Zustand with server state — use TanStack Query for anything fetched from the API.

### API Service Layer

All backend calls go through `src/services/api.ts`. It wraps axios and provides typed functions for each resource. When adding a new backend endpoint, add a corresponding function here.

### TypeScript Types

All shared interfaces live in `src/types/index.ts`. Keep backend response shapes and frontend types in sync here. Key types: `Cluster`, `Addon`, `CheckLog`, `Playbook`, `MetricCard`, `MetricQueryResult`, `AgentChatRequest/Response`.

### Component Conventions

- Components are grouped by feature under `src/components/` (`common/`, `ui/`, `layout/`, `dashboard/`, `agent/`, `playbooks/`, `work-items/` 등 도메인 폴더 다수).
- 사이드바 메뉴/네비게이션 구성은 `src/components/layout/navConfig.ts` (`NAV_MAP`, `GROUPS`) — `Sidebar.tsx` 는 이를 import 만 한다.
- Each feature group has an `index.ts` barrel export (`ui/` — shadcn 생성물 — 는 예외, 파일 단위로 import).
- Use shadcn/ui primitives (Base UI default, Radix compatible) for dialogs, tabs, dropdowns, toasts. Add components via the shadcn MCP so the AI reads the real registry instead of guessing props.
- Tailwind CSS only — no CSS modules or styled-components.
- Do not use inline styles.

### ESLint

`eslint . --max-warnings 0` — **zero warnings allowed**. CI will fail on any lint warning. Fix all lint issues before committing.

---

## API Reference

**Base URL**: `http://localhost:8000/api/v1` (local) · `http://<node>:30800/api/v1` (K8s NodePort)

**엔드포인트 시그니처의 원천은 `/docs`(Swagger)다** — 개별 경로·파라미터를 알아야 하면 거기서
확인하거나 해당 라우터 파일을 읽는다. 마운트 목록은 `backend/app/routers/__init__.py`.

대부분의 라우터는 JWT 인증(`_auth` dependency)이 걸려 있고, **비인증 마운트 예외는
`auth`, `auth_oidc`, `auth_ldap`, `auth_signup`, `health`, `check_ingest`, `k8s_exec`, `k9s_ssh`, `node_ssh`, `k8s_events_ingest`,
`observability_ingest`, `node_param_ingest`, `cilium_datapath_ingest`, `daily_report_public`, `external_services_public`** 다
(`*_public` 은 로그인 없는 공개 화면 `/daily-report`·`/external-services` 용 읽기 전용 `/public/...` — 테넌트 바인딩 없는 클러스터만 노출, 화면 설정 공개 방식이 `link` 면 만료 기한 있는 공유 링크 토큰 `?t=` 필요(거절은 403), 판정 `services/public_pages.py`)
(`auth_oidc` 는 SSO 진입·콜백·교환과 공개 설정만 비인증이고 `/auth/oidc/settings*` 는 엔드포인트에 `require_admin` 을 직접 건다. `auth_ldap` 은 설정 엔드포인트뿐이며 전부 `require_admin` 을 직접 건다. `auth_signup` 은 신청 접수·공개 설정만 비인증이고 설정·목록·승인·거절은 `require_admin` 을 직접 건다)
(`k8s_exec`/`k9s_ssh`/`node_ssh` 는 WebSocket 이라 핸들러가 query token 을 직접 검증하고,
`node_ssh` 의 REST `POST /node-ssh/test` 는 엔드포인트에 `require_operator` 를 직접 건다).
앱 헬스 프로브만 `/api/v1` 접두사가 없다 — `GET /health` · `/health/live` · `/health/ready`(DB 확인).

**라우터 그룹 인덱스** (한 줄 요약):

| 그룹 | 라우터 |
|---|---|
| 인증/사용자 | `auth`, `auth_oidc`, `auth_ldap`, `auth_signup`(로그인 화면 가입 신청 + 관리자 승인), `cluster_access_grants`(사용자별·역할별 클러스터 숨김/읽기/편집 — admin), `audit_logs`, `system_errors`, `system_diagnostics`, `notifications`, `ui_settings`, `terminal_appearance`, `release_notes`, `backup`, `schema_health`, `home_prefs`, `tenants` |
| 모니터링/점검 | `clusters`, `manager`(DevOps Manager 홈 — 클러스터별 K8S 서비스·앱 서비스·노드 OS·점검·알람 집계 + 차트(범위 cluster·app·os PromQL·Grafana 공유 패널은 AppSetting `manager.charts`, Grafana 연결(허용 호스트·암호화 토큰)은 `manager.grafana`) · 네임스페이스 단위 앱 서비스 등록·상세·재시작/스케일 SSE · 노드 OS 서비스 기준·상세 · DevOps 관리 서비스(JENKINS·ARGOCD·KEYCLOAK·NEXUS = 공통 서비스, ISILON = Isilon 서버) 목록·등록·지금 수집 SSE), `alarm_requests`(알람 등록 요청 — 담당자 등록·상태 항목(진행·완료·반려)·알람 카탈로그·PrometheusRule 자동 적용 SSE), `core_bundle_router`, `check_matrix`, `check_results_router`(+ingest), `check_definitions_router`, `ops_check`, `history`, `metric_trend`, `cluster_trends`, `cluster_items`, `k8s_events`(+ingest), `observability`(+ingest), `promql`, `health` |
| K8s 운영 | `k8s_resources`, `k8s_allocation`, `service_config`(서비스 구성 — etcd·containerd·cilium·OS·컨트롤 플레인 정적 파드(apiserver·controller-manager·scheduler)·kubelet·NIC 설정 목록·현재 값·편집·의존 규칙·설정 버전·노드 그룹·적용), `node_param_watch`(+ingest — 노드 OS 파라미터 감시·에이전트 보고 수신), `node_inspector`(노드 인스펙터 — 노드 OS 기준·노드 간 일관성 판정, 조회형 실행 SSE·재판정·경고 확인), `lifecycle`(클러스터 라이프사이클 Day 0~3 · K8S 인스펙터 — 단계별 체크 항목 판정 SSE·수동 확인·전환 게이트·사용자 정의 점검 종류), `node_hub`(노드 허브 — 노드 단위 집계(K8S·알람·에이전트·DC 위치) + 유지보수 창 시작·종료), `nic_watch`(NIC 상태 — 에이전트 보고·SSH 수집(`versions.collect-nic`)의 판정, 읽기 전용), `cilium_datapath`(+ingest — Rust 에이전트 BPF 맵 사용률·프로그램·지금 수집 SSE), `k8s_efficiency`(히스토리·추천·NS 정책·적용/롤백 run), `daily_report`(+public — 일일 리포트), `external_services`(+public — 외부 도메인·IP:Port), `public_share`(공개 화면 공유 링크 — admin), `k8s_rbac`(SA·Role·ClusterRole·Binding + kubeconfig 발급), `ns_migration`(개발 → 운영 NS 리소스 이전), `k8s_helm`, `k8s_exec`, `k9s_ssh`, `node_ssh`, `bulk_exec`, `saved_scripts`, `ssh_favorites`(SSH 터미널 즐겨찾기 명령 — 사용자별), `etcdctl`, `commands`, `mc_client`, `bottleneck`, `node_labels`, `node_images` |
| 네트워크/토폴로지 | `cilium_trace`, `topology_trace`, `service_topology`, `architecture_docs` |
| 업무 관리 | `work_items`, `work_item_custom_fields`, `jira`, `servicenow`, `projects`, `sprint`, `workflows` |
| 지식 | `work_guide`, `confluence`, `sheets`(Excel 호환 시트 — xlsx/csv 가져오기·내보내기·버전·저장 충돌 409), `chart_maker`(차트메이커 — Grafana 밖 차트 9종 스펙 저장·버전, 클러스터 권한으로 Prometheus·K8S 목록·지식 허브 문서 읽기 전용 조회), `ops_note`, `mindmap`, `ontology`, `voc`, `reactions`, `analyze`, `trends`, `agent`, `llm_wiki`(LLM 위키 — 사내 MD 소스·동기화 SSE·위키 페이지·변경 제안·검색), `llm_ops`(K8S LLM OPS — AI 진단 SSE·이슈·운영 점검 리포트·설정), `assistant`(DEVOPS AI ASSISTANT — 읽기 전용 도구 레지스트리·기능(스킬) CRUD·버전·SKILL.md 가져오기/내보내기·AI 초안·프로젝트) |
| 인프라/서비스 | `infra_nodes`, `management_servers`, `isilon_nfs`, `node_server_specs`, `dc_inventory`(DC 인벤토리 — 랙·장비·케이블·IPAM, 일괄 등록), `service_categories`, `lake_services`, `lake_service_types`, `common_services`(공통 서비스 — 여러 클러스터가 함께 쓰는 LDAP AD·KEYCLOAK·JENKINS·ARGOCD·NEXUS 등록·설정 수집·변경 감지), `versions`, `cluster_custom_fields`, `batch_jobs`, `ansible_assets`, `playbooks`, `scripts` |

---

## Database Schema

**컬럼 정의는 `backend/app/models/` 가 원천이다** — 여기에 복제하지 않는다. 아래는 "어느 도메인의
무엇을 어느 모델이 들고 있나"를 찾기 위한 지도다.

### Core (원조 모니터링)

`clusters`(UUID PK, `status` = healthy/warning/critical) → `daily_check_logs`(점검 1회 = 1행,
서브 결과는 JSONB) · `check_schedules`(구 아침/점심/저녁 — 현재 스케줄링은 check-matrix cron 이
담당) · `addons`(클러스터별 애드온 상태, 환경차는 `config` JSONB) · `metric_cards`(PromQL 카드) ·
`playbooks`(Ansible 실행 정의 + `last_result` JSONB 는 최신 스냅샷, 전체 이력은
`playbook_runs`(D-066, `BatchJobRun` 과 동일 철학의 append-only 실행 로그)).

### Additional Model Families

이외 모델은 도메인별로 아래처럼 묶인다:

- **관측/알람**: `observability`(`ObservabilityModule`/`ObservabilityMetric`/`ObservabilitySnapshot` — 지표 카탈로그는 DB 행이라 UI 편집 대상), `alert_event`(수신 알람, fingerprint 기준 upsert), `alert_notify_rule`(알림 라우팅·중복 억제 규칙), `alarm_request`(`AlarmRequest` 알람 등록 요청 — 상태 `in_progress`/`done`/`rejected`(승인 절차 없음), 심각도별 기본·수정 임계치·적용 클러스터 스냅샷·처리 이력 JSONB·PrometheusRule 적용 실행 기록 `apply_runs`(cmd 줄은 관리자에게만, 적용 위치·라벨은 AppSetting `alarm_requests.apply`) · `AlarmCatalogItem` 서비스별 알람 항목·기본 임계치, 시드지만 DB 행이라 화면 편집·반영 완료 시 갱신)
- **DevOps Manager**: `manager_service`(`ManagerAppService` 네임스페이스 단위 앱 서비스 — 라벨 셀렉터 | 직접 고른 리소스·정상 기준(all|half)·담당자, 상태는 저장 없이 조회 때 K8S 로 판정(`services/manager_apps.py`) · `ManagerOsService` 클러스터당 노드 OS 서비스 설정 — 기준 OS·커널·런타임(비우면 노드 다수결)·담당자 · `ManagerDevopsMeta` DevOps 관리 서비스(공통 서비스 인스턴스·Isilon 서버를 (종류, id) 로 가리킴, FK 없음)에 덧붙이는 담당자·Isilon 사용 클러스터)
- **유지보수**: `maintenance_window`(`MaintenanceWindow` — 노드 glob·클러스터 범위, 종료 시각 필수, 알림 억제·일괄 작업 제외 효과. 판정 단일 원본 `services/maintenance.py` — `alert_router.apply_notification` 이 억제(`skipped_maintenance`)에 쓴다)
- **점검/이벤트**: `check_matrix`(Item/Schedule/Result/ResultLog/**Run**=수행 로그 — 스키마 상세·운영 특성은 `docs/CHECK_MATRIX_GUIDE.md` §DB 구조), `check_definitions`, `ops_check`, `check_log`, `k8s_event`, `resource_count`, `config_snapshot`, `os_param_change`, `node_param_watch`(`NodeParamWatchRule` 감시 규칙 — 화면 편집, `cluster_id` NULL=공통 · `NodeParamAgent` 노드 에이전트 마지막 보고 상태 — 로그성. 값 이력은 `config_snapshot`(component `node_params:{node}`)+`os_param_change`), `node_inspector`(`NodeInspectCheck` 검사 정의 — 시드지만 DB 행(삭제한 기본 검사는 되살리지 않음), `cluster_id` NULL=공통·클러스터 행이 재정의 · `NodeInspectRun` 실행 1회=1행 — 사실·판정·단계·로그(cmd 줄은 관리자만), 로그성 365일), `lifecycle`(`LifecycleCheck` 단계별 체크 항목 — 시드지만 DB 행(지운 기본 항목은 되살리지 않음 — AppSetting `lifecycle.seeded`), 판정기는 `services/lifecycle/probes.py` 레지스트리 키·기준 값 `params` · `LifecycleClusterState` 클러스터당 단계·담당·전환 이력(행 없음 = 미지정, Day 2 로 봄) · `LifecycleCheckResult` (클러스터, 항목) 최신 판정·수동 확인자 · `LifecycleRun` 실행 1회=1행(로그성 365일, cmd 줄은 관리자만) · `LifecycleKind` 사용자 정의 점검 종류), `cilium_datapath`(`CiliumBpfAgent` 노드당 1행 — Rust 에이전트가 보고한 맵·프로그램 요약·커널 기능(파생) · `CiliumDatapathRun` 「지금 수집」 1회=1행, 노드별 로그(로그성 90일)), `node_nic`(`NodeNicState` 노드당 1행 — 에이전트 보고·SSH 수집(`source`)한 인터페이스 상태 + 증가율용 카운터 표본, 판정은 조회 때 `services/nic_watch/analyze.py`. 설정 값은 서비스 구성 `nic:{node}` 스냅샷으로 평탄화 — `services/nic_watch/snapshot.py`), `service_config`(`ServiceConfigItem` 서비스별 관리 대상 설정 · `ServiceConfigRule` 의존 규칙(recommend/require/impact, rule_type 고정 집합) — 둘 다 시드지만 DB 행 · `ServiceConfigGroup` 노드 그룹(glob, 처음 일치 그룹 하나) · `ServiceConfigVersion` 클러스터·서비스·그룹별 설정 버전(imported/saved/superseded/applied, 그룹 버전은 재정의 값만, `group_id` NULL=기본. `files` JSONB = CONTAINERD certs.d `<레지스트리>/hosts.toml`·인증서(개인 키 제외, NULL=관리 안 함, 그룹은 재정의 레지스트리만) — `services/service_config/registry_hosts.py`) · `ServiceConfigApplyRun` 적용 실행 이력(9개 서비스(NIC 포함), 노드별 결과·로그, SSH 자격증명 미저장, 로그성 365일) · `ServiceConfigChange` 비 LINUX 서비스 노드 설정 값 변경 1건=1행(source agent·k8s_api·ssh·apply, 로그성 400일 — 변경 감지는 `services/service_config/watch.py`). 현재 노드 값은 `config_snapshot` 에서 읽는다)
- **업무 관리**: `work_item`(+`work_item_comment`/`work_item_time_block`/`work_item_custom_field`), `sprint`, `project`, `workflow` — `work_items.embedding` 은 pgvector
- **지식**: `ontology`, `mindmap`, `work_guide`(pgvector `embedding`), `ops_note`, `voc_post`, `command_entry`, `reaction`, `trend`, `llm_ops`(LLM 위키 `LlmWikiSource`(git|path|upload, 자격증명은 `credential_ref` 참조만)·`LlmWikiDocument`·`LlmWikiChunk`(헤딩 경로·줄 범위·pgvector)·`LlmWikiPage`(승인본·버전 이력)·`LlmWikiProposal`(LLM 초안·해결 이슈 환류 — 관리자 승인) · K8S LLM OPS `LlmOpsRun`(분석·리포트·위키 동기화 실행 로그, 로그성)·`LlmOpsFinding`(클러스터×fingerprint 이슈 — 상태·조치 단계·인용)·`LlmOpsReport`(scope `all`|클러스터 × 날짜, 집계는 코드·서술은 LLM). 설정 AppSetting `llm_ops.settings`), `assistant`(DEVOPS AI ASSISTANT `AssistantSkill` 기능(스킬) — 범위 me|project|all·도구 목록·지침(쓰기 동사 금지)·버전, 시드지만 DB 행(지운 시드는 되살리지 않음 — AppSetting `assistant.seeded`) · `AssistantSkillVersion` 저장마다 스냅샷 · `AssistantProject` 지침·지식·기본 범위·기본 기능. 대화는 `agent_conversations`(+`project_id`) · 조사 과정은 `agent_messages.steps` · 답을 만든 기능·답 평가는 `agent_messages.skill_id`·`feedback*`)
- **시트**: `sheet`(`SheetDoc` 문서 — 출처 pep|xlsx|csv·호환 경고·`version`(저장 충돌 판정)·nullable `tenant_id` · `SheetTab` 시트 탭 — 셀·서식 표·열 너비·행 높이·병합·틀 고정 JSONB · `SheetVersion` 저장마다 스냅샷(문서당 최근 50개))
- **차트메이커**: `chart_maker`(`ChartMakerChart` 차트 스펙 JSONB(키 원형 보존)·`cluster_id`(문서 차트는 NULL, 클러스터 삭제 시 NULL)·`version`(저장 충돌 판정) · `ChartMakerVersion` 저장마다 스냅샷 + 메모(차트당 최근 100개))
- **DC 인벤토리**: `dc_inventory`(`DcSite`→`DcHall`→`DcRackRow`→`DcRack`, `DcDeviceType`/`DcDevice`, `DcInterface`, `DcCable`, `DcVrf`/`DcPrefix`/`DcIpAddress`/`DcAsn`, 토폴로지용 `DcZoneCluster`(구간 ↔ K8s 클러스터)·`DcLink`(패브릭 계층 논리 연결)·`DcCanvasPosition`(캔버스 좌표), `DcChangeLog` — 변경 1건=1행 append-only(`LOG_TABLES`, 무기한 보존)). **`dc_devices` 가 서버·스위치 신원·물리 위치의 단일 원본**이고 `node_server_specs.device_id`·`infra_nodes.device_id` 가 가리킨다. 쓰기는 반드시 `services/dc_inventory/crud.py` 경유(제약 검증 + 변경 이력이 같은 트랜잭션), 기존 화면과의 값 일치는 `services/dc_inventory/device_registry.py`. 설계·결정은 `docs/dc-inventory/DESIGN.md`
- **인프라/서비스**: `infra_node`, `node_server_spec`, `management_server`, `isilon_server`, `service_entry`, `service_category`, `service_topology`, `topology_audit_log`, `lake_service`, `lake_service_type`, `cluster_item`, `cluster_custom_field`, `common_service`(`CommonServiceInstance` 호스팅 k8s|podman|external + 서비스별 `params` · `CommonServiceCredential` 접속 정보 — `secret` EncryptedText, 백업 기본 마스킹 · `CommonServiceLink` 사용 클러스터 · `CommonServiceSnapshot`/`CommonServiceChange`/`CommonServiceRun` — 로그성 400/400/365일)
- **자원 효율화**: `k8s_efficiency`(`K8sNamespaceSample`/`K8sWorkloadSample` — Celery 수집 시계열(로그성, `LOG_TABLES`+`log_retention_service` 보존 400일/8일), `K8sRightsizeRecommendation`(컨테이너 request 축소 추천, 재생성 시 open→superseded), `K8sNamespacePolicy`(NS opt-in: auto_rightsize/quota_elastic/`custom_targets` CR 어댑터), `K8sEfficiencyRun`(수집·적용·롤백·쿼터 실행 로그 — steps/log_lines 단계별 커밋, 365일), `K8sNsDailyReport`(일일 리포트 NS 일 롤업 — 보관 일수는 AppSetting `daily_report.settings`)). 전역 기본값·수집 스케줄은 `AppSetting` `k8s_efficiency.policy_defaults` / `k8s_efficiency.schedule`
- **NS 마이그레이션**: `ns_migration`(`NsMigrationProfile` — 소스/타깃·종류·치환 규칙 프리셋, `NsMigrationRun` — 계획/적용 실행 로그(steps·log_lines·리소스별 diff, 로그성 365일))
- **외부 노출**: `external_service`(`ExternalServiceSnapshot` — 클러스터당 1행, 외부 엔드포인트 목록 + IP→도메인 `ptr_cache`. 공개 화면은 이 행만 읽는다 · `ExternalServiceChange` — 수집마다 직전 대비 새로 열림/사라짐 1건=1행, 로그성), `public_share`(`PublicShareLink` — 공개 화면 공유 링크, 토큰은 SHA-256 해시만)
- **플랫폼/자동화**: `batch_job`(+`execution_mode`/`script_id`/`script_version_id` — Phase 2, "script" 모드 잡은 이 FK 로 스크립트를 참조), `bottleneck_run`, `ansible_assets`, `executable_script`(+`executable_script_version` — DB 저장·버전관리되는 Python/Ansible/Shell 스크립트 자산, `/scripts` 화면. `batch_job.script_id` 가 참조 중이면 스크립트 삭제가 409 로 막힌다(`check_matrix_item` 연동은 아직 없음, Phase 3 예정). `current_version_id` 는 `executable_script_versions` 를 순환 참조하는 FK 라 `use_alter=True` 로 생성됨에 유의)
- **사용자/설정**: `user`, `signup_request`(가입 신청 — 승인 시 `users` 행 생성, 비밀번호 해시는 승인 뒤 삭제·백업 마스킹), `user_setting`, `user_jira_credential`, `user_notification`(`UserNotification` — 받는 사람은 `recipient_user_id`(users.id) 로 판정, 예전 행만 username·사번·유일한 이름 문자열 매칭 · `UserNotificationPref` 사용자별 알림 종류×채널(앱/메일/메신저)·요약·방해 금지 · `WorkAlarmDismissal` 일정 알람 '오늘 그만 보기'(로그성 30일). 일정 알람(지연·오늘·내일 마감)은 행 없이 `services/work_alarms.py` 가 판정), `app_setting`, `audit_log`, `system_error_log`(요청 ID 별 서버 오류 — 처리 안 된 예외·5xx, 로그성 30일), `saved_script`(bulk-exec 재사용 사용자별 bash/python 스크립트), `ssh_favorite`(`SshFavoriteCommand` — SSH 터미널 즐겨찾기 명령, 사용자별·기본 명령 시드, 기본 명령 삭제는 `hidden`), `tenant`(`Tenant`/`TenantMember`/`ClusterBinding` — 클러스터 opt-in 격리. `ClusterUserGrant` 는 사용자 직접 지정(none/read/operate) — 테넌트보다 우선, read/operate 지정이 있는 클러스터도 제한된 클러스터가 된다. `ClusterRoleGrant` 는 역할(operator·viewer) 단위 지정 — 사용자 직접 지정 다음·테넌트보다 앞, 클러스터를 제한하지 않는다. 바인딩 있는 클러스터는 바인딩된 테넌트 멤버에게만 보이고(read) 실행·변경은 operate 멤버만, 판정 `services/cluster_access.py`. 업무·지식 5개 테이블(`projects`/`work_items`/`work_guides`/`ops_notes`/`mindmaps`)과 `metric_cards` 의 nullable `tenant_id` 도 같은 멤버십으로 공유 범위를 정한다 — NULL = 전체 공유, 판정 `services/tenant_scope.py`. `tenants.llm_routing` 은 멤버의 사용자 요청 LLM 호출(Agent 채팅) 라우팅 오버라이드 — `services/llm/service.py` `llm_tenant_context`. `tenants.max_concurrent_runs` 는 소유 클러스터 대상 백그라운드 실행(배치잡·운영 점검·매트릭스 일괄 수행·심층 점검·효율화 적용) 동시성 상한 — Redis 슬롯, `services/tenant_concurrency.py` `acquire_run_slot`. `audit_logs.tenant_id`/`tenant_name` 은 행의 귀속 테넌트(FK 없음, 이름 스냅샷) — `services/audit_logger.py` `_resolve_tenant`)

---

## Deployment

**전체 절차는 `docs/DEPLOY_GUIDE.md`.** 3단계 요약:

| Phase | 대상 | 진입 명령 | 설정 |
|---|---|---|---|
| 1 | 로컬 kind | `bash scripts/deploy/kind-setup.sh up｜reload｜destroy` | `deploy/k8s/overlays/kind/` |
| 2 | 폐쇄망(air-gap) | `bash scripts/deploy/deploy-airgap.sh all` (registry·CLI·인증정보 대화형 입력) | `values-airgap.yaml` · `deploy/k8s/overlays/airgap/` |
| 3 | 프로덕션 | `helm install k8s-monitor ./deploy/helm/k8s-daily-monitor -f .../values-prod.yaml -n k8s-monitor --create-namespace` | `values-prod.yaml` · Jenkins + ArgoCD |

네임스페이스: dev = `k8s-monitor-dev`, prod = `k8s-monitor-prod`.
Makefile 타깃(`make k8s-dev`, `make docker-rebuild` 등)은 `make help` 로 확인한다.

---

## CI/CD

워크플로 정의는 `.github/workflows/` 가 원천이다. 작업 시 알아야 할 것만:

- **CI (`ci.yml`, push/PR → `main`·`develop`)**: frontend lint → `tsc --noEmit` → 모달 어댑터 검사(`scripts/ui/check_dialogs.py`) → build,
  backend `pytest`(PostgreSQL·Redis 서비스 컨테이너 필요), 그리고 `docs-sync` job.
  머지 전 로컬 게이트는 §Development & Tests 와 동일하다 — **CI 에서 처음 확인하지 말 것.**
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

---

## 버전 관리 / CHANGELOG (필수 — 기능·패치 추가 시마다)

**기능 추가(`feat:`)나 패치(`fix:`)를 담은 PR 은 `CHANGELOG.md` 의 `## [Unreleased]` 섹션에
항목을 추가해야 한다.** PR 본문만 쓰고 CHANGELOG 갱신을 빠뜨리지 않는다 — 릴리스 버전 섹션과
사이드바 "릴리즈 노트" 패널 모두 이 섹션에서 파생된다.

- 위치: `CHANGELOG.md` 최상단 `## [Unreleased]` 아래, 변경 성격에 따라 `### Added` /
  `### Fixed` / `### Changed` 하위에 한두 줄로 추가 (기존 항목 형식 참고 — 굵게 기능명,
  이어서 사용자 관점 요약, 필요 시 `Backend:`/`Frontend:` 로 구현 포인트 짧게).
- 버전/브랜치/태그 전체 전략은 `docs/branch-tag-strategy.md` 참고. SemVer(`vMAJOR.MINOR.PATCH`),
  버전 소스는 `frontend/package.json` `version` + `backend/app/main.py` FastAPI `version`.
- **릴리스 자동화**: `feat:`/`fix:` 등 conventional commit prefix PR(scope 포함 `feat(ui):` 도
  인식 — 판정은 `scripts/release/decide_bump.py`)이 `main` 에 머지되면
  `.github/workflows/auto-release.yml` 이 SemVer 버전을 자동으로 올리고(`feat`→MINOR,
  `fix`/`docs`/`chore`/`refactor`→PATCH) `CHANGELOG.md` 의 `[Unreleased]` 를 새 버전 섹션으로 확정한 뒤 `vX.Y.Z` 태그를
  push 한다(→ `release.yml` 이 GHCR 이미지 태깅 + GitHub Release 생성). 버전 3곳 수정과
  CHANGELOG 섹션 확정은 `scripts/release/bump_version.py` 로 자동화돼 있다. 수동 `/release`
  스킬은 hotfix 나 자동화 실패 시의 fallback 이다 — 평소엔 실행할 필요 없음.
- **이미 릴리스된 섹션은 고치지 않는다.** PR CI 가 base 에 있던 `## [X.Y.Z]` 섹션 변경을 막고
  (`scripts/release/check_changelog_sections.py`), CI 이후 릴리스가 끼어든 경우는 auto-release 가
  끼어든 항목을 `[Unreleased]` 로 되돌린다. 의도적 위치 정리 PR 만 제목에 `[changelog-fix]`.
  상세는 `docs/branch-tag-strategy.md` "이미 릴리스된 섹션 보호".
- **머지에 실패해 남은 `chore(release)` PR 은 충돌 해결로 머지하지 않는다.** auto-release 는 한 줄로
  돌고(`concurrency`) 실패한 릴리스 PR 을 스스로 닫는다. 버전 3곳·CHANGELOG 최신 섹션 일치는 CI 가
  `scripts/release/check_versions.py` 로 검사한다(1.64.2 충돌 머지로 `main.py` 버전 줄 중복 → backend 기동 불가 이력).

### 사이드바 "릴리즈 노트" 패널

상단바 오른쪽 끝 도움말(?) 메뉴의 "릴리즈 노트" 항목을 클릭하면
우측 SidePane(`ReleaseNotesPanel`)에 버전별 변경 이력이 테이블(버전/날짜/요약)로 표시되고, 행을
클릭하면 섹션별(Added/Fixed/Changed 등) 상세가 펼쳐진다. Backend `GET /api/v1/release-notes`
(`release_notes` 라우터)가 `CHANGELOG.md` 를 이미지 안에서 직접 파싱해 응답하므로 **별도로
동기화해야 하는 사본 파일이 없다** — `CHANGELOG.md` 만 정확히 갱신하면 자동으로 반영된다
(`[Unreleased]` 섹션은 이 API 응답에서 제외).

---

## 문서 동기화 규칙 (필수 — 모든 기능 변경 시)

**코드가 바뀌면 문서도 같은 PR 에서 바뀐다.** CI 의 `docs-sync` job 이
`scripts/docs/check_docs_sync.py` 로 기계 검사를 하며, 어긋나면 PR 이 실패한다.
절차 상세와 "변경 유형 → 갱신 문서" 매핑표는 **`.claude/skills/docs-sync/SKILL.md`** 참고.

핵심 매핑 (요약):

| 코드 변경 | 갱신할 문서 |
|---|---|
| 새 페이지 / App.tsx 라우트 | `docs/SCREENS.md` (헤딩에 `` `/route` `` 포함), `CODE_MAP.md` |
| 새 라우터 / 모델 | `CODE_MAP.md` (+ 주요 그룹이면 CLAUDE.md API/DB 인덱스) |
| `config.py` 환경변수 | `docs/ENVIRONMENT.md`, `.env.example` |
| Celery Beat 스케줄 | CLAUDE.md §Celery Tasks 표 (전수 기재 — CI 가 개수 검증) |
| UI 구현 표준(컴포넌트·레이아웃) | `DESIGN_SYSTEM.md` §12 (CLAUDE.md 는 불변 규칙 요약만) |
| `feat:` / `fix:` | `CHANGELOG.md` `[Unreleased]` (+ 사용자 노출 기능이면 README 핵심 기능표) |
| `docs/` 새 문서 | `docs/README.md` 인덱스 |
| 새 스킬 | `.claude/skills/README.md` |

- 로컬 선검사: `python3 scripts/docs/check_docs_sync.py`
- 의도된 예외(redirect alias 등)는 검사 스크립트의 `EXEMPT_*` 목록에 **사유 주석과 함께** 등록.
- feat/fix PR 이 앱 코드를 바꾸면서 CHANGELOG/문서를 하나도 안 건드리면 CI 가 실패한다
  (예외는 PR 제목에 `[skip-docs]`).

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

### Python

- Pydantic v2 (`model_dump()`, not `.dict()`).
- Async route handlers where I/O is involved; sync for DB-only operations via `Depends(get_db)`.
- Services are singletons instantiated at module level (e.g., `agent_service = AIAgentService()`).
- All external service calls must be fail-safe (catch all exceptions, return structured error dict).
- Use `subprocess.run(..., capture_output=True, text=True, timeout=30)` for kubectl calls.

### TypeScript / React

- Strict TypeScript — no `any` without an `eslint-disable` comment.
- All API response types defined in `src/types/index.ts`.
- Server state via TanStack Query hooks in `src/hooks/`.
- Client/UI state via Zustand stores in `src/stores/`.
- New UI components go in `src/components/<feature>/` with a barrel `index.ts`.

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

### Adding a New Metric Card Category

Categories are free-form strings stored in `metric_cards.category`. Current values: `alert`, `resource`, `storage`, `network`. Add new ones as needed — they drive filtering in `GET /api/v1/promql/cards?category=<name>`.

---

## Troubleshooting

일반적인 원인(DB/Redis 미기동, 포트 충돌 등)은 로그를 보고 판단한다. 아래는 **로그만 봐서는
오해하기 쉬운, 이 환경 고유의 함정**이다 — "버그"로 착각하고 고치려 들지 말 것.

### Docker Compose 에서 kubectl 점검이 실패한다 — 원인은 kubeconfig, kubectl 아님

`kubectl` 바이너리는 backend 이미지에 **설치돼 있다**(`backend/Dockerfile` 의
KUBECTL_VERSION 다운로드 — celery 워커도 같은 이미지). 실패 원인은 kubeconfig 쪽이다:
Compose 는 kubeconfig 볼륨을 마운트하지 않고, backend/celery 컨테이너가
`/tmp/k8s-monitor` 를 공유하지 않으므로 **경로만 등록된(=DB `kubeconfig_content` 가 빈)
클러스터는 워커에서 kubeconfig 를 재구체화하지 못한다**. `/cluster-manage` 에서
kubeconfig 파일을 업로드해 DB 에 content 로 저장하면 모든 컨테이너에서 동작한다.
K8s 배포에서는 서비스 어카운트(`deploy/k8s/base/backend/serviceaccount.yaml`) 또는
kubeconfig 시크릿 마운트를 쓴다. 실패 사유는 배치잡 사전 점검(연결 테스트)과
실행 로그의 kubeconfig 해석 단계에 그대로 표시된다(`services/kubeconfig.py`
`resolve_kubeconfig`).

### PromQL 카드가 "offline" 로 뜬다 (로컬에선 정상)

`docker-compose.yml` 에 Prometheus 가 포함돼 있지 않다. `PROMETHEUS_URL` 을 도달 가능한
인스턴스로 지정하거나 K8s 에 전체 스택을 배포해야 한다. Fail-safe 설계상 offline 표시는
장애가 아니라 정상 폴백이다.
