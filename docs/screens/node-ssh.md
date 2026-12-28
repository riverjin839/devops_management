# SSH — 멀티 분할 터미널 (`/node-ssh`, `/node-ssh/:clusterId`)

> 화면 명세 — 그룹 「클러스터 — 모니터링 / 리소스 관리」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **허브 뷰로(2026-11-23, D-243)**: K8s 클러스터 허브 ▸ 콘솔 ▸ **SSH**(`/manager/clusters/:clusterId/node-ssh`)로 마운트된다. `/node-ssh(/:clusterId)` 는 그 뷰로 redirect, 클러스터는 `useClusterRouteParam('/node-ssh')`(허브 값). 새 창(`/node-ssh/popup`)은 단독.
>
> **멀티 분할·화면 안 콘솔(2026-11-24)**: 이름을 "노드 SSH 터미널" → **SSH** 로 줄였다. 연결하면 플로팅 창이 아니라 **화면 안 분할 칸**에 터미널이 열리고, 여러 노드(다른 K8S 클러스터 노드 포함)를 한 번에 연결한다. 칸은 **Ⅰ → Ⅳ → Ⅱ → Ⅲ 사분면**(수학 사분면: Ⅰ 우상·Ⅱ 좌상·Ⅲ 좌하·Ⅳ 우하) 순서로 채우고 4개가 넘으면 다음 쪽(최대 16세션 · 4쪽). 허브에서 클러스터를 바꿔도 뷰를 다시 마운트하지 않아(`HubView.keepAcrossClusters`) 세션이 유지된다.

- **파일**: `frontend/src/pages/NodeSshPage.tsx` + `components/node-ssh/{NodeMultiSelect,SshFavoritesMenu,SshFavoritesDialog,quadrants,sshTarget,favoriteDanger}` + `components/k8s/{NodeSshTerminal,SshTerminalWindow}.tsx`(`embedded` 모드) + `hooks/useSshFavorites.ts` + `frontend/src/pages/NodeSshPopupPage.tsx`(별도 창).
- **목적 / UX**: 노드 여러 대에 SSH 로그인 셸을 열어 한 화면에서 나란히 쓴다(tty + resize — `journalctl`·`top`·`vi` 동작). 자주 쓰는 명령은 터미널 창의 **즐겨찾기**로 누른다. 같은 명령을 여러 노드에 비대화형으로 돌려 결과를 비교하려면 `/bulk-exec`.
- **UI 구성**:
  - **허브 2행 「SSH」 탭 바로 옆 툴바**(1280px 에서도 탭 줄 한 줄에 들어간다 — 라벨은 자리표시자. 허브 `toolbarSlot` 에 포털 — 허브 밖(아일랜드)에선 화면 위에 그대로): `대상 노드` 리스트박스(`NodeMultiSelect` — 클러스터별 묶음·검색·「전체 클러스터 / 현재 클러스터만」, 펼친 클러스터만 `bulkExecApi.nodeList` 조회, 컨트롤 플레인·준비 안 됨 표시, 열린 세션은 칸 번호 표시, 실행 권한 없는 클러스터 노드는 비활성, **호스트 직접 입력** 추가) · 사용자 · 비밀번호 · 「옵션」 팝오버(비밀번호/개인키, 포트, 접속 후 실행, **연결 테스트** — 첫 대상) · **연결 N개**(고른 노드 중 아직 안 열린 노드마다 칸을 연다).
  - **세션 바**: `세션 N/16 · 연결됨 M`, 동시 보내기 켜짐 배지, 쪽 넘김(‹ 1 / 2 ›), 보기 `4분할 / 1칸`. 연결 실패·종료 사유는 노드 이름을 붙여 토스트로 알린다(D-261).
  - **분할 칸**(2×2 격자): 세션 1개면 칸 전체, 2개부터 4분할 고정(빈 칸은 「Ⅱ 비어 있음」). 다른 쪽 세션은 마운트한 채 숨겨 연결을 유지한다. 칸 헤더(`SshTerminalWindow embedded`)에 칸 표기(`Ⅰ`/`2쪽 Ⅳ`) · 클러스터 칩 · user@host · 상태 · 남은 시간 · **★ 즐겨찾기 ▾** · 재연결 · 새 창으로 빼기 · 이 칸만 크게(⤢) · 종료, 그 아래 즐겨찾기 칩 바(앞 5개). 누른 칸이 입력 대상(강조 테두리).
  - **즐겨찾기**: 클릭 = 명령마다 저장된 동작(입력만 / 입력 후 실행), Ctrl/⌘+클릭 = 입력만. 변경 명령(셸 allowlist 밖 — 손대지 않은 기본 명령은 조회로 봄)을 바로 실행하면 danger 확인. 메뉴의 「지금 보이는 모든 분할 창에 동시에 보내기」를 켜면 보이는 열린 창 전부에 보낸다. 「추가·편집…」 → `SshFavoritesDialog`(왼쪽 목록 순서 ↑/↓ · 기본/기본·수정됨/내 명령 표시, 오른쪽 이름·설명·명령·누르면(입력만/바로 실행) · 조회/변경 배지, 삭제·변경 취소·저장, 「기본값 복원」).
  - **별도 창(팝업)**: 칸 헤더의 새 창으로 빼기 → `/node-ssh/popup`(`NodeSshPopupPage`, 저장소 없는 `postMessage` handoff — `lib/nodeSshPopout.ts`). 옮기면 그 칸은 닫힌다.
- **Frontend**: `useClusters`, `useQueries(['bulk-exec','nodes',id])`(펼친 클러스터), `nodeSshApi.test`, `k8sStreamUrls.nodeSsh(token, clusterId)`(노드의 클러스터로 감사), `useSshFavorites`/`useSshFavoriteMutations`(`sshFavoritesApi`), `useCanOperate(null)` + `useMyClusterAccess`(클러스터별 operate), `useOperationLevels`(보호 레벨 확인), `useTerminalEnvSync`, `useRunLog`. 자격증명은 세션 메모리에만(재연결용) — 저장하지 않는다.
- **Backend**: 라우터 `backend/app/routers/node_ssh.py`(prefix `/node-ssh`) — WebSocket `GET /node-ssh/session`(핸들러가 query token 직접 검증 — admin/operator, 접속 host 소속 클러스터 operate), REST `POST /node-ssh/test`(`require_operator`). 세션은 `services/ssh_pty.bridge_pty`(k9s 와 같은 경로). 감사 `node.ssh.open`/`node.ssh.close`. `PEP_NODE_SSH_ENABLED=false` 로 비활성화. 즐겨찾기는 `backend/app/routers/ssh_favorites.py`(prefix `/ssh-favorites` — `GET` 목록(처음이면 기본 명령 시드) · `POST` · `PUT /{id}` · `DELETE /{id}`(기본 명령은 숨김) · `PUT /order` · `POST /reset`, 본인 것만) + `models/ssh_favorite.py`(`SshFavoriteCommand`, 테이블 `ssh_favorite_commands`) + `services/ssh_favorites.py`(`PRESETS` = 옛 커널 파라미터 콘솔 조회 프리셋 11개).
- **핵심 기능**:
  - 여러 노드(여러 클러스터·직접 입력 호스트) 동시 연결, 화면 안 4분할(Ⅰ→Ⅳ→Ⅱ→Ⅲ) + 쪽 넘김, 칸 크게 보기.
  - 서버에 저장되는 즐겨찾기 명령(추가·편집·삭제·순서·기본값 복원), 입력만/바로 실행, 여러 칸 동시 보내기.
  - 연결 테스트, 접속 후 실행 명령, 별도 창으로 빼기, 1시간 세션 상한, 노드별 실시간 연결 로그.
- **13차 감사(2026-10-20)**: 열린 세션을 끊거나 재연결할 때 확인, 새로고침·탭 닫기 `beforeunload`, 1시간 상한 남은 시간 표시 + 5분 전 경고(연장 없음). 연결 거부 안내: 4401 세션 만료 / 4402 권한 없음 / 4413 테넌트. **보호 운영레벨** 클러스터 노드가 섞여 있으면 연결 전 확인 창(대상·계정 목록).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
