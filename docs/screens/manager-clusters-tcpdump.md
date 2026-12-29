# TCPDUMP (`/inspect/clusters/:clusterId/tcpdump` · `/tcpdump`)

> 화면 명세 — 그룹 「서버·인프라 / 네트워크 / 스토리지」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> K8S 점검의 탭(2026-12-22, D-305 — 그 전엔 콘솔 탭). `/tcpdump` 는 이 뷰로 redirect, 접근 권한 키는 `/tcpdump`. 옛 「패킷 흐름 분석」의 노드 한 곳 캡처도 여기로 옮겼다(D-272). 설계 `docs/02-design/drop-trace/README.md`.

- **파일**: `frontend/src/pages/TcpdumpPage.tsx` (+ `components/tcpdump/{SetupWizard,StepCall,StepTargets,StepExtra,CaptureConsole,CaptureGrid,CallsSheet,CommandsSheet,TcpdumpPanel}.tsx`·`setup.ts`·`flow/`·`trace/`, `hooks/useTcpdumpSession.ts`·`useDropTrace.ts`).
- **목적 / UX**: 테스트 호출을 정하면 패킷이 지난 노드를 찾아 추천하고, 고른 대상마다 창을 띄워 동시에 캡처하면서 호출마다 어느 지점까지 갔는지 판정한다 — "node-b → api-b 구간 유실"(D-307). 유실이 나오면 「드롭 추적」이 같은 호출을 다시 보내 어느 노드의 어느 계층이 버렸는지까지 가른다(D-327).
- **UI 구성**: 머리 오른쪽 「캡처 방식」 = **여러 지점**(아래) | **노드 한 곳**(`TcpdumpPanel` — 노드 하나에 붙어 인터페이스 고르기·BPF 필터 프리셋·시간·패킷 수로 1회 캡처, 패킷 표) | **드롭 추적**(맨 아래).
  - **캡처 설정**(팝업 마법사 4단계) — 닫았다 열면 입력과 단계가 그대로 이어진다(실행하거나 클러스터를 바꾸면 새로 시작). 진행 버튼이 꺼진 이유는 버튼 왼쪽에 보인다.
    1. **호출** — 위치(K8S 노드 | 직접 입력) · 명령(nc `주소:포트`·curl·직접, 형식 오류는 칸 아래) · 횟수·간격·출발 포트 · SSH 접속 · 접힌 캡처 옵션 · 프리셋. 「테스트」 또는 탐색 없이 「직접 고르기」.
    2. **탐색** — K8S 노드에서 캡처를 띄운 채 테스트 호출(최대 3회)을 보내는 진행 단계. 중지·다시·직접 고르기.
    3. **대상** — 「추천」 먼저, 그 아래 「K8S 노드」 전부. 근거(출발 포트 일치·백엔드 노드·지난 인터페이스)와 본 패킷 수. 테스트를 보내는 노드는 뺄 수 없다.
    4. **추가** — 고른 대상의 포트·인터페이스 고치기, 노드·파드·주소 직접 추가(최대 12), 프리셋 저장, 「명령」 미리보기, 「실행」.
  - **캡처 화면**: 위 한 줄 = 창 | 판정 | 명령, 단계 칩 → 끝나면 판정 요약(누르면 판정), 「새 창으로」(5개부터 — 넷만 남기고 나머지를 한 창에), 「전체 종료」. 아래 줄 = 묶음(체크한 창) 명령·「보내기」·「묶음 종료」. 나머지는 창 격자가 채운다(1·2×2·3×2·4×2·3×3·4×3, 남는 칸은 마지막 창).
  - **창 머리**: 묶음 체크 · 이름 · 구분 · 패킷 수 · 새 창(↔ 화면으로) · 종료. 별도 창을 닫으면 화면으로 돌아온다.
  - **판정**: 「호출 × 지점」 시트(행 = 출발 포트, 문제 먼저·「정상 N개」 접기, 칸을 누르면 그 지점 패킷 줄).
  - **흐름**(「캡처 설정」 옆, 권한 없이 열림): 설정 4단계·실행 4단계·드롭 추적 3단계(재호출·커널·원인)를 구슬 시험대 그림으로 반복 재생하는 팝업. 드롭 추적 동안 계기판은 창 6개 대신 노드 × 계층 시트가 되고, 커널 단계에 확대경(pwru)이 내려온다. 단계 고르기·멈춤, 「동작 줄이기」면 단계별 정지 장면. 예시 값이며 실제 캡처와 이어지지 않는다.
    단계·시각은 `flow/flowModel.ts`, 그림 `flow/flow.svg` 는 `scripts/ui/tcpdump_flow/build.mjs` 로 만든다(직접 고치지 않는다) — 마법사 단계나 판정이 바뀌면 여기도 맞춘다.
  - **드롭 추적**: 판정에 유실이 있으면 캡처 화면 오른쪽 위 「드롭 추적 →」 → 확인 창(호출·다시 보낼 횟수·노드·특권 파드) → 이 보기로 옮겨 실행. 캡처의 설정·SSH 계정과 실패한 출발 포트(최대 3)를 그대로 쓴다. UDP 호출에는 없다.
    - **판정** — 한 줄(「node-b 커널 rp_filter 가 버림 2/2」) + 노드 × 계층 시트(SYN 도착·SYN-ACK·Cilium·커널 함수·드롭 사유·카운터·rp_filter·CT). 칸을 누르면 아래에 원본 출력이나 못 모은 사유. SYN 이 안 온 노드는 「도착 안 함 N개」로 접는다. 실행 중에는 단계(도착 노드·Cilium·커널·카운터·판정)와 「중지」.
    - **명령** — 실제로 나간 명령. **이력** — 최근 추적, 행을 누르면 그때 시트.
    - **rp_filter 설정 →**(rp_filter 판정일 때) — 지금 값과 고치는 명령. 실행하지 않는다.
    - 머리 「설정」(클러스터별, 저장은 관리자) — 커널 추적 방식(자동·파드·SSH·끔), 대상 노드, 최대 시간, pwru 이미지·네임스페이스, Cilium 네임스페이스·DaemonSet, 단계별 명령 틀. 「다시 실행」은 같은 호출을 한 번 더 추적한다.
- **Frontend**: `useTcpdumpSession`(WS — 줄은 200ms 마다 모아 그리고 창마다 1,000줄 보관) · `tcpdumpApi.probeStreamUrl`(`streamLogged`) · `multiPlan` · `pods` · `presets`/`savePresets` · 노드 한 곳은 `tcpdumpRun`·`tcpdumpInterfaces`, 노드 목록 `bulkExecApi.nodeList`. 드롭 추적은 `useDropTrace`(`dropTraceApi.streamUrl` SSE — `run`·`step`·`matrix`·`result`)·`useDropTraceRuns`·`useDropTraceSettings`. 별도 창 `common/PopoutWindow`. 오류는 토스트(D-261).
- **Backend**: `backend/app/routers/tcpdump.py` — `POST /api/v1/tcpdump/probe/stream`(SSE, `services/tcpdump_probe.py`) · `/tcpdump/multi/plan` · `/tcpdump/pods` · `GET|PUT /tcpdump/presets?cluster_id=`, 노드 한 곳 `POST /tcpdump` · `/tcpdump/interfaces`(`services/tcpdump_runner.py`). `backend/app/routers/tcpdump_session.py` — `WS /api/v1/tcpdump/session?token=`(첫 프레임 `init`, 이후 `stop`·`exec`; `services/tcpdump_session.py` + 캡처·판정 `services/tcpdump_multi.py`). 프리셋은 AppSetting `tcpdump.presets`(클러스터별, 자격증명 없음). 감사 `tcpdump.probe`·`tcpdump.multi`·`tcpdump.exec`·`tcpdump.presets`·`tcpdump.capture`·`tcpdump.interfaces`.
  드롭 추적 `backend/app/routers/drop_trace.py` — `POST /tcpdump/trace/stream`(SSE) · `GET /tcpdump/trace/runs?cluster_id=` · `GET /tcpdump/trace/runs/{id}` · `POST …/{id}/cancel` · `GET|PUT /tcpdump/trace/settings?cluster_id=`, 서비스 `services/drop_trace/`(`runner` 순서·정리, `kernel` pwru 파드·SSH, `parse` 출력 해석·판정, `settings` AppSetting). 감사 `tcpdump.trace`·`tcpdump.trace_cancel`·`tcpdump.trace_settings`.
- **핵심 기능**:
  - 추천: 받는 주소가 Service(ClusterIP·LB IP·NodePort)면 EndpointSlice 로 백엔드 파드·노드를 찾고, 노드 캡처에서 이 호출의 출발 포트가 보인 노드를 더한다. 노드가 상한(기본 50)을 넘으면 테스트 위치·목적지·백엔드 노드를 먼저 본다.
  - 지점마다 `sh -c 'echo PEP_PID=$$ >&2; exec sudo -n timeout D tcpdump -i IF -n -tt -l …'` 를 SSH 채널로 띄우고 `listening on` 을 확인한 뒤 호출한다. 판정 뒤에도 종료를 누르거나 시간·패킷 수가 찰 때까지 캡처가 이어진다.
  - 파드 지점은 파드가 뜬 노드에서 `ip route get <파드 IP>` 의 dev(veth)로 캡처. 출발 포트가 바뀐(SNAT) 지점은 호출 시각 창으로 묶는다(칸에 `*`).
  - 판정: 연결 · RST(도달, 유실 아님) · 응답 없음(마지막으로 SYN 을 본 지점 → 다음 지점 구간 유실 / 파드 응답 없음 / 응답 돌아오는 길 유실) · 테스트 오류(bind 실패 등).
  - 묶음 명령은 창의 노드에서 실행하고 출력을 그 창에 잇는다. 조회로 확인되지 않은 명령은 확인 팝업을 거친다(`lib/dangerCommand.ts`).
  - 실행·탐색 뒤 출발 포트를 횟수만큼 넘긴다(TIME_WAIT). 캡처 시간은 최소 `횟수 × (5 + 간격) + 2` 초. 화면을 떠나면 서버가 캡처를 멈춘다.
  - 드롭 추적은 호출을 두 번 보낸다. 1차로 노드 전부의 tcpdump 와 `cilium-dbg monitor` 로 SYN 이 온 노드를 찾고, 2차로 그 노드에만 pwru 를 건다. nstat 는 앞뒤 차이로 읽는다. ECMP 로 다른 노드에 갈 수 있어 캡처에서 고르지 않은 K8S 노드도 본다(탐색 노드 상한까지).
  - pwru `자동` 은 특권 파드로 하고, 파드를 못 띄우면(생성 거부·이미지 없음 등) SSH 로 바꾼다. 파드는 끝나면 지우고, 서버가 죽어 남은 것은 Beat `drop-trace-cleanup` 이 5분마다 지운다. 클러스터마다 한 번에 하나만 돈다. 화면을 떠나도 끝까지 돌고 이력에 남는다.
- **권한**: 탐색·실행·묶음 명령·미리보기·프리셋 저장은 operator + 지점 노드 전부의 operate. 파드 목록·프리셋 조회는 read. 드롭 추적 실행·중지는 operator + operate, 추적 설정 저장은 admin(명령 틀이 다른 사람의 SSH 계정과 특권 파드로 돌기 때문), 이력은 read(viewer 에게는 주소·원본·명령을 가린다). SSH 계정은 로그인 세션에 보관된 것을 자동으로 채우고(D-304, `useSshLogin`) 프리셋에는 넣지 않는다. 개인키는 「다시 실행」용으로 브라우저 메모리에만 둔다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
