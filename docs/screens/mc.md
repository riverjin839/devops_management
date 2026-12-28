# mc 클라이언트 콘솔 (`/mc`)

> 화면 명세 — 그룹 「서버·인프라 / 네트워크 / 스토리지」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/McClientPage.tsx` (+ `components/mc/McPresetManager.tsx`)
- **목적 / UX**: MinIO `mc` CLI가 설치된 노드에 SSH로 접속해 `mc admin info`, `mc ls`, `mc mirror`, `mc policy set` 등 명령을 실행하는 스토리지 운영 콘솔. alias는 사전에 `mc alias set`으로 구성되어 있어야 하며, `{alias}` 플레이스홀더로 프리셋에서 치환.
- **UI 구성**:
  - `ClusterSidebar`는 `iconOnly` 단일선택.
  - **로그 중심 실행 화면(DESIGN_SYSTEM §12.6.1, 2026-11-05)**: 좌 320px `제어` 카드 = 접이식 `대상·인증`(노드 select + host 직접 입력, user/port, 비밀번호|개인키 — 보이는 라벨, 접으면 `root@host:22 · 비밀번호` 요약) + `McPresetManager` + 인자(`Ctrl/⌘+Enter` 실행, `SavedCommands`) + 접이식 `고급 설정`(alias·mc 경로·제한 시간) + 하단 고정 실행 바(실행↔중지, `role="alert"` 오류 1개). 우 = 결과( 실행 전 플레이스홀더, `ExecOutputTabs max-h-none` — 스크롤 1겹). 뷰포트 고정 높이.
  - `judgeCommand(…,'mc')` 조회 명령은 확인 없이 바로 실행, 변경 명령만 `ConfirmDialog danger`. 입력 중 `조회 명령`/`변경 명령` 배지(`aria-live`). 오류는 토스트(D-261).
  - 선택 클러스터의 `operationLevel`에 따라 터미널 테마가 자동 전환(`useTerminalEnvSync` 공용 훅).
- **Frontend**: `useClusters`; `useQuery(['bulk-exec','nodes',clusterId])` → `bulkExecApi.nodeList`(노드목록 재사용); `useMutation` → `mcApi.run`; `useAuthStore`(admin 여부로 프리셋 공유 편집 권한), `useTerminalEnvSync`.
- **Backend**: `POST /api/v1/clusters/{cluster_id}/mc/run`, `GET /api/v1/clusters/{cluster_id}/mc/presets`, `GET/PUT /api/v1/mc/presets/personal`, `GET/PUT /api/v1/mc/presets/shared` — 라우터 `backend/app/routers/mc_client.py`. 노드 목록은 `GET /api/v1/clusters/{cluster_id}/node-list`(`bulk_exec.py` 재사용). 전용 실행결과 영속 모델 없음(온디맨드 SSH 실행).
- **핵심 기능**:
  - SSH 기반 원격 `mc` 명령 실행(비밀번호/PEM 키 인증 선택).
  - 개인/공유 프리셋 관리(`McPresetManager`) + `{alias}` 자동 치환.
  - 위험 명령(rm/mirror/policy/admin service 등) 정규식 기반 사전 경고 및 `danger` 확인 다이얼로그.
  - 클러스터 운영등급에 연동된 터미널 외관 자동 전환.
- **13차 감사(2026-10-20)**: 조회 allowlist(ls·stat·cat·du·tree·diff·admin info 등) 밖(`rm`·`mv`·`anonymous set`·`admin update` 등)은 danger 확인. 명령·결과·저장 명령의 access/secret key 마스킹, 비밀값 든 명령은 저장 차단. 개인·공유 프리셋 저장 실패 토스트. 실행 감사는 실행 후 실제 결과(성공·실패·종료 코드·호스트)로 남고 명령의 비밀번호·키는 `****` 로 가려진다(`services/command_mask.py`). 접속 host 가 속한 클러스터의 테넌트 operate 권한까지 확인한다. 실행 버튼은 `useCanOperate(clusterId)` 비활성 + 사유.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
