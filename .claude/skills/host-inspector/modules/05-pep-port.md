> **2026-12-23**: 아래 설계의 점검 매트릭스·점검 항목 카탈로그(`OpsCheckService`)·`DeepCheckResult` 는 지웠다. 정기 실행은 K8S 인스펙터가 맡는다(D-319).

# 05. PEP 이식 설계 — 노드 인스펙터 (목업 기준 구현 계획)

> 목표: K8S 허브 **점검** 카테고리에 "노드 인스펙터" 보기를 두고, 한 번 실행으로 클러스터 노드 전체의 **OS 기준 준수·노드 간
> 일관성**을 CM Inspect Hosts 처럼 "상태 | 결과" 표로 보여준다. 같은 엔진을 점검 항목 카탈로그·점검 매트릭스 cron·노드 추가 전
> 마법사·업그레이드 사전 점검(km-patterns 05)이 재사용한다.
>
> 화면 기준 = 설계 목업(Design 캔버스 3보드: **K8S 허브 ▸ 점검** / **검사 관리** / **노드 추가 전 마법사**).
> 목업과 이 문서가 어긋나면 목업에서 확정한 결정(§0)이 우선이다.

## 0. 목업에서 확정한 결정

| # | 결정 | 근거 |
|---|---|---|
| D1 | 허브 **점검** 2행 탭 = 점검 항목 · **노드 인스펙터** · 점검 결과 리뷰 · OS 파라미터 감시. 별도 사이드바 메뉴·단독 라우트 없음 | 허브 통합(D-240·D-242) |
| D2 | 검사 정의는 **DB 행**(시드 + 화면 편집). 코드의 `catalog.py` 는 시드일 뿐 | UI-First |
| D3 | 결과는 **모든 검사 행**(통과 포함) — `상태 | 결과` 2열, 결과 = 결과 문장. 검사 ID 는 문장 hover | CM Validations, §12.12.1 |
| D4 | 행 순서 실패 → 수집 실패 → 경고 → 통과 → 해당 없음. 「문제만 보기」 토글 | |
| D5 | 경고·실패 행: 배경 강조 + 인라인 조치 명령 1줄 + "해당 노드:" + 「자세히 보기」(기준·노드별 근거·전체 조치·명령 복사·일괄 실행으로 보내기) | CM 캡처 |
| D6 | 상태 아이콘 SVG 5종(통과 회색 체크·경고 삼각형·실패 X·수집 실패 보라 !·해당 없음 점선 원). 통과는 중립색 | §12.12 |
| D7 | 배치: 좌 실행 조건(≤320px) / 우 상단 **실행 로그**(전체 폭, 로그 보기) / 우 하단 **실행 단계 레일 + 검사 결과** 나란히 | §12.6.1 + CM 단계 레일 |
| D8 | 실행 단계 레일 = 대상 확인 → 사실 읽기 → SSH 수집 → 판정 → 결과. 끝난 단계 강조색 체크+선, 현재 단계 회전 링, 단계 아래 값 1줄(비정상만 빨강). 단계 클릭 = 로그를 그 단계 줄로 좁힘 | CM Add Hosts 레일 |
| D9 | 「노드 추가 전」 모드는 4단계 마법사(노드 지정 → 접속 정보 → 검사 → 노드 그룹), 같은 단계 레일 | CM Add Hosts |
| D10 | 마법사 게이트: **실패 있으면 계속 불가**, 경고만이면 「경고 N건 확인」 체크 후 계속(확인자 기록) | PR 6 에서 이 기본안으로 구현(새 호스트를 한 대도 못 읽으면 막힘 추가) — 사용자 확정 대기, 바꾸려면 `prejoin.gate` 한 곳 |
| D11 | 점검 항목 카탈로그에 「노드 인스펙터 (검사 N개)」 1행 — 실행/결과 보기로 인스펙터 탭 이동. 결과가 허브 클러스터 상태 아이콘에 반영 | 상태 아이콘 = 점검 탭 결과 |
| D12 | 설명 문장은 전부 ⓘ hover. 화면엔 값·상태·결과·오류만 | §12.12.1 |

## 1. 기존 자산 재사용 지도 (새로 만들기 전에 먼저 확인)

| 필요한 것 | 이미 있는 것 | 쓰는 법 |
|---|---|---|
| 싼 사실(sysctl 런타임·영구 설정) | `services/node_param_watch/` (`NodeParamAgent`, 에이전트 보고) | 최신 보고를 읽기만. 오래되면 `error(stale)` |
| sysctl 기준 판정 | `NodeParamWatchRule` + `node_param_watch/rules.py` | `os.swappiness`·`os.sysctl_k8s` 는 이 규칙을 평가해 finding 으로 변환. 검사 관리에선 「sysctl 규칙 연결」 행으로 보이고 편집은 OS 파라미터 감시 규칙 화면으로 링크 |
| 노드 목록·nodeInfo | `routers/k8s_resources._load_nodes_rich`(캐시), `services/node_hub.py` | `ver.*`·`os.kernel_*`·버전 표는 K8S API 만으로 |
| SSH 병렬 수집 + SSE | `routers/versions.py` `collect-*/stream`(`_parallel_collect`), `services/sse.py` `stream_async_job` | 같은 패턴 — 자격증명은 요청 바디로만 |
| 실행 명령 기록 | `ssh_runner._exec_ssh`, `kubectl_exec.safe_pod_exec` → `command_trace` | 이 길목만 쓰면 ADMIN 이 로그에서 `CMD` 줄을 본다. 새 길목이면 `command_trace.record()` |
| 원시 사실 보관 | `ClusterConfigSnapshot` | `inspect_facts:{node}` 로 남겨 diff·이력 도구 재사용 |
| 유지보수 판정 | `services/maintenance.py` | 기본 `skip(maintenance)` + 「유지보수 중 노드 포함」 |
| 비교 그룹 | `ServiceConfigGroup`(glob, 처음 일치 그룹) | 다수결은 그룹 안에서만. 마법사 4단계 노드 그룹 선택도 이 목록 |
| NIC MTU | `services/nic_watch/` | `net.mtu_consistent` 는 상태를 읽기만 |
| 점검 항목 카탈로그 | `OpsCheckService`(`/ops-checks` catalog·run·summary) | 소스 `node_inspector` 1행 추가(D11) |
| 정기 실행 | 점검 매트릭스 + `registered_checks`(DeepCheckerBase) | `node_inspector` 체커 1개 — `add-deep-checker` 스킬, 런북 명령 목록 동시 갱신 |
| 결과 리뷰 | `DeepCheckResult` + `ReviewService` | 체커 결과가 리뷰 그리드·직전 대비·AI 요약 입력에 자동 포함 |
| 조치 실행 | `/bulk-exec` | 명령·대상 노드를 채운 링크만 |
| 화면 부품 | `RunLogPanel`·`useLogPref`·`SegTabs`·`MacCard`·`InfoHint`·`EmptyState`·`useCanOperate` | 새 공용 부품은 `StepRail`(§3.3) 하나 |

## 2. 백엔드

### 2.1 패키지

```
services/node_inspector/
  seed.py        # 기본 검사 정의(id·group·scope·source·수집 섹션·추출·판정·심각도·문장·조치) — 부팅 시 upsert(사용자 수정 행은 보존)
  checks.py      # 정의 로드: 기본 + 클러스터 재정의 병합, sysctl 규칙 연결 행 생성, 쓰기 명령 검증
  collect.py     # facts 수집: agent(DB) / api(nodeInfo) / ssh(노드당 1세션 묶음 스크립트)
  script.py      # 켜진 검사의 섹션만 모아 inspect.sh 조립(@@SECTION <id>@@) + 금지어 검사
  evaluate.py    # 순수 함수 evaluate(facts_by_node, checks, groups) -> list[Finding]   ← 테스트 핵심
  cross.py       # 다수결 이탈 / 범위 편차 / 쌍 결정적 표본화
  messages.py    # Finding → 결과 문장(통과·경고·실패 템플릿 치환, 예 "노드 10대가 자기 이름을 정확히 해석함")
  service.py     # run_inspection(db, cluster, opts, emit) — 단계 이벤트(phase) + 로그 + Run 행 단계별 커밋
  settings.py    # AppSetting `node_inspector.settings` — SSH 동시성·타임아웃·stale 분·pair_sample·보존 일수
```

- **SSH 1회/노드**: 켜진 검사의 수집 명령을 섹션으로 묶은 스크립트 하나(`ssh … sudo -n bash -s < inspect.sh`). 로그엔
  `CMD ssh ops@10.20.4.18 sudo -n bash -s < inspect.sh (wk-08 · 섹션 21개)` 한 줄 + 관리자에게 스크립트 원문 펼치기.
- **쓰기 명령 금지**: `script.py` 가 리다이렉트(`>`·`>>`)·`rm`·`systemctl start|stop|restart`·`sysctl -w`·`kubeadm` 등 금지어를
  거부 — 검사 저장 API 도 같은 검증(목업 검사 관리의 「쓰기 명령 포함 — 저장 불가」).
- **시계 편차**: SSH 직전·직후 서버 시각으로 왕복 절반 보정, 불확도 > 임계면 `error`.
- **쌍 검사 표본화**: 이름 정렬 후 고리형 k 이웃(결정적) — 재실행 결과가 흔들리지 않게.
- **단계 이벤트**: SSE 에 `{"type":"phase","phase":"target|facts|ssh|judge|result","state":"start|done","detail":"10/11 · 실패 1"}`
  를 log 이벤트와 별도로 보낸다 → 단계 레일(D8)은 로그 파싱 없이 이것만 본다. Run 행 `steps` 에도 같은 구조로 커밋.

### 2.2 모델

```
NodeInspectCheck   (node_inspect_checks)          # 검사 정의 — DB 행(D2)
  id(str PK, 예 'os.thp'), cluster_id(UUID NULL = 공통; 공통 행을 클러스터가 재정의하면 별도 행),
  origin(builtin|custom|sysctl_rule), group, scope(local|cross|pair), sources[] (agent|api|ssh|exec),
  command TEXT (builtin 은 고정 — 화면 읽기 전용, custom 은 편집·관리자만 원문 보기),
  extract JSONB {kind: first_line|key_value|regex|bracket_choice, arg}, op(eq|ne|gte|lte|in|regex|empty|majority),
  expected, severity(warn|fail|info), node_glob, modes[] (regular|prejoin|preupgrade), enabled,
  title(hover/aria), msg_pass, msg_fail, remediation JSONB {inline, commands[], persist[]},
  updated_by, updated_at
NodeInspectRun     (node_inspect_runs)             # 실행 1회 = 1행, append-only 로그성
  id, cluster_id, mode, status(running|done|failed|cancelled), requested_by, source(manual|ops_check|matrix|prejoin),
  started_at, finished_at, options JSONB(선택 그룹·대상 glob·유지보수 포함·ssh 사용 — 자격증명 없음),
  targets JSONB(prejoin: FQDN·IP 목록), node_count, inspected_count,
  summary JSONB {pass,warn,fail,error,skip}, findings JSONB[{check_id,status,nodes[],evidence[],message,remediation}],
  checks_snapshot JSONB(실행 당시 정의 — 정의가 바뀌어도 기록 재현), facts JSONB, version_matrix JSONB,
  steps JSONB, log_lines JSONB(cmd 줄은 filter_log_lines 로 관리자만), ack JSONB {by,at,count}, node_group_id
```

- `_safe_*` 마이그레이션, `LOG_TABLES`(`node_inspect_runs`) + `log_retention_service` 365일, `facts` 는 `include_logs=False` 시 제외.
- 정의 변경은 감사 로그 `node_inspector.check.*`. 「기본값으로 되돌리기」= 시드 값으로 덮어쓰기.
- 직전 대비 = 같은 cluster·mode 의 직전 `done` Run 과 `check_id+node` diff → 행의 「새로」 배지, 이력 탭의 새로/해소 수.

### 2.3 API (`routers/node_inspector.py`, `/api/v1/node-inspector`)

| 메서드 | 경로 | 권한 |
|---|---|---|
| GET | `/clusters/{id}/checks` | read — 병합된 정의(출처 배지·재정의 표시) |
| POST · PUT · DELETE | `/checks` · `/checks/{id}` (`?cluster_id=`) | 공통 = admin, 클러스터 재정의 = 그 클러스터 operate. builtin 삭제 불가(끄기만) |
| POST | `/clusters/{id}/checks/{check_id}/test` | operator — 노드 1대 시험 실행 SSE(로그 보기 포함, 저장 안 함) |
| POST | `/clusters/{id}/runs/stream` | operator + operate — SSE(log·phase·node·finding 이벤트) |
| POST | `/runs/{run_id}/cancel` | operator |
| GET | `/clusters/{id}/runs` · `/runs/{run_id}` | read |
| POST | `/runs/{run_id}/re-evaluate` · `/runs/{run_id}/ack` | operator |
| POST | `/prejoin/resolve` | operator — FQDN·범위 패턴 전개 + 이름 해석·SSH 22 응답(마법사 1단계 표) |
| GET | `/runs/{run_id}/report.txt` · `/report.json` | read — 「텍스트 보고서」「JSON 내보내기」 |
| GET/PUT | `/settings` | read / admin |

외부 호출 실패는 구조화 `error` finding — HTTP 500 금지(Fail-safe).

### 2.4 기존 기능 연동

- **점검 항목**(D11): `OpsCheckService` 카탈로그에 소스 `node_inspector` 1행(실행 기술 배지 「노드 인스펙터」). 거기서 실행하면 SSH 없이
  (에이전트·API 사실만, `source=ops_check`) 돌고 run-88 진행 로그엔 요약 줄 + 「자세한 로그는 노드 인스펙터 탭」. `summarize` 가
  최근 Run 의 최악 판정을 반영 → 허브 상태 아이콘·사이드바 flyout 이 자동으로 따라온다.
- **점검 매트릭스 cron**: `registered_checks/node_inspector.py` — 같은 엔진을 SSH 없이 호출, 셀 = 요약 상태. 런북 명령 목록 갱신.
- **점검 결과 리뷰**: 체커 결과 행으로 자동 포함(직전 대비 「새로 time.offset (wk-05)」).
- **OS 파라미터 감시**: 규칙 공유만(D2 sysctl_rule). 화면 변경 없음, ⓘ 에 관계 설명.

## 3. 프런트엔드

### 3.1 허브 등록

- (2026-12-12 이후) 별도 허브 뷰 없음 — K8S 인스펙터(`HUB_VIEWS` `inspector`, navKey `/node-inspector`)의 「노드」 보기(`?scope=node`)로 마운트. 옛 뷰 `node-inspector` 는 `RETIRED_HUB_VIEWS` 로 redirect
  — 순서는 점검 항목 다음(D1). 2행 탭 배지 = 최근 Run 실패 수(없으면 경고 수, 정상이면 없음).
- `navConfig.ts` `NAV_MAP` 에 `/node-inspector`(접근 제어 키) — 옛 라우트가 없으므로 `RedirectToHub`·`HUB_ABSORBED_PATHS` 불필요.
- 허브 툴바 슬롯(`K8sHubEmbed.toolbarSlot`)에 「검사 관리 · 텍스트 보고서 · JSON 내보내기」.
- 쿼리: `?mode=prejoin`(마법사), `?run=<id>`(이력 열기), `?panel=checks`(검사 관리), `?filter=problem`(문제만).

### 3.2 화면 파일

```
components/k8s-inspector/NodeInspectorView.tsx  # 모드 분기: 정기·업그레이드 전 = 실행 화면 / prejoin = 마법사 / panel=checks = 검사 관리
components/node-inspector/
  InspectorControls.tsx                     # 좌: 모드·검사 그룹·대상 glob·유지보수 포함·SSH(계정·방식·비밀번호|키) + 하단 고정 실행 바
  InspectorRunLog.tsx                       # RunLogPanel fill + useLogPref('node-inspector') + 단계 필터
  ValidationsTable.tsx                      # 상태 | 결과 표(D3~D6) — 마법사 3단계와 공유
  ValidationStatusIcon.tsx                  # SVG 5종(토큰 색)
  NodesTab.tsx · VersionMatrixTab.tsx · HistoryTab.tsx
  PrejoinWizard.tsx                         # 4단계 + 하단 게이트 바(D10)
  ChecksManager.tsx · CheckEditor.tsx       # 검사 관리(목록 필터 기본/직접 추가/꺼짐 + 편집기 + 시험 실행)
components/common/StepRail.tsx              # 세로 단계 레일(D8) — 마법사·실행 단계 공용, 신규 공용 부품
hooks/useNodeInspector.ts                   # TanStack Query: checks·runs·run·settings + useInspectorStream(SSE)
services/api.ts nodeInspectorApi.* · types/index.ts NodeInspectCheck·NodeInspectRun·InspectFinding·InspectPhase
```

### 3.3 `StepRail` (신규 공용)

- props: `steps: {id,label,sub?,subTone?:'bad'}[]`, `current`, `done: Set`, `running?`, `onSelect?`.
- 끝난 단계 = 강조색(`--primary`) 체크 원 + 강조색 연결선, 현재 = 번호 + 회전 링(`motion-reduce` 정지), 이후 = 중립색.
  `aria-current="step"`, 버튼은 끝난/현재 단계만 활성. 상태색은 `subTone='bad'` 값 줄에만.
- `DESIGN_SYSTEM.md` §12 에 등록(실행형 화면·마법사의 단계 표시는 이것만).

### 3.4 규칙 체크

- 실행 버튼: SSE 실시간 로그 + 「로그 보기」 + 관리자 `CMD` 줄. 조회형이라 danger 확인 없음, viewer 는 `useCanOperate` 비활성 + 사유.
- 카드 `MacCard`, 탭 `SegTabs`, 빈 상태 `EmptyState`, 설명 `InfoHint`, 토큰 색만(목업의 hex 는 옮기지 않는다).
- 결과 문장은 서버 `messages.py` 가 만든다(프런트 문구 조립 금지 — 보고서와 같은 문장).

## 4. 착수 순서 (PR 단위)

| PR | 범위 | 완료 기준 |
|---|---|---|
| 1 | 모델 2개 + 시드 + `evaluate/cross/messages` + API·에이전트 사실만 쓰는 검사(D 그룹, `os.kernel_*`, sysctl 연결, `ver.agent`) + runs/stream | 순수 함수 테스트로 전 상태 케이스, SSE 로그·phase 이벤트 |
| 2 | 허브 탭 + 실행 화면(D7) + `ValidationsTable` + `StepRail` + 노드별·버전 표·이력 탭 + 보고서 | lint·tsc·build, docs-sync |
| 3 | SSH 묶음 수집(A 이름 해석·B 시간·C THP·swap·ulimit·E 디스크·잔여물·패키지) + 금지어 테스트 + 자격증명 미저장 확인 | `command_trace` 에 cmd 기록, 비밀번호 마스킹 |
| 4 | 검사 관리 화면 + 정의 CRUD·재정의·시험 실행 | 쓰기 명령 저장 거부, 감사 로그 |
| 5 | 연동: 점검 항목 카탈로그 행·상태 아이콘, 매트릭스 체커, 결과 리뷰 | 런북 테스트 통과 |
| 6 | 노드 추가 전 마법사(D9·D10) + `/prejoin/resolve` + 쌍 검사 표본화 + 업그레이드 전 게이트·ack | D10 사용자 확정 후 |

## 5. 체크리스트

- [ ] 판정은 `evaluate.py` 순수 함수 — 고정 facts 로 pass/warn/fail/skip/error 전 케이스 테스트
- [ ] 정의·임계 하드코딩 없음 — DB 행 + 검사 관리 화면, 필드 label/help
- [ ] sysctl 류는 `NodeParamWatchRule` 재사용(중복 규칙 엔진 금지)
- [ ] SSH 노드당 세션 1회, 쓰기 명령 금지어 테스트(스크립트·저장 API 둘 다)
- [ ] 자격증명이 `options`·로그·스냅샷·Run 어디에도 없음(`command_trace.mask`)
- [ ] 통과 행도 결과 문장으로 남음, 검사 ID 는 hover, 정상 중립색
- [ ] 단계 레일은 `phase` 이벤트만 본다(로그 문자열 파싱 금지)
- [ ] 유지보수 노드 기본 skip, 수집 실패 = `error`(실패 아님), 분모(inspected/total) 표시
- [ ] 새 라우터·모델·허브 뷰 → docs-sync(CODE_MAP·SCREENS 허브 섹션·CLAUDE.md API/DB 인덱스·CHANGELOG `[Unreleased]`)
- [ ] 백업: `LOG_TABLES`, `node_inspect_checks` 는 일반 테이블(백업 포함), `facts` 는 로그 제외 시 빠짐

## 6. 함정

- **CM 의 "10분 이내 시계"를 그대로 쓰지 말 것** — 기본 500ms.
- **다수결 이탈은 노드 2대면 의미 없다** — 그룹 노드 < 3 이면 "버전 여럿" 사실만, 이탈 판정은 skip.
- **역할이 다른 노드를 한 묶음으로 비교하지 말 것** — 비교 그룹 = `ServiceConfigGroup`.
- **`/etc/hosts` 문자열 grep 판정 금지** — 파싱 후 규칙 평가(km-patterns 09).
- **stale 에이전트 보고를 pass 로 보이지 않게** — `error` + 마지막 보고 시각.
- **점검 항목에서 실행한 인스펙터에 SSH 자격증명을 요구하지 말 것** — 거기선 에이전트·API 사실만, SSH 검사는 `skip(ssh 없음)`.
- **정리 자동화 유혹** — 결과 화면에서 조치를 직접 실행하지 않는다(일괄 실행으로 넘기기까지만).
