# 스프린트 (`/sprints`)

> 화면 명세 — 그룹 「업무 관리 그룹 — 업무 관리 게시판 / 스프린트 / 워크플로우」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/SprintsPage.tsx`
- **목적 / UX**: 반복(iteration) 단위로 업무를 계획·추적하는 스프린트를 생성/수정/삭제하고, 미완료 항목을 다른 스프린트로 이월하거나 종료 처리하는 화면.
- **UI 구성**:
  - 헤더 + "새 스프린트" 버튼
  - 진행중/예정/완료 3개 그룹으로 스프린트 카드 그리드 렌더 (`SprintCard`: 상태 배지, 기간·D-day, 목표, 진행률바, 완료/전체/미완료/공수(h)/참여인원 요약, "게시판에서 보기"/이월/종료 액션)
  - `SprintModal`(생성/수정 — 이름, 목표, JIRA NO, Confluence 링크, 1~4주 프리셋 또는 직접 기간, 상태), `CarryOverModal`(미완료 항목을 다른 스프린트로 이월), 삭제 `ConfirmDialog`
- **Frontend**: `useSprints`, `useCreateSprint`, `useUpdateSprint`, `useDeleteSprint`, `useCarryOverSprint`(hooks/useSprints.ts, 모두 TanStack Query mutation 후 `sprints`+`workItems` 쿼리 invalidate). "게시판에서 보기"는 `navigate('/tasks-mgmt?sprint=' + id)` 딥링크.
- **Backend**: `GET /api/v1/sprints`, `POST /api/v1/sprints`, `PUT /api/v1/sprints/{id}`, `DELETE /api/v1/sprints/{id}`, `POST /api/v1/sprints/{id}/carry-over?to={targetId}` — `backend/app/routers/sprint.py`. 모델: `backend/app/models/sprint.py` (Sprint — `achievement_rate`/`total_items`/`done_items`/`total_effort_hours`/`assignees` 등 응답에 포함되는 집계 필드).
- **핵심 기능**:
  - 1~4주 기간 프리셋 버튼 + 시작일 기준 종료일 자동 계산, 직접 지정도 가능
  - 진행률(%)·공수·참여인원 자동 집계 표시
  - 미완료 항목 이월(carry-over) — 자기 자신/완료된 스프린트는 대상에서 제외
  - 스프린트 종료(status→completed) 원클릭 처리
  - 삭제 시 업무 자체는 유지, 스프린트 배정만 해제됨을 안내
- **권한(2026-10-20, D-145)**: 생성·수정·삭제·이월은 operator 이상(`routers/sprint.py` `require_operator`, 업무 항목과 동일). 화면 버튼과 `/todo-today` "2주 스프린트 시작" 은 viewer 에게 비활성 + 사유. 수정 시 비운 목표·Jira·Confluence 는 `null` 로 보내 실제로 비워진다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
