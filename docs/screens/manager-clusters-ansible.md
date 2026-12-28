# 클러스터 콘솔 ▸ Ansible (`/manager/clusters/:clusterId/ansible`)

> 화면 명세 — 그룹 「클러스터 — 관리 / 버전 / 실행 콘솔 / LAKE / APM」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **2026-12-15 (2·3단계)**: 「실행 조건」 머리에 **플레이북 | 모듈** 전환을 더했다. 모듈 = ansible 모듈 1개 실행(ad-hoc, 프리셋), 변경 확인은 보호 등급 클러스터면 **클러스터 이름 입력**까지(플레이북 변경 실행도 같다).

- **파일**: `frontend/src/pages/AnsibleConsolePage.tsx`(허브 뷰 `ansible`, 콘솔 카테고리 — 단독 라우트 없음, 접근 권한 키 `/playbooks`) · `components/ansible-console/{AnsibleRunResult,AnsiblePresetDialog}.tsx` · `lib/ansibleDanger.ts`
- **목적 / UX**: 이 클러스터에서 Ansible 플레이북(대상 `--limit`·태그·점검 모드 `--check`) 또는 모듈 1개(ad-hoc)를 실행하고 호스트별 결과를 본다. 플레이북 등록·편집·여러 클러스터 실행은 `/playbooks` 가 맡고(「관리」 링크), 이 화면은 이 클러스터 실행 전용이다.
- **UI 구성**(§12.6.1 — 좌 제어 320px / 우 결과, 실행 로그 화면 없음):
  - 좌 「실행 조건」(머리 오른쪽 SegTabs **플레이북 | 모듈**): 접히는 **접속**(요약 한 줄 `root:22 · 키|비밀번호|인벤토리 · sudo` — 사용자·포트·개인키|비밀번호·권한 상승·sudo 비밀번호, 저장 안 함, 비우면 인벤토리 값) · **대상**(limit 패턴, 비우면 전체 — 두 모드 공용) · 하단 고정 배지(「점검 실행|조회 실행|변경 실행」) + 「실행」(viewer 는 비활성 + 사유).
    - 플레이북: **플레이북** 라디오 목록(이름순, 비정상 상태만 `LevelIcon`, 설명은 hover) · **태그**(비우면 플레이북 기본 태그) · **점검 모드**(기본 켜짐).
    - 모듈: **프리셋** 칩(변경 명령은 빨간 점, 누르면 모듈·인자·sudo 채움, 「편집」 → `AnsiblePresetDialog`) · **모듈**(datalist 제안, 이름 패턴 검사) · **인자**(command·shell 은 명령, 그 밖은 `k=v`/json) — 아래에 위험 사유 즉시 표시 · 변경 모듈일 때만 **점검 모드**(기본 꺼짐).
  - 판정(`lib/ansibleDanger.ts`): command·shell·raw 는 인자를 셸 조회 allowlist(`lib/dangerCommand.ts` `judgeCommand`)로, 설정의 **조회 모듈**(ping·setup·stat·service_facts…)은 조회, 그 밖은 변경. 조회·점검 모드는 확인 없이 바로, 변경은 `ConfirmDialog danger`(클러스터·대상·`ansible-playbook …`/`ansible <대상> -m … -a … -b` 미리보기·사유) — **보호 등급**(Settings 운영레벨 `guarded`) 클러스터는 이름을 입력해야 「실행」이 켜진다.
  - 프리셋 편집(`AnsiblePresetDialog`, operator): 시트(행 = 프리셋, 이름·모듈·인자·sudo·삭제, 변경 프리셋은 「변경」 배지) + 「추가」. **조회 모듈**·**제한 시간(초)** 은 관리자만 편집(그 외엔 비활성 + hover 사유).
  - 우 결과 카드(제목 = 플레이북 / `모듈 인자`): 머리 = 상태·시각·소요·실행자(실행 중엔 회전 + 지금 태스크), 오른쪽 「중지」(실행 중) / 「실패만 다시」(실패·접속 불가 호스트를 limit 로). 보기 SegTabs **호스트**(행 = 호스트, 열 ok·changed·failed·unreachable·skipped, 문제 먼저·「정상 N개」 접기) · **원문**(`ExecOutputTabs`) · **이력**(플레이북 = `PlaybookRun`, 모듈 = 모듈 실행 기록 + 「명령」 열 — 시각을 누르면 그 실행을 결과로).
    - 플레이북: 실패 호스트를 누르면 아래 실패 태스크 표를 그 호스트로 거름.
    - 모듈: 호스트를 누르면 아래 그 호스트의 **출력**(rc + `ExecOutputTabs` stdout/stderr — 출력 없는 모듈은 결과 json, 실패 사유는 stderr). command·shell·raw 는 늘 changed 라 changed 를 정상으로 본다.
  - 오류(시작 실패·409 이미 실행 중·403, 실행 중 error/warn 줄)는 토스트로만.
- **Frontend**: 플레이북 `usePlaybooks(clusterId)`·`useRunPlaybook`(백그라운드 실행 + 1초 진행 폴링)·`useCancelPlaybookRun`·`usePlaybookRuns`·`usePlaybookStore`(`runningIds`·`activeRuns`) / 모듈 `hooks/useAnsibleConsole.ts`(`useAnsibleConsoleSettings`·`useSaveAnsiblePresets`·`useSaveAnsibleConsoleSettings`·`useRunAdhoc`·`useCancelAdhocRun`·`useAdhocRuns`) / 공통 `useRunLog`/`runLogged`, `useCanOperate`, `useOperationLevels`(`isGuardedLevel`), `useTerminalEnvSync`.
- **Backend**:
  - 플레이북: `/playbooks` 와 같은 `POST /api/v1/playbooks/{id}/runs` · `GET /playbooks/runs/{run_id}` · `POST /playbooks/runs/{run_id}/cancel` · `GET /playbooks/{id}/runs`. 실행 본문에 `limit`·`tags`·`check_mode`(이번 실행에만 — `schemas/playbook.py` 패턴 검사로 `-` 시작·공백 거부). 셋 중 하나라도 쓴 **부분 실행**은 `Playbook.status`·`last_result` 를 바꾸지 않고 `PlaybookRun` 이력에만 남는다. 감사 `playbook.run`.
  - 모듈(`routers/ansible_console.py`): `POST /api/v1/ansible-console/clusters/{id}/adhoc`(202 + run_id, 같은 클러스터 실행 중이면 409) · `GET /ansible-console/adhoc/{run_id}?since=N` · `POST /ansible-console/adhoc/{run_id}/cancel` · `GET /ansible-console/clusters/{id}/adhoc`(기록). `services/ansible_adhoc.py` 가 모듈 1개짜리 플레이북(json)을 만들어 `playbook_executor.run_playbook(capture_output=True)` 로 돌린다 — 인벤토리 = 클러스터 기본 인벤토리, 없으면 노드 InternalIP. 기록 `ansible_adhoc_runs`(로그성 365일, 인자는 비밀값을 가려 저장 — 실제 인자·자격증명은 실행 스레드에만). 감사 `ansible.adhoc.run`·`ansible.adhoc.cancel`.
  - 설정: `GET /ansible-console/settings` · `PUT /ansible-console/settings/presets`(operator) · `PUT /ansible-console/settings`(관리자 — 조회 모듈·제한 시간). AppSetting `ansible_console.settings`.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
