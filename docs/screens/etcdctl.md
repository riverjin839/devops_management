# etcdctl 콘솔 (`/etcdctl`)

> 화면 명세 — 그룹 「클러스터 — 관리 / 버전 / 실행 콘솔 / LAKE / APM」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **허브로 통합(2026-10-23, D-240 2단계)**: 이 화면은 K8s 클러스터 허브 `/manager/clusters/:clusterId/etcdctl`(콘솔 카테고리)의 서브뷰로 마운트된다. 옛 URL 은 그 뷰로 redirect. 허브에서 클러스터를 바꾸면 뷰가 다시 마운트돼 이전 결과·마스터 선택이 비워진다(단독 화면의 레일 전환과 같은 효과).

- **파일**: `frontend/src/pages/EtcdCtlPage.tsx` (+ `components/common/{ConfirmDialog,LogViewer,SavedCommands}`)
- **목적 / UX**: control-plane(master) 노드에 SSH로 접속해 `etcdctl` 명령을 실행(endpoint health, member list, snapshot 등)하거나 `etcd.service`의 systemd 로그(journalctl)를 조회한다. defrag/compact/snapshot 등 위험 명령은 확인 모달에서 경고 표시.
- **UI 구성**:
  - `ClusterSidebar` 단일 선택(`iconOnly`)
  - 탭: `etcdctl 실행` / `etcd 서비스 로그` (방향키 이동, `tabpanel`)
  - **로그 중심 레이아웃(2026-11-05, `DESIGN_SYSTEM.md` §12.6.1)**: 좌(320px) 제어 카드 — 접히는 `대상·인증`(요약 한 줄) + 프리셋/인자(`SavedCommands`)/입력 중 위험 배지/고급 설정(env·경로·timeout) (로그 탭이면 unit/tail/since/grep) + **하단 고정 실행 바**(실행 ↔ 중지, `Ctrl+Enter`). 우: **결과**(`ResultPanel` — 상태 배지·exit·소요 + executed command + `ExecOutputTabs`). 스크롤은 카드 내부 한 겹.
  - **조회 명령·로그 조회는 확인 없이 바로 실행**, 허용 목록 밖 변경 명령만 `ConfirmDialog` danger. 결과는 탭별로 보관(클러스터 전환 시에만 초기화). 오류는 토스트(D-261). `useTerminalEnvSync` 로 운영등급 → Appearance 자동 적용.
- **Frontend**: `useClusters()`, `useQuery(['etcdctl','masters',clusterId])`(`etcdctlApi.masters`), `useQuery(['etcdctl','presets',clusterId])`(`etcdctlApi.presets`), `useAbortableMutation`으로 `etcdctlApi.run` / `etcdctlApi.logs`. 호출 함수: `etcdctlApi.{presets,masters,run,logs}`.
- **Backend**: `GET /api/v1/clusters/{cluster_id}/etcdctl/presets`, `GET .../etcdctl/master-candidates`, `POST .../etcdctl/run`, `POST .../etcdctl/logs` — `backend/app/routers/etcdctl.py`. master 후보는 control-plane 라벨 노드를 K8s SDK로 조회, 실행은 SSH 러너(bulk_exec와 유사한 SSH 실행 계층)로 `etcdctl` 바이너리/env file을 원격 실행, 로그는 `journalctl -u {unit}` 실행.
- **핵심 기능**:
  - control-plane 노드 자동 탐지(라벨 기반) + 수동 host override
  - env file(`/etc/etcd.env`) source 옵션 + etcdctl 경로/timeout 커스터마이즈
  - 프리셋 명령(endpoint health 등) + 저장된 명령(`SavedCommands`)
  - 위험 명령(defrag/compact/snapshot/member add·remove 등) 실행 전 위험 경고 확인
  - etcd systemd 서비스 로그(journalctl) 조회 + grep 필터
- **13차 감사(2026-10-20)**: 읽기 전용 allowlist(`lib/dangerCommand.ts` — get·endpoint health/status/hashkv·member/alarm/user/role/lease 조회·version·auth status) 밖 명령(`del`·`put`·`defrag`·`check perf` 등)은 danger 확인(사유·마스킹된 명령). 클러스터를 바꾸면 입력한 host·비밀번호·키를 비운다. 프리셋 라벨 한국어. 실행 감사는 실행 후 실제 결과(성공·실패·종료 코드·호스트)로 남고 명령의 비밀번호·키는 `****` 로 가려진다(`services/command_mask.py`). 접속 host 가 속한 클러스터의 테넌트 operate 권한까지 확인한다. 실행 버튼은 `useCanOperate(clusterId)` 비활성 + 사유.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
