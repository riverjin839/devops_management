# backend/CLAUDE.md — 백엔드 작업 시 로드

루트 `CLAUDE.md` 의 백엔드 세부. 컬럼 정의 원천은 `backend/app/models/`, 파일 지도는 `CODE_MAP.md`.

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

### Database / Migrations

- Tables are created automatically at startup via `Base.metadata.create_all(bind=engine)` in the `lifespan` context manager (`main.py`).
- Schema additions use a lightweight `_run_migrations()` function that inspects existing columns and runs `ALTER TABLE` as needed. **There is no Alembic migration workflow.**
- **모든 schema 변경은 반드시 `_safe_*` 헬퍼 (`main.py` 의 `_safe_add_column`, `_safe_exec`, `_safe_create_index`) 를 사용**:
  - `_safe_add_column(table, col, type)` → `ALTER TABLE ... ADD COLUMN IF NOT EXISTS ...` + 개별 try/except + 로깅. raw `ALTER` 금지.
  - `_safe_exec(sql, label=)` → `DROP NOT NULL` / `SET NOT NULL` / `ALTER TYPE ... USING` / `ADD CONSTRAINT` / backfill `UPDATE` 처럼 IF NOT EXISTS 가 없는 위험 SQL 격리용.
  - `_safe_create_index(name, table, expr)` → `CREATE INDEX IF NOT EXISTS` 단축.
- 한 마이그레이션이 실패해도 부팅이 막히지 않도록 lifespan 단계(`create_all` / `_run_migrations` / 각 `_seed_*`) 가 try/except 로 격리되어 있다. 부팅 로그에 `migration: ensured X.Y exists` / `migration: ... skipped (사유)` 로 흔적이 남는다.
- On first startup `_seed_default_metric_cards()` inserts 6 default PromQL cards if the `metric_cards` table is empty.

### Environment Variables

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
| `nic-daily-snapshot` | 00:30 | NIC 일 스냅샷 — 노드별 마지막 NIC 보고의 인벤토리 값(본딩/LACP·제조사·ring·채널)을 KST 날짜별 `node_nic_daily_snapshots` 로(같은 날 다시 돌면 덮어씀, 보관 90일은 `log-tables-purge`). K8S MANAGER ▸ NIC 탭의 「변경」 비교 기준 (`services/nic_watch/inventory.take_daily_snapshot`) |
| `service-config-watch-dispatcher` | 매분 | 서비스 구성 변경 감지 — AppSetting `service_config.watch`(기본 5분, 켜기/끄기) 주기가 지난 opt-in(설정 버전이 있는) 클러스터를 `collect_service_config_watch_one` 으로 팬아웃 → 정적 파드·cilium-config K8S API 수집 → `service_config_changes` 변경 이력(containerd·kubelet 파일은 노드 파라미터 에이전트가 보고) |
| `k8s-changes-dispatcher` | 매분 | K8S 리소스 변경 기록 — AppSetting `k8s_changes.settings`(기본 5분, 켜기/끄기·감시 종류·제외 NS·대상 클러스터·보관 일수) 주기가 지난 클러스터를 `collect_k8s_changes_one` 으로 팬아웃 → 감시 종류 LIST·정규화 본문 해시 비교 → `k8s_resource_changes`(첫 수집은 기준점만, 보관 초과분은 `log-tables-purge` 가 정리) |
| `common-services-watch-dispatcher` | 매분 | 공통 서비스(LDAP AD·KEYCLOAK·JENKINS·ARGOCD·NEXUS) 변경 감지 — AppSetting `common_services.watch`(기본 30분, 켜기/끄기) 주기가 지난 `watch_enabled` 인스턴스를 `collect_common_service_one` 으로 팬아웃 → 저장된(암호화) 접속 정보로 배포·앱 설정 수집 → 스냅샷·`common_service_changes` 변경 이력 |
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

#### Adding a New Metric Card Category

Categories are free-form strings stored in `metric_cards.category`. Add new ones as needed — they drive filtering in `GET /api/v1/promql/cards?category=<name>`.

### API Reference

**Base URL**: `http://localhost:8000/api/v1` (local) · `http://<node>:30800/api/v1` (K8s NodePort)

**엔드포인트 시그니처의 원천은 `/docs`(Swagger)다** — 개별 경로·파라미터를 알아야 하면 거기서
확인하거나 해당 라우터 파일을 읽는다. 마운트 목록은 `backend/app/routers/__init__.py`.

대부분의 라우터는 JWT 인증(`_auth` dependency)이 걸려 있고, **비인증 마운트 예외는
`auth`, `auth_oidc`, `auth_ldap`, `auth_signup`, `health`, `check_ingest`, `k8s_exec`, `k9s_ssh`, `node_ssh`, `k8s_events_ingest`,
`observability_ingest`, `node_param_ingest`, `cilium_datapath_ingest`, `daily_report_public`, `external_services_public`, `sheets_collab`** 다
(`*_public` 은 로그인 없는 공개 화면 `/daily-report`·`/external-services` 용 읽기 전용 `/public/...` — 테넌트 바인딩 없는 클러스터만 노출, 화면 설정 공개 방식이 `link` 면 만료 기한 있는 공유 링크 토큰 `?t=` 필요(거절은 403), 판정 `services/public_pages.py`)
(`auth_oidc` 는 SSO 진입·콜백·교환과 공개 설정만 비인증이고 `/auth/oidc/settings*` 는 엔드포인트에 `require_admin` 을 직접 건다. `auth_ldap` 은 설정 엔드포인트뿐이며 전부 `require_admin` 을 직접 건다. `auth_signup` 은 신청 접수·공개 설정만 비인증이고 설정·목록·승인·거절은 `require_admin` 을 직접 건다)
(`k8s_exec`/`k9s_ssh`/`node_ssh`/`sheets_collab` 은 WebSocket 이라 핸들러가 query token 을 직접 검증하고,
`node_ssh` 의 REST `POST /node-ssh/test` 는 엔드포인트에 `require_operator` 를 직접 건다).
앱 헬스 프로브만 `/api/v1` 접두사가 없다 — `GET /health` · `/health/live` · `/health/ready`(DB 확인).

### Database Schema

**컬럼 정의는 `backend/app/models/` 가 원천이다** — 여기에 복제하지 않는다. 아래는 "어느 도메인의
무엇을 어느 모델이 들고 있나"를 찾기 위한 지도다.

#### Core (원조 모니터링)

`clusters`(UUID PK, `status` = healthy/warning/critical) → `daily_check_logs`(점검 1회 = 1행,
서브 결과는 JSONB) · `check_schedules`(구 아침/점심/저녁 — 현재 스케줄링은 check-matrix cron 이
담당) · `addons`(클러스터별 애드온 상태, 환경차는 `config` JSONB) · `metric_cards`(PromQL 카드) ·
`playbooks`(Ansible 실행 정의 + `last_result` JSONB 는 최신 스냅샷, 전체 이력은
`playbook_runs`(D-066, `BatchJobRun` 과 동일 철학의 append-only 실행 로그)).

### Python

- Pydantic v2 (`model_dump()`, not `.dict()`).
- Async route handlers where I/O is involved; sync for DB-only operations via `Depends(get_db)`.
- Services are singletons instantiated at module level (e.g., `agent_service = AIAgentService()`).
- All external service calls must be fail-safe (catch all exceptions, return structured error dict).
- Use `subprocess.run(..., capture_output=True, text=True, timeout=30)` for kubectl calls.

### Troubleshooting

일반적인 원인(DB/Redis 미기동, 포트 충돌 등)은 로그를 보고 판단한다. 아래는 **로그만 봐서는
오해하기 쉬운, 이 환경 고유의 함정**이다 — "버그"로 착각하고 고치려 들지 말 것.

#### Docker Compose 에서 kubectl 점검이 실패한다 — 원인은 kubeconfig, kubectl 아님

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

#### PromQL 카드가 "offline" 로 뜬다 (로컬에선 정상)

`docker-compose.yml` 에 Prometheus 가 포함돼 있지 않다. `PROMETHEUS_URL` 을 도달 가능한
인스턴스로 지정하거나 K8s 에 전체 스택을 배포해야 한다. Fail-safe 설계상 offline 표시는
장애가 아니라 정상 폴백이다.
