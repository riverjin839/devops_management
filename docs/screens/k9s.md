# k9s 콘솔 (`/k9s`, `/k9s/:clusterId`)

> 화면 명세 — 그룹 「클러스터 — 모니터링 / 리소스 관리」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **허브 뷰로(2026-11-23, D-243)**: K8s 클러스터 허브 ▸ 콘솔 ▸ **k9s**(`/manager/clusters/:clusterId/k9s`)로 마운트된다. `/k9s(/:clusterId)` 는 그 뷰로 redirect, 클러스터는 `useClusterRouteParam('/k9s')`(허브 값). 새 창(`/k9s/popup`)은 단독. 아래 `ClusterSidebar` 설명은 허브 밖(아일랜드) 렌더 기준 — 허브 안에서는 그리지 않는다.

- **파일**: `frontend/src/pages/K9sPage.tsx` + `frontend/src/components/k8s/K9sTerminal.tsx`(xterm.js 터미널) + `components/common/{ClusterSidebar,EmptyState}`, `components/ui/MacCard`.
- **목적 / UX**: 각 클러스터의 control-plane(master) 서버에 **SSH 로 접속해 서버에 내장된 `k9s` TUI 를 그대로 웹 터미널로 스트리밍**한다. 별도 재구현이 아니라 실제 k9s 를 브라우저에서 조작(파드/노드/디플로이 탐색, 로그, describe 등)한다.
- **UI 구성**:
  - `ClusterSidebar` — `iconOnly` 단일 선택. 클러스터를 고르면 `/k9s/:clusterId` 로 이동.
  - **접속 폼**(연결 전): `타겟` MacCard(master 노드 후보 드롭다운 — etcdctl master-candidates 재사용 · 수동 host override · 사용자 · 포트), `인증·실행` MacCard(비밀번호/Private Key 토글 · 네임스페이스(선택) · `--readonly` 토글 · 연결 버튼).
  - **터미널**(연결 후): `K9sTerminal` — xterm.js 풀스크린 TUI(재연결/**새 창으로 빼기**/전체화면/종료 헤더). 기본 모드는 **드래그로 이동 가능한 플로팅 창**(헤더가 드래그 핸들, CSS `resize` 우하단 핸들로 크기 조절 — ResizeObserver 가 xterm 자동 리핏). 페이지 본문에는 플로팅 창 사용 안내 카드가 남는다. WebSocket `onopen` 직후 SSH 자격증명을 **init 프레임**(JSON)으로 전달(비밀번호가 URL/로그에 남지 않도록), 이후 stdin/resize 프레임 전송.
  - **별도 창(팝업)**: 폼의 「별도 창으로 연결」 또는 터미널 헤더의 pop-out 버튼으로 `window.open('/k9s/popup')` 별도 브라우저 창에서 k9s 를 전체창으로 실행 → 메인 화면은 다른 페이지로 이동하며 함께 사용. 접속정보는 URL 대신 저장소 없는 `postMessage` 왕복 handoff(`lib/k9sPopout.ts` → `lib/terminalPopout.ts`, 자격증명은 어디에도 저장되지 않는다)로 전달. 팝업 라우트 `/k9s/popup` 은 `App.tsx` 에서 `AppShell` 바깥(사이드바/네비 없음)으로 분기, `K9sPopupPage` 렌더.
- **Frontend**: `useClusters`, `etcdctlApi.masters`(master 후보), `k8sStreamUrls.k9s(clusterId, token)`(WS URL), `lib/k9sPopout.ts`(창 간 handoff — HTTP 접속 호환을 위해 `generateUUID` 폴백 사용). SSH 계정은 `useSshLogin` 자동 입력(D-304).
- **Backend**: 라우터 `backend/app/routers/k9s_ssh.py`(prefix `/k8s`) — WebSocket `GET /k8s/{cluster_id}/k9s`. 전역 `_auth` 미적용, 핸들러가 query token 을 직접 검증(admin/operator 만) 후 accept. init 프레임의 host/자격증명으로 `ssh_runner.connect_client` → paramiko `invoke_shell`(PTY) → `exec k9s [-n ns] [--readonly]` 실행, stdout/stdin/resize 브리지. 세션 open/close 감사 로그(`k9s.ssh.open`/`k9s.ssh.close`). `PEP_K9S_SSH_ENABLED=false` 로 비활성화. 명령은 서버가 검증된 조각(네임스페이스 정규식·화이트리스트 플래그)으로만 조립.
- **핵심 기능**:
  - control-plane 서버 내장 k9s 를 웹에서 실시간 조작(풀스크린 TUI, tty+resize).
  - master 노드 후보 자동 조회 + 수동 host override, 비밀번호/Private Key 인증.
  - 네임스페이스 지정·읽기 전용(`--readonly`) 옵션, 1시간 세션 상한.
- **13차 감사(2026-10-20)**: 보호 운영레벨 클러스터는 `--readonly` 가 기본으로 켜지고 끌 때 danger 확인. 열린 세션을 끊거나 클러스터를 바꿀 때 확인, 새로고침·탭 닫기 `beforeunload`, 1시간 상한 남은 시간 표시 + 5분 전 경고(연장 없음). 새 창 handoff 는 저장소 없는 `postMessage` 왕복(실패 시 "다시 열기"). 연결 거부 안내: 4401 세션 만료 / 4402 권한 없음 / 4413 테넌트. **보호 운영레벨**(Settings ▸ 운영레벨 "보호", 기본 운영·DR) 클러스터는 연결 전 확인 창(대상·계정·인증·읽기 전용 여부). 최상단 `useTerminalEnvSync`(팝업 포함).
- **UX 비평 반영(2026-11-04)**: 헤더에 클러스터명·운영레벨 배지(보호 레벨만 경고색) 상시 표시, 첫 응답 전 종료는 접속 실패 토스트(D-261). 읽기 전용은 상태 문구가 있는 안전 행. 접속 폼은 `<form>`(Enter 로 연결), 호스트·계정·포트·인증 방식·네임스페이스를 클러스터별로 localStorage(`k9s:last:<id>`)에 기억(비밀번호·개인키 제외), 「별도 창으로 연결」은 보조 버튼, 세션 중에는 대상·읽기 전용 요약 카드. 포트 1–65535 검증, 직접 입력 호스트 우선 안내, root 경고, 연결 버튼 연타 잠금. `SshTerminalWindow` 는 `onEvent` 로 연결 이벤트(첫 응답 `ready`·첫 응답 전 종료 `failed`)를 알린다. 재비평 반영: 운영레벨 미지정·로딩 중은 보호 레벨로 취급(fail-closed), 로그 핸들은 세션 동안 유지(끊김·만료 기록)·「중단」·15초 지연 경고, 웹소켓 열림 후 첫 응답 전에는 「SSH 접속 중…」, 접속 실패는 창을 닫고 폼으로 복귀(사유 배너·값 유지, 성공 시에만 클러스터별 기억), 포트·네임스페이스는 「고급」 접이식.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
