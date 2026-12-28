---
name: host-inspector
description: Cloudera Manager 의 Host Inspector 와 Ambari 의 Host Checks(호스트 사전 점검) 기능을 분석한 내용과, 이를 PEP 의 "노드 인스펙터"(노드 사전·정기 점검 — 이름 해석·시간 동기·swappiness·THP·방화벽·버전 일치·UID/GID 일치·디스크·잔여물 등)로 옮기는 설계를 담은 스킬. "호스트 인스펙터", "Host Inspector", "Host Checks", "노드 사전 점검", "노드 추가 전 점검", "노드 간 일관성(버전·시간·UID) 점검", "CM/Ambari 처럼 호스트 검사" 요청이 오면 이 스킬의 해당 모듈만 읽고 시작한다.
---

# 호스트 인스펙터 (CM Host Inspector · Ambari Host Checks) — 분석·PEP 이식

두 제품 모두 "서비스를 올리기 전에 / 운영 중 주기적으로 **호스트 OS 가 클러스터 운영 기준에 맞는지**,
그리고 **호스트끼리 서로 어긋나지 않는지**" 를 한 번의 실행으로 보여주는 기능을 갖고 있다.
이 스킬은 두 구현을 해부해 **공통 패턴**을 뽑고, 그 패턴을 PEP(K8S 노드) 의 모델·서비스·화면 언어로 옮긴다.
제품을 도입하는 것이 아니라 **패턴**을 이식한다.

## 읽는 방법 — 필요한 모듈만

`modules/*.md` 는 서로 독립이다. **요청에 해당하는 모듈 1~2개만 Read 한다.**

| # | 모듈 | 내용 | 언제 읽나 |
|---|---|---|---|
| 01 | [cloudera-host-inspector](modules/01-cloudera-host-inspector.md) | CM Host Inspector 동작·검사 항목·결과 화면·API | CM 쪽 원형이 궁금할 때 |
| 02 | [ambari-host-checks](modules/02-ambari-host-checks.md) | Ambari `check_host` 커스텀 액션·`last_agent_env`·경고 분류·HostCleanup | Ambari 쪽 원형이 궁금할 때 |
| 03 | [comparison-patterns](modules/03-comparison-patterns.md) | 두 제품 비교표 + 뽑아낸 설계 패턴 8개 | 설계 결정을 내릴 때(**먼저 읽기 권장**) |
| 04 | [check-catalog](modules/04-check-catalog.md) | K8S 노드용 통합 검사 카탈로그(수집 명령·판정·심각도·조치 안내) | 검사 항목을 추가·조정할 때 |
| 05 | [pep-port](modules/05-pep-port.md) | PEP 이식 설계 — 기존 자산 재사용 지도, 모델·서비스·API·화면·로그, 단계별 착수, 체크리스트·함정 | 실제 구현할 때 |

## 한 줄 요약 (두 제품의 공통 뼈대)

```
[실행 요청] ──▶ 호스트별 "사실(facts)" 수집 (읽기 전용, 에이전트/SSH, 병렬)
                       │  hostname·DNS·시간·커널·sysctl·THP·패키지·버전·사용자·디스크·프로세스·방화벽…
                       ▼
             서버에서 규칙 평가 ──┬─ 로컬 검사 : 호스트 1대의 사실만 보고 판정 (swappiness>10 등)
                                  └─ 교차 검사 : 여러 호스트의 사실을 비교 (시계 차, 버전 불일치, UID 불일치, 상호 이름 해석)
                       ▼
             결과 = 검사 항목별 pass/warn/fail + 영향 호스트 목록 + 조치 안내(명령)  → 화면·JSON 내보내기·재실행
```

## PEP 불변 규칙과 겹치는 부분 (모든 모듈 공통)

1. **UI-First** — 검사 기준값(swappiness 상한, 허용 시계 차, 필수 사용자·UID, 허용 커널 목록 등)은 코드 상수가 아니라
   `AppSetting` 또는 규칙 DB 행. 시드는 첫 부팅 기본값일 뿐이다. 이미 있는 `NodeParamWatchRule`(sysctl 판정)을 재사용한다.
2. **실행 = 결과 + 오류 토스트** — "인스펙터 실행" 버튼에 실행 로그 화면을 붙이지 않는다(2026-12-14 변경, 모듈 문서의
   실행 로그 언급보다 우선). 결과는 검사 결과 표에, 오류는 오류 토스트로. 노드에 나가는 명령은 SSH(`ssh_runner`)·파드 exec(`kubectl_exec.safe_pod_exec`) 길목을 쓰면 이미
   `services/command_trace.py` 에 기록된다 — 새 길목을 만들면 `record()` 를 직접 호출해 추적·감사 기록을 남긴다.
3. **읽기 전용** — 인스펙터는 노드를 **절대 바꾸지 않는다**. 조치는 "안내(명령 텍스트)" 까지만, 실행은 별도 화면
   (`/bulk-exec`, 서비스 구성 적용)에서 operator 가 한다. Ambari HostCleanup 같은 정리 스크립트를 자동 실행하지 않는다.
4. **권한** — 실행 버튼은 `useCanOperate()` + `withHint` 로 비활성(숨기지 않음), 백엔드는 `require_operator` +
   클러스터 operate 판정(`services/cluster_access.py`). 결과 열람은 read 권한.
5. **자격증명 미저장** — SSH 수집은 요청 시에만 자격증명을 받고 저장하지 않는다(CLAUDE.md §UI-First 3).
6. **결과는 구조화 필드로 판정** — 출력 문자열 grep 으로 pass/fail 을 정하지 않는다(km-patterns 09).
7. **실행 이력 = append-only 로그 테이블** (`LOG_TABLES` + 보존 기간), 마이그레이션은 `_safe_*` 헬퍼만.
8. **문서 동기화** — 새 라우터/모델/페이지는 `docs-sync` 스킬 체크리스트.

## 관련 스킬

- 유지보수 중 노드 제외·업그레이드 사전 점검과의 연결 → `km-patterns`(04·05)
- 검사를 정기 실행에 넣기 → K8S 인스펙터 「정기 실행」(D-319), 새 내장 점검은 `add-deep-checker` · 모델/라우터 → `backend-feature` · 화면 → `frontend-page`
