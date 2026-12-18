# 백엔드 레퍼런스 — Celery · 헬스 체크 · PromQL 카드

루트 `CLAUDE.md` 에서 옮긴 레퍼런스성 내용. 백엔드 규칙은 `backend/CLAUDE.md`.

## Celery Tasks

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

## Health Check Logic (`services/core_bundle_checker.py`)

`DailyChecker.run_daily_check()` 가 API server / componentstatuses / nodes / kube-system pods 를
순회한다. **종합 상태 우선순위는 `critical` > `warning` > `healthy`** — 하나라도 critical 이면
전체가 critical 이다. 서브 체크 구성은 파일을 읽는다.

## PromQL Metric Cards

`metric_cards` 테이블 행이라 **카드 추가·수정은 코드가 아니라 UI/DB 에서 한다** (UI-First 원칙).
`display_type` 은 `value|gauge|list`, `thresholds` 는 `"warning:70,critical:90"` 형식의 문자열
컬럼이다. 쿼리 실행 엔드포인트와 나머지 컬럼은 `models/metric_card.py` · `routers/promql.py` 참고.

## Adding a New Metric Card Category

Categories are free-form strings stored in `metric_cards.category`. Add new ones as needed — they drive filtering in `GET /api/v1/promql/cards?category=<name>`.
