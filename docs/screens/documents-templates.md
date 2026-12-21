# 문서 템플릿 (`/documents/templates`)

> 화면 명세 — 그룹 「지식 허브」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **2026-12-20 (D-289)**: 새 화면 — 파트 템플릿을 DB 에 두고 함께 고친다.

- **파일**: `frontend/src/pages/DocTemplatesPage.tsx` · 하위 화면 탭 `components/documents/DocsNav.tsx` · 훅 `hooks/useDocHub.ts`(`useDocTemplates`·`useSaveDocTemplate`·`useDeleteDocTemplate`) · 기본 템플릿 `components/editor/docTemplates.ts` `DOC_TEMPLATES`
- **목적 / UX**: 자주 쓰는 문서 틀을 파트가 함께 고친다. 코드에 든 기본 템플릿은 읽기 전용이라 「복사」로 파트 템플릿을 만들어 고친다. 편집기 「템플릿」 메뉴에 파트 템플릿이 먼저 뜨고, 넣을 때마다 사용 횟수가 오른다.
- **UI 구성**:
  - 머리: 「문서 관리」 + 하위 화면 탭(문서·템플릿·작업·장애·AI 정리·연동) · 「새 템플릿」(operator 이상).
  - 왼쪽 440px: 「파트 템플릿」 시트(이름·유형·사용·수정일·삭제 — 사용 순) · 「기본 템플릿」 시트(이름 + 「복사」, 설명은 hover).
  - 오른쪽: 고른 템플릿 편집 — 이름·유형·설명·본문(리치 에디터, 삽입 블록 포함) · 「닫기」「저장」. 고르지 않았으면 빈 상태.
- **Backend**: `GET/POST /api/v1/doc-hub/templates` · `PUT/DELETE /api/v1/doc-hub/templates/{id}`(operator 이상) · `POST /api/v1/doc-hub/templates/{id}/use`(사용 횟수) — `routers/doc_hub.py`, 테이블 `doc_templates`.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
