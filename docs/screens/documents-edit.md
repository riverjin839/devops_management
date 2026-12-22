# 문서 작성 / 수정 (`/documents/guide/new` · `/documents/guide/:id/edit`)

> 화면 명세 — 그룹 「지식 허브」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **2026-12-22 (D-303)**: 폼 위주 배치를 편집기 중심으로 바꿨다 — 위 막대·툴바·속성 패널이 화면 위에 붙고, 임시 저장·나가기 확인·Ctrl+S 를 더했다.

> **2026-12-20 (D-278)**: 표준 작업 가이드 화면(`/work-guides` — 트리+본문)을 지우고 작성·수정·삭제만 문서 관리 아래로 옮겼다. 옛 `/work-guides/*` 주소는 여기로 redirect.

- **파일**: `frontend/src/pages/GuideEditPage.tsx` · 화면 본체 `components/work-guides/GuideForm.tsx` · 고정 위치 상수 `components/editor/layout.ts` · 데이터 `workGuidesApi`(`['work-guides']` 쿼리)
- **목적 / UX**: 문서(WorkGuide) 하나를 새로 쓰거나 고친다. 저장하면 열람 화면 `/documents/guide/:id` 로 간다.
- **UI 구성** (`PageShell` `hub` — 편집기 + 속성 패널 두 단):
  - 위 막대(앱 상단바 아래에 붙음, h-14): 뒤로(새 문서는 문서 관리, 수정은 문서) · 제목(「새 문서」/「문서 수정」) · 상위 경로 · 임시 저장 시각(또는 「임시 저장본 HH:MM」 + 「복원」「버리기」) · 수정 중이면 「삭제」(저장과 떨어뜨림, 확인 대화상자 — 하위 문서가 있으면 막힌다, 서버 409) · 「취소」「저장」(Ctrl/⌘+S) · 속성을 닫았으면 속성 열기.
  - 가운데(`max-w-3xl`): 테두리 없는 큰 제목 → 편집기(`RichTextEditor` `layout="page"` — 바깥 틀 없음, 툴바가 위 막대 아래에 붙음) → 본문.
  - 오른쪽 「속성」 패널(넓은 화면에서 붙어 있음, 닫기 상태는 브라우저에 기억): 상위(경로순 목록) · 유형 · 서비스 · 상태(초안·활성·보관) · 공개(파트·나만) · 작성자(로그인한 사람으로 채움) + 「표시」 스위치 · 「더보기」(우선순위·태그·Confluence·테넌트). 공개·작성자 표시는 소유자·admin 만 바꾼다(그 외 비활성 + 사유 hover).
  - 저장 보호: 입력이 1초 멈추면 브라우저에 임시 저장(`pep:doc-draft:{id|new}`), 저장하면 지운다. 저장하지 않은 변경이 있으면 새로 고침·탭 닫기와 취소·위 막대 링크에서 「저장하지 않고 나가기」 확인. 제목이 비었거나 서버가 거절하면 오류 토스트.
  - 편집기 삽입 블록(D-289, 툴바·`/` 메뉴): draw.io(가져오기 .drawio·.svg / 편집 — 문서 연동의 draw.io 주소 / .drawio 받기) · Mermaid(코드·미리보기) · HTML(코드/보기, .html 가져오기, sandbox iframe). 블록·이미지는 위쪽 크기 막대(W·H 수치, 맞춤)와 모서리 끌기로 크기 조절. 「템플릿」 메뉴는 파트 템플릿(D-290) 다음 기본 템플릿. 저장마다 직전 본문이 이력에 남는다(D-291). `?parentId=` 로 열면 상위 문서가 채워진다(열람 화면의 「하위 문서」).
- **Backend**: `GET/POST/PUT/DELETE /api/v1/work-guides` (`routers/work_guide.py`).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
