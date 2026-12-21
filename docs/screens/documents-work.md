# 작업·장애 기록 (`/documents/work`)

> 화면 명세 — 그룹 「지식 허브」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **2026-12-20 (D-291)**: 새 화면 — 업무 관리의 작업·이슈를 문서로 정리한다.

- **파일**: `frontend/src/pages/DocWorkPage.tsx` · 훅 `hooks/useDocHub.ts`(`useWorkRecords`·`useWorkToGuide`)
- **목적 / UX**: 작업 이력·장애 대응 기록의 원본은 업무 관리(`/tasks-mgmt`)다. 여기서는 최근 90일 작업(task)·이슈(issue)를 서비스별로 보고, 한 건을 문서 한 장(정보 표·현상/작업 내용·조치/결과·댓글 경과)으로 정리한다. 같은 업무는 한 번만 문서가 된다.
- **UI 구성**:
  - 머리: 「문서 관리」 + 하위 화면 탭 · 「작업 기록」/「장애 기록」(업무 관리 새 항목으로 — `?type=`).
  - 필터 줄: 작업 이력 / 장애 대응 토글 · 서비스 선택. URL `?type=&svc=`.
  - 시트: 시작·제목(업무 상세 링크)·서비스·담당·상태(칸반)·종료·경과(댓글 수, hover 설명)·문서(정리한 문서 링크 또는 「문서로 정리」). 만든 문서는 업무(없으면 소속 프로젝트)의 테넌트를 따른다.
  - 정리하면 새 문서 열람 화면으로 간다. 장애 문서는 메신저 알림 설정을 따르고, 보내지 못하면 사유 토스트.
- **Backend**: `GET /api/v1/doc-hub/work?type=task|issue&service=&days=` · `POST /api/v1/doc-hub/work/{item_id}/to-guide`(`{id, created, notify}`) — 업무 가시 범위는 `work_item_visibility`, 문서는 `work_guides.work_item_id` 로 연결.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
