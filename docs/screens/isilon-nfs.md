# NFS 모니터링 (Isilon) (`/isilon-nfs`)

> 화면 명세 — 그룹 「서버·인프라 / 네트워크 / 스토리지」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/IsilonNfsPage.tsx` (+ `components/isilon/IsilonServerModal.tsx`, `components/isilon/IsilonCommandManager.tsx`, `components/isilon/IsilonCommandSelector.tsx`)
- **목적 / UX**: K8s 가 마운트해서 쓰는 NFS 를 Isilon(OneFS) NAS **서버 쪽**에서 점검. SSH 로 `isi` 명령을 실행해 Export/마운트 가용성·쿼터/용량·클라이언트/성능·노드 health 를 수집하고, K8s PV(`spec.nfs`) ↔ Isilon export 매칭(누락 감지)을 보여준다. **NAS 무부하**가 최우선 — 읽기전용 명령만·SSH 세션 1개 직렬 실행·자동 일괄 수집 없음(mc 클라이언트 콘솔 패턴 — 등록된 명령 중 사용자가 선택한 것만 온디맨드 실행, 캐시 미사용).
- **UI 구성** (로그 중심 실행 화면 §12.6.1 — 좌: 서버 레일, 중(320px): 명령 선택 + 하단 고정 실행 바, 우: 결과):
  - 좌측 서버 레일(Isilon 서버 목록, status dot + 기본 배지) + "서버 추가" 버튼. 클러스터가 아닌 **서버 스코프**라 `ClusterSidebar` 대신 전용 서버 레일 사용. 본문 상단은 대상 요약 한 줄(서버명·편집·`user@host:port`·마지막 실행·접속 배지).
  - 명령 선택(중): 등록된(글로벌+서버 오버라이드 병합, `enabled` 만) 읽기전용 `isi` 명령 체크박스(페이지 안에서 렌더 — `IsilonCommandSelector` 는 페이지 미사용), 전체 선택/선택 해제, "명령 관리"(`IsilonCommandManager`). allowlist 라 확인 모달·조회/변경 배지 없음. 하단 실행 바: "선택 실행(N)" ↔ 실행 중 "중지"(실행 API 가 signal 을 받지 않아 결과 대기만 끊음) + `Ctrl/⌘+Enter`. 오류는 토스트(D-261).
  - 우: 결과 카드 — 실행 전 플레이스홀더, 실행 후 "K8s 가 사용하는 NFS(PV↔export)" 매칭 + 명령별 결과 블록(`StatusBadge` + 명령 + duration + `LogViewer`)을 카드 내부 한 겹 스크롤로 표시.
  - `IsilonServerModal`: host/port/user/비밀번호|PEM 키 + 연결 테스트. 자격증명은 암호화 저장, 응답엔 `hasPassword`/`hasPrivateKey` 플래그만.
  - `IsilonCommandManager`: `isi` 명령 등록/편집/삭제(글로벌 기본 + 서버 전용). 변경 동사·셸 메타문자·`--repeat` 등은 저장이 422 로 거부됨(부하 보호). builtin 은 비활성만(삭제 불가).
- **Frontend**: `useIsilonServers`/`useIsilonCommands` + 선택 실행은 페이지의 `useAbortableMutation`(`isilonNfsApi.runCommands`) + CRUD/test 뮤테이션(`hooks/useIsilonNfs.ts`), `isilonNfsApi`(`services/api.ts`), 타입은 `types/index.ts`(`IsilonServer`/`IsilonCommand`/`IsilonRunResponse` 등). 페이지 최상단에서 `useTerminalEnvSync` 호출(서버 스코프라 클러스터 tie 없이 전역 기본 프로파일).
- **Backend**: `GET/POST/PUT/DELETE /api/v1/isilon-nfs/servers` (+ `/servers/{id}/test`), `GET/POST/PUT/DELETE /api/v1/isilon-nfs/commands`, `GET /api/v1/isilon-nfs/overview`(레거시 일괄 수집, 페이지 미사용·캐시 유지), `POST /api/v1/isilon-nfs/servers/{id}/run`(선택 키만 캐시 없이 온디맨드 실행) — 라우터 `backend/app/routers/isilon_nfs.py`. 수집·검증·캐시는 `services/isilon_service.py`(`collect_nfs_snapshot` / `run_selected_commands`), 모델 `models/isilon_server.py`(`IsilonServer`/`IsilonCommand`, 자격증명 `secret_box` 암호화 + 백업 마스킹). 같은 수집을 쓰는 `isilon_nfs` deep checker(`services/registered_checks/isilon_nfs_checker.py`, registry 등록, `collect_nfs_snapshot` 재사용)가 K8S 인스펙터 내장 점검 `check.isilon_nfs` 로도 돈다(기본 꺼짐).
- **핵심 기능**:
  - SSH 기반 `isi` 명령 선택 실행(비밀번호/PEM 키), 읽기전용·무부하 보장.
  - K8s NFS PV ↔ Isilon export 매칭으로 "실제 K8s 가 쓰는 NFS" 가용성 가시화.
  - `isi` 명령 커스텀 등록(DB 관리, OneFS 버전별 편집) + deep checker 통합(쿼터/가용성/health 판정).
- **11차 감사 반영(2026-10-20)**: 서버 편집 모달에 "서버 삭제"(ConfirmDialog danger — 서버 전용 명령 cascade 표시)·"저장된 비밀번호/개인키 지우기". 서버·명령 목록 조회 실패는 `ErrorState`, 선택 서버가 사라지면 기본 서버 재선택. PV 표는 미실행 / PV 없음 / K8s 조회 실패(`k8s_nfs_pvs_error` — `/overview`·`/servers/{id}/run` 응답 필드) 3분기, 접속 실패는 오류 배지. 쓰기·실행 버튼은 operator 미만에게 비활성 + 사유("명령 관리" 는 열람 허용).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
