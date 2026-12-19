# Batch Jobs (홈 `/` → **플랫폼 현황** 탭의 **배치잡** 서브탭, 구 독립 라우트 `/batch-jobs`)

> 화면 명세 — 그룹 「DevOps — Playbook / Batch Job / 명령어」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **2026-10-14 (D-128) → 2026-12-14 D-261 로 대체**: "선택 N개 실행" 은 잡별 큐잉/스킵 결과를 보이고, 오류는 토스트로 알린다.

> **화면 병합(2026-08)**: 독립 사이드바 메뉴였던 Batch Jobs 를 삭제하고 홈의 "플랫폼 현황" 탭
> 안 서브탭으로 접었다 — 둘 다 클러스터 단위 운영 화면이라 화면 수를 줄인 것뿐, 데이터
> 모델/백엔드는 무변경이다(배치잡은 상태를 바꾸는 "액션", 점검 매트릭스는 읽기 전용
> "상태 조회"라 매트릭스 셀 자체로 흡수하지는 않았다 — `HomePage.tsx` 안에서 컴포넌트를
> 그대로 재사용). 진입: 홈 → `플랫폼 현황` 탭 → `배치잡` 서브탭(Settings 접근 제어에서
> `/batch-jobs` 를 끄면 이 서브탭 버튼 자체가 안 보임 — `useNavCatalog().featureAllowed`).
> 사이드바 `DevOps` 그룹 메뉴에서는 빠졌다. 구 URL `/batch-jobs` 는 `/` 로 리다이렉트되고,
> `panelRegistry.ts` 의 Island 패널 등록(`BatchJobsPage` 직접 임베드)은 라우트와 무관해
> 그대로 유지된다. `BatchJobsPage` 는 원래 독립 라우트 페이지라 전체화면 셸을 두르는데,
> `HomePage.tsx` 가 `.island-embed` 래퍼(Your Island 임베드와 동일 패턴, `index.css`
> `.island-embed :is(.min-h-screen,...)` 규칙)로 그 셸을 무력화해 서브탭 안에 자연스럽게
> 앉힌다.

- **파일**: `frontend/src/pages/BatchJobsPage.tsx`(현재 `HomePage.tsx` 가 임베드) (+ `components/batch-jobs/BatchJobTable.tsx`, `BatchJobRow.tsx`, `BatchJobClusterGroup.tsx`, `CronBadge.tsx`, `BatchJobFilters.tsx`, `BatchJobSlideOver.tsx`(+`.EditForm`/`.RunForm`/`.RunHistory`/`.SavedCreds`), `BatchJobLogDetail.tsx`, `CreateBatchJobWizard.tsx`(+`.StepType`/`.StepHost`/`.StepSchedule`), `UnregisteredTypeChips.tsx`, `StatusPill.tsx`, 공통 `ClusterSidebar`/`ConfirmDialog`/`ExecOutputTabs`/`useToast`/`ui/tooltip`)
- **목적 / UX**: etcd defrag, snapshot 저장, K8s 완료/실패 Job 정리 등 클러스터별 반복적 운영 작업(batch job)을 등록하고 수동/일괄/스케줄(cron) 실행하며 실행 이력을 확인한다. SSH 잡은 대상 호스트·자격증명을 잡에 저장해두고 재사용하며, non-SSH(클러스터 스코프) 잡은 클러스터 kubeconfig 로 백엔드에서 직접 실행된다.
- **UI 구성**:
  - 좌측 `ClusterSidebar` — **단일 선택 + 전체** 모드(`iconOnly` + `allowAll` + `allLabel="전체"`, `selectedId`/`onSelect`).
  - 헤더: 잡 개수/실패/실행 중 요약, "새 잡" 버튼(클러스터 미선택 시 빈 wizard, 선택 시 prefilled).
  - `MacCard "배치 잡"`: `BatchJobFilters`(상태 필터 + 검색), 체크박스 다중 선택 시 일괄 실행 바(저장된 자격증명으로 `bulkRun`). **전체 모드**에서는 잡이 등록된 클러스터별로 `BatchJobClusterGroup` collapsible 섹션(클러스터명·region·운영등급·잡/실패/실행중 통계 헤더 + 섹션별 `BatchJobTable` + `UnregisteredTypeChips`)으로 그룹핑되고, **단일 클러스터 선택**시에는 기존처럼 flat `BatchJobTable` + `UnregisteredTypeChips`. 그룹 섹션 테두리+상태 dot 는 cron 건강 상태(`filters.ts` `aggregateCronHealth`)로 착색 — 정상 초록/비정상 레드/중지 회색/실행 중 블루, 접힌 상태에서도 판독 가능.
  - `BatchJobTable` 각 행(`BatchJobRow`): 좌측 보더가 cron 건강 상태(`cronHealth`) 색으로 tint(선택 시 primary), cron 컬럼은 `CronBadge`(색상 코드 배지 — 등록됨/대기 중/평가 오류/자격증명 없음/꺼짐 + hover 툴팁으로 cron 식·활성화·저장 자격증명·스케줄러 최근 평가·최근 실행 노출), 우측 "실행" 컬럼에 상태에 따라 ▶(즉시 실행, hover 로 잡 상세 툴팁) 또는 ■(중지, 실행 중일 때만) 아이콘.
  - 우측 `BatchJobSlideOver` — 행 클릭 시 잡 상세(수정/실행/이력/자격증명), 뷰포트 <1280px에서는 overlay 모드. 실행 이력 위에 **"최근 실행 로그"**(`BatchJobLogDetail` — mc 클라이언트 콘솔과 동일한 상태/트리거/실행자/호스트/exit/시간 sticky 헤더 + **실행 단계 타임라인**(`ExecutionStepsTimeline` 재사용, 타입 descriptor 의 `stepPlan`+run 의 `steps`) + **실측 명령 trace**(`CommandTraceList` — kind 배지/exit/duration/펼침 출력) + `ExecOutputTabs`)가 펼치지 않아도 항상 노출. 실행 중인 잡은 액션 바의 "지금 실행" 버튼이 "지금 중지"로 바뀐다.
  - `CreateBatchJobWizard`(3단계: 타입 → 호스트 → 스케줄) — 1단계에 **실행 방식** 토글(시스템 제공/스크립트 선택, Phase 2): "스크립트 선택" 시 `/scripts` 라이브러리의 shell/ansible_playbook kind 스크립트만 고를 수 있고(python 은 Phase 2 K8s Job 실행기 대기 — 목록에서 제외), 버전 고정(항상 최신/특정 버전) 선택 가능. 등록 후에는 job_type(및 스크립트 연결)이 불변이라 EditForm/슬라이드오버 헤더는 잡 타입 대신 스크립트 이름을 표시. 삭제/중지 시 `ConfirmDialog`(위험 확인).
- **Frontend**: `useBatchJobTypes`, `useBatchJobs`, `useDeleteBatchJob`(+ 컴포넌트 내부에서 `useCreateBatchJob`/`useUpdateBatchJob`/`useRunBatchJob`/`useStopBatchJob`/`useTestBatchJobConnection`/`useBatchJobRuns`(15초 폴링), 모두 `hooks/useBatchJobs.ts`), `useClusters`. 순수 로컬 state(Zustand 스토어 없음)로 `selectedClusterId`, `statusFilter`, `search`, `sort`, `selectedJob`, `wizardCtx`, `selectedIds`(일괄 실행용), `collapsedClusterIds`(그룹 접기), `overlayMode`(matchMedia) 관리. 일괄 실행은 훅이 아닌 `batchJobsApi.bulkRun()` 직접 호출 + `useToast`로 결과 알림. cron 배지/즉시 실행·중지 아이콘의 hover 는 shadcn `Tooltip`(Base UI, `components/ui/tooltip.tsx`) — `BatchJobTable` 루트를 `TooltipProvider` 로 감싼다.
- **Backend**: `GET /api/v1/batch-jobs/types`(등록된 job_type 목록, `requires_ssh` 포함), `GET/POST /api/v1/batch-jobs`, `PUT/DELETE /api/v1/batch-jobs/{id}`, `POST /api/v1/batch-jobs/{id}/run`(동기, timeout 600s), `POST /api/v1/batch-jobs/{id}/stop`(실행 중지 — 아래 참고), `POST /api/v1/batch-jobs/bulk-run`(Celery `run_batch_job.delay()`로 비동기 큐잉, 저장된 자격증명 없으면 스킵), `GET /api/v1/batch-jobs/{id}/runs`, `GET /api/v1/batch-jobs/runs/{id}`, `POST /api/v1/batch-jobs/{id}/test-connection`(SSH 잡은 SSH 연결 검증, non-SSH 잡은 K8s 사전 점검 `_k8s_preflight` — kubeconfig 해석→kubectl 바이너리→인증 /healthz→RBAC can-i 를 `mode:"k8s"`+`checks[]` 로 반환) — 전부 `backend/app/routers/batch_jobs.py`. create/update/delete/run/bulk-run/stop 은 `audit_logger.record()`(action=`batch_job.*`)로 감사 로그도 남긴다(admin 이 Settings 감사 로그 조회에서 누가/언제/무엇을 했는지 추적). 서비스: `app/services/batch_job_service.py`(`execute_job`, `get_job_or_404` — 수동/일괄 실행 시 요청 사용자를 `triggered_by_user_id`/`triggered_by_username` 로 전달; `_run_and_record` 가 실행 *전*에 BatchJobRun 을 status="running" 으로 먼저 만들어 중지 대상이 항상 존재하게 함), `app/services/batch_jobs/`(`@register_executor` 패턴으로 job_type별 executor 등록, `list_executors`/`get_executor`; SSH executor `etcdctl_defrag`/`shell_command` + non-SSH(`requires_ssh=False`) executor `k8s_job_cleanup` — 클러스터 kubeconfig 로 kubectl 직접 실행, dry_run 기본; `script_executor.py`(`job_type="script"`, Phase 2) — `BatchJob.execution_mode="script"` 인 잡 전용, 실제 shell/ansible 내용은 `execute_job()` 이 `script_id`/`script_version_id`(null=항상 최신)로 `ExecutableScript(Version)` 을 로드해 `ExecutionContext.script_kind/script_content/script_inventory_content` 에 주입하고 `BatchJobRun.script_version_id` 로 실제 실행된 버전을 스냅샷; `base.py` 의 `CancelToken` 이 SSH client/kubectl Popen 을 attach 해 중지 요청 시 강제 종료), `app/services/active_runs.py`(수동 실행용 in-process 취소 레지스트리), `app/services/ssh_runner.py`(paramiko 기반 `test_connection`, `_exec_ssh`/`run_bulk` 가 `cancel_token` 을 받아 SSH client 를 attach), `app/services/secret_box.py`(자격증명 암/복호화). 모델: `backend/app/models/batch_job.py`(`BatchJob` — cron·`encrypted_password`/`encrypted_private_key`·`last_schedule_check_at`/`last_schedule_note`·`active_task_id`(Celery revoke 대상 추적)·**`execution_mode`(system/script)·`script_id`/`script_version_id`(Phase 2 — FK, null 버전=항상 최신)**; `BatchJobRun` — `triggered_by_user_id`/`triggered_by_username`(실행자 스냅샷)·`params_snapshot`(그 실행에 실제로 쓰인 merge 후 파라미터, admin 감사용)·**`steps`/`commands`(JSONB — 단계별 실행 trace + 실측 명령 기록, deep check `ExecutionStep` 과 동일 shape, 예외 경로 포함 영속)**·**`script_version_id`(스크립트 기반 잡이 이 실행에서 실제로 사용한 버전 스냅샷)**, status 에 `cancelled` 추가). 실행기 계측: `services/batch_jobs/base.py` 의 `_step()`/`_record_command()`/`step_plan`(타입별 정적 단계 계획, descriptor 로 노출), kubectl 실패는 `services/k8s_diagnose.py` `classify_kubectl_failure` 로 connect_error/auth_error/error 분류, kubeconfig 실패 사유는 `services/kubeconfig.py` `resolve_kubeconfig` 가 생성.
- **핵심 기능**:
  - 클러스터 단일 선택/전체 보기(전체는 클러스터별 그룹 섹션), 상태 필터(전체/실패/실행중 등) + 텍스트 검색
  - 체크박스 다중 선택 후 저장된 자격증명으로 여러 클러스터 잡을 Celery 백그라운드 일괄 실행(`bulk-run`), 큐잉/스킵 결과를 토스트로 안내
  - 잡별 슬라이드오버에서 수정/수동 실행(요청 시 자격증명 override 가능)/최근 실행 로그(`BatchJobLogDetail`)/실행 이력(`BatchJobSlideOver.RunHistory`)/저장된 자격증명 관리(`.SavedCreds`)
  - cron 스케줄 등록 시 자격증명·기본 호스트 저장이 필수(422로 강제, `_require_cron_credentials`) — 백엔드가 매분 silent skip 되는 상황을 사전 차단. non-SSH 타입(`requires_ssh=False`)은 이 검증에서 제외(호스트/자격증명 불필요)
  - **K8s Job 정리(`k8s_job_cleanup`)**: 완료/실패 Job 을 kubeconfig 로 조회·삭제하는 non-SSH 잡 — dry_run 기본, active Job 보호, `older_than_hours`/네임스페이스 제외/라벨 셀렉터 필터. 위저드/실행 폼이 호스트·자격증명 입력을 자동 생략
  - 연결 테스트(`test-connection`): SSH 잡은 SSH 자격증명/네트워크 검증, non-SSH 잡은 "사전 점검" — kubeconfig/kubectl/인증 healthz/RBAC 단계별 결과를 실행 폼에 행으로 표시
  - **단계별 실행 추적**: 실행 결과·이력 카드에 실행 단계 타임라인 + 실측 명령 trace 표시 — 어느 단계에서 실패했는지, 실제 어떤 명령이 나갔는지(exit/출력 발췌) 판독. kubectl 실패는 연결/인증/기타로 분류돼 상태 pill 에 반영
  - 실행 이력 15초 자동 갱신 + 트리거 배지(수동/스케줄/일괄), 일괄 실행은 trigger="bulk" 로 기록
  - **admin 실행 추적성**: 실행자(수동/일괄만, 스케줄은 시스템)와 그 실행에 실제로 쓰인 파라미터 스냅샷(dry_run 여부 등)이 로그 상세 카드에 노출되고, 등록/수정/삭제/실행/중지는 감사 로그에도 기록
  - **실행 중지**: 테이블 행 또는 슬라이드오버에서 실행 중인 잡을 즉시 중지 — 수동 실행은 SSH 채널/kubectl 프로세스를 직접 닫아, 스케줄/일괄은 Celery revoke(terminate)로 중단. 실제 강제종료 성공 여부와 무관하게 DB 상태는 항상 `cancelled` 로 정정됨
  - **행별 즉시 실행**: 잡을 열지 않고 테이블에서 바로 실행하는 ▶ 아이콘(저장 자격증명/non-SSH 필요, 없으면 비활성화+안내). **`enabled=false`(비활성화)면 스케줄뿐 아니라 이 ▶ 버튼과 슬라이드오버 "실행" 폼도 함께 막힌다**(서버 `POST /{id}/run` 도 400 으로 동일하게 거부 — 이전엔 스케줄 디스패처/일괄 실행만 `enabled` 를 지켰고 이 즉시 실행 경로만 검사가 빠져 있었다). 꺼진 잡은 이름 아래 `PowerOff` 아이콘 + "사용 안 함" 배지로 표시되고, ▶ 버튼/실행 폼 모두 비활성화 사유(꺼짐 vs 자격증명 없음)를 구분해 툴팁으로 안내한다. "꺼짐"의 의미는 **앞으로의 새 실행(스케줄+수동)만 막는 것**이고 이미 클러스터에 떠 있는 K8s 리소스는 건드리지 않는다(`k8s_job_cleanup` 은 애초에 영속 Job/CronJob 리소스를 만들지 않고 `kubectl get/delete jobs` 만 수행하므로 "꺼도 남아있는 리소스"가 존재하지 않는다).
  - 미등록 job_type을 클러스터별로 안내하는 `UnregisteredTypeChips` → wizard로 바로 등록 유도
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
  - **[2026-09-15, D-066]** 이 화면 자체는 무변경 — 다만 점검 매트릭스/운영 점검 콘솔이 여기 등록된
    잡을 **이름**으로 카탈로그에 연결해 실행할 수 있게 됐다(`BatchJob.name` 이 논리 키, 기존
    `BatchJobRun` 이력에 그대로 쌓임). 무인 실행(매트릭스 cron/일괄)은 이 화면의 "저장된 자격증명"만
    사용하고, 없으면 결과 메시지에 사유가 남는다. 자세한 내용은 "운영 점검 콘솔"/"홈" 섹션 참고.
