# TCPDUMP (`/inspect/clusters/:clusterId/tcpdump` · `/tcpdump`)

> 화면 명세 — 그룹 「서버·인프라 / 네트워크 / 스토리지」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> K8S 점검의 탭(2026-12-22, D-305 — 그 전엔 콘솔 탭). `/tcpdump` 는 이 뷰로 redirect, 접근 권한 키는 `/tcpdump`. 옛 「패킷 흐름 분석」의 노드 한 곳 캡처도 여기로 옮겼다(D-272). 설계 `docs/02-design/drop-trace/README.md`.

- **파일**: `frontend/src/pages/TcpdumpPage.tsx` (+ `components/tcpdump/{SetupWizard,StepCall,StepTargets,StepExtra,CaptureConsole,CaptureGrid,CallsSheet,CommandsSheet,TcpdumpPanel}.tsx`·`setup.ts`·`flow/`, `hooks/useTcpdumpSession.ts`).
- **목적 / UX**: 테스트 호출을 정하면 패킷이 지난 노드를 찾아 추천하고, 고른 대상마다 창을 띄워 동시에 캡처하면서 호출마다 어느 지점까지 갔는지 판정한다 — "node-b → api-b 구간 유실"(D-307).
- **UI 구성**: 머리 오른쪽 「캡처 방식」 = **여러 지점**(아래) | **노드 한 곳**(`TcpdumpPanel` — 노드 하나에 붙어 인터페이스 고르기·BPF 필터 프리셋·시간·패킷 수로 1회 캡처, 패킷 표).
  - **캡처 설정**(팝업 마법사 4단계)
    1. **호출** — 위치(K8S 노드 | 직접 입력) · 명령(nc·curl·직접) · 횟수·간격·출발 포트 · SSH 접속 · 접힌 캡처 옵션 · 프리셋. 「테스트」 또는 탐색 없이 「직접 고르기」.
    2. **탐색** — K8S 노드에서 캡처를 띄운 채 테스트 호출(최대 3회)을 보내는 진행 단계. 중지·다시·직접 고르기.
    3. **대상** — 「추천」 먼저, 그 아래 「K8S 노드」 전부. 근거(출발 포트 일치·백엔드 노드·지난 인터페이스)와 본 패킷 수. 테스트를 보내는 노드는 뺄 수 없다.
    4. **추가** — 고른 대상의 포트·인터페이스 고치기, 노드·파드·주소 직접 추가(최대 12), 프리셋 저장, 「명령」 미리보기, 「실행」.
  - **캡처 화면**: 위 한 줄 = 창 | 판정 | 명령, 단계 칩 → 끝나면 판정 요약, 「새 창으로」(5개부터 — 넷만 남기고 나머지를 한 창에), 「전체 종료」. 아래 줄 = 묶음(체크한 창) 명령·「보내기」·「묶음 종료」. 나머지는 창 격자가 채운다(1·2×2·3×2·4×2·3×3·4×3, 남는 칸은 마지막 창).
  - **창 머리**: 묶음 체크 · 이름 · 구분 · 패킷 수 · 새 창(↔ 화면으로) · 종료. 별도 창을 닫으면 화면으로 돌아온다.
  - **판정**: 「호출 × 지점」 시트(행 = 출발 포트, 문제 먼저·「정상 N개」 접기, 칸을 누르면 그 지점 패킷 줄).
  - **흐름**(「캡처 설정」 옆, 권한 없이 열림): 설정 4단계와 실행 4단계를 구슬 시험대 그림으로 반복 재생하는 팝업. 단계 고르기·멈춤, 「동작 줄이기」면 단계별 정지 장면. 예시 값이며 실제 캡처와 이어지지 않는다.
    단계·시각은 `flow/flowModel.ts`, 그림 `flow/flow.svg` 는 `scripts/ui/tcpdump_flow/build.mjs` 로 만든다(직접 고치지 않는다) — 마법사 단계나 판정이 바뀌면 여기도 맞춘다.
- **Frontend**: `useTcpdumpSession`(WS — 줄은 200ms 마다 모아 그리고 창마다 1,000줄 보관) · `tcpdumpApi.probeStreamUrl`(`streamLogged`) · `multiPlan` · `pods` · `presets`/`savePresets` · 노드 한 곳은 `tcpdumpRun`·`tcpdumpInterfaces`, 노드 목록 `bulkExecApi.nodeList`. 별도 창 `common/PopoutWindow`. 오류는 토스트(D-261).
- **Backend**: `backend/app/routers/tcpdump.py` — `POST /api/v1/tcpdump/probe/stream`(SSE, `services/tcpdump_probe.py`) · `/tcpdump/multi/plan` · `/tcpdump/pods` · `GET|PUT /tcpdump/presets?cluster_id=`, 노드 한 곳 `POST /tcpdump` · `/tcpdump/interfaces`(`services/tcpdump_runner.py`). `backend/app/routers/tcpdump_session.py` — `WS /api/v1/tcpdump/session?token=`(첫 프레임 `init`, 이후 `stop`·`exec`; `services/tcpdump_session.py` + 캡처·판정 `services/tcpdump_multi.py`). 프리셋은 AppSetting `tcpdump.presets`(클러스터별, 자격증명 없음). 감사 `tcpdump.probe`·`tcpdump.multi`·`tcpdump.exec`·`tcpdump.presets`·`tcpdump.capture`·`tcpdump.interfaces`.
- **핵심 기능**:
  - 추천: 받는 주소가 Service(ClusterIP·LB IP·NodePort)면 EndpointSlice 로 백엔드 파드·노드를 찾고, 노드 캡처에서 이 호출의 출발 포트가 보인 노드를 더한다. 노드가 상한(기본 50)을 넘으면 테스트 위치·목적지·백엔드 노드를 먼저 본다.
  - 지점마다 `sh -c 'echo PEP_PID=$$ >&2; exec sudo -n timeout D tcpdump -i IF -n -tt -l …'` 를 SSH 채널로 띄우고 `listening on` 을 확인한 뒤 호출한다. 판정 뒤에도 종료를 누르거나 시간·패킷 수가 찰 때까지 캡처가 이어진다.
  - 파드 지점은 파드가 뜬 노드에서 `ip route get <파드 IP>` 의 dev(veth)로 캡처. 출발 포트가 바뀐(SNAT) 지점은 호출 시각 창으로 묶는다(칸에 `*`).
  - 판정: 연결 · RST(도달, 유실 아님) · 응답 없음(마지막으로 SYN 을 본 지점 → 다음 지점 구간 유실 / 파드 응답 없음 / 응답 돌아오는 길 유실) · 테스트 오류(bind 실패 등).
  - 묶음 명령은 창의 노드에서 실행하고 출력을 그 창에 잇는다. 조회로 확인되지 않은 명령은 확인 팝업을 거친다(`lib/dangerCommand.ts`).
  - 실행·탐색 뒤 출발 포트를 횟수만큼 넘긴다(TIME_WAIT). 캡처 시간은 최소 `횟수 × (5 + 간격) + 2` 초. 화면을 떠나면 서버가 캡처를 멈춘다.
- **권한**: 탐색·실행·묶음 명령·미리보기·프리셋 저장은 operator + 지점 노드 전부의 operate. 파드 목록·프리셋 조회는 read. SSH 계정은 로그인 세션에 보관된 것을 자동으로 채우고(D-304, `useSshLogin`) 프리셋에는 넣지 않는다. 개인키는 「다시 실행」용으로 브라우저 메모리에만 둔다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
