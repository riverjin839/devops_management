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
`observability_ingest`, `node_param_ingest`, `cilium_datapath_ingest`, `daily_report_public`, `external_services_public`, `sheets_collab`** 다
(`*_public` 은 로그인 없는 공개 화면 `/daily-report`·`/external-services` 용 읽기 전용 `/public/...` — 테넌트 바인딩 없는 클러스터만 노출, 화면 설정 공개 방식이 `link` 면 만료 기한 있는 공유 링크 토큰 `?t=` 필요(거절은 403), 판정 `services/public_pages.py`)
(`auth_oidc`·`auth_token_sso` 는 SSO 진입·콜백·교환과 공개 설정만 비인증이고 `/auth/oidc/settings*`·`/auth/token-sso/settings*` 는 엔드포인트에 `require_admin` 을 직접 건다. `auth_ldap` 은 설정 엔드포인트뿐이며 전부 `require_admin` 을 직접 건다. `auth_signup` 은 신청 접수·공개 설정만 비인증이고 설정·목록·승인·거절은 `require_admin` 을 직접 건다)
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

이외 모델은 도메인별로 아래처럼 묶인다:

- **관측**: `observability`(`ObservabilityModule`/`ObservabilityMetric`/`ObservabilitySnapshot` — 지표 카탈로그는 DB 행이라 UI 편집 대상). 알람(`alert_events`·`alert_notify_rules`·`alarm_requests`·`alarm_catalog_items`)은 2026-12 에 걷어냈다 — 테이블만 DB 에 남고 모델·코드는 없다
- **DevOps Manager**: `manager_service`(`ManagerAppService` 네임스페이스 단위 앱 서비스 — 라벨 셀렉터 | 직접 고른 리소스·정상 기준(all|half)·담당자, 상태는 저장 없이 조회 때 K8S 로 판정(`services/manager_apps.py`) · `ManagerOsService` 클러스터당 노드 OS 서비스 설정 — 기준 OS·커널·런타임(비우면 노드 다수결)·담당자 · `ManagerDevopsMeta` DevOps 관리 서비스(공통 서비스 인스턴스·Isilon 서버를 (종류, id) 로 가리킴, FK 없음)에 덧붙이는 담당자·Isilon 사용 클러스터)
- **유지보수**: `maintenance_window`(`MaintenanceWindow` — 노드 glob·클러스터 범위, 종료 시각 필수, 알림 억제·일괄 작업 제외 효과. 판정 단일 원본 `services/maintenance.py` — `alert_router.apply_notification` 이 억제(`skipped_maintenance`)에 쓴다)
- **점검/이벤트**: `check_matrix`(Item/Schedule/Result/ResultLog/**Run**=수행 로그 — 스키마 상세·운영 특성은 `docs/CHECK_MATRIX_GUIDE.md` §DB 구조), `check_definitions`, `ops_check`, `check_log`, `k8s_event`, `k8s_change`(`K8sResourceState` 감시 리소스의 정규화 본문·해시 — 비교 기준점 캐시(Secret 값은 해시만) · `K8sResourceChange` 변경 1건=1행 created/updated/deleted·경로별 diff·변경 주체(managedFields), 로그성 — 보관 일수 AppSetting `k8s_changes.settings`. 수집·비교 `services/k8s_changes/`), `resource_count`, `config_snapshot`, `os_param_change`, `node_param_watch`(`NodeParamWatchRule` 감시 규칙 — 화면 편집, `cluster_id` NULL=공통 · `NodeParamAgent` 노드 에이전트 마지막 보고 상태 — 로그성. 값 이력은 `config_snapshot`(component `node_params:{node}`)+`os_param_change`), `node_inspector`(`NodeInspectCheck` 검사 정의 — 시드지만 DB 행(삭제한 기본 검사는 되살리지 않음), `cluster_id` NULL=공통·클러스터 행이 재정의 · `NodeInspectRun` 실행 1회=1행 — 사실·판정·단계·로그(cmd 줄은 관리자만), 로그성 365일), `inspector`(`InspectorItem` 실행기(bash·ansible·python·k8s_api)별 점검 항목 — 명령 spec JSONB·통과 조건·그룹 키 목록, 시드는 AppSetting `inspector.seeded` · `InspectorGroup` DAY0~3·사용자 그룹 · `InspectorResult` 클러스터×항목 최신 판정 · `InspectorRun` 실행 로그(로그성 365일)), `lifecycle`(`LifecycleClusterState` 클러스터당 단계·담당·전환 이력(행 없음 = 미지정, Day 2 로 봄) — K8S 인스펙터 DAY 전환 게이트가 바꾼다. 옛 `lifecycle_checks`·`_check_results`·`_runs`·`_kinds` 테이블은 부팅 마이그레이션이 DROP), `cilium_datapath`(`CiliumBpfAgent` 노드당 1행 — Rust 에이전트가 보고한 맵·프로그램 요약·커널 기능(파생) · `CiliumDatapathRun` 「지금 수집」 1회=1행, 노드별 로그(로그성 90일)), `node_nic`(`NodeNicState` 노드당 1행 — 에이전트 보고·SSH 수집(`source`)한 인터페이스 상태 + 증가율용 카운터 표본, 판정은 조회 때 `services/nic_watch/analyze.py`. 설정 값은 서비스 구성 `nic:{node}` 스냅샷으로 평탄화 — `services/nic_watch/snapshot.py` · `NodeNicDailySnapshot` 노드×KST 날짜 1행 — 매일 00:30 마지막 보고의 인벤토리 값(ring·채널·드라이버·PCI·본딩/LACP, 카운터 제외), K8S MANAGER ▸ NIC 탭 「변경」 비교 기준, 로그성 90일 — `services/nic_watch/inventory.py`), `service_config`(`ServiceConfigItem` 서비스별 관리 대상 설정 · `ServiceConfigRule` 의존 규칙(recommend/require/impact, rule_type 고정 집합) — 둘 다 시드지만 DB 행 · `ServiceConfigGroup` 노드 그룹(glob, 처음 일치 그룹 하나) · `ServiceConfigVersion` 클러스터·서비스·그룹별 설정 버전(imported/saved/superseded/applied, 그룹 버전은 재정의 값만, `group_id` NULL=기본. `files` JSONB = CONTAINERD certs.d `<레지스트리>/hosts.toml`·인증서(개인 키 제외, NULL=관리 안 함, 그룹은 재정의 레지스트리만) — `services/service_config/registry_hosts.py`) · `ServiceConfigApplyRun` 적용 실행 이력(9개 서비스(NIC 포함), 노드별 결과·로그, SSH 자격증명 미저장, 로그성 365일) · `ServiceConfigChange` 비 LINUX 서비스 노드 설정 값 변경 1건=1행(source agent·k8s_api·ssh·apply, 로그성 400일 — 변경 감지는 `services/service_config/watch.py`). 현재 노드 값은 `config_snapshot` 에서 읽는다)
- **업무 관리**: `work_item`(+`work_item_comment`/`work_item_time_block`/`work_item_custom_field`), `sprint`, `project`, `workflow` — `work_items.embedding` 은 pgvector
- **지식**: `ontology`, `mindmap`, `work_guide`(pgvector `embedding`), `ops_note`, `voc_post`, `notice`(`Notice` 공지 — 구분 안내|점검|장애·고정·대상, 첫 화면 롤링 공지), `command_entry`, `reaction`, `trend`, `llm_ops`(LLM 위키 `LlmWikiSource`(git|path|upload, 자격증명은 `credential_ref` 참조만)·`LlmWikiDocument`·`LlmWikiChunk`(헤딩 경로·줄 범위·pgvector)·`LlmWikiPage`(승인본·버전 이력)·`LlmWikiProposal`(LLM 초안·해결 이슈 환류 — 관리자 승인) · K8S LLM OPS `LlmOpsRun`(분석·리포트·위키 동기화 실행 로그, 로그성)·`LlmOpsFinding`(클러스터×fingerprint 이슈 — 상태·조치 단계·인용)·`LlmOpsReport`(scope `all`|클러스터 × 날짜, 집계는 코드·서술은 LLM). 설정 AppSetting `llm_ops.settings`), `assistant`(DEVOPS AI ASSISTANT `AssistantSkill` 기능(스킬) — 범위 me|project|all·도구 목록·지침(쓰기 동사 금지)·버전, 시드지만 DB 행(지운 시드는 되살리지 않음 — AppSetting `assistant.seeded`) · `AssistantSkillVersion` 저장마다 스냅샷 · `AssistantProject` 지침·지식·기본 범위·기본 기능. 대화는 `agent_conversations`(+`project_id`) · 조사 과정은 `agent_messages.steps` · 답을 만든 기능·답 평가는 `agent_messages.skill_id`·`feedback*`)
- **시트**: `sheet`(`SheetDoc` 문서 — 출처 pep|xlsx|csv·호환 경고·`version`(저장 충돌 판정)·nullable `tenant_id` · `SheetTab` 시트 탭 — 셀·서식 표·열 너비·행 높이·병합·틀 고정 JSONB ·`extras` JSONB(조건부 서식·유효성·메모·필터·숨김·인쇄 영역·차트) · `SheetVersion` 저장마다 스냅샷(문서당 최근 50개) · `SheetOriginalPart` 가져온 xlsx 원본(차트·그림·VBA 보관 — 내보낼 때 되살림, 로그성). 정의된 이름은 `sheet_docs.names`)
- **차트메이커**: `chart_maker`(`ChartMakerChart` 차트 스펙 JSONB(키 원형 보존)·`cluster_id`(문서 차트는 NULL, 클러스터 삭제 시 NULL)·`version`(저장 충돌 판정) · `ChartMakerVersion` 저장마다 스냅샷 + 메모(차트당 최근 100개))
- **DC 인벤토리**: `dc_inventory`(`DcSite`→`DcHall`→`DcRackRow`→`DcRack`, `DcDeviceType`/`DcDevice`, `DcInterface`, `DcCable`, `DcVrf`/`DcPrefix`/`DcIpAddress`/`DcAsn`, 토폴로지용 `DcZoneCluster`(구간 ↔ K8s 클러스터)·`DcLink`(패브릭 계층 논리 연결)·`DcCanvasPosition`(캔버스 좌표), `DcChangeLog` — 변경 1건=1행 append-only(`LOG_TABLES`, 무기한 보존)). **`dc_devices` 가 서버·스위치 신원·물리 위치의 단일 원본**이고 `node_server_specs.device_id`·`infra_nodes.device_id` 가 가리킨다. 쓰기는 반드시 `services/dc_inventory/crud.py` 경유(제약 검증 + 변경 이력이 같은 트랜잭션), 기존 화면과의 값 일치는 `services/dc_inventory/device_registry.py`. 설계·결정은 `docs/dc-inventory/DESIGN.md`
- **인프라/서비스**: `infra_node`, `node_server_spec`, `management_server`, `isilon_server`, `service_entry`, `service_category`, `service_topology`, `topology_audit_log`, `lake_service`, `lake_service_type`, `cluster_item`, `cluster_custom_field`, `common_service`(`CommonServiceInstance` 호스팅 k8s|podman|external + 서비스별 `params` · `CommonServiceCredential` 접속 정보 — `secret` EncryptedText, 백업 기본 마스킹 · `CommonServiceLink` 사용 클러스터 · `CommonServiceSnapshot`/`CommonServiceChange`/`CommonServiceRun` — 로그성 400/400/365일)
- **자원 효율화**: `k8s_efficiency`(`K8sNamespaceSample`/`K8sWorkloadSample` — Celery 수집 시계열(로그성, `LOG_TABLES`+`log_retention_service` 보존 400일/8일), `K8sRightsizeRecommendation`(컨테이너 request 축소 추천, 재생성 시 open→superseded), `K8sNamespacePolicy`(NS opt-in: auto_rightsize/quota_elastic/`custom_targets` CR 어댑터), `K8sEfficiencyRun`(수집·적용·롤백·쿼터 실행 로그 — steps/log_lines 단계별 커밋, 365일), `K8sNsDailyReport`(일일 리포트 NS 일 롤업 — 보관 일수는 AppSetting `daily_report.settings`)). 전역 기본값·수집 스케줄은 `AppSetting` `k8s_efficiency.policy_defaults` / `k8s_efficiency.schedule`
- **NS 마이그레이션**: `ns_migration`(`NsMigrationProfile` — 소스/타깃·종류·치환 규칙 프리셋, `NsMigrationRun` — 계획/적용 실행 로그(steps·log_lines·리소스별 diff, 로그성 365일))
- **외부 노출**: `external_service`(`ExternalServiceSnapshot` — 클러스터당 1행, 외부 엔드포인트 목록 + IP→도메인 `ptr_cache`. 공개 화면은 이 행만 읽는다 · `ExternalServiceChange` — 수집마다 직전 대비 새로 열림/사라짐 1건=1행, 로그성), `public_share`(`PublicShareLink` — 공개 화면 공유 링크, 토큰은 SHA-256 해시만)
- **플랫폼/자동화**: `ansible_adhoc`(`AnsibleAdhocRun` — 클러스터 콘솔 ▸ Ansible 모듈 1회 실행 기록, `PlaybookRun` 과 같은 진행·취소 모양 + 호스트별 출력, 인자는 가려 저장, 로그성 365일. 프리셋·조회 모듈은 AppSetting `ansible_console.settings`), `batch_job`(+`execution_mode`/`script_id`/`script_version_id` — Phase 2, "script" 모드 잡은 이 FK 로 스크립트를 참조), `bottleneck_run`, `ansible_assets`, `executable_script`(+`executable_script_version` — DB 저장·버전관리되는 Python/Ansible/Shell 스크립트 자산, `/scripts` 화면. `batch_job.script_id` 가 참조 중이면 스크립트 삭제가 409 로 막힌다(`check_matrix_item` 연동은 아직 없음, Phase 3 예정). `current_version_id` 는 `executable_script_versions` 를 순환 참조하는 FK 라 `use_alter=True` 로 생성됨에 유의)
- **사용자/설정**: `user`, `signup_request`(가입 신청 — 승인 시 `users` 행 생성, 비밀번호 해시는 승인 뒤 삭제·백업 마스킹), `user_setting`, `user_jira_credential`, `user_notification`(`UserNotification` — 받는 사람은 `recipient_user_id`(users.id) 로 판정, 예전 행만 username·사번·유일한 이름 문자열 매칭 · `UserNotificationPref` 사용자별 알림 종류×채널(앱/메일/메신저)·요약·방해 금지 · `WorkAlarmDismissal` 일정 알람 '오늘 그만 보기'(로그성 30일). 일정 알람(지연·오늘·내일 마감)은 행 없이 `services/work_alarms.py` 가 판정), `app_setting`, `audit_log`, `system_error_log`(요청 ID 별 서버 오류 — 처리 안 된 예외·5xx, 로그성 30일), `saved_script`(bulk-exec 재사용 사용자별 bash/python 스크립트), `ssh_favorite`(`SshFavoriteCommand` — SSH 터미널 즐겨찾기 명령, 사용자별·기본 명령 시드, 기본 명령 삭제는 `hidden`), `tenant`(`Tenant`/`TenantMember`/`ClusterBinding` — 클러스터 opt-in 격리. `ClusterUserGrant` 는 사용자 직접 지정(none/read/operate) — 테넌트보다 우선, read/operate 지정이 있는 클러스터도 제한된 클러스터가 된다. `ClusterRoleGrant` 는 역할(operator·viewer) 단위 지정 — 사용자 직접 지정 다음·테넌트보다 앞, 클러스터를 제한하지 않는다. 바인딩 있는 클러스터는 바인딩된 테넌트 멤버에게만 보이고(read) 실행·변경은 operate 멤버만, 판정 `services/cluster_access.py`. 업무·지식 5개 테이블(`projects`/`work_items`/`work_guides`/`ops_notes`/`mindmaps`)과 `metric_cards` 의 nullable `tenant_id` 도 같은 멤버십으로 공유 범위를 정한다 — NULL = 전체 공유, 판정 `services/tenant_scope.py`. `tenants.llm_routing` 은 멤버의 사용자 요청 LLM 호출(Agent 채팅) 라우팅 오버라이드 — `services/llm/service.py` `llm_tenant_context`. `tenants.max_concurrent_runs` 는 소유 클러스터 대상 백그라운드 실행(배치잡·운영 점검·매트릭스 일괄 수행·심층 점검·효율화 적용) 동시성 상한 — Redis 슬롯, `services/tenant_concurrency.py` `acquire_run_slot`. `audit_logs.tenant_id`/`tenant_name` 은 행의 귀속 테넌트(FK 없음, 이름 스냅샷) — `services/audit_logger.py` `_resolve_tenant`)


## Python

- Pydantic v2 (`model_dump()`, not `.dict()`).
- Async route handlers where I/O is involved; sync for DB-only operations via `Depends(get_db)`.
- Services are singletons instantiated at module level (e.g., `agent_service = AIAgentService()`).
- All external service calls must be fail-safe (catch all exceptions, return structured error dict).
- Use `subprocess.run(..., capture_output=True, text=True, timeout=30)` for kubectl calls.
