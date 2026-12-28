# 02. Apache Ambari — Host Checks

> 출처: Ambari 2.x 소스 구조(`ambari-agent`, `ambari-server/src/main/resources/custom_actions/scripts/check_host.py`)
> 와 설치 마법사 UI 기준 정리. 파일·키 이름은 버전에 따라 다를 수 있으니 구현 시 대상 버전 소스를 재확인.

## 1. 무엇인가

Ambari 설치 마법사의 **Confirm Hosts** 단계에서 호스트 등록(에이전트 부트스트랩) 직후 자동 실행되는 "Host Checks".
호스트가 Hadoop 스택을 올리기에 깨끗한지(잔여물·충돌 프로세스·방화벽·디스크·이름 해석·JDK·DB 연결)를 본다.
운영 중에도 REST API 로 같은 커스텀 액션을 다시 돌릴 수 있다.

## 2. 사실이 들어오는 두 경로

| 경로 | 시점 | 내용 |
|---|---|---|
| **에이전트 등록/하트비트의 `agentEnv`** (`HostInfo.register()` 계열) | 에이전트가 붙을 때·주기적 | 기존 사용자·디렉터리(`/etc/hadoop` 등 잔여물)·alternatives·스택 폴더·**실행 중 Hadoop 프로세스**·umask·**방화벽 실행 여부**·역방향 조회·THP·JCE 정책·설치 패키지·기존 repo |
| **커스텀 액션 `check_host`** (`POST /api/v1/requests`) | 마법사 · 수동 재실행 | `check_execute_list` 로 고른 검사만 실행 |

`check_host` 의 `check_execute_list` 대표 값:

| 키 | 하는 일 |
|---|---|
| `java_home_check` | 지정한 `java_home` 경로에 JDK 존재 |
| `db_connection_check` | Ambari/Hive 등 외부 DB 로 JDBC 접속 시도(드라이버 내려받아 시험) |
| `host_resolution_check` | 대상 호스트 목록 전체를 이 호스트에서 이름 해석 — **교차**, 실패 임계 `threshold` |
| `last_agent_env_check` | 위 `agentEnv` 를 새로 수집 |
| `installed_packages` | 충돌 가능 패키지(HDP/Hadoop 계열 기존 설치) |
| `existing_repos` | 이미 등록된 repo |
| `transparentHugePage` | THP 상태 |

API 형태(요지):

```json
POST /api/v1/requests
{ "RequestInfo": { "action": "check_host", "context": "Check host",
                   "parameters": { "check_execute_list": "last_agent_env_check,installed_packages,existing_repos,transparentHugePage",
                                   "jdk_location": "...", "threshold": "20" } },
  "Requests/resource_filters": [ { "hosts": "h1,h2,h3" } ] }
```

→ 비동기 Request(진행률·호스트별 task·stdout/stderr) 로 실행되고, 결과는 task `structured_out` 에 JSON 으로 남는다.
**판정은 structured_out(구조화 결과)으로 한다** — 로그 문자열이 아님.

## 3. 결과 화면 (마법사 경고 분류)

호스트 목록 상단에 "Some warnings were encountered while performing checks against the N registered hosts" →
**Click here to see the warnings** → 분류별 팝업:

| 분류 | 예시 |
|---|---|
| Firewall Issues | iptables/firewalld 실행 중 — 포트 열람 필요 |
| Process Issues | 이미 떠 있는 Hadoop 계열 프로세스(이전 설치 잔여) |
| Package Issues | 충돌 패키지 설치됨 |
| Service Issues | ntpd/chronyd 미실행 |
| User Issues | 서비스 계정이 이미 존재(UID 충돌 가능) |
| Folder Issues | `/etc/hadoop`, `/var/log/hadoop` 등 잔여 디렉터리 |
| Alternatives Issues | 잔여 alternatives 링크 |
| Transparent Huge Pages Issues | THP enabled |
| Reverse Lookup Validation | 역방향 DNS 가 FQDN 과 불일치 |
| Hostname Resolution Issues | 다른 호스트를 해석하지 못함 |
| JDK Issues | `java_home` 없음 |
| Disk Issues | 마운트별 여유 공간 부족(설치 필요 공간 기준) |
| Umask Issues | umask 가 022 보다 엄격 |

- 팝업 하단: **Rerun Checks**, 경고 전체를 텍스트로 보는 **Show Report**(복사·전달용).
- 정리 도구 안내: `python /usr/lib/ambari-agent/lib/ambari_agent/HostCleanup.py --silent --skip=users`
  — 잔여 패키지·사용자·디렉터리·프로세스·repo 를 지운다(**파괴적**, 운영자가 직접 실행).
- 경고가 있어도 "I understand the warnings and want to continue" 확인 후 **진행 가능**(권고형 게이트).
  에이전트 등록 실패(Failed)만 진행을 막는다.

## 4. 설계 포인트 (PEP 에 가져올 것)

1. **두 속도의 수집** — 싸고 자주 바뀌는 사실은 에이전트 보고에 얹고(agentEnv), 비싸거나 대상 목록이 필요한 검사
   (상호 이름 해석, DB 접속)는 요청 시 액션으로. PEP 의 노드 파라미터 에이전트 보고 + SSH 수집 구조와 그대로 대응.
2. **검사 선택 실행** — `check_execute_list` 처럼 항목을 골라 돌릴 수 있다(전체 재실행이 무거울 때).
3. **분류별 경고 + 영향 호스트** — 사용자가 "무엇부터 고칠지"를 분류 단위로 본다.
4. **Show Report(텍스트 보고서)** — 다른 팀에 넘길 수 있는 평문 결과.
5. **권고형 게이트 + 명시적 확인** — 경고 무시 진행에 확인 체크를 요구하고 그 사실을 남긴다.
6. **구조화 결과(`structured_out`)** — 판정·UI 는 구조화 필드만 읽는다.

## 5. 한계 (그대로 베끼지 말 것)

- HostCleanup 처럼 **파괴적 정리 도구**를 같은 흐름에서 권한다 — PEP 는 인스펙터에서 노드 변경을 하지 않는다.
- 검사가 "설치 전 잔여물" 중심이라 운영 중 드리프트(시간이 지나며 생기는 차이) 감시는 약하다.
- 버전 일관성(같은 클러스터 안 버전 혼재) 표가 CM 만큼 명시적이지 않다.
