# Cilium 데이터패스 (`/cilium-datapath`)

> 화면 명세 — 그룹 「서버·인프라 / 네트워크 / 스토리지」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> K8s 클러스터 허브 `/manager/clusters/:clusterId/cilium-datapath`(**진단** 카테고리, `Cilium BPF 추적` 옆)의 서브뷰로만 마운트된다. 옛 형식 URL `/cilium-datapath` 는 그 뷰로 redirect. 아일랜드 패널(`panelRegistry`)로도 임베드된다(그때는 자체 `ClusterSidebar iconOnly`).

- **파일**: `frontend/src/pages/CiliumDatapathPage.tsx` (+ `components/cilium-datapath/{CiliumMapPressureView,CiliumAgentsView,CiliumInstallCard}.tsx`)
- **목적 / UX**: 노드마다 뜨는 **Rust 에이전트 `pep-bpf-agent`**(`agents/pep-bpf-agent/`)가 Cilium 이 고정(pin)한 BPF 맵을 **읽기 전용**(`BPF_F_RDONLY`)으로 열어 센 항목 수·최대치를 보고 → 맵 용량 부족(CT·NAT·LB·정책·ipcache 등)을 장애 전에 본다. 원본 키·값은 노드 밖으로 나오지 않는다. `/cilium-trace`(kubectl exec 로 그때그때 조회)와 달리 상시 감시이고 임계치를 넘은 맵은 화면에서 경고·위험으로 표시한다.
- **UI 구성**: `PageHeader`(실행 중이면 「중지」 · **「지금 수집」**(operator, 보고 중인 에이전트가 없으면 비활성 + 사유)) + 요약 한 줄(보고 중 에이전트 수 · 주기·예산 · 판정 기준 · 마지막 「지금 수집」) (오류·경고는 토스트(D-261)) + `SegTabs mode="tabs"` 3개(URL `?tab=maps|agents|install`).
  - **맵 용량**: `MacCard` 노드 × 맵 그룹 히트맵 — 칸 = 사용률(%), 정상은 중립색·주의/위험만 상태색, 시간 예산 초과로 일부만 센 값은 `≥` + 기울임(하한). 엔드포인트별 맵(`cilium_policy_v2_*`)은 그룹으로 묶어 가장 찬 맵만. 카탈로그 밖 맵이 있으면 "주요 맵/전체" 토글. 칸을 누르면 우측 상세(맵 이름·유형·키/값 크기·항목/최대·사용률 막대·집계 시간·그룹 크기·메모 + **설정 추천**(cilium-config 키 ×2 검토 문구 → 서비스 구성 링크)). 기본 선택 = 가장 찬 칸.
  - **프로그램·에이전트**: 노드 에이전트 표(상태 보고 중/무응답/보고 없음 · 커널 · CAP_BPF · CAP_SYS_ADMIN · drop reason 지원(5.17+) · bpf_stats · 맵 수 · 수집 ms · 오류 · 목록에서 지우기(operator, danger 확인)) → 행을 고르면 아래에 그 노드의 **BPF 프로그램 목록**(이름별 묶음 — 유형·개수·tag·마지막 로드·평균 실행 시간·**기준 대비** 같음/바뀜/새로 붙음/사라짐) + 「현재를 기준으로」(operator — Cilium 설정 적용 직전에 누르면 전후 비교). 프로그램 목록은 CAP_SYS_ADMIN 이 있어야 해서 꺼져 있으면 `EmptyState` 로 안내.
  - **에이전트 설치**: 이 클러스터 UUID·PEP 주소·이미지를 채운 매니페스트(Namespace+Secret+DaemonSet, 토큰 자리표시자) 복사·내려받기 + 토큰 설정 여부 배지 + 권한 설명. 아래 **에이전트 설정**(admin) — 주의/위험 임계치 · 보고 주기 · 맵당/전체 시간 예산 · 「지금 수집」 대기 · 무응답 표시 · 고정 경로 · 맵/프로그램 이름 접두어 · 이미지·네임스페이스·API 주소 · 사용률 판정 기준 · CAP_SYS_ADMIN 부여 · TLS 검증.
- **Frontend**: `useCiliumDatapath`(30초 폴링), `useCiliumDatapathManifest`, `useCiliumDatapathSettings`, `useUpdateCiliumDatapathSettings`/`useSetCiliumProgramBaseline`/`useDeleteCiliumBpfAgent`(`hooks/useCiliumDatapath.ts`, 성공 시 `['cilium-datapath']` 무효화). api.ts: `ciliumDatapathApi.*`. 「지금 수집」 은 `streamLogged` + `ciliumDatapathApi.collectStreamUrl`. 허브 안에서는 `useK8sHub()` 의 clusterId.
- **Backend**: 라우터 `backend/app/routers/cilium_datapath.py`.
  - 수신(`ingest_router`, **JWT 없음**, Bearer `CILIUM_BPF_AGENT_TOKEN` — **미설정 시 503 fail-closed**, 불일치 401, 클러스터 없음 404): `POST /cilium-datapath/agent/report`(응답 `config` = 다음 주기 수집 설정 — 화면 설정이 내려간다) · `GET /cilium-datapath/agent/tasks?cluster&node&wait`(long-poll, 최대 30초) · `POST /cilium-datapath/agent/runs/{run_id}/log`.
  - JWT(`_cluster_scoped`): `GET /cilium-datapath/clusters/{id}`(에이전트별 맵 + 판정·라벨·추천, 열 목록, 요약, 마지막 실행) · `GET …/runs` · `POST …/collect`(operator, **SSE** — 실행 생성 → 에이전트가 long-poll 로 받아 로그를 흘림 → 노드 보고 시 완료, 제한 시간 뒤 partial/failed. 작업을 넘길 때 그 노드가 실제로 하는 일(`pep-bpf-agent collect` 인자 + bpf(2) 호출 순서)을 `cmd` 줄로 남겨 관리자만 본다 — `command_trace`, 에이전트가 보낸 줄은 `cmd` 를 쓸 수 없음) · `POST …/agents/{id}/baseline` · `DELETE …/agents/{id}`(operator) · `GET …/manifest` · `GET/PUT /cilium-datapath/settings`(PUT admin). 감사 `cilium_datapath.collect`·`.baseline`·`.agent.delete`·`.settings.update`.
  - 서비스 `services/cilium_datapath/`(`settings` AppSetting `cilium_datapath.settings` · `catalog` 맵 그룹 → 라벨·cilium-config 키 · `service` 보고 처리·화면 모델 · `runs` 실행 전달·로그·완료 · `manifest`). 모델 `models/cilium_datapath.py`(`CiliumBpfAgent` 노드당 1행 · `CiliumDatapathRun` 실행 1회=1행, 로그성 90일).
  - 에이전트(Rust, `agents/pep-bpf-agent/`): libbpf 없이 `bpf(2)` 직접 호출(`OBJ_GET`·`MAP_GET_NEXT_KEY`·`OBJ_GET_INFO_BY_FD`, 쓰기 명령 없음), 맵당·전체 시간 예산, 배열류 제외, 숫자 꼬리 그룹 축약. 배포 번들 `deploy/k8s/cilium-bpf-agent/`(CAP_BPF 만, `/sys/fs/bpf` 읽기 전용).
- **다음 단계(미구현)**: 데이터패스 일관성(LB 맵 ↔ Service/EndpointSlice · ipcache 노드 간 · 정책 맵 ↔ 선언 정책) · 드롭 사유(`cilium_metrics` 맵 + 커널 `skb:kfree_skb`) — Cilium 버전별 맵 레이아웃 디코드가 필요해 별도 단계로 둔다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
