# 멤버별 업무 (`/members`)

> 화면 명세 — 그룹 「업무 관리 그룹 — 업무 관리 게시판 / 스프린트 / 워크플로우」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/MemberBoardPage.tsx`
- **목적 / UX**: 등록된 담당자(Assignee)별로 작업/이슈를 묶어 한눈에 보고, 특정 주(이번주/지난주)에 진행·완료된 업무만 필터링해 팀 업무 현황을 텍스트로 복사·공유할 수 있는 화면.
- **UI 구성**:
  - 헤더: 멤버 수/전체 수, 진행중 합계 배지
  - 필터 바: 보기범위(나만/전체 — localStorage 영속), 검색(이름/사번/이메일/담당 업무), 멤버 필터(전체/업무있음/미완료있음), 기간 필터(전체/이번주/지난주), 텍스트 복사, 부담당자 포함 체크박스
  - 멤버별 `MemberSection` 카드: 아바타(이니셜)+사번/이메일/역할, 작업 배지(진행/완료), 이슈 배지(미조치/완료), 펼치면 좌(작업)·우(이슈) 2단 리스트(각 최대 10건 + 더보기)
- **Frontend**: `useAssignees`(hooks/useAssignees.ts), `useWorkItems()`(전체 목록, 클라이언트에서 담당자별로 buckets 구성), `useAuthStore`(Zustand, 본인 식별 및 정렬 최상단 배치). 서버 mutation 없음 — 순수 조회/집계/클립보드 복사(`navigator.clipboard.writeText`).
- **Backend**: `GET /api/v1/work-items`(전체) — `work_items.py`. 담당자 마스터 데이터는 별도 assignees 엔드포인트(`useAssignees` 훅, 담당자 관리 라우터) 사용. 모델: `WorkItem`(primary/secondary assignee 콤마 구분 문자열 파싱).
- **핵심 기능**:
  - 담당자 필드(정/부, 콤마 다중값) 분리 파싱으로 멤버별 작업·이슈 집계
  - "나만/전체" 보기 범위 토글(사용자별 localStorage 저장)
  - 이번주/지난주 기간 필터 — 해당 주에 시작~완료(또는 진행중~오늘) 구간이 겹치는 항목만
  - 필터링 결과를 사람이 읽기 좋은 텍스트로 클립보드 복사
  - 항목 클릭 시 업무 상세 편집 모드로 딥링크(`/tasks-mgmt/{id}?edit=1`)
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
