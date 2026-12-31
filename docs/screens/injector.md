# K8S 인젝터 (`/injector`)

> 화면 명세 — 그룹 「DevOps — Playbook / 스크립트」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/K8sInjectorPage.tsx` · `components/k8s-injector/{RunTab,RunDialog,JobsTab,JobForm,NodePicker,ScheduleTab,ExecutorsTab,SshFields}.tsx`·`injectorMeta.ts`·`useSshAuth.ts` · `hooks/useInjector.ts` · api.ts `injectorApi`
- **목적 / UX**: 클러스터를 **바꾸는** 작업(백업·재시작·파드 exec)을 등록하고 실행한다. 조회 점검은 [K8S 인스펙터](manager-clusters-inspector.md)가 맡고, 사전·사후 확인만 인스펙터 항목을 빌려 쓴다(D-355). 메뉴는 「운영 조작」.
- **UI 구성** (`?scope=run|jobs|schedule|exec`, 왼쪽 클러스터 아이콘 사이드바)
  - **실행**: 작업 시트(작업명·위험·대상) + 「실행」/「중지」 · 단계(대상 확인 → 사전 점검 → 실행 → 사후 확인) · 결과 시트 · 이력 시트. 「실행」은 확인창(대상 목록·실제 명령·막는 사유·SSH 접속·클러스터 이름 재입력)을 연다. 유지보수 중인 노드는 대상에서 빼고 사유·종료 시각과 함께 보이며, 체크한 노드만 다시 넣는다(D-370). 클러스터마다 한 번에 하나.
  - **작업**: 작업 시트 + 상세(「수정」을 눌러야 열림). 만들기는 틀(etcd 스냅샷·스냅샷 외부 복사·kubelet 재시작·인증서 갱신·Cilium 재시작·PostgreSQL 덤프) 또는 빈 작업. 대상은 전체 노드(기본)·역할·노드 선택.
  - **노드 고르기**: 이름 부분 일치·`*`/`?` 패턴·이름 목록 붙여넣기, 역할·상태·라벨 거르기, 「선택만」, 검색 결과 전체 선택, Shift 구간 선택, 사라진 노드 빼기. 가상 스크롤(`TableVirtuoso`).
  - **정기 실행**: 작업별 cron. 위험 「낮음」만. SSH 접속 정보는 암호화 저장. 실패하면 알림 채널로 보낸다.
  - **EXECUTOR**: Bash·Ansible·Pod exec·K8S API 설정(관리자 저장) + 「기능 확인」(접속·권한만 조회). Pod exec·K8S API 는 꺼진 채로 시작한다.
- **권한**: 작업 정의·정기 실행·실행기 설정 admin, 실행·중지·확인 operator. viewer 에게는 명령·기준 값을 내려주지 않는다.
- **Backend**: `backend/app/routers/injector.py`(`_cluster_scoped`) — `GET /injector/meta` · `PUT /injector/executors/{key}` · `GET|POST|PUT|DELETE /injector/clusters/{id}/jobs[/{job_id}]` · `GET …/nodes` · `GET …/jobs/{job_id}/plan` · `POST …/jobs/{job_id}/runs`(SSE run·item·result) · `POST …/runs/{run_id}/cancel` · `GET …/runs[/{run_id}]` · `PUT …/jobs/{job_id}/schedule` · `POST …/executors/{key}/check`. 서비스 `services/injector/`(`catalog` 검사·틀 · `nodes` · `executors` · `service` 실행 · `schedule` · `check` · `settings`), 모델 `injector_jobs`·`injector_runs`, beat `injector-schedule-dispatcher`.
- **실행 규칙**: 클러스터마다 한 번에 하나. 유지보수 제외는 실행 시점에 다시 계산하고 결과에 「대상 확인」 행으로 남긴다. 정기 실행은 늘 빼며, 모두 유지보수 중이면 「중지」로 남기고 알림을 보내지 않는다. Bash 는 노드의 `timeout` 으로 제한 시간이 지나면 명령을 끝낸다(중지는 접속만 끊어 노드의 명령이 남을 수 있다). 1시간 안에 시작하지 못한 대기 실행은 실패로 닫는다. 실행 중인 작업은 고치거나 지울 수 없다. 결과 출력은 operator 이상만 본다.
- **안 한 것**: 작업 간 분기·2인 승인, 이름 붙인 노드 묶음, AI 노드 묶음, 노드 일괄 실행·플레이북 흡수.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
