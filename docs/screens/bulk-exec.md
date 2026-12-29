# 노드 일괄 실행 (SSH/SCP) (`/bulk-exec`)

> 화면 명세 — 그룹 「클러스터 — 관리 / 버전 / 실행 콘솔 / LAKE / APM」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/BulkExecPage.tsx` (+ `components/common/{ConfirmDialog,LogViewer,DebugLogPanel,ResizeGrip,DoubleScrollX}`, `components/bulk-exec/{SavedScriptPanel,SavedScriptEditorModal,TargetAuthSection,ClusterNodeGroup,AdvancedSettings,RemoteFetchPanel,ResultsCard,SummaryResultsTable,RunConfirmSummary}`, `resultExport.ts` CSV·TXT 내보내기)
- **목적 / UX**: 여러 클러스터의 여러 노드를 한 번에 선택해 SSH 명령 실행 또는 SCP 파일 업로드를 병렬/순차로 수행하고, 결과를 요약/상세 뷰로 확인·필터링·내보내기(CSV/TXT/클립보드)한다. 운영자가 대규모 노드에 동일 작업을 배포할 때 쓰는 실행 콘솔.
- **UI 구성**: **로그 중심 실행 화면(DESIGN_SYSTEM §12.6.1)**. 상단 `명령 실행 (SSH)` / `파일 업로드 (SCP)` 탭(role=tablist·방향키) 아래 `[320px 제어 | 결과]` 2열을 뷰포트 높이에 고정한다. 결과는 탭별로 보관.
  - `ClusterSidebar` — `multiSelect` + `iconOnly` (다중 선택 패턴, `selectedIds`/`onMultiSelectChange`)
  - 좌 제어: 접이식 **대상·인증**(요약 한 줄 `root@노드 N개:22 · 비밀번호` — 클러스터별 노드 체크박스 `ClusterNodeGroup`(목록만 제한 높이 스크롤) + 사용자/포트/인증 방식/보이는 라벨의 자격증명) → 명령(bash/python, `SavedScriptPanel`, 입력 중 `조회 명령`/`변경 명령` 배지) 또는 SCP 원격 경로·내용(파일/다른 노드에서 불러오기·로컬 저장) → 접이식 **고급 설정**(병렬/순차·동시성·제한 시간·묶음) → 하단 고정 실행 바(실행↔중지, `role="alert"` 오류 한 곳, `Ctrl/⌘+Enter`).
  - 우: 결과 카드(실행 전 `EmptyState`; 요약 `SummaryResultsTable` ↔ 상세 테이블, 공통 필터, CSV/TXT/클립보드 — 스크롤은 카드 내부 한 겹, 상세 행 `ExecOutputTabs` 는 `max-h-none`).
  - 확인: bash 조회 명령(`judgeCommand(…, 'shell')`)은 확인 없이 바로 실행, 그 밖의 bash·python 스크립트·SCP 업로드만 `ConfirmDialog danger`(사유 1줄). 오류는 토스트(D-261). `useTerminalEnvSync` 로 선택 클러스터 운영등급 → 터미널 Appearance(개발/운영) 자동 적용(다중 선택은 하나라도 운영이면 ops).
- **Frontend**: `useClusters()`, `useQueries`로 선택된 클러스터별 노드 목록 병렬 조회(`bulkExecApi.nodeList`), `useAbortableMutation`으로 `bulkExecApi.run`. 저장 스크립트는 `useSavedScripts`/`useCreateSavedScript`/`useUpdateSavedScript`/`useDeleteSavedScript`(TanStack Query, `savedScriptsApi`). 로컬 state: `clusterIds`(다중), `selected`(Set, `clusterId::nodeName` 키), `language`(bash/python), 실행 옵션 다수. 호출 함수: `bulkExecApi.nodeList`, `bulkExecApi.run`.
- **Backend**: `GET /api/v1/clusters/{cluster_id}/node-list`, `POST /api/v1/bulk-exec/run` — `backend/app/routers/bulk_exec.py`. `require_operator` 권한 필요, `app/services/ssh_runner.py`(`SSHTarget`, `run_bulk`)로 paramiko 기반 SSH/SCP 실행(병렬/청크 단위), `app/services/audit_logger`로 감사 로그 기록. `language="python"` 이면 `app/services/script_wrap.py`(순수 함수)가 스크립트 본문을 `python3 - <<'DELIM' ... DELIM` heredoc 으로 감싸 원격 실행 — 실행 자체는 여전히 DB 모델 없이 휘발성. 저장 스크립트 CRUD 는 `GET/POST /api/v1/saved-scripts`, `GET/PUT/DELETE /api/v1/saved-scripts/{id}` — `backend/app/routers/saved_scripts.py` + `SavedScript` 모델(사용자별, `username` 소유권 검사). SCP 업로드 내용을 다른 노드에서 읽어오는 `POST /api/v1/bulk-exec/fetch-file`(`require_operator`) 는 `ssh_runner.fetch_remote_file`(SFTP pull, UTF-8 텍스트·2MB 상한)을 씀 — 결과는 응답으로만 반환(비저장), 감사 로그에 `bulk_exec.fetch_file` 로 기록.
- **핵심 기능**:
  - 다중 클러스터 × 다중 노드 선택 (클러스터별 그룹 UI)
  - SSH 명령 실행 / SCP 파일 업로드, 병렬(동시성 조절)·순차 모드, 청크 단위 실행(대규모 완화)
  - 비밀번호/Private Key 인증(비밀번호는 세션 자동 입력 D-304, 개인키는 저장하지 않음), 실행 중 중지(abort)
  - **유지보수 제외**: 「일괄 작업 대상에서 기본 제외」가 켜진 유지보수 중인 노드는 「유지보수」로 표시하고(사유·종료는 hover, `common/MaintenanceTag`) 모두 선택에서 뺀다. 하나씩 체크하면 들어가고 확인 창에 이름이 나온다. 고른 뒤에 걸린 유지보수는 `POST /bulk-exec/run` 이 409 로 막고(`targets[].include_maintenance` 가 있으면 통과) 목록을 다시 읽어 선택에서 뺀다. 판정은 `services/maintenance.py` `bulk_exclusions`
  - 결과 요약/상세 뷰, 공통 필터, CSV/TXT/클립보드 내보내기
  - **사용자별 저장 스크립트**(`SavedScriptPanel`+`SavedScriptEditorModal`, DB 백엔드): bash/python 스크립트를 이름·설명과 함께 저장·수정·삭제·재사용. python 은 서버가 원격 `python3` 로 감싸 실행(스크립트 본문은 그대로 노출, 인증정보는 저장하지 않음)
  - **SCP 업로드 내용 — 다른 노드에서 불러오기**: 로컬 파일 선택과 나란히, 현재 화면에 로드된 임의 노드 하나를 골라 원격 경로의 텍스트 파일 내용을 그대로 가져와 업로드 입력창을 채운다(가져온 뒤 수정 후 다른 노드들에 재배포 가능). 업로드 대상(targets) 인증 정보를 그대로 재사용, 별도 저장 없음. 옆의 **"로컬에 저장"** 버튼으로 현재 업로드 내용(어디서 채웠든)을 브라우저 다운로드로 내 컴퓨터에 파일로 저장 가능(파일명은 원격 경로의 마지막 세그먼트 재사용, BOM 없이 저장해 셔뱅 등 스크립트 실행에 영향 없음)
- **12차 감사(2026-10-20)**: 실행 버튼은 선택 노드의 클러스터 operate 권한을 확인해 불가 클러스터 이름을 사유로 표시. SCP 업로드 확인은 danger(원격 경로·덮어쓰기 경고). 저장 스크립트 삭제는 `ConfirmDialog`, 저장·수정·삭제 실패 토스트, 설명 비우기(`null`). 클러스터·노드 조회 실패는 `ErrorState`. 콘솔 패턴(§12.6) 유지.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
