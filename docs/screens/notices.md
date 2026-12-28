# 공지사항 (`/notices`)

> 화면 명세 — 그룹 「홈 / 인증 / 시스템」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **UX**: PageHeader 「공지사항」 + 「글쓰기」(operator 이상, viewer 는 disabled + 사유). MacCard 「공지」 한 장 — 머리에 구분 탭(전체·점검·장애·안내)과
  제목 검색. 시트 열 = 구분(점검 경고색·장애 위험색 칩) · 제목(고정 공지는 핀 아이콘, 위에 정렬) · 대상(비우면 전체) · 작성자 · 게시일.
  제목을 누르면 보기 대화상자(본문 + 편집·삭제), 글쓰기·편집은 같은 대화상자(구분·제목·대상·본문·고정). 삭제는 `ConfirmDialog`, 결과·오류는 토스트.
- **파일**: `frontend/src/pages/NoticesPage.tsx`, 훅 `hooks/useNotices.ts`(`useNotices`·`useSaveNotice`·`useDeleteNotice`), API `noticesApi`.
- **Backend**: `routers/notices.py`(`GET/POST /notices`, `GET/PUT/DELETE /notices/{id}` — 쓰기는 `require_operator`) · `models/notice.py`(`Notice`) · `schemas/notice.py`.
