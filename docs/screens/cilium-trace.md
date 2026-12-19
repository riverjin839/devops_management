# Cilium BPF Trace (`/cilium-trace`)

> 화면 명세 — 그룹 「서버·인프라 / 네트워크 / 스토리지」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **허브로 통합(2026-10-23, D-240 3단계)**: 이 화면은 K8s 클러스터 허브 `/manager/clusters/:clusterId/cilium`(진단 카테고리)의 서브뷰로 마운트된다. 옛 URL 은 그 뷰로 redirect. 허브에서 클러스터를 바꾸면 뷰가 다시 마운트돼 열려 있던 스트림·결과가 정리된다.

- **파일**: `frontend/src/pages/CiliumTracePage.tsx` + `components/cilium-trace/`(`CiliumDbgTab`·`MonitorTab`·`HubbleTab`, `useCiliumStream.ts` SSE 스트림, `api.ts`)
- **목적 / UX**: Cilium/Hubble 기반 네트워크 디버깅 콘솔. BPF 맵(엔드포인트/LB/NAT/conntrack/tunnel 등)을 조회하고, `cilium monitor`·Hubble flow를 SSE로 실시간 스트리밍해 드롭/트레이스 이벤트를 분석한다.
- **UI 구성**:
  - `ClusterSidebar`는 `allowAll={false}` + `iconOnly` 단일선택.
  - 상태 스트립(Cilium 설치여부/버전, Agent Pod 수, Hubble Relay 여부, Trace 가용성).
  - 4-tab 구조: **BPF 맵 조회**(맵 선택 + endpoint ID → JSON 표/raw, 내보내기), **직접 명령**(`cilium-dbg` 하위 명령 + 입력 중 `조회 명령`/`변경 명령` 배지 + 프리셋 선택·저장 — BPF 조회와 에이전트 선택 공유), **Cilium 모니터**(유형 필터 팝오버, related-to), **Hubble 흐름**(from/to pod·namespace·protocol·verdict 라벨 입력 + datalist 자동완성). 한 번 연 탭은 마운트를 유지해 모드별 결과·진행 중 스트림이 탭 전환으로 사라지지 않는다.
  - **로그 중심 실행 화면(DESIGN_SYSTEM §12.6.1, 2026-11-05)**: 좌 320px 제어(접히는 `대상 에이전트` 섹션 + 요약 한 줄, 하단 고정 실행 바 — 실행 ↔ 중지, 스트림은 일시정지·비우기) / 우 결과(실행 전 플레이스홀더, 카드 내부 스크롤 한 겹). 조회는 확인 없이 실행, 읽기 전용 목록 밖 직접 명령만 danger 확인. 오류는 토스트(D-261). BPF raw/직접 명령 출력은 `LogViewer`, `useTerminalEnvSync` 로 운영등급 → Appearance 자동 전환.
- **Frontend**: `useClusters`/`useClusterStore`; 로컬 `ciliumApi`(`api.get/post` 래퍼, `/cilium/{clusterId}/status|agents|bpf-inspect|bpf-inspect/download|exec-command`) + 자체 `startSseStream`(fetch 기반, Authorization 헤더 포함 SSE 파서, `/cilium/{clusterId}/monitor/stream`·`/hubble/stream`); `useCommands`/`useCreateCommand`(category=`cilium` 프리셋); `useAnalyzeNamespaces`/`useAnalyzePods`(Hubble 자동완성용, `analyzeApi`).
- **Backend**: `GET /api/v1/cilium/{cluster_id}/status`, `GET .../agents`, `POST .../bpf-inspect`(JSON 으로 파싱되면 원본은 응답에서 빼고 `raw_omitted`/`raw_size` 만), `POST .../bpf-inspect/download`(원본 파일 스트리밍 — 내보내기 버튼, 워커 메모리에 모으지 않음), `POST .../exec-command`, `GET .../monitor/stream`(SSE), `GET .../hubble/stream`(SSE) — 라우터 `backend/app/routers/cilium_trace.py`. 프리셋은 `commands.py`(`CommandEntry` 모델) 재사용. 전용 영속 모델 없음(라이브 조회/스트림).
- **핵심 기능**:
  - BPF 맵 10종 인스펙터(JSON 결과는 자동 테이블 렌더, raw 텍스트 다운로드).
  - `cilium-dbg` ad-hoc 명령 실행(operator 권한 제한, 감사 로그 기록 명시) + 프리셋 저장.
  - `cilium monitor` 실시간 스트림(type 필터: drop/trace/capture/debug/recorder/agent/l7), 80ms throttle 버퍼링.
  - Hubble flow 실시간 관측(FORWARDED/DROPPED/AUDIT verdict 카운트, drop reason 표시).
- **13차 감사(2026-10-20)**: cilium-dbg 직접 명령은 서버 읽기 전용 allowlist(`GET /cilium/{id}/exec-command/allowlist`, 실패 시 로컬 `lib/ciliumCommand.ts`) 밖이면 danger 확인 + admin 만 실행(서버 403). Enter 는 즉시 실행 대신 확인. 직접 명령 카드는 `RoleGate` 숨김 → 비활성 + 사유. 모니터·Hubble 일시정지 동작, 서버가 스트림을 닫으면 "실행 중" 해제. Hubble 상태 조회 실패·hubble-relay 확인 실패(`hubble_relay_error` — RBAC 거부 등)는 "미설치"가 아니라 오류/"확인 실패"로 표시.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
