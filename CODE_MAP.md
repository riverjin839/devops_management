# CODE_MAP.md

빠른 탐색용 맵. 자세한 아키텍처는 [CLAUDE.md](./CLAUDE.md), 화면별 명세는 [docs/SCREENS.md](docs/SCREENS.md) 참고.

AI 어시스턴트 + 사람 개발자용 — 기능 → 파일 경로와 자주 하는 작업 레시피만 간결히.

> **동기화 검사**: CI 의 `docs-sync` job 이 `scripts/docs/check_docs_sync.py` 로
> 모든 라우터(`backend/app/routers/*.py`)와 페이지(`frontend/src/pages/*.tsx`)가
> 이 파일에 기재되어 있는지 검사한다. 파일 추가 시 해당 도메인 표에 한 줄 추가할 것.

---

## 📍 Feature → Files (핵심 매핑)

### 클러스터 관리
| 기능 | 백엔드 | 프론트엔드 |
|---|---|---|
| CRUD + 연결검증 + kubeconfig | `backend/app/routers/clusters.py` | `frontend/src/pages/ClusterManagePage.tsx` · `frontend/src/components/cluster-manage/` |
| 수정 페이지 (탭: 노드/CIDR/기타) | — (추이 노드 라벨 `clusters.trend_node_label` — `schemas/cluster.py` `TREND_NODE_LABEL_PATTERN`) | `frontend/src/pages/ClusterMetaFormPage.tsx` ("추이 노드 라벨 (선택)") |
| kubeconfig 뷰/편집 모달 | `GET/PUT /clusters/{id}/kubeconfig` | `frontend/src/components/dashboard/KubeconfigEditModal.tsx` |
| **대상 K8s ApiClient (공용 풀)** | `backend/app/services/k8s_client_pool.py` — `get_api_client(cluster)`/`get_api_client_for_path(path)`(클러스터별 캐시·기본 타임아웃·read 재시도 0·exec stream 스레드 격리), `get_incluster_api_client()`(관리 클러스터), `new_api_client(path)`(1회성). kubeconfig 해석은 `services/kubeconfig.py` | — |
| **대상 apiserver 동시 호출 상한** | `backend/app/services/k8s_concurrency.py`(`cluster_slots` — apiserver host 별 Redis ZSET 세마포어, `HardenedApiClient` 의 모든 요청이 자동 경유) · 대상 클러스터 APF 매니페스트 `deploy/k8s/target-cluster/pep-apf.yaml` · 가이드 `docs/K8S_APISERVER_PROTECTION.md` | — |
| **K8s 목록 성능 헬퍼** | `backend/app/services/k8s_raw.py`(`raw_call` — `_preload_content=False` 로 받아 `K8sObj` 로 typed 모델처럼 읽기, 역직렬화 생략) · `services/swr_cache.py`(`SWRCache` — fresh/stale SWR + single-flight + Redis 세대 무효화 `bump(group)`) · `services/k8s_list_cache.py`(`list_cache` 인스턴스 — 그룹 키는 apiserver host, 풀 클라이언트 쓰기 시 `note_write` 자동 무효화, 풀 우회 쓰기용 `invalidate_kubeconfig(path)`) | — |
| 자동 업데이트 (k8s API) | `POST /clusters/{id}/auto-update` (clusters.py) | `clustersApi.autoUpdate` in `api.ts` |
| 컴포넌트 버전/설정 스냅샷 수집 (화면은 서비스 구성 — 옛 `/versions` 화면은 2026-11-23 삭제) | `backend/app/routers/versions.py`(`collect-*` — 서비스 구성·점검 snapshot 경로가 읽음. `versions/current·history·diff·export.csv·graph`·`collect-minio` 는 프론트 호출처 없음) · model: `backend/app/models/config_snapshot.py` | `frontend/src/pages/ServiceConfigPage.tsx`(`versionsApi.collect`) · 수집 모달 `components/versions/` |
| SSH 수집 실시간 스트림 (D-135) | `POST /clusters/{id}/collect-{etcd-systemd,kernel-params,kubelet-config,kubeadm-certs,node-nics}/stream` in `versions.py`(`_collect_emit` ContextVar — 동기 엔드포인트와 같은 함수) · SSE 공용 `backend/app/services/sse.py`(`stream_async_job`) | `components/versions/*Modal.tsx` → `streamLogged` + `versionsCollectStreamUrl` |
| **실행 명령 추적 (관리자 "로그 보기" 의 CMD 줄)** | `backend/app/services/command_trace.py` — `record`(SSH·SFTP·파드 exec 길목) + `install`(`subprocess.Popen` 감사 훅) + `bind`/`bind_log`/`bind_stream`/`collecting`(ContextVar sink) + `CommandTraceMiddleware`(관리자 단건 응답 헤더 `X-PEP-Commands`) + `ContextThreadPoolExecutor`(main.py lifespan 기본 executor) + `visible_lines`(DB 로그 조회 시 비관리자 제외). SSE 연결: `services/sse.py` `stream_async_job` · `infra_nodes._stream_job` · `clusters` 연결 검증 · `bottleneck` | `frontend/src/lib/commandTrace.ts`(axios 인터셉터 → `useRunLog`) · `RunLogPanel` 「명령」 토글(`stores/logWindowStore.ts` `showCommands`) |
| 노드 일괄 SSH/SCP 실행 | `backend/app/routers/bulk_exec.py` + `backend/app/services/ssh_runner.py` (paramiko) + `services/script_wrap.py`(python 스크립트 → heredoc 래핑) | `frontend/src/pages/BulkExecPage.tsx` |
| 클러스터 노드 목록 조회 (선택용) | `GET /clusters/{id}/node-list` in `bulk_exec.py` | `bulkExecApi.nodeList` |
| SSH 터미널 즐겨찾기 명령(사용자별 서버 저장, 기본 = 옛 커널 파라미터 프리셋) | `backend/app/routers/ssh_favorites.py` + `models/ssh_favorite.py`(`SshFavoriteCommand`) + `services/ssh_favorites.py`(`PRESETS`·시드·기본값 복원) | `components/node-ssh/{SshFavoritesMenu,SshFavoritesDialog,favoriteDanger}` + `hooks/useSshFavorites.ts` |
| 사용자별 저장 스크립트 (bulk-exec 재사용) | `backend/app/routers/saved_scripts.py` + `models/saved_script.py`(`SavedScript`, `username` 소유권) | `components/bulk-exec/{SavedScriptPanel,SavedScriptEditorModal}` + `hooks/useSavedScripts.ts` |
| SCP 업로드 내용 — 다른 노드에서 불러오기 | `POST /bulk-exec/fetch-file` in `bulk_exec.py` + `ssh_runner.fetch_remote_file`(SFTP pull) | `bulkExecApi.fetchFile` (BulkExecPage 내 인라인) |
| etcdctl 원격 실행 + journal 로그 | `backend/app/routers/etcdctl.py` (SSH 경유, `/etc/etcd.env` source) | `frontend/src/pages/EtcdCtlPage.tsx` |
| mc (MinIO) 원격 실행 | `backend/app/routers/mc_client.py` | `frontend/src/pages/McClientPage.tsx` |
| 서비스 구성(etcd·containerd·cilium·OS·kube-apiserver·kube-controller-manager·kube-scheduler·kubelet 설정 목록·컴포넌트 버전별 키(버전 규칙·항목 관리)·노드별 현재 값·편집·의존 규칙·설정 버전 저장/비교/되돌리기·노드 그룹 재정의·적용(OS·ETCD·CONTAINERD SSH, Cilium K8S API, SSE 실시간 로그·이력·중지)·서비스 상태(드리프트 배너·행 알람/변경 배지·레일 상태 점·요약 탭)·변경 감지(주기 K8S API 수집·에이전트 파일 보고 → 변경 이력·변경/드리프트 알람)) | `backend/app/routers/service_config.py` · `models/service_config.py` · `services/service_config/`(`catalog_seed`·`current`·`version_rules`(항목 버전 규칙 판정 — 실행 버전은 `component_versions` 가 감지)·`rules`·`view`(항목 카탈로그 관리 포함)·`apply`·`apply_nodes`·`status`·`collect`·`watch`·`registry_hosts`(CONTAINERD certs.d — 수집 셸·hosts.toml 해석·인증서 만료·버전 파일·드리프트)·`component_versions` 버전 탭 — 스냅샷에서 노드별 구성 요소 버전·버전 차이 정책 파생·`history`(날짜별 수집 이력·diff·원복·자동 V1)·`nodes`(노드 탭 상태·재시작 계획)) · containerd 수집 `routers/versions.py`(`collect-containerd-config`, certs.d 포함) | `frontend/src/pages/ServiceConfigPage.tsx` · `components/service-config/`(`NodesView`·`CollectHistoryView`·`RestartDialog` 포함, CONTAINERD 레지스트리 탭 `RegistryHostsPanel`·`useRegistryDraft`·`registryToml`) · `components/versions/ContainerdConfigCollectModal.tsx` · `hooks/useServiceConfig.ts` |
| NIC (서비스 구성 9번째 서비스 `nic` — 설정 탭: ring·채널·offload·본딩 해시/LACP rate/miimon 설정 버전·비교·드리프트(`max` 비교 `current.same_value`), 상태 탭: 본딩/LACP·링크·MTU·플래핑·드롭·CRC·offload 판정(공통 기준 + 클러스터별 재정의 + 설정 버전 값), SSH 현재 값 수집, 적용(하위 하나씩·LACP 재합류 확인·데드맨 원복·NM 영구 기록)) | `backend/app/routers/nic_watch.py`(`GET /nic-watch/clusters/{id}`(서버 필터·페이지) · `GET …/nodes/{node}/interfaces/{iface}`(행 상세) · `GET|PUT /nic-watch/settings` admin · 클러스터 재정의 `GET|PUT|DELETE /nic-watch/clusters/{id}/settings` · `GET …/observed` · `GET /nic-watch/overrides`) · 수신은 `routers/node_param_watch.py` 에이전트 보고의 `nic` 필드 · `models/node_nic.py`(`NodeNicState`) · `services/nic_watch/`(`settings` 공통 기준 + 클러스터별 재정의 `get_effective`·`merge_effective` · `service` 저장·조회 · `analyze` 판정 · `learn` 관측 값 기준 제안 · `snapshot` 설정 값 평탄화 → `nic:{node}` 스냅샷 · `ssh_collect` 조회 스크립트·출력 파서) · SSH 수집 `routers/versions.py`(`collect-nic`(+`/stream`)) · 서비스 정의·키·규칙 `services/service_config/catalog_seed.py` · 적용 `services/service_config/apply_nic.py`(`apply.py` 가 `nic` 으로 분기) · 에이전트 수집 `agent-rs/src/nic.rs`(Python `backend/app/node_param_agent/nic.py` 와 같은 보고 계약) | `components/service-config/{NicStatusView,NicSettingsDialog}.tsx`(NIC 상태 탭) · `components/versions/NicCollectModal.tsx` · `hooks/useNicWatch.ts` |
| 노드 허브(노드 단위 집계 — K8S 상태·열린 알람·에이전트 보고·DC 위치 · 표/랙 지도) + 유지보수 모드(노드 glob·클러스터, 알림 억제·일괄 작업 제외) | `backend/app/routers/node_hub.py`(`GET /clusters/{id}/node-overview` · `GET|POST /clusters/{id}/maintenance` · `POST …/maintenance/{wid}/end`) · `services/node_hub.py`(집계 — K8S 목록은 `routers/k8s_resources._load_nodes_rich` 캐시 공유, 실패 시 DB 노드만 unknown) · `services/maintenance.py`(판정 단일 원본 — `is_under_maintenance`·`suppressing_window`) · `models/maintenance_window.py` · 알림 억제 `services/observability/alert_router.py`(`apply_notification` → `skipped_maintenance`) | `frontend/src/pages/NodesPage.tsx`(허브 뷰 `nodes`) · `components/node-hub/`(`NodeTable`·`NodeRackMap`·`NodeDetailPanel`·`MaintenanceDialog`·`MaintenanceListCard`) · `hooks/useNodeHub.ts` |
| OS 파라미터 감시(노드 에이전트 — 변경·기준값 위반·영구 설정 불일치·무응답 → 알람 인박스) | `backend/app/routers/node_param_watch.py`(`ingest_router` 비인증 `POST /node-params/agent/report` + 규칙·상태·매니페스트·설정) · `models/node_param_watch.py` · `services/node_param_watch/`(`rules`·`service`·`settings`·`manifest`) · 에이전트 `agent-rs/`(Rust 정적 바이너리 — sysctl·설정 파일·NIC 수집, 전용 이미지 `node-agent`) · Python 구현 `backend/app/node_param_agent/`(하위 호환·비교 기준) · `celery_app.py`(`run_node_param_watchdog`) · 배포 `deploy/k8s/node-param-agent/` | `frontend/src/pages/NodeParamWatchPage.tsx` · `components/node-param-watch/` · `hooks/useNodeParamWatch.ts` |
| 노드 인스펙터(K8S 허브 ▸ 점검 — 노드 OS 기준 준수·노드 간 일관성(버전·커널·OS·sysctl) 판정, 조회형·실행 로그 SSE·단계 이벤트·직전 대비·재판정·경고 확인) | `backend/app/routers/node_inspector.py`(`GET|PUT /node-inspector/settings`(PUT admin) · `GET /node-inspector/clusters/{id}/checks` · `POST …/runs/stream`(operator, SSE log·step·result) · `GET …/runs`·`/runs/latest`·`/runs/{run_id}` · `GET …/runs/{run_id}/report.txt`·`/report.json` · `POST …/runs/{run_id}/re-evaluate`·`/ack` · 검사 정의 CRUD `POST /node-inspector/checks/validate`·`POST|PUT|DELETE /node-inspector/checks[/{id}]`·`/reset`(admin) · `POST|PUT|DELETE …/clusters/{id}/checks[/{id}]`(operator 재정의) · `POST …/clusters/{id}/checks/{id}/test`(SSE 시험 실행, 저장 안 함) · 게이트 `GET …/clusters/{id}/gate` · 노드 추가 전 `POST …/prejoin/resolve`·`/prejoin/stream`(SSE)·`GET …/prejoin/groups`·`POST …/runs/{id}/prejoin/complete`) · `models/node_inspector.py`(`NodeInspectCheck` 검사 정의 — 시드지만 DB 행, `cluster_id` NULL=공통 · `NodeInspectRun` 실행 1회=1행, 로그성 365일) · `services/node_inspector/`(`seed` 기본 검사 · `checks` 정의 로드·클러스터 재정의·검증·CRUD(기본 검사 잠금·쓰기 명령 거부) · `collect` K8S nodeInfo·에이전트 보고 · `evaluate` 판정·직전 대비 · `cross` 비교 묶음·다수결·버전 매트릭스 · `messages` 결과 문장 · `service` 실행·단계·로그 · `report` 텍스트·JSON 보고서 · `script` SSH 묶음 스크립트·조회 전용 검사(금지 명령) · `ssh_collect` 노드당 접속 1번 SSH 수집(자격증명 미저장) · `ssh_parse` 구간 출력 파서·시계 차이 · `prejoin` 호스트 패턴 전개·이름 해석/포트 확인·게이트(D10)·노드 그룹 일치 · `settings` AppSetting `node_inspector.settings`(SSH 동시성·제한 시간·접속 주소 포함)) · 점검 연동 `services/registered_checks/node_inspector_checker.py`(심층 점검 `node_inspector` — SSH 없이 같은 엔진, 매트릭스·점검 항목·결과 리뷰) + `ops_check_service`(카탈로그 행 상태 = 최근 인스펙터 실행, `view`) | `frontend/src/pages/NodeInspectorPage.tsx`(허브 `/k8s/:id/node-inspector`) · `components/node-inspector/`(`ChecksManager`·`CheckEditor`·`CheckTestPanel`·`checkForm.ts` = 검사 관리 `?panel=checks` · `PrejoinWizard` = 노드 추가 전 `?mode=prejoin`) · 공용 `components/common/StepRail.tsx` · `hooks/useNodeInspector.ts` |
| K8S 인스펙터(목업 — 노드 인스펙터를 Day 0 설계·Day 1 구축·Day 2 운영·Day 3 고도화 점검 종류로 넓힌 화면, 각 Day 안에 클러스터 검사·노드 검사 그룹) | 없음(백엔드 연결 전) | `frontend/src/pages/K8sInspectorPage.tsx`(허브 `/manager/clusters/:id/inspector?stage=dayN`) · `components/k8s-inspector/mockData.ts` · DevOps Manager 라이프사이클 보드 `components/manager/lifecycle/` |
| 공용 UI: 클러스터 좌측 사이드바 | — | `frontend/src/components/common/ClusterSidebar.tsx` |
| 공용 UI: 페이지 밀도 셸 (콘솔/허브/문서 3종, D-123) · 섹션 카드 헤더 슬롯(D-122) | — | `frontend/src/components/common/PageShell.tsx` · `frontend/src/components/ui/MacCard.tsx`(`icon`·`description`·`titleExtra`·`actions`) |
| 공용 UI: 실행 확인 모달 | — | `frontend/src/components/common/ConfirmDialog.tsx` |
| 공용 UI: 모달 접근성·뒤로가기로 닫기 | — | `frontend/src/components/common/useModalA11y.ts`(Escape·포커스 트랩·`historyClose` 기본 켬) + `components/common/modalHistory.ts`(hash 기록 push·회수 큐, `history.state.idx` 판정, 고아 기록 건너뛰기) |
| 공용 UI: 로그 뷰어 (JSON/journal/table 자동감지) | — | `frontend/src/components/common/LogViewer.tsx` |
| 공용 훅: 입력 debounce (검색어 등, `keepPreviousData` 와 함께) | — | `frontend/src/hooks/useDebouncedValue.ts` |
| 공용 UI: 실행 로그 패널 (실행 버튼 실시간 로그 + "로그 보기", D-089 — 단건 요청 `runLogged`·큐잉 실행 `pollIntoRunLog` 헬퍼, D-128) | — | `frontend/src/components/common/RunLogPanel.tsx` · `hooks/useRunLog.ts` · `hooks/useLogPref.ts` · `lib/sse.ts`(POST SSE 소비 `postSse`) |
| 공용 훅: OS "동작 줄이기" 감지 (무한 애니메이션 끄기, D-096) | — | `frontend/src/hooks/usePrefersReducedMotion.ts` |
| 연결 검증 + status 반영 | `POST /clusters/{id}/verify` (clusters.py) | `clustersApi.verify` |
| Cilium 설정 조회 | `GET /clusters/{id}/cilium-config` | `CiliumConfigModal.tsx` |
| 클러스터 등록 위저드 (3-step) | — | `frontend/src/components/dashboard/AddClusterModal.tsx` |
| 클러스터 삭제 시 연관 데이터 정리 | `backend/app/services/cluster_purge.py` (cluster_id 보유 테이블 전수 탐색 — 삭제/보존 정책) | `SettingsPage.tsx` 삭제 버튼 |
| Cluster 모델 (ORM) | `backend/app/models/cluster.py` | `frontend/src/types/index.ts` (Cluster interface) |
| 경량 마이그레이션 | `_run_migrations()` in `backend/app/main.py` | — |

### Health Check / Addons
| 기능 | 위치 |
|---|---|
| 체커 인프라 (base + registry) | `backend/app/services/checkers/base.py` |
| 노드 체커 (전체 node 이름 반환) | `backend/app/services/checkers/node_checker.py` |
| 기타 체커 (etcd/control_plane/system_pod/nexus/jenkins/keycloak/argocd) | `backend/app/services/checkers/*_checker.py` |
| 체커 디스패처 + 상태 집계 | `backend/app/services/health_checker.py` |
| Addon CRUD + 수동 트리거 | `backend/app/routers/health.py` |
| Addon 카드 (dashboard) | `frontend/src/components/dashboard/AddonCard.tsx` |
| 새 체커 추가 레시피 | 아래 "Recipes" 섹션 참고 |

### 업무 관리 게시판 (이슈·작업 통합)
> 1.0 이후 기존 issues/tasks 가 **work_items 단일 모델로 통합**됨 (`WorkItem.type = task|issue|meeting|training|etc`).
> 레거시 `issues.py`/`tasks.py` 라우터·페이지는 제거됨.

| 기능 | 백엔드 | 프론트엔드 |
|---|---|---|
| 업무 CRUD + 상태/우선순위 + 서브업무 + CSV | `backend/app/routers/work_items.py` (`/work-items`) | 게시판: `frontend/src/pages/WorkItemBoardPage.tsx`, 등록: `tasks-mgmt/new` → `WorkItemFormPage.tsx`(`WorkItemForm.tsx`), 상세/수정: `WorkItemDetailPage.tsx` (`:id/edit` 는 상세 `?edit=1` 로 redirect) |
| 표 행(인라인 편집·시간옵션) / 칸반 / 캘린더 / 에픽뷰(Epic→Task→Sub-task 계층) | — | `components/work-items/WorkItemTableRow.tsx` · `WorkItemKanban.tsx` · `WorkItemCalendar.tsx` · `WorkItemEpicView.tsx` · `WorkItemActionsMenu.tsx`("변경" 드롭다운, 표 행/에픽뷰 공유) |
| 상세 보기 / 댓글·활동 | — | `WorkItemReadView.tsx` · `CommentThread.tsx` · `ActivityTimeline.tsx` |
| 저장된 뷰(필터·정렬·보기 스냅샷, localStorage) | — | `components/work-items/SavedViews.tsx` |
| 사용자 정의 필드(custom_values) | `backend/app/routers/work_item_custom_fields.py` | `hooks/useWorkItemCustomFields.ts` (조회 — 필드 관리는 Settings) |
| Jira 가져오기/양방향 반영 | `backend/app/routers/jira.py` (`/jira`) — 엑셀 저장 `POST /jira/import/excel/save`(`dry_run`·`only_keys`·`tenant_id`, 행별 `changes`, 행 savepoint, 상한 10MB/2MB/2000행 413) · 테넌트 판정 `_resolve_import_tenant`/`_pick_visible`(라이브 `/jira/import` 공용) | `JiraImportModal.tsx` · `frontend/src/pages/JiraExcelImportPage.tsx`(dry-run 표 → 확인 → 선택 적용) · 공유 범위 `components/common/TenantScopeSelect.tsx` |
| Jira 원본 항목 매핑(Epic·Sub-task·component·label·상태) + 보존 규칙 | `services/jira_service.py` `map_jira_issue()`/`extract_epic_parts()`/`extract_confluence_url()` · `routers/jira.py` `_jira_sync_values()`/`_apply_jira_fields()` | `components/work-items/workItemColumns.ts` · `WorkItemTableRow.tsx` · `JiraIssueChip.tsx` · `DocLinkChip.tsx`(제목 옆 Confluence 링크 박스, 인라인 편집) |
| 업무 → Jira 이슈 + Confluence 문서 연계 생성 (Epic/Sub-task, 사용자별 조건 프리셋) | `routers/jira.py` `GET/POST /jira/provision*` (`user_settings` key=`jira_provision_preset`) | `components/work-items/JiraProvisionModal.tsx` |
| Jira+Confluence SSO 자동 로그인 / Confluence API | `backend/app/services/jira_sso_http.py`(다중 제품 폼 SSO) · `services/confluence_service.py` · `routers/jira.py` `/jira/sso/*`·`/jira/confluence/*` (401 자동 재로그인 포함) | `components/settings/JiraIntegrationPanel.tsx` |
| 주간보고 (월~금 집계 → 3개 표 → Confluence 게시) | `backend/app/services/weekly_report_service.py` · `routers/jira.py` `/jira/weekly-report/{preview,publish,publish/stream,settings}`(게시 본체 `_publish_weekly_steps` 를 동기·SSE·Celery 가 공유, `_confluence_service_verified(emit=)` 가 세션 경로 기록) · Celery `dispatch_weekly_report` | `frontend/src/pages/WeeklyReportPage.tsx` (`/weekly-report`) |
| Confluence 문서 가져오기/내보내기 + 문서 관리 대시보드 | `backend/app/routers/confluence.py` (`/confluence/docs/*` — dry-run import·export·pull·설정) · `services/confluence_storage.py`(storage↔에디터 HTML 변환) · `services/knowledge_search.py`(시맨틱 검색, `GET /work-guides/search`) | `frontend/src/pages/DocumentsPage.tsx` (`/documents`) · `components/documents/`(`ConfluenceImportModal`·`ConfluenceExportDialog`·`SyncStatusBadge`·설정 다이얼로그) · `hooks/useConfluenceDocs.ts` |
| PEP → Jira 신규 생성 / 삭제 | `routers/jira.py` `POST /jira/create` · `DELETE /jira/issue/{key}` · `services/jira_service.py` `create_issue()`/`delete_issue()` | `hooks/useJira.ts` |
| Jira 연결 복구 (해제·다른 이슈로 변경·죽은 링크 점검) | `routers/jira.py` `POST /jira/{unlink,relink,verify-links}/…` · `_clear_jira_link()`/`_parse_issue_key()` · `services/jira_service.py` `get_issue()` 404 `missing` 플래그 | `components/work-items/JiraLinkDialog.tsx` · `JiraImportModal.tsx`(연결 점검 탭) |
| Jira 연동 업무 → 사내 ServiceNow ITSM 수동 등록 (1차 구현 — Jira/SSO 세션 재사용, 실시간 단계별 로그) | `backend/app/routers/servicenow.py` `POST /servicenow/register/{item_id}` · `GET/PUT /servicenow/config`(`AppSetting` key=`servicenow_integration`) · `services/servicenow_service.py` | `components/work-items/ServiceNowRegisterDialog.tsx` · `hooks/useServiceNow.ts` · `components/settings/ServiceNowIntegrationPanel.tsx` |
| 오늘 할일 / 멤버별 업무 | `work_items` 재사용 | `frontend/src/pages/TodoTodayPage.tsx` · `MemberBoardPage.tsx` |
| 알림 화면(받은 알림 이력·알림 설정·발송 채널) · 알림 종 · 업무 구독 | `backend/app/routers/notifications.py` (`/notifications/my*`, `/notifications/delivery-settings`) · `routers/work_items.py` (`/work-items/my-alarms*`, `/{id}/watch`) | `frontend/src/pages/NotificationsPage.tsx` · `components/notifications/` · `components/layout/WorkAlarmBell.tsx` · `components/work-items/WatchButton.tsx` |
| 스프린트 / 프로젝트 | `routers/sprint.py` (`/sprints`) · `routers/projects.py` (`/projects`) | `SprintsPage.tsx` 등 |
| 워크플로우 보드 / WBS·간트 | `backend/app/routers/workflows.py` | `frontend/src/pages/WorkflowBoardPage.tsx` · `WbsFlowPage.tsx` |
| 데이터 훅 | — | `frontend/src/hooks/useWorkItems.ts` · `useWorkItemCustomFields.ts` |

### PromQL / 메트릭 / AI Agent / 장애 분석
| 기능 | 위치 |
|---|---|
| PromQL 카드 CRUD + 쿼리 | `backend/app/routers/promql.py`, `backend/app/services/prometheus_service.py` |
| Prometheus 서비스 (fail-safe) | `backend/app/services/prometheus_service.py` |
| 메트릭 추이 | `backend/app/routers/metric_trend.py` · `cluster_trends.py`(지표 병렬 질의·25초 예산, 응답 `metrics[m].error`·`hint`·`max_nodes`·`node_label`, 노드 라벨 = 클러스터 `trend_node_label` → 비면 `node`→`kubernetes_node`→`instance` 자동 탐지, env `PROMETHEUS_NODE_LABEL` 은 fallback) → `frontend/src/pages/ClusterTrendsPage.tsx` + `hooks/useClusterTrends.ts` + `components/k8s/NodeMultiSelect.tsx` |
| **LLM 게이트웨이 (프로필 × 용도 라우팅)** | `backend/app/services/llm/` (`service.py` 게이트웨이 · `ollama_provider.py` · `openai_provider.py` · `prompts.py` 한국어 시스템 프롬프트 · `masking.py` 시크릿 마스킹 · `diagnostics.py` 계층별 연결 진단 SSE `POST /llm/diagnose`) — provider 는 `options["json_schema"]` 로 구조화 출력(Ollama `format` / OpenAI `response_format`, HTTP 400 시 스키마 없이 재시도), 수집 데이터는 `prompts.wrap_untrusted` 경계로 감싼다(지시문 방어). 장애 분석 LLM 실패 시 `LocalLLMAnalyzer._rule_based_fallback` — Ollama 모델명 태그 불일치는 `ollama_provider.pick_ollama_model` 로 자동 해석(404 시 1회 재시도) — 모든 LLM 호출의 단일 진입점, 사내 OpenAI-호환 LLM + 인클러스터 Ollama 병행 운용 |
| 무실행(No-Execution) 회귀 가드 | `backend/tests/test_no_execution_guard.py` — LLM 계열 ↔ 실행 계열(SSH/exec/playbook) 모듈 상호 import 금지 AST 검사 + `AnalysisResult` 필드 계약 |
| LLM 설정 (Settings → AI/LLM 탭) | `backend/app/routers/llm_settings.py` (AppSetting `llm_settings`) · `backend/app/models/llm_credential.py` (API 키 암호화 저장) → `frontend/src/components/settings/LlmSettingsTab.tsx` + `frontend/src/hooks/useLlmSettings.ts` |
| AI Agent (fail-safe, 게이트웨이 파사드) | `backend/app/routers/agent.py`, `backend/app/services/agent_service.py` |
| Agent 챗봇 UI (한국어·멀티턴·인용·정보요청·SSE 스트리밍) | `frontend/src/components/agent/AgentChat.tsx`(`streamChat` — 인증 fetch+reader SSE 소비, 실패 시 비스트리밍 폴백) · `InfoRequestChips.tsx` · `frontend/src/components/common/CitationList.tsx` |
| 챗 스트리밍 백엔드 | `POST /agent/chat/stream`(`routers/agent.py`) → `llm_service.chat_stream_for_purpose`(`services/llm/service.py`) → provider별 `chat_stream`(`ollama_provider.py` NDJSON, `openai_provider.py` SSE) |
| 챗 대화 지속성 | `backend/app/models/agent_conversation.py` + `routers/agent.py` `/agent/conversations*` |
| RAG 근거 인용 (사내 지식 하이브리드 검색 — pgvector + 키워드 RRF) | `backend/app/services/rag_service.py` (`retrieve(mode=hybrid\|vector\|keyword)`·`search_terms`·`fuse`, `GET /llm/rag-search`, `POST /llm/backfill-embeddings`) — work_guides/work_items/ops_notes/wiki/ontology_events(`compute_ontology_event_embedding`, `routers/ontology.py` 커밋 직후 큐잉) 임베딩 · 챗봇 파이프라인 `services/chat_retrieval.py`(질문 재작성 `query_rewrite`·재순위 `rerank`·대화 요약 기억) |
| LLM 정보요청 파서 (need_more_info) | `backend/app/services/llm/response_parser.py` |
| 알람/K8s 이벤트 AI 자동 분석 (scope·디바운스·llm 큐) | `backend/app/services/observability/analysis_hook.py`(`sources` 로 알람/K8s 이벤트 규칙 적용 범위 선택, 공유 디바운스 키) + `services/incident_context_builder.py` + `models/incident_analysis.py` + `celery_app.run_auto_incident_analysis`/`run_auto_incident_analysis_k8s_event`(전용 `llm` 큐, `deploy/k8s/base/celery/worker-llm-deployment.yaml`) → 공용 `frontend/src/components/common/IncidentAnalysisPanel.tsx`(래퍼: `components/observability/AlertAnalysisPanel.tsx`, `components/k8s/K8sEventAnalysisPanel.tsx`) |
| AI 장애 분석 (분석 전용) | `backend/app/routers/analyze.py` + `backend/app/services/analyzers/` (claude/local_llm/rule_based — 백엔드 선택은 `llm_settings.analyzer_backend`, 테넌트가 `incident_analysis` LLM 을 지정하면 Claude 대신 게이트웨이 경유 — `factory.tenant_pins_incident_llm`) → `frontend/src/pages/IncidentAnalysisPage.tsx` |
| 파드 로그 스트리밍 (SSE) | `analyze.py` 의 `/logs/stream`·`/logs/download`·`/events/stream` — SSE 계약 `event: end`(`eof`·`max_duration`·`truncated`)·`event: error`·15초 `: ping`, 30초 읽기 타임아웃 + `since_seconds` 이어 읽기, 동시 스트림 사용자당 3·전체 `LOG_STREAM_MAX_CONCURRENT`(`_StreamLimiter`), 다운로드 `X-Log-Truncated` → `frontend/src/pages/K8sLogsPage.tsx` + `components/k8s/PodLogStream.tsx`(링 버퍼·상태 줄·이어 받기) · `components/k8s/EventsStream.tsx`(`/k8s-manage` 이벤트 탭) |
| 임베딩 (WorkItem/WorkGuide 유사 검색) | `backend/app/services/embedding_service.py` (pgvector, llm 게이트웨이 위임) |

### 모니터링 / 점검
| 기능 | 위치 |
|---|---|
| 홈(플랫폼 현황) + check-matrix | `backend/app/routers/check_matrix.py` + `services/check_matrix_service.py`(그리드/항목상세/실행/수행로그, source_type: core_bundle/deep_check/addon/**batch_job/playbook**(D-066)/manual, `target_key` 대상 중복 판정 D-062) · `services/check_matrix_runbook.py`(셀별 실행 계획 — 실제 나가는 명령) + `models/check_matrix.py`(`CheckMatrixRun` 수행 로그 포함) → `frontend/src/pages/HomeDashboard.tsx`(예전 홈 — 지금 `/` 는 빈 상태 `HomePage.tsx`, 이 화면은 라우트 미연결) + `components/platform-status/`(`ExecTechBadge`/`TargetDuplicateBadge`, 주기 입력 `CronInput` + `lib/cron.ts`(검증·설명·다음 실행), 실행 피드백 `useRunFeedback` + 실행 로그 패널 `CheckMatrixRunLogPanel` ↔ `stores/checkMatrixLogStore.ts`(자동 열기 설정·대상)) (매뉴얼: `docs/CHECK_MATRIX_GUIDE.md`, 상용화 재검토: `docs/03-analysis/check-matrix-commercial-review.md`) |
| 커스텀 점검 카드 (마법사에서 직접 만들기) | `check_matrix.py`(`POST /items` 의 `new_playbook`·`dedicated_definition`, `GET\|PUT /items/{id}/source-config`, `POST /items/preview` 의 플레이북 본문 + `check_mode`) + `check_matrix_service.py`(`create_playbook_card_targets` → `AnsiblePlaybookFile`+클러스터별 `Playbook`, `create_dedicated_definition`/`resolve_definition_for_item` → 행 전용 `DeepCheckDefinition`) + `services/playbook_executor.py`(`check_mode` = `ansible --check`) → `components/platform-status/CheckMatrixItemFormModal.tsx` |
| 클러스터 상세(애드온 점검·현황 아이템·플레이북·점검 이력 — 구 `/cluster-overview` 통합) | `backend/app/routers/health.py` · `clusters.py` · `cluster_items.py` · `history.py` → `frontend/src/pages/ClusterDetailPage.tsx` (`/clusters/:clusterId`) |
| 일일 점검 리뷰 | `core_bundle_router.py` → `frontend/src/pages/DailyCheckReview.tsx` |
| 항목 상세 (`/checks/:itemId`, R-4 6차 라운드 4단계) | `backend/app/routers/check_matrix.py`(`GET /items/{id}/detail`) + `check_definitions_router.py`(`GET /definitions?check_type=` — cluster_id 없이 글로벌+전 클러스터 오버라이드 조회) → `frontend/src/pages/CheckItemDetailPage.tsx`(정의·테스트·적용·실행방식·로그·히스토리 탭, `components/daily-check/DeepCheckDefinitionForm.tsx` 재사용(`hideScheduleCron`) + `components/platform-status/{CheckMatrixRunbookPanel,CheckMatrixRunLog,CheckMatrixHistoryPanel}.tsx` 재사용) |
| 점검 히트맵 (`/check-heatmap`) | `GET /check-matrix/grid` 재사용 → `frontend/src/pages/CheckHeatmapPage.tsx` + `components/check-heatmap/`(`CheckHeatmapGrid` — 정사각형 셀·화면 맞춤·드래그 확대·Ctrl+휠, `CheckHeatmapSettingsPane` — 상태 색·임계치 바로가기, `heatmapModel.ts` — 셀 판정·영역 그룹) + `stores/checkHeatmapStore.ts`(개인 상태 색) |
| Deep Check 정의/실행/수집 | `backend/app/routers/check_results_router.py` · `check_definitions_router.py`(정의별 이력/run/duplicate/preview) + `backend/app/services/registered_checks/`(UI 정의형 `custom_http`·`custom_kubectl`·`custom_promql` 포함) → `frontend/src/pages/DeepCheckSettings.tsx`(전 항목 검색/일괄 관리 — 단일 항목 편집은 `/checks/:itemId` 가 우선) (+ `components/daily-check/DeepCheckRunHistory.tsx`) |
| 운영 점검 콘솔(레거시) | `backend/app/routers/ops_check.py` + `services/ops_check_service.py`(카탈로그·실행 소스 4종: deep_check/addon/batch_job/playbook — D-066 · `GET /ops-checks/summary` = `summarize` 클러스터 상태 아이콘 원천 → `hooks/useOpsCheck.ts` `useClusterCheckSummaries` · `components/common/ClusterCheckIcon.tsx`) → `frontend/src/pages/OpsCheckConsolePage.tsx`(K8s 허브 점검 ▸ 점검 항목 `checks` 뷰) (+ `components/ops-check/ClusterOpsCheckPanel.tsx` 카탈로그 표, `OpsRunProgressCard.tsx`·`OpsRunItemDetailModal.tsx` — 실행 진행·항목 상세, 허브 개요 「전체 점검」과 공유) |
| 클러스터 상세(종합 상태+원인) | `backend/app/routers/clusters.py`(`/status-breakdown`) + `services/cluster_status_service.py`(`recompute()` 단일 롤업) → `frontend/src/pages/ClusterDetailPage.tsx` |
| K8s 실시간 이벤트 (kubewatch) | `backend/app/routers/k8s_events.py`(수신 직후 `analysis_hook.maybe_enqueue_analysis_for_k8s_event` 훅 + `/{id}/analysis`,`/analyze`, 심각도별 건수 `/stats`, 목록 `has_more`·키셋 `cursor` — `services/list_cursor.py`, 알람 목록 `/observability/alerts` 도 같은 커서) + `services/k8s_event_classifier.py` → `frontend/src/pages/K8sEventsPage.tsx` |
| Observability 지표 대시보드 (kube-prometheus-stack) | `backend/app/routers/observability.py`(조회 4종 `_visible_cluster` 테넌트 판정 — `cluster_id` 없으면 admin 만·그 외 422, 응답 `errors[]`·`stale`·`snapshot_age_sec`; 카탈로그 `POST`·`PUT`·`DELETE /modules`·`/metrics`(+`?include_disabled`, 감사 `observability.module.*`·`observability.metric.*`), `GET /metrics/{id}`, `POST /metrics/preview`(PromQL 미리 조회), `GET`·`PUT /settings`) + `services/observability/catalog_seed.py` · `services/observability/view_settings.py`(AppSetting `observability.settings.stale_minutes`) · `services/alertmanager_service.py` · `services/prometheus_service.py`(rules/targets/status) + `models/observability.py` → `frontend/src/pages/ObservabilityPage.tsx` + `components/observability/`(`MetricEditModal` 미리 조회, `DisabledMetricsSection` 사용 안 함 지표, `ObservabilitySettingsDialog` 오래됨 기준, `shared.tsx` `SourceBadge`·`ObservabilityNotice`·`OfflineState`) + `lib/chartTokens.ts` `CHART_TOOLTIP_PROPS` |
| 인시던트 알람 수신 / 인박스 | `backend/app/routers/observability.py`(`ingest_router`) + `services/observability/alert_ingest.py`(Alertmanager v4 · generic 파서) · `alert_router.py`(라우팅·중복억제) + `models/alert_event.py` · `models/alert_notify_rule.py` → `frontend/src/pages/AlertInboxPage.tsx` |
| 알람 등록 요청(서비스 담당자 등록 → 상태 항목 진행·완료·반려) + 알람 카탈로그(서비스별 항목·기본 임계치, 반영 완료 시 갱신) + PrometheusRule 자동 적용(미리보기·SSE 적용·적용 설정) | `backend/app/routers/alarm_requests.py`(`/alarm-requests`) + `services/alarm_requests.py`(상태 변경·시드·알림) + `services/alarm_rule_apply.py`(AppSetting `alarm_requests.apply`·매니페스트·클러스터별 upsert·`command_trace`) + `models/alarm_request.py`(`AlarmRequest`·`AlarmCatalogItem`) → `frontend/src/pages/AlarmRequestsPage.tsx` + `components/alarm-requests/` + `hooks/useAlarmRequests.ts` |
| Pod 병목 진단 | `backend/app/routers/bottleneck.py`(`POST /run` · SSE `POST /run/stream`) + `services/bottleneck_probes/` → `frontend/src/pages/PodBottleneckPage.tsx` · `PodBottleneckDetailPage.tsx` |

### K8s 운영 / 리소스
| 기능 | 위치 |
|---|---|
| 리소스 탐색(읽기전용, YAML/Secret 마스킹) | `backend/app/routers/k8s_resources.py` · `k8s_helm.py` · `k8s_exec.py` → `frontend/src/pages/K8sManagePage.tsx` · 네임스페이스 대시보드 `components/k8s-manage/{NamespaceDashboardPanel,NsExtraPanels}.tsx` + `nsBindingQueries.ts`(NS 보강 API `/k8s/{id}/namespaces/{ns}/custom-resources`·`/cluster-role-bindings`·`/external-role-bindings`) · Namespaces 목록 Quota 열 `components/k8s-manage/NsQuotaCell.tsx`(`/k8s/{id}/namespace-quotas`) |
| **DevOps Manager**(`/` — 로그인 첫 화면, 옛 `/manager` 는 `/` 로 넘김 — 여러 클러스터 집계 홈: 운영 레벨별 클러스터 목록·문제 먼저·K8S 서비스/앱 서비스/노드 OS/점검/알람 · 상태 그리드(서비스·점검 매트릭스 영역 × 클러스터) · 실시간 추이 차트 · Grafana 공유 패널 차트) · 앱 서비스(네임스페이스 단위 등록·상세 `/manager/apps/:appId` — 리소스·이벤트·알람·재시작/스케일 SSE) · 노드 OS 서비스(클러스터 화면 상태 탭의 카드 `#os`, 옛 `/manager/os/:clusterId` 는 넘김 — 노드별 OS·커널·런타임 기준 판정·파라미터 위반·인스펙터·최근 변경) · 상단 메뉴(클러스터·노드·진단·감사·차트·관리) · DevOps 관리 서비스(Jenkins·ArgoCD·Keycloak·Isilon NAS·Nexus — 목록·등록·상세 `/manager/devops/:kind/:id`·지금 수집 SSE) | `backend/app/routers/manager.py`(`/manager/overview` · `/charts`(`?cluster_id=` 한 클러스터) · `/grafana/settings|inspect` · `/settings` · `/apps*` · `/clusters/{cid}/namespaces|app-candidates|os|os/charts`) · `services/manager_overview.py`(집계 — 서비스 구성 상태·노드 인스펙터·운영 점검 요약·알람, 클러스터별 TTL 캐시 · 범위별 차트 PromQL·Grafana 패널 = AppSetting `manager.charts`, 홈 차트 범위·클러스터별 짧은 캐시) · `services/manager_grafana.py`(Grafana 공유 주소 읽기·패널 분석·`/api/ds/query` 질의·변수 치환, AppSetting `manager.grafana` 허용 호스트·암호화 토큰) · `services/manager_apps.py`(라벨 셀렉터 판정·앱 판정·상세·후보·재시작/스케일 + `command_trace`·노드 OS 판정) · `services/manager_devops.py`(DevOps 관리 서비스 — 공통 서비스 인스턴스·Isilon 서버 집계·쿼터 판정·등록·Isilon 수집 로그, AppSetting `manager.devops`) · `models/manager_service.py`(`ManagerAppService`·`ManagerOsService`·`ManagerDevopsMeta`) | `frontend/src/pages/ManagerPage.tsx` · `pages/ManagerClusterPage.tsx`(클러스터 화면) · `pages/ManagerAppPage.tsx` · `pages/ManagerClusterStatusPage.tsx`(클러스터 화면 상태 탭) · `pages/ManagerDevopsPage.tsx` · `components/manager/`(`ManagerAppDialog` 등록·편집, `ManagerOsCard`(노드 OS), `ManagerStatusGrid` 상태 그리드(점검 히트맵 `heatmapModel` 재사용), `ManagerChartAddPane` 차트 추가(PromQL·Grafana 공유), `ChartPanel`, `ManagerMenuBar`, `ManagerDevopsList`·`ManagerDevopsDialog`) · `hooks/useManager.ts` |
| **K8S LLM OPS**(AI 진단 — 허브 `/k8s/:id/ai-diagnose` · 운영 점검 리포트 — `/manager?tab=ai` · 설정 — Settings ▸ AI·LLM ▸ LLM OPS) | `backend/app/routers/llm_ops.py`(`/llm-ops/overview` · `/findings` · `/analyze/{cid}/stream` · `/runs` · `/reports*` · `/reports/generate/stream` · `/settings`) · `services/llm_ops/`(`collector` 점검 매트릭스·심층 점검·알람·노드 인스펙터 → signal · `analyzer` LLM(`ops_findings`)·규칙 폴백·명령 재분류·fingerprint upsert · `report` 결정적 집계 + LLM 서술(`ops_daily_report`) · `auto` 점검 매트릭스 실행 뒤 자동 분석 디바운스 · `runlog` · `settings` AppSetting `llm_ops.settings`) · `models/llm_ops.py`(`LlmOpsRun`·`LlmOpsFinding`·`LlmOpsReport`) · Celery `run_llm_ops_analysis`·`run_llm_ops_report`·`dispatch_llm_ops_report` | `frontend/src/pages/AiDiagnosePage.tsx` · `components/manager/ManagerAiTab.tsx` · `components/llm-ops/`(`FindingCard`·`ReportView`·`Markdown`) · `components/settings/LlmOpsSettingsSection.tsx` · `hooks/useLlmOps.ts` |
| **LLM 위키**(`/llm-wiki` — 사내 MD 문서 RAG·위키 페이지·변경 제안) | `backend/app/routers/llm_wiki.py` · `services/llm_wiki/`(`sources` git·서버 경로·업로드 읽기 · `confluence_source` Confluence CQL 목록·버전 증분·storage→Markdown · `chunker` 헤딩 경로 청크 · `sync` sha 증분·임베딩 · `compiler` 초안(`wiki_compile`)·승인·해결 이슈 환류) · `models/llm_ops.py`(`LlmWiki*`) · `rag_service` 검색원 `wiki_page`·`wiki_chunk` · Celery `sync_llm_wiki_source`·`dispatch_llm_wiki_sync` | `frontend/src/pages/LlmWikiPage.tsx` · `hooks/useLlmOps.ts`(`useLlmWiki*`) |
| **DEVOPS AI ASSISTANT**(`/assistant/*` — 읽기 전용 운영 어시스턴트: 대화·기능 센터(스킬 편집기·SKILL.md)·프로젝트) | `backend/app/routers/assistant.py` · `services/assistant/`(`tools` 읽기 전용 도구 레지스트리 · `skills` 검증·권한·버전·SKILL.md·시드 · `projects` · `context` 대화 앞머리 조립 · `executors` 읽기 도구 실행기(K8S·알람·점검·변경·PromQL·지식 검색) · `runner` 조사 루프(JSON 규약)) · `models/assistant.py`(`AssistantSkill`·`AssistantSkillVersion`·`AssistantProject`) · `routers/agent.py`(`assistant`·`skill`·`project_id`·`scope`·`investigate`, 스트림 `step` 이벤트·`agent_messages.steps`, 대화 이름 바꾸기) | `frontend/src/pages/AssistantPage.tsx` · `components/assistant/` · `hooks/useAssistant.ts` · `stores/assistantUiStore.ts` · `components/agent/agentStream.ts` · 상단바 `layout/AppTopBar.tsx` |
| **Manager 클러스터 화면**(`/manager/clusters/:clusterId/:view` — 옛 K8s 클러스터 허브 `/k8s/...`, D-240 · 2026-12-09 DevOps Manager 로 이관. 탭으로 상태(기본 탭 — `pages/ManagerClusterStatusPage.tsx`)·노드·상세 관리·자원·점검·구성·콘솔 + 숨은 뷰(관측·로그·진단)를 서브뷰로 마운트. 머리 = 「← DevOps Manager」 + 클러스터 전환 + Manager 상단 메뉴) | 프론트 전용: `frontend/src/pages/ManagerClusterPage.tsx` · `lib/clusterHref.ts`(`CLUSTER_BASE`·`clusterHref` — 클러스터 화면 주소의 단일 원천) · `components/k8s-hub/{hubViews.ts,HubTabs.tsx,HubClusterSwitcher.tsx,HubClusterProblems.tsx,useHubBadges.ts}`(뷰 레지스트리·탭바·클러스터 전환 — 목록은 `components/layout/K8sClusterFlyoutBody.tsx` 공유, 사이드바 로고 hover flyout 도 같은 목록) · `lib/k8sHub.ts`(임베드 컨텍스트) · `App.tsx` `RedirectToHub`(흡수된 옛 URL → 뷰)·`RedirectLegacyK8s`(옛 `/k8s/...`)·`RedirectManagerHome`(`/manager` → `/`) · `navConfig.ts` `HUB_ABSORBED_PATHS`(메뉴·팔레트·즐겨찾기에서 숨김, 접근 제어 목록은 그룹 `k8s` 「클러스터 화면」) · `backend/app/services/home_prefs.py` `RETIRED_PATHS`(저장된 설치·고정 경로에서 `/k8s`·`/manager`·`/island`·흡수 경로를 버림) |
| 리소스 탐색(읽기전용, YAML/Secret 마스킹) | `backend/app/routers/k8s_resources.py` · `k8s_helm.py` · `k8s_exec.py` → `frontend/src/pages/K8sManagePage.tsx` · 네임스페이스 대시보드 `components/k8s-manage/{NamespaceDashboardPanel,NsExtraPanels}.tsx`(NS 보강 API `/k8s/{id}/namespaces/{ns}/custom-resources`·`/cluster-role-bindings`) |
| K8S 자원 관리(req/lim/use 랭킹 + 노드/NS 클릭 → 리소스 할당·사용 상세) | `backend/app/routers/k8s_allocation.py`(`GET .../nodes/{node}/pods` 포함) · `services/snapshot_jobs.py`(Redis 공유 스냅샷) · `services/k8s_paging.py` · `services/k8s_alloc_rolling.py`(Celery NS 롤링 갱신 — `celery_app.dispatch_k8s_alloc_rolling`) → `frontend/src/pages/K8sAllocationPage.tsx` · `frontend/src/components/k8s-allocation/`(뷰 컴포넌트 · `SummaryStrip`(압축 요약) · `AllocDetailDialog`+`drilldown.tsx`/`podGroup.ts`(노드/NS 상세) · 정렬/포맷 헬퍼) · `hooks/useK8sAllocation.ts` |
| K8S 자원 효율화(효율화 탭 — 히스토리 수집·request 축소 추천·적용/롤백·NS 정책·Quota 탄력·CR 어댑터) | `backend/app/routers/k8s_efficiency.py` · `models/k8s_efficiency.py` · `services/k8s_efficiency/`(`collector`·`engine`·`quota`·`apply`·`automation`·`history`·`settings`·`prometheus`·`owners`·`runs`) · `celery_app.py`(`dispatch_k8s_efficiency_collect`/`collect_k8s_efficiency_one`/`run_k8s_efficiency_run`) → `frontend/src/components/k8s-allocation/{EfficiencyTab,RecommendationTable,ApplyDialog,EfficiencyRunLog,EfficiencyRunPanel,NsTrendChart,LowEfficiencyRankingChart,PolicyDialog}.tsx` · `hooks/useK8sEfficiency.ts` |
| 일일 자원 리포트(로그인 불필요 공개 화면 — NS 일 단위 request·limit·사용량 + 비효율 랭킹 TOP N, 날짜 이동) | `backend/app/routers/daily_report.py`(`public_router` 비인증 `/public/daily-report/*` + 설정 `/daily-report/settings`) · `services/k8s_efficiency/daily_report.py`(일 롤업·랭킹·보관 정리) · `models/k8s_efficiency.py`(`K8sNsDailyReport`) · `celery_app.py`(`run_daily_report_rollup`) → `frontend/src/pages/DailyReportPage.tsx`(`App.tsx` `PublicOrAuthed` 가 AuthGate 밖에서 렌더) · `frontend/src/components/daily-report/` · `hooks/useDailyReport.ts` |
| 외부 서비스 도메인·IP:Port(로그인 불필요 공개 화면 — Service LB/ExternalIP/NodePort·Ingress 수집 + 노드 nslookup 역조회, 지금 수집 SSE 로그) | `backend/app/routers/external_services.py`(`public_router` 비인증 `/public/external-services/*` + JWT `collect/stream`·`settings`) · `services/external_services.py`(추출·역조회·스냅샷) · `services/external_checks.py`(도메인 정방향 검증·응답 확인 TCP/HTTP) · `services/external_tls.py`(TLS 인증서 만료일·호스트 일치) · `services/public_pages.py`(공개 클러스터 판정, 일일 리포트와 공용) · `models/external_service.py`(`ExternalServiceSnapshot`) · `celery_app.py`(`dispatch_external_services_collect`/`collect_external_services_one`) → `frontend/src/pages/ExternalServicesPage.tsx` · `frontend/src/components/external-services/` · `components/public-pages/` · `hooks/useExternalServices.ts` |
| 공개 화면 공유 링크·NS 담당자(일일 리포트·외부 서비스 공용 — 만료 기한 있는 접근 토큰, NS 패턴/라벨 → 담당자) | `backend/app/routers/public_share.py`(admin `GET|POST /public-share-links`, `DELETE /{id}`) · `services/public_pages.py`(공개 클러스터 판정 + `authorize` 토큰 검증, 403 `share_link_*`) · `models/public_share.py`(`PublicShareLink`, SHA-256 해시만 저장) · `services/ns_owners.py`(규칙·라벨 캐시 `ns_owners.settings`/`ns_owners.label_cache`, `routers/daily_report.py` `/daily-report/owners*`) · `models/external_service.py`(`ExternalServiceChange` 노출 변경 이력) → `frontend/src/components/public-pages/`(`ShareLinksDialog`·`OwnerLine`·`shareError`) · `components/daily-report/{NsOwnersDialog,PeriodTrendChart}` · `components/external-services/ChangesCard` · `hooks/usePublicShare.ts` · `services/api.ts` `shareToken()` |
| 사용 매뉴얼(화면 헤더 「사용법」 링크 → `/manual/:topic`) | 프론트 전용: `frontend/src/manual/manuals.ts`(내용 원천 — 항목 추가) · `pages/ManualPage.tsx` · `components/common/ManualLink.tsx` · `PageHeader` `manual` prop |
| k9s 콘솔(control-plane SSH → 내장 k9s TUI 웹 스트리밍) | `backend/app/routers/k9s_ssh.py` (WebSocket) → `frontend/src/pages/K9sPage.tsx` · `frontend/src/pages/K9sPopupPage.tsx`(별도 창) · `frontend/src/components/k8s/K9sTerminal.tsx` · `frontend/src/lib/k9sPopout.ts`(창 간 handoff) |
| SSH 멀티 분할 터미널(여러 노드·클러스터 로그인 셸, 화면 안 4분할 Ⅰ→Ⅳ→Ⅱ→Ⅲ + 쪽 넘김) | `backend/app/routers/node_ssh.py` (WebSocket `/node-ssh/session` + REST `/node-ssh/test`) → `frontend/src/pages/NodeSshPage.tsx` · `components/node-ssh/{NodeMultiSelect,quadrants,sshTarget}` · 허브 툴바 자리 `lib/k8sHub.ts` `toolbarSlot` · `frontend/src/pages/NodeSshPopupPage.tsx`(별도 창) · `frontend/src/components/k8s/NodeSshTerminal.tsx` · `frontend/src/lib/nodeSshPopout.ts` |
| ↑ 두 SSH 콘솔 공용 base 툴 | `backend/app/services/ssh_pty.py`(WS↔paramiko PTY 브리지·init 프레임·토큰 검증) + `ssh_runner.py`(TOFU 연결) → `frontend/src/components/k8s/SshTerminalWindow.tsx`(xterm 창) · `frontend/src/lib/terminalPopout.ts`(창 간 handoff) · `frontend/src/lib/terminalClipboard.ts`(Ctrl+C 복사/Ctrl+V 붙여넣기 — PodTerminal 도 사용) · `hooks/useTerminalAppearance.ts`(`useXtermTheme`) |
| K8S 접근 권한(SA·Role·ClusterRole·Binding 발급/편집 + kubeconfig) | `backend/app/routers/k8s_rbac.py` · `services/k8s_rbac_service.py`(`RbacService` — CRUD·TokenRequest·kubeconfig 조립·SubjectAccessReview·단계 로그를 yield 하는 `provision()`) · `services/k8s_rbac_presets.py`(프리셋·바인딩 방식) · `schemas/k8s_rbac.py` → `frontend/src/pages/K8sRbacPage.tsx` · `frontend/src/components/k8s-rbac/` · `hooks/useK8sRbac.ts`(조회 훅 + SSE `useProvisionStream`) · `stores/rbacCredentialStore.ts`(발급한 kubeconfig 메모리 보관 — 닫기 전까지 탭·뷰 이동에도 유지) |
| NS 마이그레이션(개발 → 운영 클러스터 — 수집·정리·치환 → diff·서버 dry-run → server-side apply, YAML 번들, 프로필) | `backend/app/routers/ns_migration.py` · `services/ns_migration/transform.py`(종류 카탈로그·sanitize·제외 판정·치환 규칙·Secret 마스킹·diff — 순수 함수) · `services/ns_migration/engine.py`(DynamicClient 수집·비교·적용, `execute_run` — `k8s_efficiency/runs.py` `RunLogger` 재사용) · `models/ns_migration.py`(`NsMigrationProfile`·`NsMigrationRun`) · `schemas/ns_migration.py` · Celery `run_ns_migration` → `frontend/src/pages/NsMigrationPage.tsx` · `frontend/src/components/ns-migration/` · `hooks/useNsMigration.ts` |
| 노드 라벨 / 노드 이미지 | `backend/app/routers/node_labels.py` · `node_images.py` → `frontend/src/pages/NodeLabelsPage.tsx` · `NodeImagesPage.tsx` |
| 주요 명령어 모음 | `backend/app/routers/commands.py` → `frontend/src/pages/CommandsPage.tsx` · `CommandFormPage.tsx` |
| Batch Jobs (cron) | `backend/app/routers/batch_jobs.py` + `services/batch_jobs/`(SSH: `etcdctl_defrag`/`shell_command`, non-SSH kubectl: `k8s_job_cleanup`, 스크립트 라이브러리 연동: `script_executor.py` — `job_type="script"`, `BatchJob.execution_mode="script"` 잡 전용, 실제 내용은 `execute_job()` 이 `script_id`/`script_version_id` 로 로드해 `ExecutionContext` 에 주입; base.py 에 단계 trace `_step`/`_record_command`/`step_plan`) + `services/k8s_diagnose.py`(kubectl 실패 분류·연결 원인 힌트) → `frontend/src/pages/BatchJobsPage.tsx`(`/batch-jobs` 가 직접 연다 — 예전엔 홈 "플랫폼 현황" 탭의 "배치잡" 서브탭이 임베드했고 홈을 비우면서 바뀜). "새 잡" 위저드(`CreateBatchJobWizard.StepType.tsx`)에 "실행 방식: 시스템 제공/스크립트 선택" 토글 — 스크립트 선택 시 kind=shell/ansible_playbook 만 가능(python 은 Phase 2 K8s Job 실행기 대기), 버전 고정(항상 최신/특정 버전) 선택 |
| Ansible 자산 (파일/인벤토리) | `backend/app/routers/ansible_assets.py` |
| 스크립트 라이브러리 (DB 저장·버전관리 Python/Ansible/Shell) | `backend/app/routers/scripts.py` + `models/executable_script.py`(`ExecutableScript`/`ExecutableScriptVersion` — `current_version_id` 순환 FK 는 `use_alter=True`) + `services/script_test_run.py`(test-run: shell→`ssh_runner`, ansible→`playbook_executor.run_playbook`, python→501 Phase 2 예정) → `frontend/src/pages/ScriptsPage.tsx` + `components/scripts/` + `hooks/useScripts.ts`. Phase 2 — `BatchJob.script_id`/`script_version_id` 가 이 스크립트를 참조하기 시작해 `DELETE /scripts/{id}` 가 참조 중이면 409(`used_by_count`). 설계: `docs/02-design/features/batch-jobs-execution-redesign.design.md` |

### 네트워크 / 토폴로지 / 스토리지
| 기능 | 위치 |
|---|---|
| Cilium BPF Trace | `backend/app/routers/cilium_trace.py` + `services/cilium_trace_service.py` · `hubble_client.py` → `frontend/src/pages/CiliumTracePage.tsx` |
| **Cilium 데이터패스**(Rust 노드 에이전트 — 고정 BPF 맵 사용률 히트맵·설정 추천·`CiliumBpfMapPressure` 알람·프로그램 목록/기준 대비·「지금 수집」 SSE) | 에이전트 `agents/pep-bpf-agent/`(Rust — `bpf.rs` 읽기 전용 syscall · `collect.rs` 수집·그룹 축약 · `client.rs` 보고·long-poll·로그 · `sysinfo.rs` 커널 기능) · `backend/app/routers/cilium_datapath.py`(`ingest_router` 비인증 `/cilium-datapath/agent/{report,tasks,runs/{id}/log}` + 조회·`collect` SSE·설정·매니페스트) · `models/cilium_datapath.py`(`CiliumBpfAgent`·`CiliumDatapathRun`) · `services/cilium_datapath/`(`settings`·`catalog`·`service`·`runs`·`manifest`) · 배포 `deploy/k8s/cilium-bpf-agent/` → `frontend/src/pages/CiliumDatapathPage.tsx` · `components/cilium-datapath/` · `hooks/useCiliumDatapath.ts` |
| 패킷 흐름 분석 | `backend/app/routers/topology_trace.py` + `services/tcpdump_runner.py` → `frontend/src/pages/PacketFlowPage.tsx` |
| 서비스 토폴로지 | `backend/app/routers/service_topology.py` → `frontend/src/pages/ServiceTopologyPage.tsx` |
| 서비스 아키텍처 문서 (자동생성·현행화) | `backend/app/routers/architecture_docs.py`(`_visible_service` — 조회 read·쓰기 operator+operate, `cluster_id` 없는 목록 admin 전용, schedule PUT admin) + `services/architecture_doc_service.py`(`llm_status` error·`llm_error`, 10분 pending 복구, 소유 테넌트 LLM 라우팅) + `models/service_arch_doc.py` → `frontend/src/pages/ServiceArchitecturePage.tsx`(라우트 `/service-architecture/:clusterId`, `?module=`·`?view=`) + `components/serviceArch/`(`ArchDocListView` 목록 보기 · `ArchScheduleDialog` 현행화 주기) + `hooks/useArchDoc.ts` |
| 서비스 모듈 관계도 | — → `frontend/src/pages/ArchitecturePage.tsx` |
| 인프라 물리 토폴로지 | `backend/app/routers/infra_nodes.py`(동기화·검증 SSE `…/stream` — `_run_sync`·`_run_verify`·`_stream_job`) → `frontend/src/pages/InfraTopologyPage.tsx` |
| 노드 서버스펙 자산 대장 | `backend/app/routers/node_server_specs.py` → `frontend/src/pages/NodeSpecPage.tsx` |
| **DC 인벤토리 토폴로지** (구간·클러스터 연결·패브릭 계층 캔버스) | `services/dc_inventory/topology.py`(`build` — 인벤토리에서 매번 파생한 그래프 + 온톨로지 관계, `save_positions`) · `routers/dc_inventory.py` `GET /dc/topology`·`PUT\|DELETE /dc/topology/positions` · 리소스 `zone-clusters`·`links`(`crud._prep_link` 계층 방향 검증) · 모델 `DcZoneCluster`·`DcLink`·`DcCanvasPosition` | `components/dc-inventory/DcTopologyBoard.tsx`(편집기 — 팔레트 끌어다 놓기 생성·손잡이/연결 모드·화면 이동/확대·키보드) · `topology/`(`Palette`·`Canvas`·`useCanvasView`·`actions`) · `DcTopologyInspector.tsx`(속성 패널 — 즉시 저장·구간 클러스터·관계) · `DcEntityDialog.tsx`(DC·구간·랙·장비 폼) · `topologyLayout.ts`(계층 띠·구간 상자·접힌 랙·leaf 칩 배치, 이름 제안·빈 U, 역할 색) · `useDcTopology` |
| **DC 인벤토리 서버 일괄 등록** (현업 엑셀 열 그대로 — 파일·붙여넣기) | `services/dc_inventory/server_sheet.py`(`COLUMNS` 머리글 별칭 · `interpret` 헤더 인식 · `to_parsed` → `importer.run_parsed` 의 racks·devices 형식 · `template_xlsx`) · `routers/dc_inventory.py` `/dc/import/servers/*` | `components/dc-inventory/DcServerImportPanel.tsx` · `ImportRowDetail.tsx` · `lib/tabular.ts`(`parseTabular`) |
| **DC 인벤토리** (랙·장비·인터페이스·케이블·IPAM, 서버 단일 원본) | `backend/app/routers/dc_inventory.py`(`/dc/*` — 12개 리소스 CRUD 는 `_register_crud` 로 생성, 화면 안 일괄 작업 `…/bulk`, 일괄 등록 `import/preview`·`import/apply`(+SSE `/stream`)·`export.xlsx`, 기존 데이터 연결 `devices/link/*`) + `models/dc_inventory.py` + `schemas/dc_inventory.py` + `services/dc_inventory/`(`crud` 공통 쓰기 경로 · `validation` U 겹침·케이블 중복·IP∈Prefix · `changelog` `dc_change_logs` · `device_registry` 서버스펙·인프라 노드 연결/미러 — `node_server_specs.py`·`infra_nodes.py` 가 `sync_spec`/`sync_infra_node` 호출 · `bulk` · `importer`/`exporter` Excel 양식 `SHEETS`) · 시드 `scripts/lab/seed_dc_inventory.py` · 왕복 검증 `scripts/dc_inventory/verify_import.py` · 설계 `docs/dc-inventory/DESIGN.md` | `frontend/src/pages/DcInventoryPage.tsx` · `components/dc-inventory/`(`DcDeviceTable`·`DcImportPanel`·`DcLinkPanel`) · `hooks/useDcInventory.ts` · `dcApi` · `lib/sse.ts`(`postSse` FormData) · `lib/download.ts` |
| 관리 서버 대장 | `backend/app/routers/management_servers.py` |
| Isilon NFS 모니터링 | `backend/app/routers/isilon_nfs.py` + `services/isilon_service.py` → `frontend/src/pages/IsilonNfsPage.tsx` |
| CIDR 계산기 / 주요 링크 | 링크 `GET/PUT /ui-settings/cluster-links`(`routers/ui_settings.py` — GET 클러스터 범위 필터 + `version`, PUT admin·`version` 409·http(s) URL 만) / CIDR 적용은 `PUT /clusters/{id}` → `frontend/src/pages/CidrCalculatorPage.tsx` · `ClusterLinksPage.tsx` |

### 서비스 카탈로그 (LAKE)

> PEP/APP 서비스(`/services`·`/pep-services`·`/app-services`, `service_entries` 라우터/모델)는
> 문서 관리 그룹과 기능이 중복돼 완전히 삭제되었다. LAKE 서비스와 관리 서비스(서비스 타입/
> 카테고리) 레지스트리만 남는다.

| 기능 | 위치 |
|---|---|
| 공통 서비스 (LDAP AD·KEYCLOAK·JENKINS·ARGOCD·NEXUS — 등록·설정 수집·변경 감지·실행 로그) | `backend/app/routers/common_services.py` + `services/common_services/{catalog,flatten,collectors,service}.py` + `models/common_service.py` → `frontend/src/pages/CommonServicesPage.tsx` · `components/common-services/` · `hooks/useCommonServices.ts` |
| LAKE 서비스 + 타입 | `backend/app/routers/lake_services.py` · `lake_service_types.py` + `services/lake_checkers/` → `frontend/src/pages/LakeServicesPage.tsx` · `LakeServiceDetailPage.tsx` |
| 관리 서비스 설정 (admin) | `backend/app/routers/service_categories.py` → Settings `?tab=mgmt-service` → `frontend/src/components/settings/ServiceCategoryManager.tsx`(카테고리) · `LakeServiceTypeManager.tsx`(서비스 타입), 둘 다 `domain` prop. 아이콘/색상 출처는 `hooks/useServiceCatalog.ts` |
| 클러스터 아이템/커스텀 필드 | `backend/app/routers/cluster_items.py` · `cluster_custom_fields.py` |

### 지식 / 소통
| 기능 | 위치 |
|---|---|
| 지식 허브 | `backend/app/routers/work_guide.py` → `frontend/src/pages/KnowledgeHubPage.tsx` · `WorkGuidePage.tsx` |
| DevOps Q&A / 업무 메모 | `backend/app/routers/ops_note.py` → `frontend/src/pages/OpsNotesPage.tsx` · `OpsNoteDetailPage.tsx` · `OpsNoteFormPage.tsx` |
| 마인드맵 / 온톨로지 | `backend/app/routers/mindmap.py`(`_validate_parent` 같은 맵·순환 422, 명시적 null 해제, 삭제 감사) · `ontology.py`(쓰기 operator+operate·영향 분석 read, 분석은 `impact_simulation` 기록) + `services/rag_service.py`(영향 시뮬레이션 제외·클러스터 범위 필터) → `frontend/src/pages/MindMapPage.tsx`(개요 트리) · `OntologyPage.tsx`(엔티티 표·엔티티/관계 추가) |
| 시트 (Excel 호환) | `backend/app/routers/sheets.py`(CRUD·`PUT /content` 409 충돌·가져오기 dry run·xlsx/csv 내보내기·버전 복원) + `services/spreadsheet/`(`model.py` 검증·한도, `xlsx_io.py` openpyxl 가져오기/내보내기·호환 경고) + `models/sheet.py`(`SheetDoc`/`SheetTab`/`SheetVersion`) → `frontend/src/pages/SheetsPage.tsx` · `SheetEditorPage.tsx` · `components/sheets/`(`SheetEditor`·`SheetGrid`·`store`·`engine`(fast-formula-parser)·`addr`·`clipboard`·`model`) · `hooks/useSheets.ts` |
| 트렌드 다이제스트 | `backend/app/routers/trends.py`(SSE `POST /trends/collect/stream`, `GET/PUT /trends/settings`, 쓰기 operator + 감사) + `backend/app/services/trends/` (github/rss 수집 + summarizer · `url_guard.py` SSRF 가드 · `collect_lock.py` 다이제스트 Redis 락 · `trend_settings.py` AppSetting `trends.settings`) → `frontend/src/pages/TrendDigestPage.tsx` |
| 사용자 VOC 게시판 | `backend/app/routers/voc.py` → `VocBoardPanel` (사이드바 SidePane) |
| 공감(리액션) | `backend/app/routers/reactions.py` → `ReactionBar` |
| 릴리즈 노트 패널 | `backend/app/routers/release_notes.py` (CHANGELOG.md 파싱) → `ReleaseNotesPanel` |

### 인증 / 사용자 / 설정
| 기능 | 위치 |
|---|---|
| 로그인/JWT/계정 역할·비밀번호 관리 | `backend/app/routers/auth.py`(`POST /auth/refresh` 슬라이딩 재발급 — `auth/security.py` `auth_time`·`SESSION_MAX_HOURS` 상한, `users.password_changed_at` 이후 토큰만 유효) + `frontend/src/hooks/useSessionExpiryWatch.ts`(활동 기반 자동 재발급·경고) · `stores/authStore.ts`(`setToken`·탭 동기화)(`User` 모델 = 담당자 명부 겸 로그인 계정, `models/user.py` 참고) → `frontend/src/pages/LoginPage.tsx` · `ChangePasswordPage.tsx` |
| 시스템 설정 (admin) | `backend/app/routers/ui_settings.py` · `terminal_appearance.py` → `frontend/src/pages/SettingsPage.tsx` |
| 담당자 명부 (겸 로그인 계정) / 내 담당자 정보 | `backend/app/routers/ui_settings.py`(`/assignees` = admin 전용 전체 목록 upsert, `/assignees/me` = GET 본인 행 + `profileComplete`(이메일·IP·좌석 등록 여부) / PUT 본인 행만 부분 수정) — `users` 테이블을 직접 다룬다(더 이상 별도 JSON 저장소 없음). 사번(employeeId) 입력 시 로그인 계정 자동 발급/해제. 역할 변경·비밀번호 재설정·삭제는 `auth.py` 의 `/auth/users/*`(admin 전용) 재사용. `services/assignee_accounts.py` 는 구버전 JSON 명부를 흡수하는 1회성 마이그레이션만 담당 → `components/settings/AssigneeManager.tsx`(Settings ▸ 시스템 담당자 탭, 서브탭 없이 명부+계정 한 표) · `components/layout/SelfAssigneePanel.tsx`(사용자 메뉴 SidePane) · `components/layout/ProfileSetupDialog.tsx`(첫 로그인 팝업 — `must_change_password` 면 비밀번호 변경 + 이메일·IP·좌석 필수, 닫기 불가, `App.tsx` `AuthedRoot` 에 마운트) · `hooks/useAssignees.ts` |
| 감사 로그 | `backend/app/routers/audit_logs.py` + `services/audit_logger.py` (Settings 탭) |
| 시스템 진단 | `backend/app/routers/system_diagnostics.py`(`GET /system-diagnostics`, admin) + `services/system_diagnostics.py`(섹션별 fail-safe 수집: 파드·부팅·Celery·DB lock/트랜잭션·점검 수행·서버 오류, `THRESHOLDS`) + `services/boot_state.py`(lifespan 단계 기록·미룬 DDL) + `services/pod_heartbeat.py`(Redis `pep:backend-pod:*` 30초 heartbeat, TTL 90초) → `frontend/src/components/settings/SystemDiagnosticsPanel.tsx`(Settings ▸ 시스템 진단) |
| 요청 ID 추적 · 서버 오류 기록 | `backend/app/services/request_context.py`(ID·로그 `[req=…]`) + `services/request_id_middleware.py`(ASGI, 응답 헤더 `X-Request-ID`·5xx 기록) + `main.py` 전역 예외 핸들러 + `services/system_error_logger.py` → `models/system_error_log.py`(`system_error_logs`, 보존 30일) + `backend/app/routers/system_errors.py`(`GET /system-errors`, admin) → `frontend/src/lib/requestId.ts`(axios 가 요청마다 ID 부여) · `lib/utils.ts` `formatApiError`(5xx·무응답에 요청 ID) · `components/common/Toast.tsx`(요청 ID 복사·원인 보기) · `components/settings/SystemErrorManager.tsx`(Settings ▸ 서버 오류) |
| 인앱 알림 · 알림 종 · 알림 화면 | `backend/app/routers/notifications.py`(개인 알림·SSE 스트림·개인 설정·발송 채널·알림 채널 CRUD) + `services/user_notify.py`(이벤트 카탈로그·받는 사람 판정·업무 이벤트 알림) + `services/work_alarms.py`(일정 알람 지연/오늘/내일 마감 판정·아침 마감 알림) + `services/user_notify_delivery.py`(메일·메신저 외부 발송) + `models/user_notification.py`(`UserNotification`·`UserNotificationPref`·`WorkAlarmDismissal`) + `routers/work_items.py` `/my-alarms`·`/{id}/watch` → `frontend/src/pages/NotificationsPage.tsx` · `components/notifications/` · `components/layout/WorkAlarmBell.tsx` · `components/ui/popover.tsx` · `hooks/useNotifications.ts` |
| JSON 백업/복원 | `backend/app/routers/backup.py` + `services/backup_service.py` (Settings 탭, meta/export/import 전부 admin 전용) · 가져오기 파일 스트리밍 파서 `services/backup_reader.py` |
| 테넌트 · 클러스터 실행 권한 (멀티테넌시 1단계) | `backend/app/models/tenant.py`(`Tenant`/`TenantMember`/`ClusterBinding`) + `services/cluster_access.py`(판정 `cluster_access_level`·`require_cluster_access`, 노드 SSH·일괄 실행용 host→클러스터 판정 `cluster_ids_for_hosts`) + `routers/tenants.py`(admin CRUD, `my-cluster-access`) + `auth/deps.py` `enforce_cluster_access`(`main.py` `_cluster_scoped` — 경로 `cluster_id` 에 GET=read·변경=operate 강제) + `get_cluster_scope`(목록형 조회 필터 `ClusterScope.apply` — clusters·daily-check summary·check-matrix grid·history·k8s events·alerts·playbooks). 프론트 실행 버튼 사전 비활성화는 `hooks/useCanOperate.ts` `useCanOperate(clusterId)`. 본문/엔티티로 클러스터가 정해지는 곳(bulk-exec, 배치잡, 플레이북, 클러스터 아이템, 효율화 롤백, exec/k9s/node-ssh WebSocket)은 핸들러에서 직접 호출 → `frontend/src/components/settings/TenantManager.tsx` · `hooks/useTenants.ts` |
| 사용자별·역할별 클러스터 권한 지정 (숨김/읽기/편집) | `backend/app/models/tenant.py` `ClusterUserGrant`(`cluster_user_grants`)·`ClusterRoleGrant`(`cluster_role_grants`, operator·viewer) + `services/cluster_access.py`(`cluster_access_with_source` — admin → 직접 지정 우선 → 역할 지정(`role_grants_for`) → 제한된 클러스터면 테넌트 판정 → 제한 없음, `restricted_cluster_ids`/`restricted_clusters_query`, `hidden_cluster_ids` 오버라이드) + `routers/cluster_access_grants.py`(admin — `/cluster-access/summary`·`/users/{id}`·`/grants/bulk`·`/roles`·`/role-grants/bulk`) + 같은 판정을 쓰는 `services/user_notify.py`·`public_pages.py`·`rag_service.py`·`routers/tenants.py` `my-cluster-access` → `frontend/src/components/settings/ClusterAccessManager.tsx` · `hooks/useClusterAccessGrants.ts` |
| 클러스터 API 엔드포인트 허용 대역 | `backend/app/services/cluster_endpoint_policy.py`(AppSetting `cluster_endpoint_allowlist`, `endpoint_denied_reason`·`check_endpoint`) + `routers/clusters.py`(생성·`api_endpoint` 변경·kubeconfig server(`_ensure_kubeconfig_server_allowed`) 422, `_iter_verify_steps` 미호출) + `routers/ui_settings.py`(`GET/PUT /ui-settings/cluster-endpoint-allowlist`, 변경 감사) → `frontend/src/components/settings/ClusterEndpointAllowlistSetting.tsx` · `hooks/useUiSettings.ts` `useClusterEndpointAllowlist` |
| viewer 클러스터 네트워크 정보 숨김 | `backend/app/services/cluster_network_mask.py`(AppSetting `cluster_viewer_network_mask`, `should_mask`·`mask_cluster`·`NETWORK_FIELDS`) + `routers/clusters.py`(목록·상세·cilium-config) + `routers/ui_settings.py`(`GET/PUT /ui-settings/cluster-viewer-mask`, 변경 감사) → `frontend/src/components/settings/ClusterViewerMaskSetting.tsx` · `hooks/useUiSettings.ts` `useClusterViewerMask` · `ClusterManagePage` 숨김 안내 |
| 업무·지식 데이터 테넌트 공유 범위 (멀티테넌시 3단계) | `backend/app/services/tenant_scope.py`(`TENANT_SCOPED_TABLES` = projects·work_items·work_guides·ops_notes·mindmaps, `TenantScope.apply/visible/ensure_assignable`, 업무 항목은 `work_item_visibility`/`work_item_visible` 로 소속 프로젝트 테넌트까지 반영) + `auth/deps.py` `get_tenant_scope` + 각 라우터(`projects`·`work_items`·`work_guide`·`ops_note`·`mindmap`) + `main.py` `_run_migrations`(tenant_id 컬럼) + `routers/tenants.py`(`/tenants/mine`, 삭제 409 가드) → `frontend/src/components/common/TenantScopeSelect.tsx`(각 작성 폼) · `hooks/useTenants.ts` `useMyTenants` |
| 메트릭 카드 공유 범위 · 테넌트 LLM 라우팅/사용량 (멀티테넌시 4단계) | `metric_cards.tenant_id`(`TENANT_SCOPED_TABLES` 에 포함 → 마이그레이션·테넌트 삭제 가드 공유) + `routers/promql.py`(`_card_or_404`, `/query/all` 은 캐시 후 `_visible_results`) · `tenants.llm_routing` + `services/llm/service.py`(`llm_tenant_context` ContextVar·`effective_route`·`TENANT_ROUTING_EXCLUDED`(embedding)·`tenant_usage_stats`) + `services/tenant_scope.py` `resolve_llm_tenant` + `routers/agent.py`(chat/stream 에 컨텍스트) + `routers/tenants.py`(`PUT /{id}/llm-routing`, `GET /llm-usage`) → `components/dashboard/AddMetricCardModal.tsx` · `components/settings/TenantManager.tsx` `TenantLlmRoutingCard` |
| 테넌트 실행 동시성 상한 · 감사 로그 테넌트 귀속 (멀티테넌시 5단계) | `backend/app/services/tenant_concurrency.py`(`owner_tenant`=클러스터 operate 바인딩 우선, `TenantRunSlots` Redis ZSET 슬롯·대기 등록, Celery 태스크용 `acquire_run_slot` → 상한 초과 시 `task.retry`·대기 초과 `TenantRunLimitTimeout`) + `celery_app.py` 적용 태스크(`run_batch_job`·`run_ops_check_batch`·`run_check_matrix_run_one`·`run_deep_check_for_cluster`·`run_k8s_efficiency_run`) + `tenants.max_concurrent_runs` · `routers/tenants.py` `GET /run-slots` · `services/audit_logger.py` `_resolve_tenant`(→ `audit_logs.tenant_id`/`tenant_name`) + `routers/audit_logs.py` `tenant_id` 필터 → `components/settings/TenantManager.tsx` `TenantRunSlotsCard` · `components/settings/AuditLogManager.tsx` |
| 화면별 접근 제어 서버 강제 | `backend/app/auth/feature_access.py`(`FEATURE_API_PATTERNS` = 화면 → 전용 API 정규식, `enforce_feature_access` 는 `main.py` `_auth` 에 포함) — 판정은 프론트 `hooks/useFeatureAccess.ts` `canAccessFeature` 와 동일해야 한다 |
| 스키마 점검/복구 (모델↔DB 드리프트) | `backend/app/routers/schema_health.py` + `services/schema_health.py` → `frontend/src/components/settings/SchemaHealthPanel.tsx` (Settings ▸ 스키마 점검 탭). 부팅 안전망은 `main.py` 의 `_sync_missing_model_columns`(누락 컬럼) + `_relax_not_null_drift`(레거시 NOT NULL) |

### Playbook / Ansible / 기타
| 기능 | 위치 |
|---|---|
| 플레이북 CRUD + 실행 | `backend/app/routers/playbooks.py`(+ `GET /{id}/runs` 이력, 백그라운드 실행 `POST /{id}/runs` → 진행 `GET /runs/{run_id}?since=N` · 취소 `POST /runs/{run_id}/cancel`) → `services/playbook_run_jobs.py`(실행 스레드 — 자격증명은 프로세스 메모리에만) → `backend/app/services/playbook_service.py`(DB 글루 — `begin`/`perform`/`execute_playbook_run`, 라우터·점검 매트릭스가 공유, `PlaybookRun` 이력·`log_lines`·`cancel_requested`, 사라진 실행 마감 `reap_if_stale`) → `backend/app/services/playbook_executor.py`(Popen 스트리밍 실행·프로세스 그룹 취소 + 결과 파싱) + `services/ansible_callbacks/pep_events.py`(ansible 콜백 플러그인 — 진행 `PEP_EVENT`·결과 `PEP_RESULT` 를 stderr 로) |
| 플레이북 페이지 | `frontend/src/pages/PlaybooksPage.tsx`, `frontend/src/components/playbooks/`(`PlaybookLogDialog.tsx` 에 최신 결과 + 이전 실행 이력 `usePlaybookRuns`, 실행 취소 `CancelPlaybookRunsButton`) + `hooks/usePlaybook.ts` `useRunPlaybook`(시작 → 1초 폴링으로 진행 줄을 실행 로그에) · `useCancelPlaybookRun` |
| Ansible 플레이북 소스 | `ansible/playbooks/` |
| 일일 점검 (Celery) | `backend/app/services/core_bundle_checker.py`, `backend/app/celery_app.py` |
| 트렌드 다이제스트 | `backend/app/services/trends/trend_service.py`(증분 수집·URL 전역 중복 제거·요약 재시도), `frontend/src/pages/TrendDigestPage.tsx` |
| 온톨로지 그래프 | `backend/app/routers/ontology.py` 외, `frontend/src/pages/OntologyPage.tsx` |

### 공통 UI / 인프라
| 기능 | 위치 |
|---|---|
| 테마 / CSS 변수 | `frontend/src/index.css` (`:root`, `html.light`, `html.dark`; 글자 전용 파생 토큰 `--primary-text`·`--status-*-text`·`--brand-jira-text`) — 캔버스·three.js 용 토큰 색은 `frontend/src/lib/chartTokens.ts`(`cssVarColor`·`useThemeColorKey`, D-120) — 대표 색 스냅샷은 `frontend/src/lib/themeSwatches.ts`(D-072, 사용자 메뉴 스와치·`components/settings/ThemeGallery.tsx` 가 공유). 선택값은 `stores/themeStore.ts`(localStorage 캐시) ↔ 서버 `home_prefs.theme`/`accent` 를 `hooks/useThemeSync.ts` 가 맞춘다 |
| MacCard 공통 컴포넌트 | `frontend/src/components/ui/MacCard.tsx` |
| 툴팁 HTML 이스케이프 (저장형 XSS 방지) | `frontend/src/lib/html.ts` `escapeHtml` — force-graph `nodeLabel`/`linkLabel` 처럼 HTML 문자열을 조립하는 곳은 사용자·외부 값마다 거친다(사용처 `OntologyPage`·`components/topology/Topology3D`·`components/packet-flow/FlowGraph3D`) |
| Sidebar(플랫폼 도메인) + 네비 설정 | `frontend/src/components/layout/Sidebar.tsx` (`NAV_MAP`/`GROUPS` 는 `navConfig.ts` 로 분리, `GROUPS.domain` 이 배치 결정) |
| leaf 단위 opt-in 앱 카탈로그(사이드바+상단바, Main UI 간소화 + 후속 개편) | `frontend/src/components/layout/installableApps.ts`(leaf 단위 설치 가능 카탈로그 + `sidebarAppSections()`/`topbarAppSections()`) + `AddAppDialog.tsx`(공용 카드형 추가 다이얼로그) → `HomePrefs.installedApps`(`backend/app/schemas/home_prefs.py` — `None` = 조직 기본값 따름, 리스트 = 사용자 지정; 공용 로직 `services/home_prefs.py`(`apply_update` 델타·초기화, `get/set_default_installed_apps`), `home_prefs.py` 라우터는 행 잠금 아래 갱신) · 조직 기본값 `GET/PUT /ui-settings/home-prefs-defaults` → `components/settings/DefaultAppsManager.tsx` · 순서 변경 `installed_apps_move` → `components/layout/InstalledAppOrder.tsx`(dnd-kit) — 옛 레이아웃 계정 이관은 `backend/app/main.py::_migrate_home_prefs_layout()`(행 단위 `layout_version` — 전역 sentinel 없음, 재실행 안전) |
| 전역 상단바(업무 도메인) | `frontend/src/components/layout/AppTopBar.tsx` + `NavFlyout.tsx`(`FlyoutShell`/`FlyoutLink`/`FlyoutAction` 공용, Sidebar 와 공유 — 키보드 메뉴 규약은 `DESIGN_SYSTEM.md` §12.8) — opt-in 설치된 업무 leaf + 즐겨찾기/Your Island, `lg:` 미만(<1024px)은 `Menu` 트리거 하나로 접힘(D-076, §12.10) |
| 지원 뷰포트 배너(D-076) | `frontend/src/components/layout/ViewportSupportBanner.tsx` → `PageStyleProvider.tsx` 최상단 전역 마운트, `DESIGN_SYSTEM.md` §12.10 |
| 커맨드 팔레트(Ctrl/⌘+K 화면·클러스터·최근 방문 검색) | `frontend/src/components/layout/CommandPalette.tsx` + `stores/commandPaletteStore.ts` (전역 단축키·마운트는 `PageStyleProvider.tsx`) |
| 권한 UX(viewer 쓰기 버튼 비활성+사유) | `frontend/src/hooks/useCanOperate.ts` — 적용처 `components/platform-status/*` (`DESIGN_SYSTEM.md` §12.9) |
| 세션 만료 UX(임박 경고·선제 로그아웃·returnTo) | `frontend/src/hooks/useSessionExpiryWatch.ts` · `lib/jwt.ts` · `stores/authStore.ts`(`markSessionExpired`/`expireAuthSession`/`consumeReturnTo`) → `pages/LoginPage.tsx` 배너 |
| 사내 SSO 로그인 (OIDC, R-7) | `backend/app/routers/auth_oidc.py`(공개 `/auth/oidc/{config,login,callback,exchange}` + admin `/auth/oidc/settings`·`/settings/test`) · `services/oidc_service.py`(AppSetting `auth.oidc`, discovery·JWKS·id_token 검증, state/handoff 임시 저장 Redis→메모리 폴백, `safe_return_to`) · client secret 은 `secret_box` 암호문 — 백업은 `backup_service.SENSITIVE_JSON_KEYS` 로 그 키만 마스킹 → `frontend/src/pages/LoginPage.tsx`(SSO 버튼·`/login?error=` 배너) · `pages/OidcCallbackPage.tsx`(handoff code 교환) · `components/settings/OidcSettingsPanel.tsx`(Settings ▸ 접근 제어) |
| 계정 잠금(5회 실패 · 메일 6자리 해제) | `backend/app/services/account_lockout.py`(AppSetting `auth.lockout` 정책 · `register_failure`/`register_success` · 등록 IP 예외 · `issue_code`/`verify_code` — 해시만 저장, 메일은 개인 알림 메일 채널) · `routers/auth.py`(`/auth/login` 423 · public `POST /auth/unlock/request`·`/verify` · admin `POST /auth/users/{id}/unlock`·`GET/PUT /auth/lockout/settings`) · `models/user.py`(`failed_login_count`·`locked_at`·`locked_ip`·`unlock_code_*`) → `frontend/src/components/auth/AccountUnlockPanel.tsx`(로그인 화면) · `components/settings/AssigneeManager.tsx`(잠금 아이콘·해제) · `components/settings/AccountLockoutSettings.tsx`(접근 제어) |
| 가입 신청 + 관리자 승인 | `backend/app/routers/auth_signup.py`(public `GET /auth/signup/config`·`POST /auth/signup`(202, IP 레이트리밋·honeypot) · admin `GET/PUT /auth/signup/settings`·`GET /auth/signup/requests`·`POST /requests/{id}/approve`·`/reject`) · `services/signup_service.py`(AppSetting `auth.signup` 기본 꺼짐, 비밀번호 정책·예약 아이디·이메일 도메인, `sweep` 만료·보존 정리, `login_status_hint` — `/auth/login` 이 계정 없는 아이디에 대기·거절·만료 안내) · `models/signup_request.py`(`signup_requests`, 대기 아이디 부분 unique 인덱스, 백업 `SENSITIVE_COLUMNS`) → `frontend/src/components/auth/SignupForm.tsx`(로그인 화면) · `components/settings/SignupRequestsPanel.tsx`(Settings ▸ 가입 신청, 승인·거절 실행 로그) · `lib/signupPolicy.ts` |
| 사내 디렉터리 로그인 (LDAP/AD, R-7) | `backend/app/services/ldap_service.py`(AppSetting `auth.ldap`, 직접 바인드·검색 후 재바인드, 허용 그룹, `escape_filter_chars`/`escape_rdn`, ldap3 지연 import — 없으면 로컬 로그인만) · `routers/auth.py` `/auth/login`(우선순위 `local_first`/`ldap_first`, 로컬 admin 보호, `auth_source` — `user_settings` 키) · `routers/auth_ldap.py`(admin `GET/PUT /auth/ldap/settings`·`POST /settings/test`) · 바인드 비밀번호는 `secret_box` 암호문, 백업 `SENSITIVE_JSON_KEYS` → `frontend/src/components/settings/LdapSettingsPanel.tsx`(Settings ▸ 접근 제어, 연결 확인 실행 로그) · `pages/ChangePasswordPage.tsx`(LDAP/SSO 계정 안내) |
| 다국어(i18n, R-6) | `frontend/src/i18n/`(`resources/ko.ts` 원천 · `en.ts` — 키 일치를 tsc 가 강제, `index.ts` 초기화·`applyLocale`, `useLocale.ts` `useLocaleSync`(서버 `home_prefs.locale` → localStorage `pep.locale` → `ko`), `useNavLabel.ts`, `format.ts`) · `components/layout/navConfig.ts` `labelKey` · 언어 메뉴는 `Sidebar.tsx` |
| 접근성 자동 스캔 (R-3) | `scripts/a11y/axe_scan.py`(Playwright + axe-core, WCAG 2.1 A/AA, 테마별 실행·`--fail-on`) · `scripts/a11y/routes.json`(대상 라우트·출처 추정 표) · 수동 실행 워크플로 `.github/workflows/a11y.yml`(Postgres·Redis·백엔드·vite 기동 → 테마 선택 스캔, `--fail-on`, 아티팩트) |
| 모달 어댑터 검사 (R-2) | `scripts/ui/check_dialogs.py` — `aria-modal` 을 그리는 .tsx 는 `components/ui/dialog`·`useModalA11y`·`useModalHistory` 중 하나를 써야 한다(CI frontend job) |
| 실행형 콘솔 보안 (13차 D-169~D-180) | 서버 `backend/app/services/command_mask.py`(`mask_command`·`audit_command`(500자)·`audit_hosts`(20개) — 감사·`executed_command` 마스킹) · `services/ssh_pty.py` `authenticate_ws`/`deny_ws`(WS close 4401 토큰·4402 권한·4413 테넌트를 accept 후 전달) · `services/cilium_trace_service.py` `CILIUM_READONLY_COMMANDS`(밖은 admin, `GET /cilium/{id}/exec-command/allowlist`) · etcdctl·mc·tcpdump·node-ssh test·k9s WS 의 host 소속 클러스터 operate 판정 → 프론트 `frontend/src/lib/dangerCommand.ts`(etcdctl·mc·셸 읽기 전용 allowlist, 밖은 danger 확인) · `lib/commandMask.ts`(서버와 같은 규칙, 비밀값 든 명령 저장 차단) · `lib/ciliumCommand.ts` · `lib/terminalPopout.ts`(팝업 handoff `postMessage` 왕복 — 저장소 미사용) · 운영레벨 `guarded`(보호 — `schemas/ui_settings.py` `default_guarded`, `hooks/useOperationLevels.ts` `isGuardedLevel`, 연결 전 확인·k9s 읽기 전용 기본) |
| NS 선택 기억 (K8s 허브 — 마지막 선택 NS · 최근 선택 NS 3개, 계정·클러스터별) | `backend/app/routers/ns_prefs.py`(`/me/ns-prefs`) + `schemas/ns_prefs.py` + `services/ns_prefs.py`(`user_settings` 의 `ns_prefs` 키 재사용, 마이그레이션 없음) → `frontend/src/hooks/useNsPrefs.ts`(`useNsSelection` — TanStack Query 캐시가 탭 간 공유 저장소, 낙관적 갱신 + 400ms 디바운스 저장) · `components/k8s/NsRecentChips.tsx`(`NamespaceMultiSelect` 가 자동 표시, `NamespaceSingleSelect showRecent`) · 소비처 `K8sManagePage`·`NamespaceDashboardPanel`·`K8sLogsPage` |
| 홈 개인화 (기본 홈 탭 · 즐겨찾기 · 최근 방문) | `backend/app/routers/home_prefs.py` + `schemas/home_prefs.py`(`user_settings` 재사용) → `frontend/src/hooks/useHomePrefs.ts` · `hooks/useFavorites.ts` · `stores/recentPathsStore.ts` · `components/layout/FavoritesFlyoutBody.tsx`(AppTopBar·Sidebar 공유 드롭다운) |
| 계정별 로컬 설정 분리 | `frontend/src/lib/personalStorage.ts`(localStorage 개인 키 계정별 바꿔 끼우기 + 오래된 보관본 정리 `pruneProfiles`, `authStore.setSession` 에서 호출) |
| 로컬 개인 설정 기기 간 동기화 | `backend/app/routers/home_prefs.py`(`GET/PATCH /me/local-prefs`) + `services/local_prefs.py`(허용 키·제외 목록·크기 상한, `user_settings.local_prefs` 델타 병합) → `frontend/src/lib/localPrefsSync.ts`(앱 로드 전 3-way 동기화 `bootLocalPrefsSync` — `main.tsx`, 로그인 후 `syncLocalPrefs`, 15초·탭 숨김·로그아웃 직전 업로드 `pushLocalPrefs`) |
| 라우팅 | `frontend/src/App.tsx` |
| Axios API 클라이언트 | `frontend/src/services/api.ts` (snake_case→camelCase 자동 변환) |
| TanStack Query 훅 | `frontend/src/hooks/use*.ts` |
| 공유 타입 | `frontend/src/types/index.ts` |

---

## 🍳 Recipes (자주 하는 작업)

### 새 백엔드 엔드포인트 추가
1. `backend/app/routers/<module>.py`에 `APIRouter` 핸들러 작성
2. `backend/app/routers/__init__.py`에서 re-export
3. `backend/app/main.py`에서 `app.include_router(..., prefix="/api/v1")`
4. Pydantic 스키마가 필요하면 `backend/app/schemas/`에 추가

### 새 프론트 페이지 추가
1. `frontend/src/pages/FooPage.tsx` 생성
2. `frontend/src/App.tsx`에 `<Route path="/foo" element={<FooPage />} />` 추가
3. Sidebar 메뉴 필요 시 `frontend/src/components/layout/navConfig.ts`의 NAV_MAP 업데이트
4. 서버 데이터는 `frontend/src/hooks/use*.ts`에 TanStack Query 훅으로, 클라이언트 상태는 `frontend/src/stores/`에 Zustand로

### 새 Cluster 컬럼 추가 (DB 마이그레이션)
1. `backend/app/models/cluster.py`에 `Column(...)` 추가
2. `backend/app/main.py` `_run_migrations()`의 `new_cluster_cols` 리스트에 `(col_name, col_type)` 추가
3. `backend/app/schemas/cluster.py` `ClusterBase` / `ClusterManageUpdate`에 필드 추가
4. 프론트 `frontend/src/types/index.ts` `Cluster`/`ClusterManageUpdate`에 필드 추가
5. 수정 폼 `frontend/src/pages/ClusterMetaFormPage.tsx`에 입력 필드 추가

### 대상 K8s 에 API 호출 추가
1. 클라이언트는 **항상** `services/k8s_client_pool.py` 의 `get_api_client(cluster)`(또는 경로가 있으면 `get_api_client_for_path`)로 얻는다. `config.new_client_from_config()`·전역 `config.load_kube_config()`/`load_incluster_config()` 를 새로 쓰지 않는다(요청마다 TLS 핸드셰이크 / 다른 클러스터로 새는 race).
2. 풀 클라이언트는 공유되므로 `close()` 는 no-op 이다 — 설정(`configuration`/헤더)을 바꾸지 않는다.
3. 대량 LIST 는 `services/k8s_paging.py` `iter_all` 로 페이지 스트리밍하고, 존재 여부만 필요하면 `limit=1`.
   화면 목록처럼 몇 필드만 읽는다면 `services/k8s_raw.py` `raw_call` 로 모델 역직렬화를 생략하고, 반복 조회되는 목록은 `services/k8s_list_cache.py` 의 `list_cache` 로 감싼다(그룹 키는 `cache_group(client)`). 풀 클라이언트를 거친 쓰기는 자동 무효화되고, kubectl/helm 서브프로세스로 쓰면 `invalidate_kubeconfig(path)` 를 직접 부른다.
4. `_request_timeout` 을 빼먹어도 기본값(`K8S_API_TIMEOUT`)이 주입되지만, 화면 응답 경로는 더 짧게 명시한다.

### 새 Health Checker 추가
1. `backend/app/services/checkers/my_checker.py` — `BaseChecker` 상속, `check()` 구현
2. `backend/app/services/checkers/__init__.py`의 `CHECKER_REGISTRY`에 타입 문자열 매핑
3. 프론트 `frontend/src/components/dashboard/AddonCard.tsx`에서 `AddonDetails`에 `case 'my-type':` 추가
4. 결과 필드가 있으면 `details` JSONB에 추가 (camelCase 변환 자동)

### 모달 대신 페이지 변환 (Issue/Task/Cluster 스타일)
- 기존 모달을 `FooFormPage.tsx`로 이관, `useParams<{ id: string }>()` + `useNavigate()` 사용
- 목록 캐시(`useXxx()`)에서 `id`로 find — 별도 GET 엔드포인트 없이도 edit 모드 가능
- `App.tsx`에 `/foo/new`, `/foo/:id/edit` 라우트 추가
- 목록 페이지에서 모달 trigger를 `navigate('/foo/new')` / `navigate(\`/foo/\${id}/edit\`)`로 교체

---

## 🚦 Status 용어 (일관성)

| StatusEnum | 의미 | Dashboard 라벨 | 색상 |
|---|---|---|---|
| `healthy` | 전체 정상 | 정상 | 초록 |
| `warning` | 일부 경고 | 경고 | 노랑 |
| `critical` | 일부 addon 심각 (연결은 됨) | 위험 | 빨강 |
| `pending` | 아직 연결 미확인 / 연결 실패 | **미연결** | 회색 |

"연결 실패"는 `critical`이 아닌 `pending`으로 씁니다 (verify 엔드포인트에서 설정). `critical`은 API 서버가 살아있지만 내부 addon 중 일부가 심각할 때만.

---

## 🧪 Test / Verify 명령

```bash
# Frontend
cd frontend && npm run lint                      # ESLint (warnings 0 enforced)
cd frontend && node node_modules/typescript/bin/tsc --noEmit
cd frontend && npm run build

# Backend
cd backend && pytest -v                          # 요구: Postgres 실행 중
cd backend && python3 -c "import ast; ast.parse(open('app/routers/clusters.py').read())"  # 빠른 syntax 체크

# Full stack (docker-compose)
docker-compose up -d
# Frontend: http://localhost:5173  Backend: http://localhost:8000/docs
```

---

## 📝 맵 관리 정책

- 이 파일은 **파일 추가/삭제/주요 리네이밍 시** 업데이트.
- 아키텍처/규약 변경은 [CLAUDE.md](./CLAUDE.md)에 기록, 이 파일은 경로 참조만.
- 낡은 정보는 해가 되므로 불확실하면 CLAUDE.md를 신뢰.
