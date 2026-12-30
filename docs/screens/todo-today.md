# Work To Do — 오늘의 할일 (`/todo-today`)

> 화면 명세 — 그룹 「업무 관리 그룹 — 업무 관리 게시판 / 스프린트 / 워크플로우」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/TodoTodayPage.tsx`
- **목적 / UX**: 로그인한 "나"의 담당 업무만 모아 스프린트 진행상황, 하루 일정, 카드/리스트 형태로 확인하고 빠르게 완료 처리·스프린트 배정을 할 수 있는 개인 대시보드. 다른 사람 업무는 노출하지 않는다.
- **UI 구성**:
  - 헤더: `{이름}님의 Work To Do`, 뷰 전환(`ViewModeBar`: 스프린트/일정/카드/리스트), 업무 게시판 바로가기, 업무 추가, 새로고침
  - 요약 한 줄(`StatLine`, D-336): 지연/오늘/진행중/예정 카운트
  - 스프린트 뷰: 현재 진행 스프린트 헤더(기간, D-day, 목표, 진행률바) + 진행중/할일/완료 섹션 + "스프린트에 추가" 후보 목록(미배정·미완료 내 업무). 스프린트가 없으면 "2주 스프린트 시작" 또는 "기간 직접 설정"(→`/sprints`) 안내
  - 일정 뷰: 날짜 네비게이션(이전/다음/오늘로) + 해당일 시간표(시간순 테이블)
  - 카드/리스트 뷰: 지연·오늘·예정·최근완료 섹션(접기/펼치기)
- **Frontend**: `useWorkItems({assignee: myName})` + `useWorkItems({allAttendees: true})`(전체 참석 항목 병합, hooks/useWorkItems.ts), `useCurrentSprint`/`useCreateSprint`(hooks/useSprints.ts), `useUpdateWorkItem`, `usePatchWorkItemStatus`. `useAuthStore`(Zustand, 로그인 사용자명). 담당자 필드(정/부/legacy, 콤마 분리) 매칭 로직으로 "내 업무" 산출.
- **Backend**: `GET /api/v1/work-items?assignee=...`, `GET /api/v1/work-items?all_attendees=true`, `PATCH /api/v1/work-items/{id}/status`, `PUT /api/v1/work-items/{id}`(스프린트 배정) — `work_items.py`. `GET /api/v1/sprints/current`, `POST /api/v1/sprints`(2주 스프린트 즉시 생성) — `sprint.py`.
- **핵심 기능**:
  - 담당자(정/부/legacy) 이름 매칭으로 "내 업무"만 집계 + 전체 참석 항목(회의 등) 병합
  - 완료 토글(원클릭 상태 변경), 스프린트에 추가/후보 관리
  - 일정 뷰에서 날짜별 시간표(하루 단위) 탐색
  - 진행 스프린트 없을 때 원클릭 2주 스프린트 생성
- **12차 감사(2026-10-20)**: 지연·오늘 구역은 홈 KPI 와 같은 `isMyDueTodo` 기준(일정 없는 미완료는 오늘 끝에 "일정 미정"). 조회·현재 스프린트·공통업무 실패는 `ErrorState`, 스프린트 시작은 조회 성공 + 스프린트 없음일 때만. 완료 토글·스프린트 추가·업무 추가는 viewer 비활성 + 사유. 카드·행은 제목 버튼으로 키보드 조작.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
