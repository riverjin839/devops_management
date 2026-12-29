# 백엔드 레퍼런스 — Celery · 헬스 체크 · PromQL 카드 · 모델 지도

루트 `CLAUDE.md` 에서 옮긴 레퍼런스성 내용. 백엔드 규칙은 `backend/CLAUDE.md`.

## Celery Tasks

`celery_app.py` 의 `beat_schedule` 엔트리 (전수 — 추가 시 여기도 갱신):

| Beat 엔트리 | 주기 | 역할 |
|---|---|---|
| `log-tables-purge` | 03:20 | 대용량 로그성 테이블 정리 |
| `work-item-due-reminder` | 08:40 | 업무 마감 알림 — 담당자에게 내일 마감·오늘 마감·지연 전환(어제가 기준일) 개인 알림, `dedupe_key` 로 하루 1회 (`services/work_alarms.run_due_reminders`) |
| `user-notify-delivery` | 매분 | 개인 알림 외부 발송 — `external_status=pending` 알림을 사용자 설정(즉시/하루 요약·방해 금지)대로 관리자가 지정한 메일·메신저(webhook) 채널로 (`services/user_notify_delivery.deliver_pending`, AppSetting `user_notify.delivery`) |
| `resource-count-snapshot-dispatcher` | 매분 | 리소스 카운트 스냅샷 디스패치 |
| `inspector-schedule-dispatcher` | 매분 | K8S 인스펙터 정기 실행 — `inspector_schedules` 의 cron(시간대 `BATCH_JOBS_TIMEZONE`) 평가 → 실행 기록을 `queued` 로 만들고 `run_inspector_job` 에 넘긴다. 같은 클러스터의 앞 실행이 있으면 15초마다 다시 시도, 1시간 안에 시작 못 하면 실패로 닫는다 (`services/inspector/schedule.py`) |
| `injector-schedule-dispatcher` | 매분 | K8S 인젝터 정기 실행 — `injector_jobs` 의 cron(시간대 `BATCH_JOBS_TIMEZONE`, 위험 「낮음」만) 평가 → 실행 기록을 `queued` 로 만들고 `run_injector_job` 에 넘긴다. 같은 클러스터의 앞 실행이 있으면 건너뛰고 사유를 남기며, 실패하면 알림 채널로 보낸다 (`services/injector/schedule.py`) |
| `gitlab-sync-poll` | 매분 | GitLab 동기화 — AppSetting `gitlab.sync` 의 확인 주기(기본 5분)가 지난 클러스터의 브랜치와 차이를 다시 세고, 자동 가져오기를 켰으면 승인·병합된 변경을 적용한다(`services/gitlab_sync/service.poll`, D-321) |
| `cluster-build-watch` | 매분 | K8S 구축 — 보고가 끊긴 설치 Job 의 상태를 직접 확인하고, 멈춘 사후 점검을 이어 간다(`services/cluster_build/runs.watch`, D-345) |
| `cluster-item-dispatcher` | 매시 :00 | 클러스터 아이템 점검 |
| `weekly-report-dispatcher` | 매분 | 주간보고 자동 생성·Confluence 게시 (AppSetting cron 평가, 기본 금 17:00) |
| `k8s-efficiency-dispatcher` | 매분 | K8S 자원 효율화 — 클러스터별 cron(AppSetting `k8s_efficiency.schedule`, 기본 10분) 평가 → NS/워크로드 request·usage·quota 샘플 수집 + 추천 생성 + opt-in NS 자동화 팬아웃 |
| `k8s-alloc-rolling-dispatcher` | 매분 | K8S 자원 관리 NS 롤링 갱신 — `K8S_ALLOC_ROLLING`(viewed 기본: 최근 화면을 연 클러스터) 대상 팬아웃 → 대형(namespace 모드) 클러스터의 NS 누적기를 오래된 순으로 시간 예산만큼 다시 수집, 전 NS 가 모이면 개요 스냅샷 게시(`refresh_k8s_alloc_rolling_one`, 클러스터당 Redis 락) |
| `daily-report-rollup` | 00:20 | 일일 리포트 NS 롤업 — 어제·그제 `k8s_ns_samples` 를 NS 일 단위(`k8s_ns_daily_reports`)로 재계산 + 보관 일수(AppSetting `daily_report.settings`) 밖 롤업 삭제 |
| `nic-daily-snapshot` | 00:30 | NIC 일 스냅샷 — 노드별 마지막 NIC 보고의 인벤토리 값(본딩/LACP·제조사·ring·채널)을 KST 날짜별 `node_nic_daily_snapshots` 로(같은 날 다시 돌면 덮어씀, 보관 90일은 `log-tables-purge`). K8S MANAGER ▸ NIC 탭의 「변경」 비교 기준 (`services/nic_watch/inventory.take_daily_snapshot`) |
| `service-config-watch-dispatcher` | 매분 | 서비스 구성 변경 감지 — AppSetting `service_config.watch`(기본 5분, 켜기/끄기) 주기가 지난 opt-in(설정 버전이 있는) 클러스터를 `collect_service_config_watch_one` 으로 팬아웃 → 정적 파드·cilium-config K8S API 수집 → `service_config_changes` 변경 이력(containerd·kubelet 파일은 노드 파라미터 에이전트가 보고) |
| `drop-trace-cleanup` | 5분마다 | TCPDUMP 드롭 추적 정리 — 서버가 죽어 끝맺지 못한 추적을 실패로 닫고, 노드에 남은 추적 파드를 지운다(`services/drop_trace/`) |
| `node-health-judge` | 30초 | 노드 상태 판정 — `services/node_health/judge.py` 가 에이전트 무응답·K8S NotReady·에이전트 없음·커널 기준·메트릭 기준을 대 보고 구간·기록을 남기고 알림을 보낸다(AppSetting `node_health.settings`, 보내기 기본 꺼짐). 에이전트가 하나라도 있는 클러스터만, DB 만 읽는다 |
| `node-health-observe-dispatcher` | 매분 | 위 판정이 쓸 K8S 노드 목록(Ready·생성 시각) — 같은 클러스터를 `observe_node_health_one` 으로 팬아웃 |
| `k8s-changes-dispatcher` | 매분 | K8S 리소스 변경 기록 — AppSetting `k8s_changes.settings`(기본 5분, 켜기/끄기·감시 종류·제외 NS·대상 클러스터·보관 일수) 주기가 지난 클러스터를 `collect_k8s_changes_one` 으로 팬아웃 → 감시 종류 LIST·정규화 본문 해시 비교 → `k8s_resource_changes`(첫 수집은 기준점만, 보관 초과분은 `log-tables-purge` 가 정리) |
| `common-services-watch-dispatcher` | 매분 | 공통 서비스(LDAP AD·KEYCLOAK·JENKINS·ARGOCD·NEXUS·AISTOR) 변경 감지 — AppSetting `common_services.watch`(기본 30분, 켜기/끄기) 주기가 지난 `watch_enabled` 인스턴스를 `collect_common_service_one` 으로 팬아웃 → 저장된(암호화) 접속 정보로 배포·앱 설정 수집 → 스냅샷·`common_service_changes` 변경 이력 |
| `external-services-dispatcher` | 매분 | 외부 서비스(도메인·IP:Port) 정기 수집 — AppSetting `external_services.settings.schedule_cron`(기본 매시) 평가 → `collect_external_services_one`(Service/Ingress 추출 + backend PTR 역조회, 노드 nslookup 결과 캐시는 유지) |
| `llm-ops-report-dispatcher` | 매분 | 운영 점검 리포트 — AppSetting `llm_ops.settings.report_cron`(기본 07:30 Asia/Seoul) 평가 → `run_llm_ops_report`(llm 큐, 설정에 따라 클러스터별 AI 진단 먼저 → 결정적 집계 + LLM 요약 → 전체·클러스터별 리포트, 관리자 앱 알림). 앵커 `llm_ops.state.report_last_run_at` |
| `llm-wiki-sync-dispatcher` | 매분 | LLM 위키 주기 동기화 — `schedule_cron` 이 있는 켜진 소스(git·서버 경로)를 평가 → `sync_llm_wiki_source`(llm 큐, sha 증분·청크·임베딩, 설정 시 위키 초안 제안). 첫 동기화는 화면에서 수동 |

태스크 성격별로 디스패처류(`dispatch_inspector_schedules`,
`dispatch_resource_count_snapshot`, `run_cluster_item_dispatcher`), 수집류(`collect_resource_counts`,
`collect_k8s_efficiency_one` — 태스크 단위 `time_limit=900`), 실행류(`run_inspector_job`, `run_k8s_efficiency_run`(적용/롤백/쿼터/CR 스케일), `run_k8s_efficiency_recommend`, `run_llm_ops_analysis`·`run_llm_ops_report` — 전용 `llm` 큐),
AI/임베딩(`compute_work_item_embedding`, `compute_work_guide_embedding`,
`backfill_embeddings`), 정리류(purge)가 있다 — 전수는 `celery_app.py` 의 `@celery_app.task`.
async 서비스는 `asyncio.new_event_loop()` + `loop.run_until_complete()` 로 브리지한다.

## Health Check Logic (`services/inspector/health.py`)

클러스터 상태는 「상태 반영」을 켠 정기 실행 그룹의 최신 판정으로 정한다(D-319). **우선순위는 `critical` > `warning` > `healthy`** —
실패(심각도 fail)가 하나라도 있으면 critical 이고, 수집 실패는 클러스터 문제로 세지 않는다. `POST /health/check/{id}` 는 애드온만 다시 확인한다.

## PromQL Metric Cards

`metric_cards` 테이블 행이라 **카드 추가·수정은 코드가 아니라 UI/DB 에서 한다** (UI-First 원칙).
`display_type` 은 `value|gauge|list`, `thresholds` 는 `"warning:70,critical:90"` 형식의 문자열
컬럼이다. 쿼리 실행 엔드포인트와 나머지 컬럼은 `models/metric_card.py` · `routers/promql.py` 참고.

## Adding a New Metric Card Category

Categories are free-form strings stored in `metric_cards.category`. Add new ones as needed — they drive filtering in `GET /api/v1/promql/cards?category=<name>`.

## Model Families

`backend/CLAUDE.md` §Database Schema 에서 옮긴 도메인별 모델 지도. **컬럼 정의는 `backend/app/models/` 가 원천이다.**
지켜야 하는 규칙(DC 인벤토리 쓰기 경로·접근 판정)은 `backend/CLAUDE.md` §Additional Model Families 에 남겼다.

이외 모델은 도메인별로 아래처럼 묶인다:

- **관측**: `observability`(`ObservabilityModule`/`ObservabilityMetric`/`ObservabilitySnapshot` — 지표 카탈로그는 DB 행이라 UI 편집 대상). 알람(`alert_events`·`alert_notify_rules`·`alarm_requests`·`alarm_catalog_items`)은 2026-12 에 걷어냈다 — 테이블만 DB 에 남고 모델·코드는 없다
- **DevOps Manager**: `manager_service`(`ManagerAppService` 네임스페이스 단위 앱 서비스 — 라벨 셀렉터 | 직접 고른 리소스·정상 기준(all|half)·담당자, 상태는 저장 없이 조회 때 K8S 로 판정(`services/manager_apps.py`) · `ManagerOsService` 클러스터당 노드 OS 서비스 설정 — 기준 OS·커널·런타임(비우면 노드 다수결)·담당자 · `ManagerDevopsMeta` DevOps 관리 서비스(공통 서비스 인스턴스·Isilon 서버를 (종류, id) 로 가리킴, FK 없음)에 덧붙이는 담당자·Isilon 사용 클러스터)
- **유지보수**: `maintenance_window`(`MaintenanceWindow` — 노드 glob·클러스터 범위, 종료 시각 필수, 알림 억제·일괄 작업 제외 효과. 판정 단일 원본 `services/maintenance.py` — 일괄 작업 대상 선정과 노드 상태 판정(`services/node_health/judge.py`)이 쓴다)
- **노드 상태**: `node_health`(`NodeHealthCluster` 판정 시각·K8S 노드 목록 · `NodeHealthState` 지금 상태와 문제 · `NodeHealthSpan` 상태가 이어진 구간 · `NodeHealthEvent` 발생·악화·완화·복구 기록 — 구간·기록 90일, 백업 제외, D-299)
- **점검/이벤트**: `drop_trace`(`DropTraceRun` TCPDUMP 드롭 추적 1회=1행 — 노드×계층 결과·원본·판정·명령, SSH 자격증명 미저장, 로그성 90일. 설정 AppSetting `drop_trace.settings`), `inspector`(Item/Group/Result 최신 판정/Run 실행 이력/**Schedule** 그룹별 정기 실행 — 클러스터 상태의 원천, D-319), `notification_channel`(`NotificationChannel` 발송 채널 · `NotificationLog` 발송 기록), `check_log`(애드온 확인 이력), `k8s_event`(옛 kubewatch 이벤트 — 수신 제거, 기록만, D-325), `k8s_change`(`K8sResourceState` 감시 리소스의 정규화 본문·해시 — 비교 기준점 캐시(Secret 값은 해시만) · `K8sResourceChange` 변경 1건=1행 created/updated/deleted·경로별 diff·변경 주체(managedFields), 로그성 — 보관 일수 AppSetting `k8s_changes.settings`. 수집·비교 `services/k8s_changes/`), `resource_count`, `config_snapshot`, `os_param_change`, `node_param_watch`(`NodeParamWatchRule` 감시 규칙 — 화면 편집, `cluster_id` NULL=공통 · `NodeParamAgent` 노드 에이전트 마지막 보고 상태 — 로그성. 값 이력은 `config_snapshot`(component `node_params:{node}`)+`os_param_change`), `node_metric`(`NodeMetricSource` 읽기 명령·`NodeMetricDef` 메트릭 정의(꺼낼 값·계산식·기준) — 시드지만 화면 편집, 모든 클러스터 공통 · `NodeMetricState` 노드별 최근 두 보고의 원문·계산값 · `NodeMetricSample` 이력(`history_hours` 뒤 삭제) — 뒤 둘은 로그성. 설정 AppSetting `node_metrics.settings`), `node_inspector`(`NodeInspectCheck` 검사 정의 — 시드지만 DB 행(삭제한 기본 검사는 되살리지 않음), `cluster_id` NULL=공통·클러스터 행이 재정의 · `NodeInspectRun` 실행 1회=1행 — 사실·판정·단계·로그(cmd 줄은 관리자만), 로그성 365일), `inspector`(`InspectorItem` 실행기(bash·ansible·python·k8s_api)별 점검 항목 — 명령 spec JSONB·통과 조건·그룹 키 목록, 시드는 AppSetting `inspector.seeded` · `InspectorGroup` DAY0~3·사용자 그룹 · `InspectorResult` 클러스터×항목 최신 판정 · `InspectorRun` 실행 로그(로그성 365일)), `lifecycle`(`LifecycleClusterState` 클러스터당 단계·담당·전환 이력(행 없음 = 미지정, Day 2 로 봄) — K8S 인스펙터 DAY 전환 게이트가 바꾼다. 옛 `lifecycle_checks`·`_check_results`·`_runs`·`_kinds` 테이블은 부팅 마이그레이션이 DROP), `cilium_datapath`(`CiliumBpfAgent` 노드당 1행 — Rust 에이전트가 보고한 맵·프로그램 요약·커널 기능(파생) · `CiliumDatapathRun` 「지금 수집」 1회=1행, 노드별 로그(로그성 90일)), `node_nic`(`NodeNicState` 노드당 1행 — 에이전트 보고·SSH 수집(`source`)한 인터페이스 상태 + 증가율용 카운터 표본, 판정은 조회 때 `services/nic_watch/analyze.py`. 설정 값은 서비스 구성 `nic:{node}` 스냅샷으로 평탄화 — `services/nic_watch/snapshot.py` · `NodeNicDailySnapshot` 노드×KST 날짜 1행 — 매일 00:30 마지막 보고의 인벤토리 값(ring·채널·드라이버·PCI·본딩/LACP, 카운터 제외), K8S MANAGER ▸ NIC 탭 「변경」 비교 기준, 로그성 90일 — `services/nic_watch/inventory.py`), `service_config`(`ServiceConfigItem` 서비스별 관리 대상 설정 · `ServiceConfigRule` 의존 규칙(recommend/require/impact, rule_type 고정 집합) — 둘 다 시드지만 DB 행 · `ServiceConfigGroup` 노드 그룹(glob, 처음 일치 그룹 하나) · `ServiceConfigVersion` 클러스터·서비스·그룹별 설정 버전(imported/saved/superseded/applied, 그룹 버전은 재정의 값만, `group_id` NULL=기본. `files` JSONB = CONTAINERD certs.d `<레지스트리>/hosts.toml`·인증서(개인 키 제외, NULL=관리 안 함, 그룹은 재정의 레지스트리만) — `services/service_config/registry_hosts.py`) · `ServiceConfigApplyRun` 적용 실행 이력(9개 서비스(NIC 포함), 노드별 결과·로그, SSH 자격증명 미저장, 로그성 365일) · `ServiceConfigChange` 비 LINUX 서비스 노드 설정 값 변경 1건=1행(source agent·k8s_api·ssh·apply, 로그성 400일 — 변경 감지는 `services/service_config/watch.py`). 현재 노드 값은 `config_snapshot` 에서 읽는다)
- **클러스터별 정의·GitLab**: `cluster_definition`(`ClusterDefinitionOverride` — 공통 정의와 다른 값만, `mode` patch\|own\|off, 클러스터 삭제 시 함께 삭제), `gitlab_sync`(`GitlabSyncState` 클러스터 브랜치·마지막으로 같았던 해시·적용한 커밋 · `GitlabSyncRequest` PEP 가 만든 MR 과 요청자) — D-321
- **K8S 구축**: `cluster_build`(`ClusterBuild` 클러스터별 브랜치·파일 위치·Kubespray 버전·준비 중 여부 · `ClusterBuildRun` 작업 1건 — 커밋·MR·점검 결과 사본·단계·저장 확인, 클러스터를 지워도 남음 · `ClusterBuildLog` 단계별 압축 로그 · `ClusterBuildProbe` 실행 클러스터 준비·접속 확인 1건)
- **업무 관리**: `work_item`(+`work_item_comment`/`work_item_time_block`/`work_item_custom_field`), `project`, `workflow` — `work_items.embedding` 은 pgvector
- **지식**: `work_guide`(pgvector `embedding` · 축 `doc_type`·`service_key` · 공개 범위 `visibility`·`show_author`·`created_by` · 업무 연결 `work_item_id` — D-287·D-288·D-292), `doc_hub`(`DocTemplate` 파트 템플릿 · `WorkGuideVersion` 저장 스냅샷(문서당 50) · `WorkGuideComment` · `DocProposal` LLM 정리 초안(승인해야 문서), 설정 AppSetting `doc_hub` — D-290~D-294), `voc_post`, `notice`(`Notice` 공지 — 구분 안내|점검|장애·고정·대상, 첫 화면 롤링 공지), `reaction`, `llm_ops`(LLM 위키 `LlmWikiSource`(git|path|upload, 자격증명은 `credential_ref` 참조만)·`LlmWikiDocument`·`LlmWikiChunk`(헤딩 경로·줄 범위·pgvector)·`LlmWikiPage`(승인본·버전 이력)·`LlmWikiProposal`(LLM 초안·해결 이슈 환류 — 관리자 승인) · K8S LLM OPS `LlmOpsRun`(분석·리포트·위키 동기화 실행 로그, 로그성)·`LlmOpsFinding`(클러스터×fingerprint 이슈 — 상태·조치 단계·인용)·`LlmOpsReport`(scope `all`|클러스터 × 날짜, 집계는 코드·서술은 LLM). 설정 AppSetting `llm_ops.settings`), `assistant`(DEVOPS AI ASSISTANT `AssistantSkill` 기능(스킬) — 범위 me|project|all·도구 목록·지침(쓰기 동사 금지)·버전, 시드지만 DB 행(지운 시드는 되살리지 않음 — AppSetting `assistant.seeded`) · `AssistantSkillVersion` 저장마다 스냅샷 · `AssistantProject` 지침·지식·기본 범위·기본 기능. 대화는 `agent_conversations`(+`project_id`) · 조사 과정은 `agent_messages.steps` · 답을 만든 기능·답 평가는 `agent_messages.skill_id`·`feedback*`)
- **시트**: `sheet`(`SheetDoc` 문서 — 출처 pep|xlsx|csv·호환 경고·`version`(저장 충돌 판정)·nullable `tenant_id` · `SheetTab` 시트 탭 — 셀·서식 표·열 너비·행 높이·병합·틀 고정 JSONB ·`extras` JSONB(조건부 서식·유효성·메모·필터·숨김·인쇄 영역·차트) · `SheetVersion` 저장마다 스냅샷(문서당 최근 50개) · `SheetOriginalPart` 가져온 xlsx 원본(차트·그림·VBA 보관 — 내보낼 때 되살림, 로그성). 정의된 이름은 `sheet_docs.names`)
- **차트메이커**: `chart_maker`(`ChartMakerChart` 차트 스펙 JSONB(키 원형 보존)·`cluster_id`(문서 차트는 NULL, 클러스터 삭제 시 NULL)·`version`(저장 충돌 판정) · `ChartMakerVersion` 저장마다 스냅샷 + 메모(차트당 최근 100개))
- **DC 인벤토리**: `dc_inventory`(`DcSite`→`DcHall`→`DcRackRow`→`DcRack`, `DcDeviceType`/`DcDevice`, `DcInterface`, `DcCable`, `DcVrf`/`DcPrefix`/`DcIpAddress`/`DcAsn`, 토폴로지용 `DcZoneCluster`(구간 ↔ K8s 클러스터)·`DcLink`(패브릭 계층 논리 연결)·`DcCanvasPosition`(캔버스 좌표), `DcChangeLog` — 변경 1건=1행 append-only(`LOG_TABLES`, 무기한 보존)). **`dc_devices` 가 서버·스위치 신원·물리 위치의 단일 원본**이고 `node_server_specs.device_id`·`infra_nodes.device_id` 가 가리킨다. 쓰기는 반드시 `services/dc_inventory/crud.py` 경유(제약 검증 + 변경 이력이 같은 트랜잭션), 기존 화면과의 값 일치는 `services/dc_inventory/device_registry.py`. 설계·결정은 `docs/dc-inventory/DESIGN.md`
- **인프라/서비스**: `infra_node`, `node_server_spec`, `management_server`, `isilon_server`, `service_entry`, `service_category`, `topology_audit_log`, `lake_service`, `lake_service_type`, `cluster_item`, `cluster_custom_field`, `common_service`(`CommonServiceInstance` 호스팅 k8s|podman|external + 서비스별 `params` · `CommonServiceCredential` 접속 정보 — `secret` EncryptedText, 백업 기본 마스킹 · `CommonServiceLink` 사용 클러스터 · `CommonServiceSnapshot`/`CommonServiceChange`/`CommonServiceRun` — 로그성 400/400/365일)
- **자원 효율화**: `k8s_efficiency`(`K8sNamespaceSample`/`K8sWorkloadSample` — Celery 수집 시계열(로그성, `LOG_TABLES`+`log_retention_service` 보존 400일/8일), `K8sRightsizeRecommendation`(컨테이너 request 축소 추천, 재생성 시 open→superseded), `K8sNamespacePolicy`(NS opt-in: auto_rightsize/quota_elastic/`custom_targets` CR 어댑터), `K8sEfficiencyRun`(수집·적용·롤백·쿼터 실행 로그 — steps/log_lines 단계별 커밋, 365일), `K8sNsDailyReport`(일일 리포트 NS 일 롤업 — 보관 일수는 AppSetting `daily_report.settings`)). 전역 기본값·수집 스케줄은 `AppSetting` `k8s_efficiency.policy_defaults` / `k8s_efficiency.schedule`
- **NS 마이그레이션**: `ns_migration`(`NsMigrationProfile` — 소스/타깃·종류·치환 규칙 프리셋, `NsMigrationRun` — 계획/적용 실행 로그(steps·log_lines·리소스별 diff, 로그성 365일))
- **외부 노출**: `external_service`(`ExternalServiceSnapshot` — 클러스터당 1행, 외부 엔드포인트 목록 + IP→도메인 `ptr_cache`. 공개 화면은 이 행만 읽는다 · `ExternalServiceChange` — 수집마다 직전 대비 새로 열림/사라짐 1건=1행, 로그성), `public_share`(`PublicShareLink` — 공개 화면 공유 링크, 토큰은 SHA-256 해시만)
- **플랫폼/자동화**: `ansible_adhoc`(`AnsibleAdhocRun` — 클러스터 콘솔 ▸ Ansible 모듈 1회 실행 기록, `PlaybookRun` 과 같은 진행·취소 모양 + 호스트별 출력, 인자는 가려 저장, 로그성 365일. 프리셋·조회 모듈은 AppSetting `ansible_console.settings`), `ansible_assets`, `executable_script`(+`executable_script_version` — DB 저장·버전관리되는 Python/Ansible/Shell 스크립트 자산, `/scripts` 화면. `current_version_id` 는 `executable_script_versions` 를 순환 참조하는 FK 라 `use_alter=True` 로 생성됨에 유의)
- **사용자/설정**: `user`, `signup_request`(가입 신청 — 승인 시 `users` 행 생성, 비밀번호 해시는 승인 뒤 삭제·백업 마스킹), `user_setting`, `user_jira_credential`, `user_notification`(`UserNotification` — 받는 사람은 `recipient_user_id`(users.id) 로 판정, 예전 행만 username·사번·유일한 이름 문자열 매칭 · `UserNotificationPref` 사용자별 알림 종류×채널(앱/메일/메신저)·요약·방해 금지 · `WorkAlarmDismissal` 일정 알람 '오늘 그만 보기'(로그성 30일). 일정 알람(지연·오늘·내일 마감)은 행 없이 `services/work_alarms.py` 가 판정), `app_setting`, `audit_log`, `system_error_log`(요청 ID 별 서버 오류 — 처리 안 된 예외·5xx, 로그성 30일), `saved_script`(bulk-exec 재사용 사용자별 bash/python 스크립트), `ssh_favorite`(`SshFavoriteCommand` — SSH 터미널 즐겨찾기 명령, 사용자별·기본 명령 시드, 기본 명령 삭제는 `hidden`), `tenant`(`Tenant`/`TenantMember`/`ClusterBinding` — 클러스터 opt-in 격리. `ClusterUserGrant` 는 사용자 직접 지정(none/read/operate) — 테넌트보다 우선, read/operate 지정이 있는 클러스터도 제한된 클러스터가 된다. `ClusterRoleGrant` 는 역할(operator·viewer) 단위 지정 — 사용자 직접 지정 다음·테넌트보다 앞, 클러스터를 제한하지 않는다. 바인딩 있는 클러스터는 바인딩된 테넌트 멤버에게만 보이고(read) 실행·변경은 operate 멤버만, 판정 `services/cluster_access.py`. 업무·지식 4개 테이블(`projects`/`work_items`/`work_guides`/`ops_notes`)과 `metric_cards` 의 nullable `tenant_id` 도 같은 멤버십으로 공유 범위를 정한다 — NULL = 전체 공유, 판정 `services/tenant_scope.py`. `tenants.llm_routing` 은 멤버의 사용자 요청 LLM 호출(Agent 채팅) 라우팅 오버라이드 — `services/llm/service.py` `llm_tenant_context`. `tenants.max_concurrent_runs` 는 소유 클러스터 대상 백그라운드 실행(배치잡·효율화 적용) 동시성 상한 — Redis 슬롯, `services/tenant_concurrency.py` `acquire_run_slot`. `audit_logs.tenant_id`/`tenant_name` 은 행의 귀속 테넌트(FK 없음, 이름 스냅샷) — `services/audit_logger.py` `_resolve_tenant`)
