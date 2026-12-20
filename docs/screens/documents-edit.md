# 문서 작성 / 수정 (`/documents/guide/new` · `/documents/guide/:id/edit`)

> 화면 명세 — 그룹 「지식 허브」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **2026-12-20 (D-278)**: 표준 작업 가이드 화면(`/work-guides` — 트리+본문)을 지우고 작성·수정·삭제만 문서 관리 아래로 옮겼다. 옛 `/work-guides/*` 주소는 여기로 redirect.

- **파일**: `frontend/src/pages/GuideEditPage.tsx` · 폼 `components/work-guides/GuideForm.tsx` · 데이터 `workGuidesApi`(`['work-guides']` 쿼리)
- **목적 / UX**: 문서(WorkGuide) 하나를 새로 쓰거나 고친다. 저장하면 열람 화면 `/documents/guide/:id` 로 간다.
- **UI 구성**:
  - 머리: 뒤로(문서 관리) · 제목 · 수정 중이면 「삭제」(확인 대화상자 — 하위 문서가 있으면 막힌다, 서버 409).
  - 본문: `GuideForm`(제목·분류·상태·상위 문서·본문 리치 에디터). `?parentId=` 로 열면 상위 문서가 채워진다(열람 화면의 「하위 문서」).
- **Backend**: `GET/POST/PUT/DELETE /api/v1/work-guides` (`routers/work_guide.py`).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
