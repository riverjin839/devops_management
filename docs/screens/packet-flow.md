# 패킷 흐름 분석 (`/packet-flow`)

> 화면 명세 — 그룹 「서버·인프라 / 네트워크 / 스토리지」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **허브로 통합(2026-10-23, D-240 3단계)**: 이 화면은 K8s 클러스터 허브 `/manager/clusters/:clusterId/packet-flow`(진단 카테고리)의 서브뷰로 마운트된다. 옛 URL 은 그 뷰로 redirect. "병목 진단으로" 이동은 같은 클러스터의 허브 병목 뷰(`/manager/clusters/:clusterId/bottleneck?ns=…`)로 간다.

- **파일**: `frontend/src/pages/PacketFlowPage.tsx` (+ `components/packet-flow/{FlowGraph3D,HopDetailPanel,HubbleTimeline,TcpdumpPanel}.tsx`)
- **목적 / UX**: North-South(외부→Ingress→Service→Pod) 또는 East-West(Pod↔Pod) 패킷 경로를 hop 단위로 추적해 각 hop의 정책/Identity/latency/error를 진단한다. Hubble flow 타임라인과 원격 tcpdump 캡처도 같은 화면에서 이어서 확인.
- **UI 구성**:
  - `ClusterSidebar`는 `iconOnly` 단일선택.
  - Target 구성 바(N-S/E-W 방향 토글, source/destination, protocol, port, path), 3-tab(경로 그래프/Hubble 플로우/원격 tcpdump). 원격 tcpdump 탭 위 「여러 지점 동시 캡처 — TCPDUMP」 링크 → [`manager-clusters-tcpdump.md`](manager-clusters-tcpdump.md).
  - `HopBreadcrumb`(hop 아이콘+verdict 색상) → `FlowGraph3D` + 선택 hop `HopDetailPanel`.
  - E-W 방향에서 pod-pair 패턴 인식 시 `/pod-bottleneck` 페이지로 prefill 이동하는 "병목 진단" 버튼(cross-link).
- **Frontend**: `useClusters`; `useAbortableMutation` → `topologyTraceApi.packetFlowV2`; 하위 탭은 각각 자체 훅으로 `topologyTraceApi.hubbleFlows`/`tcpdumpRun`/`tcpdumpInterfaces` 호출(컴포넌트 내부, 페이지에서는 직접 호출 안 함).
- **Backend**: `POST /api/v1/topology-trace/packet-flow-v2`(+구버전 `/packet-flow`), `POST /api/v1/topology-trace/hubble-flows`, `POST /api/v1/topology-trace/tcpdump`, `POST /api/v1/topology-trace/tcpdump/interfaces` — 라우터 `backend/app/routers/topology_trace.py`. 전용 영속 모델 없음(온디맨드 라이브 트레이스).
- **핵심 기능**:
  - N-S/E-W 두 방향의 hop 기반 경로 추적 + 3D 그래프 시각화.
  - hop별 verdict(allow/deny/warn) 색상 구분, latency+errorCount 기반 병목 홉 자동 계산.
  - source/destination 패턴에서 Hubble 필터를 자동 프리필.
  - pod-bottleneck-analyzer 페이지로의 컨텍스트 전달(cross-link, query param prefill).
- **13차 감사(2026-10-20)**: 경로 추적·Hubble 조회는 viewer 허용(서버 본문 `cluster_id` read 판정), tcpdump 캡처·인터페이스 조회는 operator + host 소속 클러스터 operate(`?cluster_id=`). 최상단 `useTerminalEnvSync`, 조회 실패 `ErrorState`, 탭 키보드 조작·라벨 한국어.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
