# backend/CLAUDE.md — 백엔드 작업 시 로드

루트 `CLAUDE.md` 의 백엔드 세부. 컬럼 정의 원천은 `backend/app/models/`, 파일 지도는 `CODE_MAP.md`.

## Tech Stack (백엔드 세부)

- **Backend**: FastAPI + Uvicorn · SQLAlchemy · PostgreSQL · Celery + Redis · httpx(async) ·
  pydantic-settings · Python 3.11.
  - **마이그레이션은 `main.py` 의 `_run_migrations()` 인라인 방식 — Alembic CLI 없음.**
  - K8s 점검은 `subprocess` 의 `kubectl` + `kubernetes` SDK 두 경로를 함께 쓴다.
  - Ollama(로컬 LLM)와 Ansible(`ansible-core` 의 `ansible-playbook` CLI) 은 **optional 의존** — 없어도 앱이 떠야 한다.
- **Node agent(Rust)**: `agents/pep-bpf-agent` — Cilium BPF 맵을 읽기 전용으로 세어 보고하는 DaemonSet 바이너리.
  libbpf/aya 없이 `bpf(2)` 직접 호출(쓰기 명령 없음), HTTP 는 `ureq`+rustls(scratch 이미지). **판정·알람·설정은 백엔드**
  (`services/cilium_datapath/`)에 두고 에이전트는 읽기·요약·전송만 한다 — 운영 중 바꿔야 할 규칙을 바이너리에 넣지 않는다(UI-First).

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

## API Reference

**Base URL**: `http://localhost:8000/api/v1` (local) · `http://<node>:30800/api/v1` (K8s NodePort)

**엔드포인트 시그니처의 원천은 `/docs`(Swagger)다** — 개별 경로·파라미터를 알아야 하면 거기서
확인하거나 해당 라우터 파일을 읽는다. 마운트 목록은 `backend/app/routers/__init__.py`.

대부분의 라우터는 JWT 인증(`_auth` dependency)이 걸려 있고, **비인증 마운트 예외는
`auth`, `auth_oidc`, `auth_token_sso`, `auth_ldap`, `auth_signup`, `health`, `check_ingest`, `k8s_exec`, `k9s_ssh`, `node_ssh`, `k8s_events_ingest`,
`observability_ingest`, `node_param_ingest`, `cilium_datapath_ingest`, `daily_report_public`, `external_services_public`, `sheets_collab`, `mcp`** 다
(`*_public` 은 로그인 없는 공개 화면 `/daily-report`·`/external-services` 용 읽기 전용 `/public/...` — 테넌트 바인딩 없는 클러스터만 노출, 화면 설정 공개 방식이 `link` 면 만료 기한 있는 공유 링크 토큰 `?t=` 필요(거절은 403), 판정 `services/public_pages.py`)
(`auth_oidc`·`auth_token_sso` 는 SSO 진입·콜백·교환과 공개 설정만 비인증이고 `/auth/oidc/settings*`·`/auth/token-sso/settings*` 는 엔드포인트에 `require_admin` 을 직접 건다. `auth_ldap` 은 설정 엔드포인트뿐이며 전부 `require_admin` 을 직접 건다. `auth_signup` 은 신청 접수·공개 설정만 비인증이고 설정·목록·승인·거절은 `require_admin` 을 직접 건다)
(`mcp` 는 `POST /mcp` 가 Bearer MCP 토큰을 직접 확인하고 `/mcp/settings`·`/mcp/tokens` 는 엔드포인트에 `get_current_user`·`require_admin` 을 직접 건다)
(`k8s_exec`/`k9s_ssh`/`node_ssh`/`sheets_collab` 은 WebSocket 이라 핸들러가 query token 을 직접 검증하고,
`node_ssh` 의 REST `POST /node-ssh/test` 는 엔드포인트에 `require_operator` 를 직접 건다).
앱 헬스 프로브만 `/api/v1` 접두사가 없다 — `GET /health` · `/health/live` · `/health/ready`(DB 확인).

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

도메인별 모델 지도(관측·DevOps Manager·유지보수·점검/이벤트·업무·지식·시트·차트메이커·DC 인벤토리·인프라/서비스·
자원 효율화·NS 마이그레이션·외부 노출·플랫폼/자동화·사용자/설정)는 **`docs/BACKEND_REFERENCE.md` §Model Families** 에 있다
— 모델을 찾을 때만 그 절을 읽는다. 그중 코드를 쓸 때 지켜야 하는 규칙만 여기 남긴다:

- **DC 인벤토리**: `dc_devices` 가 서버·스위치 신원·물리 위치의 단일 원본이다. 쓰기는 반드시 `services/dc_inventory/crud.py`
  경유(제약 검증 + 변경 이력이 같은 트랜잭션), 기존 화면과의 값 일치는 `services/dc_inventory/device_registry.py`.
- **접근 범위**: 클러스터 접근 판정은 `services/cluster_access.py`, 업무·지식 행의 nullable `tenant_id`(NULL = 전체 공유)
  판정은 `services/tenant_scope.py`, 백그라운드 실행 동시성 상한은 `services/tenant_concurrency.py` `acquire_run_slot`.

## Python

- Pydantic v2 (`model_dump()`, not `.dict()`).
- Async route handlers where I/O is involved; sync for DB-only operations via `Depends(get_db)`.
- Services are singletons instantiated at module level (e.g., `agent_service = AIAgentService()`).
- All external service calls must be fail-safe (catch all exceptions, return structured error dict).
- Use `subprocess.run(..., capture_output=True, text=True, timeout=30)` for kubectl calls.
