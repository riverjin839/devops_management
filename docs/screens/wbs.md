# WBS / 간트 (`/wbs`) — Settings "접근 제어" 게이트

> 화면 명세 — 그룹 「업무 관리 그룹 — 업무 관리 게시판 / 워크플로우」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/WbsFlowPage.tsx` (1048줄) (+ `components/wbs/ProjectHeader.tsx`, `ProjectFormModal.tsx`)
- **목적 / UX**: 프로젝트/작업/이슈를 기간(주/2주/월) 기준 간트 형태로 시각화해 일정 진척을 파악하는 화면. 접근 제어는 다른 모든 화면과 동일하게 `App.tsx` 의 `RouteAccessGate`(NAV_MAP 전체에 범용 적용)가 처리 — WBS 전용 라우트 가드는 더 이상 없다. Settings "접근 제어" 탭의 "세부 역할 제한(고급)" 섹션에서 특정 역할/사용자에게만 열어줄 수 있다(기존 유일한 사용례).
- **UI 구성**:
  - `pageView` 3모드: `project`(프로젝트별 헤더+진척 — `ProjectHeader`), `grid`(담당자×날짜 그리드, 셀 클릭 시 상세 `SidePane`), `personal`(개인별 간트 — `PersonalGanttView`, 부모/자식 작업 들여쓰기 표시)
  - 상단: 기간 뷰 전환(주/2주/월, `ViewModeBar`), 날짜 네비게이션(이전/오늘/다음), 담당자 필터, "진행중만" 토글
  - 요약바(`SummaryBar`): 작업 총계/완료·진행·대기, 작업 진행률(%), 이슈 총계/해결·미해결, 이슈 해결률(%) — 한 줄(`StatLine`, D-336)
  - `ProjectFormModal`(신규 프로젝트 생성), `DetailModal`(그리드 셀 클릭 시 `SidePane`으로 작업/이슈 상세)
- **Frontend**: `useProjects`(hooks/useProjects.ts), `useQuery(['wbs-work-items'], workItemsApi.getAll)`(전용 hook 없이 직접 TanStack Query) — task/issue로 클라이언트 분할 후 날짜별 그룹핑. 서버 mutation은 프로젝트 생성/수정(`useCreateProject`/`useUpdateProject`, `ProjectFormModal` 내부)만 사용.
- **Backend**: `GET /api/v1/projects`, `POST /api/v1/projects` — `backend/app/routers/projects.py` (모델: `backend/app/models/project.py`). `GET /api/v1/work-items` — `work_items.py`. 접근 제어는 `GET/PUT /api/v1/ui-settings/feature-access`(`ui_settings.py`, 키는 `/wbs` — 구버전의 `wbs` 키는 `_normalize_feature_access` 가 자동 승격).
- **핵심 기능**:
  - 주/2주/월 단위 간트 그리드, 오늘 열 하이라이트, 주말 음영
  - 업무는 등록·수정 화면의 「프로젝트」(`work-items/ProjectSelect`)로 프로젝트에 넣는다. 고르지 않은 업무는 미분류
  - 담당자별/프로젝트별/개인별 3가지 보기 모드 전환
  - 부모-자식(하위 업무) 계층을 간트 행에 들여쓰기로 표현
  - 작업 진행률·이슈 해결률 자동 집계 요약바
  - 셀 클릭 시 사이드패널로 작업/이슈 상세(시작일/완료일/상태) 확인
- **12차 감사(2026-10-20)**: 날짜는 `toLocalDateKey`(KST) 기준, 간트 막대는 `<button>`. 프로젝트 조회·업무 조회 실패를 빈 상태와 구분. 프로젝트 삭제는 `ConfirmDialog`(미분류로 옮겨지는 항목 수) + 실패 토스트, 수정 시 비운 설명·목표·기간은 `null`(필수 `null` 422), 종료일 < 시작일 저장 차단. "TODAY" → "오늘", 우선순위 색은 `chart-*`.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
