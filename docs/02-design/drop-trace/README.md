# TCPDUMP (드롭 추적, Drop Trace) — 계층별 패킷 드롭 위치 확정 설계

> 상태: **캡처(TCPDUMP) 탭 구현됨**(2026-12-19 — 화면 `/manager/clusters/:id/tcpdump`, 서비스 `backend/app/services/tcpdump_multi.py`, 명세 `docs/screens/manager-clusters-tcpdump.md`). **드롭 추적도 구현됨**(2026-12-24, D-327 — 지금 동작은 화면 명세와 코드가 기준). 지점 고르기는 마법사·결과는 대상별 창으로 바뀌었다(D-307 — §2.1 의 좌 제어/우 결과 구조는 옛 설계). 파드 캡처는 veth 만 구현(kubectl debug 폴백은 아직 없음).
> 대상 위치: K8s 클러스터 허브 ▸ **진단** ▸ `TCPDUMP` (`/manager/clusters/:clusterId/tcpdump`).
> 결정 후보 8(화면 규칙)은 **D-266** 으로 등록됐다(2026-12-19). 나머지 후보는 승인되면 결정 대장에 올린다.
>
> **드롭 추적이 이 설계와 달라진 점**: 대상·노드를 따로 고르지 않고 캡처의 설정과 실패한 출발 포트를 이어받는다(포트 스윕 없음) · Celery 대신 요청 안 SSE 로 실행한다(자격증명을 큐에 싣지 않으려고) · API 는 `/tcpdump/trace/*` · 이력·설정은 안쪽 탭이 아니라 추적 화면 안의 보기와 대화상자다 · nstat 는 `-azs`(노드의 nstat 이력을 건드리지 않게).
> **아직 없는 것**: Hubble 조회, `perf skb:kfree_skb`, retis, NAT 테이블, 추적 프리셋.

## 1. 왜

LB IP 로 들어오는 연결이 **간헐적으로** 실패할 때(ECMP 로 여러 노드에 흩어지는 구조) 운영자가 알고 싶은 것은 한 가지다 —
**"어느 노드의, 어느 계층에서 버려지나"**. 특히 Cilium BPF 가 버렸는지 커널 스택(rp_filter 등)이 버렸는지를 가르는 것이 핵심이다.

지금 PEP 에는 조각이 다 흩어져 있다.

| 계층 | 도구 | PEP 현재 | 빈 곳 |
|---|---|---|---|
| 재현 고정 | `nc -p <srcport>` 포트 스윕 | 없음 | 간헐 장애 → 100% 재현으로 바꾸는 단계가 없다 |
| 와이어 | `tcpdump` | `패킷 흐름 분석` ▸ 원격 tcpdump(`services/tcpdump_runner.py`, SSH, 한 노드씩) | 여러 노드 **동시** 캡처 + 프로브 발사와 시간 맞추기 |
| Cilium BPF | `hubble observe`, `cilium-dbg monitor --type drop` | `Cilium BPF 추적`(`services/cilium_trace_service.py`, kubectl exec·port-forward) | 프로브 시간 창에 맞춘 **자동 필터 + 노드 매칭** |
| 커널 경로 | `pwru` | 없음 | skb 함수 경로·drop reason(`SKB_DROP_REASON_IP_RPFILTER`) |
| 커널 drop 통계 | `nstat`, `perf skb:kfree_skb` | 없음(`Cilium 데이터패스` 「다음 단계」에 drop reason 만 예고) | 전/후 카운터 Δ |
| 상태 | `cilium-dbg bpf ct/nat list` | `Cilium BPF 추적` ▸ BPF 맵 조회 | 클라이언트 IP 로 거른 결과를 노드별로 |
| 설정 | `sysctl …rp_filter` | `OS 파라미터 감시`(값 감시) | 판정에 붙여 보기 |

→ 새 기능은 **도구를 새로 만드는 게 아니라, 위 조각을 하나의 "추적 1회"로 엮고 결과를 노드 × 계층 시트 하나에 모아 판정**한다.

## 2. 화면

§12.6.1 실행 화면(D-261 반영: **좌 제어 / 우 결과**, 로그 패널 없음, 오류는 토스트) + 시트 우선(§12.12.4).

**K8S 허브 뷰**(D-243): 클러스터 레일 없음 — 머리는 `← DevOps Manager` · h1 = 클러스터 이름 + 「클러스터 전환」, 그 아래 허브 탭 줄(상태·노드·…·콘솔 | **TCPDUMP**). 허브 탭이 곧 화면 제목이라 PageHeader 를 따로 그리지 않는다. TCPDUMP 는 숨은 진단 뷰라 링크로 들어왔을 때만 탭 줄 끝에 활성 탭으로 보인다.

안쪽 탭 4개 — `?tab=tcpdump|trace|history|settings`(라벨 **캡처**·드롭 추적·이력·설정, 기본 = 캡처). 허브 탭이 TCPDUMP 라 안쪽 탭을 또 「tcpdump」로 부르지 않는다.

디자인 규칙 적용(pep-ui-design · DESIGN_SYSTEM §12.12): 영역마다 MacCard 하나 + 시트, 라벨 1~2단어, 문제 먼저 정렬 + 정상은 「정상 N개」(OkFold)로 접힘,
단일 `<h1>`(허브 머리), KPI 타일·카드 그리드·이모지·`font-bold` 없음, 컨트롤 32px, 카드 머리 41px `surface-container-high`·시트 머리 `SHEET_TH`(px-3 py-1.5).

캔버스 검토에서 사용자가 정한 차이 — **D-266**(D-258 일부·§12.12.1 ⓘ·§12.12.3 상태 원 대체, 앱 코드 1차 전환됨). 목업의 hover 는 `InfoHint` 와 같은 모양(아이콘 없음, 키보드 포커스로도 열림).

| 항목 | 현행 규칙 | 이 화면 |
|---|---|---|
| 설명 | ⓘ 아이콘(InfoHint) hover | **ⓘ 아이콘 없음** — 라벨·머리글 자체의 hover(`title`) |
| 상태 표시 | `LevelIcon` 채운 원 + 색 글자 | **점·상태 열 없음** — 이상만 색 글자(`--status-critical-text` · `--status-warning-text`) |
| 라벨·머리글 | 12px muted 500 | 12px **foreground 600**(제어 라벨·표 머리글·항목 이름) |
| 모서리 | 각진 기본(D-258), 둥근 모드는 설정 | **둥근 모드 값**(`--corner`=1): 버튼·입력 6px, 섹션·대화상자 8px |
| 색 | — | `index.css` 토큰 그대로(`hsl(var(--x))`) + 다크 값 |

| 탭 | 내용 |
|---|---|
| **드롭 추적** | 좌 320px: 대상(LB IP·포트·프로토콜) · 출발지(등록 호스트) · 후보 노드(기본 = 전 워커, 접힘 요약 한 줄) · 단계 체크(1~5) · 하단 실행 바(실행 ↔ 중지). 우: ① 판정 한 줄 ② **노드 × 계층 매트릭스 시트**(중심) ③ 포트 스윕 시트(실패 먼저, 성공은 「정상 N개」로 접힘) ④ 칸 상세(pwru 함수 경로·tcpdump 줄·Hubble 이벤트 — 결과이지 로그가 아니다) ⑤ 실행된 명령(가시화) |
| **캡처** | 테스트 호출 + 여러 지점 동시 tcpdump — 아래 §2.1. 명령 시트는 지점·방식·명령만(상태 열 없음) |
| **이력** | 추적 1회 = 1행 시트(시각·출발지·도착지·실패 포트·판정·노드·실행자, 상태 열 없음 — 판정 글자색만). 행을 열면 그때 매트릭스를 그대로 다시 본다 — 기록 화면(D-261 예외) |
| **설정** | 포트 범위·간격·타임아웃, tcpdump 인터페이스·필터 템플릿, Hubble/monitor 사용 여부, pwru 실행 방식(`auto|pod|ssh`)·이미지·네임스페이스·최대 시간, nstat 카운터 목록, perf 시간 — **명령 템플릿을 화면에서 고친다(UI-First)**. 오른쪽에 자리표시자를 채운 미리보기 |

### 2.1 캡처 탭 — 테스트 호출 + 출발지·경유지·백엔드 동시 캡처

목표 상황: **출발지에서 테스트 호출을 보내면서, 출발지 · 경유지(LB·ingress 노드) · 백엔드 파드 3개에서 동시에 tcpdump** 를 떠서
"어느 구간에서 사라졌나"를 한 화면에서 본다. 같은 좌 제어 / 우 결과 구조.

| 영역 | 내용 |
|---|---|
| **프리셋** | select · 저장 · 이름(이름 바꾸기: 입력 + 확인/취소) · `+`(지금 설정으로 새 프리셋, 바로 이름 입력). 프리셋 = 지점 + 테스트 + 옵션(자격증명 없음). 공용(operator) / 내 것. 고치면 「변경됨」 |
| **지점 시트** | 열 = 역할 · 대상(이름 · ×, 아랫줄에 클러스터/노드) · IP · 포트. 역할은 **출발지**(PEP 등록 SSH 호스트 또는 노드) · **경유지**(LB·ingress·게이트웨이 노드) · **백엔드**(네임스페이스/워크로드를 고르면 파드가 전부 행으로 들어온다). IP 를 비우면 자동(노드 InternalIP · 파드 IP — placeholder 로 보임), 포트를 비우면 테스트 포트. `+ 출발지` / `+ 경유지` / `+ 백엔드` |
| **테스트 호출** | 세그먼트 `curl` · `nc` · `직접`. **보내는 곳** = 지점의 출발지 중 하나(그 호스트에 SSH 로 붙어 보낸다). **받는 곳** = `VIP` · 경유지 · 백엔드 파드 · `직접 입력` — VIP 면 경유지 DNAT 를 거치고, 경유지·파드로 바로 보내면 그 앞 구간을 건너뛰어 구간을 좁힌다. 고르면 아래 호출 주소(URL 또는 IP·호스트:포트)가 채워지고, 주소를 고치면 「직접 입력」. 직접은 명령 textarea(`{sport}` = 호출마다 바뀌는 출발지 포트). 횟수 · 간격(초) · 출발 포트 — 출발지 포트를 1씩 올려 **호출마다 패킷에서 구분**된다 |
| **파드 캡처** | 세그먼트 `auto` · `veth` · `debug`. veth = 파드가 있는 노드에 SSH 로 붙어 그 파드의 `lxc…` 인터페이스에서, debug = `kubectl debug` 임시 컨테이너(netshoot)로 파드 네임스페이스 안 `eth0` 에서, auto = veth 실패 시 debug |
| **옵션** | 프로토콜 · 필터 추가(지점별 자동 필터 뒤에 `and` 로 붙음, hover 에 예시) · 시간(초, 상한 — 최소 횟수 × (5 + 간격) + 2) · 패킷 수(`-c`) · 저장 길이(`-s`) |
| **실행** | hover 에 순서: ① 전 지점 캡처 시작 ② 준비 확인 ③ 테스트 호출 ④ 2초 뒤 캡처 종료. 읽기 전용 · 자격증명 미저장 |
| **실행 단계** | 카드 머리 밑 한 줄: 캡처 시작 · 준비 N/지점 · 호출 N/횟수 · 캡처 종료 · 분석. 단계는 칩, 사이는 `→`(지나온 화살표는 강조색). 현재 = 채운 강조색 칩 + 밑줄이 그 단계 시간만큼 차오름(`prefers-reduced-motion` 이면 없음), 지난 = 옅은 강조색 칩, 남은 = 회색 테두리 칩 — 실행 진행 표시이지 로그가 아니다(D-261). 실행 중엔 버튼이 「실행 중」이고 왼쪽 제어는 잠긴다. 단계 hover 에 하는 일 |
| **호출 × 지점 시트** | 판정 한 줄(예: `worker-01 → api-7d9-p9q 구간 유실` · `2/6 호출 · 10.0.3.41:8080 · worker-05` · 「worker-05 추적」 → 추적 탭). 행 = 호출 1번(#, 출발 포트, 응답), 열 = 지점. 칸: 출발지 `SYN ×3`/`SYN·ACK`, 경유지 `→ p9q`(hover 에 DNAT·SNAT), 백엔드 `없음`/`SYN·ACK`/`—`. **이상 호출 먼저, 정상은 「정상 N개」로 접힘**. 칸을 누르면 아래에 호출·지점·인터페이스 + 그 지점의 tcpdump 줄 |
| **명령 시트** | 첫 행 = 테스트(SSH 출발지), 이후 지점마다 방식(SSH · SSH·veth · debug) · 상태 · 명령. 오류는 토스트만(D-261) |

지점별 필터 — 경유지·백엔드는 DNAT/SNAT 로 주소가 바뀌어 같은 필터로는 못 잡는다.

| 지점 | 필터(서버가 조립) |
|---|---|
| 출발지 | `host <VIP> and tcp port <VIP포트>` |
| 경유지 | `(host <출발지IP> and port <VIP포트>) or (port <백엔드포트> and (host <파드IP1> or …))` — 들어온 쪽 + SNAT 후 나간 쪽 |
| 백엔드 파드 | `tcp port <백엔드포트>` (파드 netns · veth 라 주소 조건 불필요) |

명령 예(프리셋 「결제 API 443」):

```
테스트   for p in $(seq 40017 40022); do curl -sS -o /dev/null -m 5 -w '%{http_code} %{time_total}\n' --local-port $p https://10.30.0.80/healthz; sleep 1; done
veth     [worker-03] sudo timeout 30 tcpdump -ni lxc3f2a1b -c 1000 -s 128 -tttt 'tcp port 8080'
debug    kubectl debug -n shop api-7d9-x2k --image=nicolaka/netshoot -- timeout 30 tcpdump -ni eth0 -c 1000 -s 128 -tttt 'tcp port 8080'
```

### 매트릭스 시트 — 이 기능의 본체

행 = 후보 노드, 열 = 계층. 칸 = 짧은 상태(정상 회색, 이상만 상태색), 사유는 hover, 누르면 상세.

| 노드 | rp_filter | SYN 도착 | SYN-ACK 나감 | Hubble | pwru 마지막 | kfree_skb 최다 | RPFilter Δ | CT |
|---|---|---|---|---|---|---|---|---|
| **worker-03** | 1 / 1 | 3/3 | 0/3 | 없음 | `fib_validate_source` · IP_RPFILTER | IP_RPFILTER 3 | +3 | 없음 |
| worker-01 | 1 / 0 | — | — | — | — | — | 0 | — |

- **SYN 도착 n/m** = 프로브 m 번 중 tcpdump 에 SYN 이 찍힌 수 → ECMP 가 고른 노드가 자동으로 드러난다.
- 도착 안 한 노드는 행을 흐리게 하고 「정상 N개」로 접는다(문제 먼저).
- rp_filter 칸은 `all / 수신 iface` 를 함께 보여 주고 **실효값 = max(all, iface)** 를 판정에 쓴다(1 = strict).

### 판정 규칙 (위에서부터 첫 일치)

| # | 조건 | 판정 | 다음 행동(링크) |
|---|---|---|---|
| 1 | 어느 노드에도 SYN 도착 0 | **노드 앞(라우터·LB)** | 라우터 ECMP 경로 확인 메모(장비 명령은 설정의 자유 텍스트) |
| 2 | 도착 노드 Hubble/monitor DROPPED | **Cilium BPF** — drop 사유 그대로 | `Cilium BPF 추적` 같은 필터로 열기 |
| 3 | pwru reason `IP_RPFILTER` 또는 `fib_validate_source` 에서 끝남, 또는 `TcpExtIPReversePathFilter` Δ > 0 | **커널 rp_filter** | `서비스 구성 ▸ OS` 의 `rp_filter` 항목, `OS 파라미터 감시` |
| 4 | pwru 다른 reason | **커널 스택** — reason 이름 | — |
| 5 | SYN 도착 + SYN-ACK 나감 + 클라이언트 실패 | **복귀 경로(비대칭)** | CT/NAT 칸 확인 |
| 6 | 위 어느 것도 아님 | **판정 불가** — 부족한 단계 표시 | 빠진 단계 켜고 재실행 |

판정 옆에 **주의 문구(hover)**: tcpdump 는 ingress 에서 tc BPF 보다 먼저 잡으므로 "도착"까지만 증명 / XDP 가속이 켜져 있으면
XDP 에서 버린 패킷은 tcpdump 에 안 보인다(`cilium-config` `bpf-lb-acceleration` 을 읽어 켜져 있으면 판정 1 을 "노드 앞 또는 XDP"로 바꾼다).

## 3. 아키텍처

```
 브라우저 (허브 ▸ 진단 ▸ 드롭 추적)
   │  POST /drop-trace/clusters/{id}/runs        (operator + operate)
   │  GET  /drop-trace/runs/{run_id}  1s 폴링     (TanStack Query, 끝나면 정지)
   ▼
 FastAPI  routers/drop_trace.py ──► Celery 큐 default  task drop_trace.run(run_id)
                                          │
                     services/drop_trace/runner.py — 단계 오케스트레이터
                                          │  각 단계 결과를 DropTraceRun.steps(JSONB)에 바로 쓴다
   ┌──────────────┬──────────────┬────────┴─────┬──────────────────┬────────────────┐
 probe.py       capture.py      cilium_obs.py   kernel.py           state.py
 ① 포트 스윕     ② 동시 tcpdump   ③ Hubble/monitor ④ pwru ⑤ nstat/perf   CT·NAT·rp_filter
 SSH(출발지)     SSH × N 노드     kubectl exec     debug pod | SSH     kubectl exec · SSH sysctl
 ssh_runner      tcpdump_runner   cilium_trace_    (신규) 임시 특권 파드  cilium_trace_service
                 재사용           service 재사용                        ·node param 재사용
                                          │
                                  verdict.py — 판정 규칙(§2) → 판정·근거 칸·다음 행동
   모든 원격 명령 ─► services/command_trace.py record()  (D-261: 화면 로그 없음, 추적 기록은 남김)
```

### 3.1 단계 ↔ 시간 창 맞추기

간헐 장애는 "캡처가 켜진 동안 실패 프로브가 지나가야" 잡힌다. 그래서 ②~⑤ 는 **같은 시간 창**에서 돈다.

```
t0  ① 포트 스윕 (출발지 호스트, 40001..40050, 0.2s 간격) → 실패 포트 집합 F (최대 3개)
t1  ②③④⑤ 동시 시작: tcpdump×N · hubble/monitor · pwru(도착 후보 전부 or 1차로 좁힌 노드) · nstat 전값
t1+warmup(2s)  F 의 각 포트로 프로브 k번 재발사 (TIME_WAIT 회피: 간격 ≥ reuse_gap 3s)
t2  창 종료(최대 window 30s) → 전부 중지 → nstat 후값 → Δ
t3  state: CT/NAT 조회(클라이언트 IP), rp_filter sysctl → verdict
```

pwru 를 전 노드에 거는 부담을 줄이려고 **2-패스**가 기본: 1패스(②③⑤ 만)로 SYN 도착 노드를 찾고 → 2패스에서 그 노드에만 ④ pwru.
설정 「pwru 대상」 = `arrived|all`.

### 3.2 pwru 실행 방식 (`source: auto|pod|ssh`)

| 방식 | 동작 | 필요 | 비고 |
|---|---|---|---|
| `pod` | 대상 노드에 `nodeName` 고정 임시 파드(`privileged`, `hostPID`, `/sys/kernel/debug` hostPath), `activeDeadlineSeconds = window+30`, 끝나면 삭제 | 이미지(폐쇄망 = 사내 레지스트리 경로, 설정) | 기본. kubectl 만으로 된다 |
| `ssh` | 노드에 SSH → `sudo <pwru 경로> …` | 노드에 pwru 바이너리(설정 경로) | containerd 만 있고 파드 생성이 막힌 곳 |
| `auto` | `pod` 시도, 파드 생성 거부(PSA/권한)면 `ssh` | | |

- pcap 필터는 **필수** — 비면 서버가 거부(전 패킷 추적 방지). 필터는 프로브 5-tuple 로 서버가 만든다(`host {client_ip} and tcp port {port}`), 운영자는 템플릿만 고친다.
- `--output-tuple --output-meta` 고정, 출력은 줄 수 상한(설정, 기본 2000) 후 잘라 결과 칸에 "잘림" 표시.
- 커널 < 5.17 이면 reason 이름이 없으므로 **마지막 함수**로 판정(`fib_validate_source` 계열 → rp_filter). 커널 버전은 `Cilium 데이터패스` 에이전트 보고(`drop reason 지원(5.17+)`)가 있으면 그것을, 없으면 `uname -r`.
- `retis`(RHEL 계열)는 같은 자리의 실행기로 끼울 수 있게 `kernel.py` 에 `tracer: pwru|retis` 파라미터만 둔다(1차는 pwru).

### 3.3 왜 `pep-bpf-agent` 에 넣지 않나

`pep-bpf-agent` 는 **CAP_BPF 하나 + 고정 맵 읽기 전용**이라는 약속으로 상시 배포된다(`services/cilium_datapath/manifest.py`).
pwru/perf 는 kprobe 를 거는 특권 작업이라 그 약속을 깬다. → 상시 에이전트는 그대로 두고, 드롭 추적은 **요청 시에만 뜨고 사라지는 임시 파드**로 간다.
장기적으로 `skb:kfree_skb` reason 카운터(③단계 경량판)만 에이전트의 선택 기능으로 옮길지는 P2 에서 따로 결정한다.

### 3.4 데이터 모델

`models/drop_trace.py` — `DropTraceRun` (추적 1회 = 1행, 로그성 90일 — `CiliumDatapathRun` 과 같은 보관 정책)

| 컬럼 | 형 | 내용 |
|---|---|---|
| id, cluster_id, created_by, created_at, finished_at | | |
| status | str | queued · running · done · partial · failed · stopped |
| target | JSONB | `{lb_ip, port, proto, client_host_id, nodes[], steps[]}` |
| params | JSONB | 실행 시점 설정 스냅샷(재현용, 자격증명 없음) |
| steps | JSONB | 단계별 `{state, started, ended, error, result}` — 포트 스윕 행, 노드별 칸 |
| verdict | JSONB | `{rule, layer, node, reason, evidence[], next[]}` |

`DropTracePreset` (프리셋 1개 = 1행) — `id, name, owner_id, shared, points JSONB, test JSONB, options JSONB, updated_at`.
- `points` = `[{role: src|hop|pod, kind: ssh_host|node|workload, cluster_id, ref, ip?, port?}]` — 백엔드는 워크로드(`ns/name`)로 저장하고 실행 시 파드로 펼친다. `ip`·`port` 는 운영자가 덮어쓴 값만(비면 실행 시 해석).
- `test` = `{method: curl|nc|custom, sender, dest: vip|point:<이름>|manual, target, custom_cmd, count, gap, sport}`, `options` = `{proto, extra_filter, duration, packets, snaplen, pod_capture: auto|veth|debug}`.
- 자격증명은 저장하지 않는다.
`DropTraceRun` 에 `kind`(`trace` · `tcpdump`) 컬럼을 두어 tcpdump 탭 실행도 이력에 같이 남긴다.

설정은 `AppSetting` `drop_trace.settings`(클러스터별 덮어쓰기 가능) — `cilium_datapath/settings.py` 패턴 그대로.
백업: 새 테이블은 `backup_service` per-table 격리 목록에 넣는다. 마이그레이션은 `_safe_*` 헬퍼(새 테이블이라 `create_all`).

### 3.5 API

| 메서드 | 경로 | 권한 | 비고 |
|---|---|---|---|
| GET | `/drop-trace/clusters/{id}/context` | read | 후보 노드·출발지 호스트·XDP 가속 여부·커널/pwru 가능 여부 |
| POST | `/drop-trace/clusters/{id}/runs` | operator + operate | 클러스터당 동시 1개(409) · `pod` 방식이면 guarded 등급에서 확인 필요 |
| GET | `/drop-trace/clusters/{id}/runs` | read | 이력 |
| GET | `/drop-trace/runs/{run_id}` | read | 진행·결과 |
| POST | `/drop-trace/runs/{run_id}/stop` | operator | 파드 삭제·SSH 채널 종료까지 보장 |
| GET/PUT | `/drop-trace/settings` | read / admin | 템플릿·이미지·한도 |
| GET/POST | `/drop-trace/presets` | read / operator | 캡처 프리셋 목록·저장(개인 · 공유) |
| PUT/DELETE | `/drop-trace/presets/{id}` | 작성자 · admin | 수정·삭제 |
| POST | `/drop-trace/tcpdump` | operator + operate | 지점 `points[]` + 테스트 `test` + `options` — §3.6 순서로 동시 캡처, 결과(호출 × 지점)는 `DropTraceRun`(kind=`tcpdump`)으로 저장 · 비동기(Celery) + 폴링 |

감사: `drop_trace.run` · `.stop` · `.settings.update`. 원격 명령은 전부 `command_trace.record()`(관리자만 보는 실행 명령 열람).

### 3.6 tcpdump 동시 캡처 — 기존 러너와의 차이

현재 `services/tcpdump_runner.py` + `routers/topology_trace.py` `POST /tcpdump`(패킷 흐름 분석 ▸ 원격 tcpdump)는 이 시나리오를 못 한다.

| 필요 | 현재 러너 | 바꿀 것 |
|---|---|---|
| 여러 지점 동시 | 요청 1번 = SSH 호스트 1개 | `capture.py` 가 지점 N 개를 스레드 풀로 동시에(지점 ≤ 20) |
| 백엔드 파드 안 | 노드 인터페이스만 | 파드 → 노드 + veth 해석(노드에서 `ip route get <podIP>` 의 dev, 또는 `cilium-dbg endpoint list` 의 lxc) · `debug` 방식은 `kubectl debug --image=<netshoot, 설정>` |
| 테스트 호출 | 없음 | 출발지 SSH 로 curl/nc/직접 명령, 출발지 포트 고정(`--local-port` / `nc -p`) |
| 시간 맞추기 | 단발 | **준비 동기화**: 각 지점 tcpdump 의 `listening on` 줄을 받으면 준비, 전부 준비(또는 준비 타임아웃 5s → 그 지점 「준비 안 됨」 표시 후 진행)되면 테스트, 마지막 호출 + 2초 뒤 전부 종료 |
| 지점별 필터 | 필터 1개 | §2.1 표대로 역할별 조립 + `extra_filter` and. 빈 필터 거부 |
| 시간 상한 | exec 타임아웃 ≤ 150s | 그대로(시간 ≤ 120s) |

- 결과 파싱: 지점별 `-tttt` 줄을 출발지 포트로 묶어 호출 × 지점 칸을 만든다(경유지는 SNAT 된 포트를 conntrack 없이 출발지 포트 그대로라고 가정하지 않는다 — 들어온 SYN 시각과 나간 SYN 시각을 묶어 짝짓는다).
- 판정: 출발지 실패 호출에 대해 지점 순서대로 마지막으로 보인 지점 → 다음 지점 사이를 「구간 유실」로. 다음 행동 링크는 그 노드로 추적 탭.
- 모든 SSH · `kubectl debug` 명령은 `command_trace.record()`.

#### nc 테스트 호출 QA (2026-12-19, OpenBSD netcat 1.226 실측)

생성 명령: `for p in $(seq 41000 41003); do r=$(nc -vz -w5 -p $p 10.96.0.10 53 2>&1); rc=$?; echo "$(date +%T.%3N) $p $rc $r"; sleep 1; done`
— 줄마다 `시각 출발포트 종료코드 메시지` 라 호출 × 지점 행과 바로 묶인다(이전 `nc -z …; echo $?` 는 포트·시각이 없어 묶을 수 없었다).

| 결과(실측) | 종료코드 | 메시지 | 판정 |
|---|---|---|---|
| 연결됨 | 0 | `Connection to … succeeded!` | 연결 |
| RST | 1 | `connect to … failed: Connection refused` | 도달함 — 드롭 아님(백엔드·정책 REJECT) |
| 응답 없음 | 1 | `… timed out` 또는 메시지 없이 `-w` 만료 | **응답 없음** — 드롭 후보, 지점 칸으로 구간 판정 |
| 출발 포트 사용 중 | 1 | `bind failed: Address already in use` | **테스트 오류** — 드롭으로 세지 않고 토스트(D-261) |

- **종료코드만으로는 못 가른다** — RST·응답 없음·bind 실패가 모두 1. 러너는 메시지로 가른다(`-v` 필수).
- **같은 출발 포트를 60초 안에 다시 쓰면 bind 실패**(TIME_WAIT, 실측 재현). 재실행 시 직전 구간과 겹치면 출발 포트를 다음 구간으로 자동 이동하고 화면 값도 바꾼다. 출발 포트가 `ip_local_port_range`(기본 32768–60999) 안이면 다른 연결과 겹칠 수 있다 — 겹침은 위 「테스트 오류」로 드러난다.
- **시간 상한 최소 = 횟수 × (5 + 간격) + 2** — 응답 없는 호출은 `-w5` 만큼 걸린다. 기본값 30 → 40(6회·간격 1 = 38s).
- **UDP 는 nc 로 판정 불가** — `-zu` 는 응답이 없어도 0 을 낸다(ICMP unreachable 이 올 때만 1). UDP 는 「직접」(예: `dig +tries=1 -b 0.0.0.0#{sport}`)으로.
- **nc 변종**: 실측은 OpenBSD nc. RHEL 계열 `nmap-ncat` 은 버전에 따라 `-z` 가 없다 — 실행 전 출발지에서 `nc -h` 로 변종을 확인하고, 못 쓰면 실행을 막고 사유를 토스트로. 실기 확인 필요.
- **호출 대상 파싱**: 호스트 이름(`coredns.kube-system.svc:53`)도 받는다(이전 목업은 IPv4 만 읽고 아니면 기본 VIP 로 조용히 바꿨다). IPv6 는 아직 미지원.

## 4. 안전·권한

- **읽기만 한다** — 어떤 단계도 노드 설정·Cilium 상태를 바꾸지 않는다. 바뀌는 것은 임시 파드 생성/삭제뿐.
- 임시 특권 파드: 생성 전 확인 창(`ConfirmDialog danger` — "worker-03 에 특권 파드 1개, 최대 60초"), guarded 운영 등급은 항상 확인.
  `activeDeadlineSeconds` + 라벨 `pep.drop-trace/run=<id>` 로 남은 파드를 Celery beat 정리 작업이 지운다(실패 대비).
- 자격증명: SSH 는 기존 흐름(요청 시만 사용, 미저장). params·이력에 남지 않는다.
- `debug` 파드 캡처는 대상 파드에 임시 컨테이너를 붙인다(파드 재시작 없음, 지울 수 없음 — 확인 창에 그렇게 적는다). 이미지는 설정(폐쇄망 = 사내 레지스트리).
- 한도(설정, 서버 강제): 포트 수 ≤ 200, 창 ≤ 120s, 노드·지점 ≤ 20, 테스트 호출 ≤ 20, pwru 출력 줄 ≤ 5000, 클러스터당 동시 1회.
- viewer 클러스터 네트워크 숨김(`cluster_network_mask`)이 켜진 경우 이력의 IP 를 같은 규칙으로 가린다.

## 5. UI-First 체크 (CLAUDE.md §Key Conventions)

| 값 | 어디서 고치나 |
|---|---|
| 포트 범위·간격·타임아웃·재사용 간격·재발사 횟수 | 설정 탭 |
| tcpdump 지점·지점별 IP/포트·테스트 명령·파드 캡처 방식 | tcpdump 탭(프리셋으로 저장) · debug 이미지는 설정 탭 |
| 명령 템플릿(`nc`·`tcpdump`·`hubble`·`cilium-dbg monitor`·`pwru`·`nstat`·`perf`) — 자리표시자 `{client_ip} {lb_ip} {port} {src_port} {iface} {window}` | 설정 탭 + 미리보기 |
| tcpdump 인터페이스(`any` 기본), Cilium 네임스페이스·라벨 셀렉터 | 설정 탭 |
| pwru 방식·이미지·네임스페이스·tolerations·바이너리 경로·대상(`arrived|all`) | 설정 탭 |
| nstat 카운터 목록(기본 `TcpExtIPReversePathFilter`, `IpInAddrErrors`, `TcpExtListenDrops`) | 설정 탭 |
| 판정 규칙 | 코드(규칙 표는 화면 머리글 hover 로 노출). 규칙 순서는 바꿀 일이 없다고 보고 파라미터화하지 않는다 — 이견 있으면 결정 후보 4 |

## 6. 계획

| 단계 | 범위 | 새 특권 | 크기 |
|---|---|---|---|
| **P0 — 특권 없이 80%** | 모델·설정·라우터·Celery 러너 · ① 포트 스윕 · ② 동시 tcpdump(테스트 호출 + 출발지·경유지·백엔드 파드, veth/debug) · ③ Hubble/monitor · ⑤ nstat Δ · CT/NAT · rp_filter 값 · 판정 1·2·3(nstat)·5·6 · 추적/tcpdump/설정 탭 · 프리셋 | 없음 | 백 L · 프론트 M |
| **P1 — 커널 경로** | ④ pwru(`pod|ssh|auto`) · 2-패스 · 판정 3(pwru)·4 · perf kfree_skb 집계 · 정리 beat · 이력 탭 | 임시 특권 파드 | 백 M · 프론트 S |
| **P2 — 연결** | 판정 → `서비스 구성 ▸ OS rp_filter` 수정 제안 링크 · `OS 파라미터 감시` rp_filter 드리프트 알람 연계 · 지식베이스로 내보내기 · `retis` · 에이전트 경량 kfree_skb 카운터 검토 | — | S~M |

P0 만으로도 이번 같은 rp_filter 건은 **nstat `TcpExtIPReversePathFilter` Δ + Hubble 무드롭**으로 확정된다. pwru 는 확정 근거를 "함수 경로"까지 내려 주는 2차 증거다.

### P0 작업 목록

1. Backend: `models/drop_trace.py`(`DropTraceRun`·`DropTracePreset`) · `schemas/drop_trace.py` · `services/drop_trace/{settings,probe,capture,cilium_obs,state,verdict,runner}.py` · `routers/drop_trace.py`(main.py 등록) · Celery `drop_trace.run` · 백업 목록 · 테스트(판정 규칙 표 전 행, 포트 스윕 파서, 템플릿 렌더·필터 필수, 동시 1회 409, 권한).
2. 재사용: `tcpdump_runner` 의 SSH·명령 조립을 지점 N 개 동시 + 준비 동기화 + 테스트 호출로 확장(§3.6) · `cilium_trace_service` 의 hubble/monitor 를 "시간 창 한정 + 필터" 단발 수집 함수로 추출.
3. Frontend: `pages/DropTracePage.tsx` · `components/drop-trace/{TcpdumpEditor,CapturePointSheet,TestCallFields,CallPointSheet,PresetBar,DropTraceControl,DropMatrixSheet,PortSweepSheet,CellDetail,DropTraceSettings,DropTraceHistory}.tsx` · `hooks/useDropTrace.ts` · `api.ts` `dropTraceApi` · `hubViews.ts` 진단 카테고리 추가(navKey `/drop-trace`).
4. 문서: `docs/SCREENS.md` 새 섹션 · `CODE_MAP.md` 행 · `docs/BACKEND_REFERENCE.md` Celery 표(정리 beat 는 P1) · `CHANGELOG.md` · `check_matrix_runbook` 은 해당 없음(점검 체커가 아님).
5. 게이트: lint · tsc · build · pytest · `check_docs_sync.py` · `check_dialogs.py`.

## 7. 결정 후보 (승인 시 D-번호 등록)

1. **새 허브 뷰 `드롭 추적`** — 대안: `패킷 흐름 분석` 의 4번째 탭. 권장은 새 뷰(추적 1회가 여러 노드·여러 단계에 걸친 실행형이고 이력·설정 탭이 따로 필요). 패킷 흐름 분석 ▸ 원격 tcpdump 탭에는 「드롭 추적으로」 링크만 둔다.
2. **pwru 는 임시 특권 파드(요청 시)**, 상시 에이전트에 넣지 않는다(§3.3).
3. **결과 표현 = 노드 × 계층 매트릭스 시트 하나** — 단계별 카드·타임라인 그래프를 두지 않는다.
4. 판정 규칙은 코드 고정 + 머리글 hover 노출(파라미터화하지 않음).
5. 출발지는 **PEP 에 등록된 SSH 호스트**(클러스터 밖에서 LB IP 로 들어오는 경로를 재현해야 하므로). PEP 백엔드 파드 출발은 옵션(경로가 다르다는 경고 hover).

6. **tcpdump 지점은 역할(출발지·경유지·백엔드) 시트** — 지점 고르기 대화상자에서 등록 SSH 호스트·클러스터 노드·워크로드를 고른다(행 단위 클러스터는 §12.5 CIDR 계산기와 같은 폼 필드 예외). 페이지 클러스터는 ClusterSidebar 가 정한다.
7. **`CapturePointSheet`·`PresetBar` 는 공용 부품** — 패킷 흐름 분석 ▸ 원격 tcpdump 도 P1 에서 같은 부품으로 바꾼다. 파드 캡처 기본은 `auto`(veth → debug).
8. ~~화면 규칙 변경(§2 표)~~ → **D-266 등록(2026-12-19)**. 기존 화면 코드 전환(`InfoHint`·`LevelIcon` 호출부, `cornerStore` 기본값, 머리글 상수)은 별도 PR.

## 8. 열린 질문

- 출발지 호스트를 클러스터별로 기본값 저장할지(설정) — 목업은 저장으로 그렸다.
- 라우터 ECMP 확인(`show ip cef exact-route` 등)을 PEP 가 SSH 로 직접 칠지, 메모 칸으로 둘지 — 목업은 메모 칸.
- `perf` 가 노드에 없는 경우가 많다 — P1 에서 pwru 이미지에 `perf` 를 함께 넣은 사내 이미지를 쓸지, `bpftrace` 한 줄로 대체할지.
