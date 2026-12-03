# 05. PEP 이식 설계 — 노드 인스펙터

> 목표: K8S 허브 안에 "노드 인스펙터" 보기를 두고, **한 번 실행으로 클러스터 노드 전체의 OS 기준 준수·노드 간 일관성**을
> 검사 항목별/노드별로 보여준다. 같은 엔진을 노드 추가 전 점검·업그레이드 사전 점검(km-patterns 05)·점검 매트릭스 cron 이 재사용한다.

## 1. 기존 자산 재사용 지도 (새로 만들기 전에 먼저 확인)

| 필요한 것 | 이미 있는 것 | 쓰는 법 |
|---|---|---|
| 싼 사실(sysctl 런타임·영구 설정) | `services/node_param_watch/` (`NodeParamAgent`, 에이전트 보고 `handle_report`) | 최신 보고를 읽기만. 오래되면 `error(stale)` |
| sysctl 기준 판정 | `NodeParamWatchRule` + `node_param_watch/rules.py` (eq/gte/lte/in, 클러스터 규칙 우선) | `os.swappiness`·`os.sysctl_k8s` 는 **새 규칙 엔진 만들지 말고** 이 규칙을 평가해 finding 으로 변환 |
| 노드 목록·nodeInfo(커널·OS·kubelet·runtime 버전) | `routers/k8s_resources._load_nodes_rich`(캐시), `services/node_hub.py` | 버전 매트릭스·`ver.*`·`os.kernel_*` 는 K8S API 만으로(SSH 불필요) |
| SSH 병렬 수집 + SSE | `routers/versions.py` `collect-*` / `collect-*/stream` (`_parallel_collect`, `_report_host_done`) | 같은 패턴으로 `inspect` 수집 함수 작성 — 자격증명은 요청 바디로만 |
| 실행 명령 기록 | `services/ssh_runner._exec_ssh`, `kubectl_exec.safe_pod_exec` → `command_trace` 자동 기록 | 이 길목만 쓰면 ADMIN 이 "로그 보기"에서 실제 명령을 본다. 새 길목이면 `command_trace.record()` |
| 설정 스냅샷 저장 | `ClusterConfigSnapshot` (component=`kernel_params:{host}`, `nic:{node}` 등) | 수집한 원시 사실을 `inspect_facts:{node}` 로 남기면 버전 화면 diff·이력과 같은 도구로 본다 |
| 유지보수 판정 | `services/maintenance.py` | 유지보수 중 노드는 기본 `skip(maintenance)` + "포함" 토글 |
| NIC MTU 등 | `services/nic_watch/` (`NodeNicState`, 판정 `analyze.py`) | `net.mtu_consistent` 는 그 상태를 읽기만 |
| 정기 실행 | 점검 매트릭스 + `registered_checks`(DeepCheckerBase) | `node_inspector` 체커 1개가 엔진을 불러 요약 상태를 매트릭스 셀에 — `add-deep-checker` 스킬 |
| 조치 실행 | `/bulk-exec` | 링크로 넘기기만 |

## 2. 백엔드 구성

```
services/node_inspector/
  catalog.py     # 검사 정의(id, group, scope, source, params 스키마, 기본 심각도, remediation 시드) — 시드 데이터일 뿐
  collect.py     # 노드별 facts 수집: agent(DB 읽기) / api(nodeInfo) / ssh(한 번의 SSH 세션에 묶은 읽기 전용 스크립트)
  evaluate.py    # 순수 함수: evaluate(facts_by_node, settings, rules) -> list[Finding]   ← 단위 테스트 핵심
  cross.py       # 다수결 이탈 / 범위 편차 / 쌍 표본화 헬퍼
  service.py     # run_inspection(db, cluster, opts, emit) — 수집 → 판정 → Run 행 단계별 커밋
  settings.py    # AppSetting `node_inspector.settings` 기본값·검증(임계·목록·켜진 검사)
```

- **SSH 수집은 노드당 SSH 1회**: 필요한 읽기 명령을 구분자(`@@SECTION <id>@@`)로 묶은 스크립트 하나를 보내고
  섹션별로 파싱한다(노드 100대 × 검사 20개 = 2,000 세션 방지). 스크립트에 쓰기 명령(`>`, `rm`, `systemctl start` …)이
  들어가면 테스트가 실패하도록 금지어 검사를 둔다.
- **쌍 검사 표본화**: N > `pair_sample` 이면 노드마다 무작위가 아닌 결정적 표본(이름 정렬 후 고리형 k 이웃)으로
  — 재실행 결과가 흔들리지 않게.
- **시계 편차**: 서버가 SSH 직전·직후 시각을 재서 왕복의 절반으로 보정. 보정 불확도가 임계보다 크면 `error`.
- **재판정**: `POST .../runs/{id}/re-evaluate` — 저장된 facts 로 현재 설정 기준 재판정(수집 없음).

### 모델 (append-only 로그성)

```
NodeInspectRun  (node_inspect_runs)
  id, cluster_id, mode(regular|prejoin|preupgrade), status(running|done|failed|cancelled),
  requested_by, started_at, finished_at,
  options JSONB (선택 검사·포함한 유지보수 노드·ssh 사용 여부 — 자격증명 없음),
  node_count, inspected_count,
  summary JSONB {pass, warn, fail, skip, error},
  findings JSONB [ {check_id, status, nodes[], evidence{}, message, remediation{}} ],
  facts JSONB {node: {...}}            # 재판정용(크면 스냅샷 테이블로 분리)
  version_matrix JSONB {component: {version: [nodes]}},
  steps JSONB, log_lines JSONB,        # 단계별 커밋, cmd 줄은 관리자만(filter_log_lines)
  ack JSONB {by, at, note}             # 권고형 게이트 확인
```

- `LOG_TABLES` 등록 + `log_retention_service` 보존(365일 권장), `_safe_*` 마이그레이션, `backup_service` 호환.
- 직전 대비 비교는 같은 cluster·mode 의 직전 `done` Run 과 `check_id+node` 단위로 diff → `new` / `resolved` 배지.

### API (`routers/node_inspector.py`, `/api/v1/node-inspector`)

| 메서드 | 경로 | 권한 |
|---|---|---|
| GET | `/catalog` | read — 검사 정의 + 현재 설정 |
| GET/PUT | `/settings` | read / admin(전역) — 클러스터별 오버라이드는 operate |
| POST | `/clusters/{id}/runs/stream` | operator + 클러스터 operate — SSE(`stream_async_job`) |
| GET | `/clusters/{id}/runs` · `/runs/{run_id}` | read |
| POST | `/runs/{run_id}/re-evaluate` · `/runs/{run_id}/ack` | operator |
| GET | `/runs/{run_id}/report.txt` · `/report.json` | read — Ambari Show Report·CM 다운로드 대응 |

외부 호출 실패는 구조화 `error` finding 으로 — HTTP 500 금지(Fail-safe).

## 3. 화면 (K8S 허브 보기 `node-inspector`)

`DESIGN_SYSTEM.md` §12.6.1 로그 중심 패턴(레퍼런스 `pages/EtcdCtlPage.tsx`):

- **좌 제어(≤320px)**: 모드(정기/노드 추가 전/업그레이드 전), 검사 그룹 체크(이름 해석·시간·커널·버전·사용자·디스크),
  대상 노드 glob, "유지보수 노드 포함" 토글, SSH 사용 여부 + 자격증명 입력(미저장). 하단 고정 **실행** 바
  — 조회형이라 danger 확인 없음, `useCanOperate()` + `withHint`.
- **우 상단 실행 로그**: `RunLogPanel fill` + `useLogPref('node-inspector')` 로 "로그 보기" 선택. 관리자는 `CMD` 줄(실제 명령)부터.
- **우 하단 결과** (탭):
  1. **검사별** — 그룹 헤더 아래 문장형 검사 제목, 상태, 영향 노드 수, 펼치면 노드별 evidence 값 + 조치(명령 복사, "일괄 실행으로 보내기").
  2. **노드별** — 노드 × (fail/warn 수), 클릭 시 그 노드의 finding.
  3. **버전 매트릭스** — 컴포넌트×버전(셀=노드 수). 버전이 2개 이상인 행만 상태색.
  4. **이력** — 직전 실행들, `new`/`resolved` 수.
- 정상은 중립색, 상태색은 warn/fail/error 에만(§12.12). 빈 결과는 `common/EmptyState`. 카드는 `MacCard`.
- 화면 상단 "설정" 액션 → 임계값·목록·켜진 검사 편집 폼(필드마다 label·help).

### 노드 추가 전 모드 = 마법사 (CM Add Hosts 대응)

`노드 지정`(관리 중 노드 / 새 노드 FQDN·범위 패턴 검색 — 이름 해석·SSH 22 응답 표시, 실패 노드는 선택 불가)
→ `접속 정보`(같은 비밀번호 + 확인 / 같은 개인 키 + passphrase, sudo 사용 — 미저장)
→ `검사`(실행 로그 + 결과, **다시 실행** 버튼, 실패 있으면 계속 불가 · 경고만이면 "경고 N건 확인" 체크 후 계속)
→ `노드 그룹`(서비스 구성 노드 그룹 + join 후 라벨 미리보기 — CM Host Template 대응). join 자체는 PEP 밖.
Repository·JDK·Parcel 설치 단계는 대응하지 않는다(PEP 는 설치하지 않는다).

## 4. 착수 순서 (작게 나눠 PR)

1. **엔진 + API 만**: `catalog/evaluate/cross` + K8S API·에이전트 보고만 쓰는 검사(D 버전 전부, `os.kernel_*`,
   `os.swappiness`·`os.sysctl_k8s`, `ver.agent`). SSH 없음. 단위 테스트 우선.
2. **화면**: 검사별·노드별·버전 매트릭스 탭 + SSE 로그.
3. **SSH 수집**: 묶음 스크립트 + A(이름 해석)·B(시간)·C(THP·swap·ulimit)·E(디스크·사용자). 금지어 테스트.
4. **쌍 검사**: `dns.peer_resolve`, `net.peer_latency` 표본화.
5. **재사용**: `node_inspector` deep checker(매트릭스 cron) + 노드 추가 전 모드(`residue.prejoin`, `pkg.held`) +
   업그레이드 사전 점검(km-patterns 05) 게이트·ack.

## 5. 체크리스트

- [ ] 판정은 `evaluate.py` 순수 함수 — 고정 facts 로 전 검사 pass/warn/fail/skip/error 케이스 테스트
- [ ] 기준값 하드코딩 없음 — `settings.py` 기본값 + `/settings` 화면 편집, 필드 label/help
- [ ] sysctl 류는 `NodeParamWatchRule` 재사용(중복 규칙 엔진 금지)
- [ ] SSH 스크립트 쓰기 명령 금지어 테스트, 노드당 세션 1회
- [ ] 자격증명이 `options`·로그·스냅샷 어디에도 남지 않음(`command_trace.mask` 확인)
- [ ] 실행 버튼 = SSE 로그 + `useLogPref`, 관리자 `CMD` 줄 노출
- [ ] 유지보수 노드 기본 skip, 수집 실패는 `error`(fail 아님), 분모(inspected/total) 표시
- [ ] 새 라우터/모델/화면 → `docs-sync`(CODE_MAP·SCREENS·CLAUDE.md API/DB 인덱스·CHANGELOG `[Unreleased]`)
- [ ] 백업: `LOG_TABLES`, 큰 `facts` 는 `include_logs=False` 시 제외

## 6. 함정

- **CM 의 "10분 이내 시계"를 그대로 쓰지 말 것** — etcd·인증서·Kerberos 는 수백 ms~수 초에도 문제. 기본 500ms.
- **다수결 이탈은 노드 2대면 의미 없다** — 노드 수 < 3 이면 cross 검사는 "버전 여럿" 사실만 보고 이탈 판정은 skip.
- **역할이 다른 노드를 한 묶음으로 비교하지 말 것** — 컨트롤 플레인·GPU·스토리지 노드는 커널·sysctl 이 의도적으로 다르다.
  비교 그룹 = 서비스 구성 노드 그룹(`ServiceConfigGroup`, glob) 재사용.
- **`/etc/hosts` 문자열 grep 판정 금지** — 파싱해 구조화 후 규칙 평가(km-patterns 09).
- **에이전트 보고가 오래된 걸 pass 로 보이지 않게** — `stale` 은 `error` 로, 마지막 보고 시각 표시.
- **정리 자동화 유혹** — Ambari HostCleanup 같은 파괴적 정리를 인스펙터 결과 화면에서 바로 실행하게 만들지 않는다.
