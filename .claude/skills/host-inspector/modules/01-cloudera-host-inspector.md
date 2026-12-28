# 01. Cloudera Manager — Host Inspector

> 출처: Cloudera Manager 5.x~7.x 공개 문서·UI 문구 기준 정리. 버전마다 검사 항목이 조금씩 늘었다.
> 정확한 문구·항목은 대상 CM 버전 문서로 재확인할 것(여기서는 **패턴**이 목적).

## 1. 무엇인가

호스트 OS 와 CM/CDH 설치 상태가 **Cloudera 권장 구성과 맞는지**, **호스트끼리 일관적인지**를 한 번에 검사하는
CM 명령(Command). 결과는 "검사 항목(validation) 목록 + 항목별 통과/경고 + 영향 호스트"로 나온다.

## 2. 진입점

| 진입점 | 범위 |
|---|---|
| Hosts › All Hosts › **Inspect All Hosts** | CM 이 관리하는 전체 호스트 |
| Cluster › 액션 메뉴 › **Inspect Hosts in Cluster** | 특정 클러스터 호스트 |
| Add Cluster / Add Hosts 마법사의 **Inspect Hosts** 단계 | 새로 들어올 호스트 — 설치 전 게이트 |
| CM 7.x **Inspect Network Performance** / Inspect Hosts 하위 옵션 | 호스트 간 지연·패킷 손실(네트워크 인스펙터) |
| REST API `POST /api/vNN/cm/commands/inspectHosts`, `POST /api/vNN/clusters/{name}/commands/inspectHosts` | 자동화 — Command 객체 반환, 완료 후 결과 JSON 다운로드 |

### 2.1 Add Hosts 마법사 안의 위치 (CDP Private Cloud Data Services 1.5.4 · ECS 문서 확인)

출처: `docs.cloudera.com/cdp-private-cloud-data-services/1.5.4/managing-ecs/topics/cm-add-hosts-ecs.html`

```
Actions › Add Hosts → Add Hosts to Cluster(클러스터 선택)
 → Specify Hosts   : [Currently Managed Hosts] / [New Hosts] — FQDN 입력 + Search (허용 패턴 링크)
 → Select Repository (CM Agent repo 기본 선택) → Select JDK
 → Enter Login Credentials : SSH 계정 + "All hosts accept the same password"(입력·확인)
                             또는 "All hosts accept the same private key"(키 + passphrase)
 → (Agent 설치) → Install Parcels (다운로드·배포·압축 해제·활성화)
 → Inspect Hosts   : Validations 목록 → 문제를 고친 뒤 "Run Again" → Continue
 → Select Host Template (또는 None) → Apply Host Template → Deploy Client Config → Finish
```

- 인스펙터는 **설치 뒤·역할 배치 전**의 게이트 단계다. 결과에서 고치고 같은 화면에서 다시 실행한다.
- 이 문서는 Continue 가 경고·실패 때 막히는지는 적지 않는다. 네트워크 인스펙터·ping 옵션도 이 문서에는 없다
  (§2 표의 네트워크 성능 인스펙터 항목은 이 문서로 확인되지 않음).
- 같은 문서의 OS 전제(RHEL 8 계열 `yum --setopt=tsflags=noscripts install -y iptables`)는 인스펙터가 잡아야 할
  "필수 패키지 존재" 검사의 좋은 예다 → `04-check-catalog.md` `pkg.required`.

## 3. 동작 구조

```
CM Server ──(Command: HostsInspector)──▶ 각 호스트의 cloudera-scm-agent
                                          └─ 에이전트가 inspector 스크립트 실행 → 호스트 사실을 JSON 으로 반환
CM Server ◀── 호스트별 JSON ─────────────
   └─ 서버가 전체 JSON 을 모아 "클러스터 단위 검사"(교차 비교)까지 수행 → 결과 페이지 + 다운로드
```

- 호스트 측 스크립트는 **사실만 수집**(읽기 전용). 판정 대부분과 교차 비교는 서버에서 한다.
- 하나의 Command 이므로 **진행률·호스트별 성공/실패·stdout/stderr** 가 Commands 화면에 남는다.
- 에이전트가 응답하지 않는 호스트는 "검사 미수행"으로 따로 집계("Inspector ran on N/M hosts").

## 4. 검사 항목 (결과 페이지의 Validations — 대표 문구)

| 분류 | 검사(UI 문구 요지) | 로컬/교차 |
|---|---|---|
| 실행 | Inspector ran on all N hosts | 집계 |
| 이름 해석 | Individual hosts resolved their own hostname correctly (`hostname -f` ↔ 정방향 DNS ↔ IP 일치) | 로컬 |
| 이름 해석 | No errors were found while checking `/etc/hosts` (형식·중복·loopback 오기재) | 로컬 |
| 이름 해석 | All hosts resolved `localhost` to `127.0.0.1` | 로컬 |
| 이름 해석 | All hosts checked resolved **each other's** hostnames correctly and in a timely manner | **교차** |
| 시간 | Host clocks are approximately in sync (within ten minutes) | **교차** |
| 시간 | Host time zones are consistent across the cluster | **교차** |
| 사용자 | No users or groups are missing (hdfs, yarn, hive … 서비스 계정) | 로컬 |
| 패키지 | No conflicts detected between packages and parcels | 로컬 |
| 초기화 | No errors were found while looking for conflicting init scripts | 로컬 |
| 커널 | No kernel versions that are known to be bad are running (알려진 버그 커널 목록) | 로컬 |
| 성능 | `/proc/sys/vm/swappiness` 권장값 이하(문서상 최대 10, 권장 1) | 로컬 |
| 성능 | No performance concerns with Transparent Huge Pages settings (`enabled`/`defrag` = never 권장) | 로컬 |
| 런타임 | Hue Python 버전 의존성 충족 | 로컬 |
| 버전 | N hosts are running CDH 5 / M hosts CDH 6 … (혼재 여부) | **교차** |
| 버전 | All checked hosts in each cluster are running the **same version of components** | **교차** |
| 버전 | All managed hosts have **consistent versions of Java** | **교차** |
| 버전 | All Cloudera Manager **Agents are running the same version** of Cloudera Manager | **교차** |
| 네트워크(7.x) | 호스트 쌍 ping 지연·손실 임계 초과 여부 | **교차** |

## 5. 결과 화면

- 상단: 통과(초록 체크)/경고(노랑) 항목 목록. 경고 항목을 펼치면 **영향 호스트 목록** + 권장 조치 문구
  (예: `echo never > /sys/kernel/mm/transparent_hugepage/defrag` 와 영구 설정 방법).
- 하단: **Version Summary / Component Version 표** — 행=컴포넌트(Hadoop, Hive, Java, CM Agent …),
  열=버전, 셀=그 버전을 쓰는 호스트 수/목록. 불일치가 눈에 띄도록 버전이 여럿인 행을 표시.
- 액션: **Run Again**, **Show Inspector Results**(원시 결과), 결과 JSON 다운로드.
- 경고만 있으면 마법사 진행은 **막지 않는다**(권고). 사용자가 읽고 진행.

## 6. 설계 포인트 (PEP 에 가져올 것)

1. **사실 수집과 판정의 분리** — 에이전트는 스크립트 하나, 기준·임계는 서버. 기준 바꿀 때 에이전트 재배포 불필요.
2. **교차 검사가 핵심 가치** — 단일 호스트 검사는 모니터링으로도 되지만, "이 호스트만 다른 것"은 모아서 비교해야 보인다.
3. **버전 매트릭스 표** — 컴포넌트×버전×호스트 수. 혼재를 한 눈에.
4. **검사 항목 = 문장형 제목** — 통과 시에도 "무엇을 확인했는지"가 남는다(빈 성공 화면이 아님).
5. **Command 모델로 실행** — 진행률·호스트별 실패·재실행·API 자동화가 공짜로 따라온다.
6. **마법사 게이트로 재사용** — 같은 검사를 "호스트 추가 전" 단계에 끼워 넣는다.

## 7. 한계 (그대로 베끼지 말 것)

- 검사 목록과 임계(10분, swappiness 10 등)가 제품 코드에 고정 — 현장별 조정 불가. PEP 는 UI 편집(UI-First).
- 결과가 Command 단위 스냅샷이라 **추세·변경 이력**이 약하다. PEP 는 직전 실행 대비 "새로 생긴 경고"를 보여준다.
- 조치 안내가 문구 수준 — PEP 는 조치 명령을 구조화(`remediation.commands[]`)해 `/bulk-exec` 로 넘길 수 있게 한다.
