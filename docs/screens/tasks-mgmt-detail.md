# 업무 상세 (`/tasks-mgmt/:id`)

> 화면 명세 — 그룹 「업무 관리 그룹 — 업무 관리 게시판 / 스프린트 / 워크플로우」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/WorkItemDetailPage.tsx` (+ `components/work-items/WorkItemForm.tsx`, `WorkItemReadView.tsx`, `CommentThread.tsx`, `ActivityTimeline.tsx`)
- **목적 / UX**: 업무 1건의 상세 조회/인라인 편집, Jira 반영, 하위 업무 등록, 삭제를 한 화면에서 처리. `?edit=1` 쿼리로 진입하면 바로 편집 모드(칸반 카드/테이블 행의 연필 아이콘이 여기로 딥링크).
- **UI 구성**:
  - sticky 상단바: 목록으로, Jira 반영 버튼(`jiraIssueKey` 있을 때만), 하위 등록, 삭제(읽기 모드에서만 노출)
  - 읽기 모드: `WorkItemReadView`(본문 카드) — `ActivityTimeline`(변경 이력), `CommentThread`(댓글 + `ReactionBar`로 댓글 리액션) 포함
  - 편집 모드: `WorkItemForm` embedded
  - 삭제 확인 / Jira 강제 반영(conflict) `ConfirmDialog` 2종
- **Frontend**: `useWorkItems()`로 id 매칭(단건 GET 없이 목록 캐시 재사용), `useDeleteWorkItem`, `useJiraPush`(hooks/useJira.ts). `isEditing` 로컬 state(초기값 `searchParams.get('edit')==='1'`). 댓글/이력은 `useWorkItemComments`, `useAddWorkItemComment`, `useDeleteWorkItemComment`, `useWorkItemActivities`(hooks/useWorkItems.ts) — `WorkItemReadView`/`CommentThread`/`ActivityTimeline` 내부에서 호출.
- **Backend**: `DELETE /api/v1/work-items/{id}`, `PUT /api/v1/work-items/{id}`(편집 저장), `POST /api/v1/jira/push/{item_id}`(Jira 반영, `force` 파라미터로 충돌 강제 덮어쓰기) — `work_items.py`, `jira.py`. 댓글: `GET/POST /api/v1/work-items/{id}/comments`, `DELETE /api/v1/work-items/comments/{comment_id}`. 이력: `GET /api/v1/work-items/{id}/activities`. 댓글 리액션: `GET /api/v1/reactions`, `POST /api/v1/reactions/toggle`(`reactions.py`, `target_type="work_item_comment"`).
- **핵심 기능**:
  - 읽기/편집 모드 토글(라우트 분리 없음), 상세 URL에 `?edit=1`로 바로 편집 진입
  - Jira 반영(현재 상태 push) 및 Jira 쪽이 더 최신일 때 충돌 감지 → 강제 반영 확인 다이얼로그
  - 하위 업무 등록 딥링크(`/tasks-mgmt/new?parentId=...`)
  - 댓글 스레드(리액션 포함) + 활동 타임라인으로 변경 이력 추적
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
