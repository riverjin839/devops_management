# 문서 열람 (`/documents/:kind/:id`)

> 화면 명세 — 그룹 「지식 허브」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **2026-12-18**: 통합 문서 계획의 `/assistant/docs/:kind/:id`(③ 문서 열람)를 문서 허브로 옮겼다(설계 `docs/02-design/documents-hub` — 문서 집은 `/documents` 하나).

> **2026-12-30 (D-372)**: 오른쪽 패널을 화면 오른쪽 끝에 붙는 접는 「어시스턴트」 사이드바로 바꿨다. 처음엔 접혀 있고, 여닫거나 폭을 끄는 만큼 본문이 넓어지고 좁아진다.

> **2026-12-29 (D-367)**: 폭 제한 없이 화면 끝까지 쓴다 — `PageShell density="console" sidebar={false}`, 본문 카드 안 여백 `px-4 py-3`, 본문·사이드바 간격 12px.

> **2026-12-23 (D-322)**: 본문은 Helvetica 계열 13px·줄높이 1.84, 「정보」 탭은 상세 섹션(`detail-section`)으로 그린다.

> **2026-12-20 (D-291·D-294)**: 문서는 패널에 「이력」「댓글」 탭, 「정보」에 유형·서비스·공개 범위, 머리에 「공유」(메신저 알림 채널로 링크). 본문 삽입 블록(draw.io·Mermaid·HTML, D-289)은 정화 전에 원본을 빼 두고 그림·sandbox iframe 으로 그린다.

- **파일**: `frontend/src/pages/DocumentReaderPage.tsx` · 이력·댓글 `components/documents/GuidePanels.tsx` · 훅 `hooks/useDocIndex.ts`(`useDocDetail`·`useDocRelated`) · 종류 이름 `components/documents/docKinds.ts`
- **목적 / UX**: 본문이 있는 문서 종류(문서·위키 페이지·위키 원본·운영 리포트)를 한 모양으로 읽고, 이 문서를 근거로 어시스턴트에 묻는다. 문서는 「편집」「하위 문서」로 문서 작성 화면(`/documents/guide/...`)에 간다.
- **UI 구성**:
  - 머리: 뒤로(문서 관리) · 제목 · 종류 칩 · 문서는 「게시」「다시 가져오기」(Confluence 연결 시) · 「편집」·「하위 문서」(문서만, operator 이상) · 「원래 화면」(문서 외 종류). 문제 행이면 경고 한 줄(사유).
  - 가운데 본문: html(에디터 본문, `RichContent` — DOMPurify 정화) 또는 Markdown(`llm-ops/Markdown`).
  - 오른쪽 「어시스턴트」 사이드바 — 접힘 40px 띠(기본, 띠 전체가 펼치기) ↔ 펼침(기본 340px, 머리 줄 전체가 접기). 왼쪽 가장자리를 끌어 폭을 바꾼다 — 280px ~ 화면 절반, 더블클릭이면 340px, 포커스 후 ←/→·Home 도 된다(`ResizeHandle`). 폭은 브라우저에 기억한다(`sidebarStore.docAssistantWidth`). 상단바 아래에 고정되고 안에서만 스크롤한다. 여닫음은 저장하지 않는다 — 관련 문서로 옮겨 다니는 동안은 유지되고, 화면을 새로 열면 접혀 있다. 접어도 쓰던 질문·댓글은 남는다. 좁은 화면(lg 미만)에서는 본문 아래 한 줄로 접힌다.
  - 사이드바 탭(`SegTabs`): **묻기**(질문 입력 → 어시스턴트 새 대화를 열고 질문 + 문서 본문 첨부(`<제목>.md`, 5만 자까지)를 채운다 — 보내기는 사람이) · **관련**(비슷한 문서 시트 — 제목·종류·유사도) · **이력**(문서만 — 저장마다 직전 상태 v·시각·바꾼 사람, 누르면 그 버전 본문 대화상자 + 「되돌리기」(확인, operator 이상 — 지금 본문도 이력에 남음)) · **댓글**(문서만 — 남기기 ⌘/Ctrl+Enter, 쓴 사람·admin 만 삭제) · **정보**(키=값: 종류·유형·서비스·공개 범위(문서)·분류(그 외)·상태·작성자(Confluence 문서는 원본 작성자)·출처·수정일 + 종류별 값 — Confluence 문서는 마지막 수정·가져옴).
- **Backend (문서 허브)**: `GET /api/v1/doc-hub/guides/{id}/versions[/{vid}]` · `POST .../versions/{vid}/restore` · `GET/POST /api/v1/doc-hub/guides/{id}/comments` · `DELETE /api/v1/doc-hub/comments/{cid}` · `POST /api/v1/doc-hub/guides/{id}/share`.
- **Backend**: `GET /api/v1/docs/index/{kind}/{id}`(색인 행 + `body_format`·`body`·`info`, 안 보이거나 없으면 404) · `GET /api/v1/docs/index/{kind}/{id}/related`(문서·위키 페이지는 저장된 임베딩끼리 거리순 — 임베딩 서버 없이, 없으면 제목 낱말 검색). 가시 범위는 목록과 같은 종류별 어댑터(`services/doc_index.py`).
- **연결**: 어시스턴트(`components/assistant/AssistantChat.tsx`)는 `location.state.docAsk` 를 받아 입력창·첨부를 채운다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
