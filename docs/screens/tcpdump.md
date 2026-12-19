# tcpdump (`/tcpdump`)

> 화면 명세 — 그룹 「서버·인프라 / 네트워크 / 스토리지」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **2026-12-19 (D-269)**: 옛 「패킷 흐름 분석」(`/packet-flow`)의 tcpdump 탭만 떼어 K8S 허브 콘솔 뷰 `/manager/clusters/:clusterId/tcpdump` 로 옮겼다.
> 경로 추적·Hubble 탭은 화면과 함께 지웠다. `/tcpdump` 는 허브 뷰로 redirect.

- **파일**: `frontend/src/pages/TcpdumpPage.tsx` (+ `components/tcpdump/TcpdumpPanel.tsx`)
- **목적 / UX**: 노드에 SSH 로 붙어 tcpdump 를 한 번 캡처하고 패킷을 표로 본다. 인터페이스 목록 조회, BPF 필터 프리셋(HTTPS·DNS·ICMP…), 캡처 시간·패킷 수 제한.
- **UI 구성**: `ClusterSidebar`(`iconOnly`) + `PageHeader` + `TcpdumpPanel`. 자격증명은 요청에만 쓰고 저장하지 않는다. 오류는 토스트(D-261). `useTerminalEnvSync` 로 운영등급 → Appearance 자동 적용.
- **Frontend**: `useClusters`, `useRunLog`; 패널이 `tcpdumpApi.{tcpdumpRun,tcpdumpInterfaces}` · `bulkExecApi` 노드 목록을 쓴다.
- **Backend**: `POST /api/v1/tcpdump`, `POST /api/v1/tcpdump/interfaces` — `backend/app/routers/tcpdump.py` + `services/tcpdump_runner.py`.
  operator + host 소속 클러스터 operate(`?cluster_id=`), 실행 후 결과로 감사(`tcpdump.capture`·`tcpdump.interfaces`, 명령 마스킹).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
