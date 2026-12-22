# TCPDUMP (`/inspect/clusters/:clusterId/tcpdump` · `/tcpdump`)

> 화면 명세 — 그룹 「서버·인프라 / 네트워크 / 스토리지」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> K8S 점검의 탭(2026-12-22, D-305 — 그 전엔 콘솔 탭). `/tcpdump` 는 이 뷰로 redirect, 접근 권한 키는 `/tcpdump`. 옛 「패킷 흐름 분석」의 노드 한 곳 캡처도 여기로 옮겼다(D-272). 설계 `docs/02-design/drop-trace/README.md`.

- **파일**: `frontend/src/pages/TcpdumpPage.tsx` (+ `components/tcpdump/{PointsSheet,CallsSheet,TcpdumpPanel}.tsx`), 단계 칩은 `common/StepRail` `orientation="horizontal"`.
- **목적 / UX**: 출발지·경유지(노드)·백엔드(파드)에서 동시에 tcpdump 를 뜨고, 보내는 곳에서 출발 포트를 고정한 테스트 호출(nc·curl·직접)을 보내 호출마다 어느 지점까지 패킷이 갔는지 본다 — "lb → api-a 구간 유실" 처럼 구간으로 판정.
- **UI 구성** (실행 → 결과, §12.6.1): 머리 오른쪽 「캡처 방식」 = **여러 지점**(아래) | **노드 한 곳**(`TcpdumpPanel` — 노드 하나에 붙어 인터페이스 고르기·BPF 필터 프리셋·시간·패킷 수로 1회 캡처, 패킷 표).
  - 좌 「설정」(320px): 프리셋(고르기·이름·저장/새로/삭제) · 지점 시트(구분·이름·주소·포트·캡처 IF, 노드 추가·파드 찾기) · 테스트 호출(방식, 보내는 곳, 받는 곳 = 지점 고르기|직접 입력, 횟수·간격·출발 포트) · 캡처(프로토콜·필터 추가·시간·패킷 수·저장 길이) · 접힌 「접속」(SSH 사용자·포트·비밀번호|개인키). 하단 실행 바 「명령」(미리보기)·「실행」/「중지」.
  - 우: 「실행 단계」 칩(캡처 시작 → 수신 대기 → 테스트 호출 → 캡처 중지 → 판정, SSE `step`) · 「호출 × 지점」 시트(행 = 출발 포트, 문제 먼저·「정상 N개」 접기, 칸을 누르면 그 지점 패킷 줄) · 「명령」 시트(지점별 캡처 명령 + 호출 명령, 필터).
- **Frontend**: `tcpdumpApi.multiStreamUrl`(`streamLogged` + `onEvent` 로 단계 갱신) · `multiPlan` · `pods` · `presets`/`savePresets` · 노드 한 곳은 `tcpdumpRun`·`tcpdumpInterfaces`, 노드 목록 `bulkExecApi.nodeList`. 오류는 토스트(D-261).
- **Backend**: `backend/app/routers/tcpdump.py` — `POST /api/v1/tcpdump/multi/stream`(SSE) · `/tcpdump/multi/plan` · `/tcpdump/pods` · `GET|PUT /tcpdump/presets?cluster_id=`(서비스 `services/tcpdump_multi.py`), 노드 한 곳 `POST /tcpdump` · `/tcpdump/interfaces`(`services/tcpdump_runner.py`, 감사 `tcpdump.capture`·`tcpdump.interfaces`). 프리셋은 AppSetting `tcpdump.presets`(클러스터별, 자격증명 없음). 감사 `tcpdump.multi`·`tcpdump.presets`.
- **핵심 기능**:
  - 지점마다 `sh -c 'echo PEP_PID=$$ >&2; exec sudo -n timeout D tcpdump -i IF -n -tt -l …'` 를 SSH 채널로 띄우고 `listening on` 을 확인한 뒤 호출, 마지막 호출 2초 뒤 `kill -INT` 로 멈춘다.
  - 파드 지점은 파드가 뜬 노드에서 `ip route get <파드 IP>` 의 dev(veth)로 캡처. 출발 포트가 바뀐(SNAT) 지점은 호출 시각 창으로 묶는다(칸에 `*`).
  - 판정: 연결 · RST(도달, 유실 아님) · 응답 없음(마지막으로 SYN 을 본 지점 → 다음 지점 구간 유실 / 파드 응답 없음 / 응답 돌아오는 길 유실) · 테스트 오류(bind 실패 등).
  - 실행 뒤 출발 포트를 횟수만큼 넘긴다(TIME_WAIT). 캡처 시간은 최소 `횟수 × (5 + 간격) + 2` 초.
- **권한**: 실행·미리보기·프리셋 저장은 operator + 지점 노드 전부의 operate(`require_hosts_scope`). 파드 목록·프리셋 조회는 read. 자격증명은 요청에만.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
