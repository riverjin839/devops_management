# 업무 등록 (`/tasks-mgmt/new`)

> 화면 명세 — 그룹 「업무 관리 그룹 — 업무 관리 게시판 / 워크플로우」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/WorkItemFormPage.tsx` (+ `components/work-items/WorkItemForm.tsx`)
- **목적 / UX**: 신규 업무 또는 특정 업무의 하위 업무를 등록하는 전용 페이지. 업무 수정은 이 페이지를 쓰지 않고 상세 페이지(`/tasks-mgmt/:id?edit=1`) 내 인라인 편집으로만 처리한다 — 별도 edit 라우트 없음.
- **UI 구성**:
  - sticky 상단바: 목록으로 가기, 페이지 타이틀("업무 등록" / "하위 업무 등록"), 상위 업무 요약(하위 등록 시)
  - 본문: `WorkItemForm`을 `embedded` 모드로 카드에 감싸 렌더링
- **Frontend**: `useWorkItems()`(hooks/useWorkItems.ts, 목록에서 `parentId`로 상위 항목 조회) — 별도 단건 GET을 쓰지 않고 이미 캐시된 목록에서 find. `useSearchParams`로 `parentId`/`type`/`startedAt` 쿼리 읽어 기본값 지정. 실제 저장 mutation은 `WorkItemForm` 내부에서 처리(`useCreateWorkItem`).
- **Backend**: 저장 시 `POST /api/v1/work-items` (`backend/app/routers/work_items.py`). 목록 조회는 `GET /api/v1/work-items`. 모델: `WorkItem` (parent_id 자기참조 FK로 하위 업무 구현).
- **핵심 기능**:
  - `type` 쿼리파라미터로 유형 사전 지정, 유효하지 않으면 `task`(라벨 "운영 대응") 기본값. 선택 가능한 4종은 `issue`(이슈 대응)/`meeting`(회의)/`task`(운영 대응)/`etc`(기타) — `training`(교육)은 과거 데이터 호환을 위해 백엔드 스키마에는 남아있지만 신규 등록 UI 에서는 더 이상 선택하지 않는다
  - 「프로젝트」(`ProjectSelect`) — 끝나지 않은 프로젝트에서 고른다(프로젝트가 없으면 숨김). 하위 업무는 상위 업무의 프로젝트를 물려받는다. 팝업 등록(`QuickAddTaskModal`)도 같다
  - `parentId` 쿼리파라미터로 하위 업무 등록 모드 전환 + 상위 업무 제목 미리보기(HTML 스트립, 60자 절삭)
  - `startedAt` 쿼리파라미터로 캘린더/보드에서 날짜 지정 진입 지원
  - 취소/저장 완료 시 `/tasks-mgmt`로 복귀
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
