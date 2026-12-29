# 문서 열람 (`/documents/:kind/:id`)

> 화면 명세 — 그룹 「지식 허브」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **2026-12-18**: 통합 문서 계획의 `/assistant/docs/:kind/:id`(③ 문서 열람)를 문서 허브로 옮겼다(설계 `docs/02-design/documents-hub` — 문서 집은 `/documents` 하나).

> **2026-12-29 (D-278)**: 폭 제한·큰 여백 없이 화면 끝까지 쓴다 — `PageShell density="console" sidebar={false}`, 본문 카드 안 여백 `px-4 py-3`, 본문·패널 간격 12px.

- **파일**: `frontend/src/pages/DocumentReaderPage.tsx` · 훅 `hooks/useDocIndex.ts`(`useDocDetail`·`useDocRelated`) · 종류 이름 `components/documents/docKinds.ts`
- **목적 / UX**: 본문이 있는 문서 종류(문서·운영 노트·명령어·위키 페이지·위키 원본·서비스 아키텍처·운영 리포트)를 한 모양으로 읽고, 이 문서를 근거로 어시스턴트에 묻는다. 편집은 원래 화면에서 한다.
- **UI 구성**:
  - 머리: 뒤로(문서 관리) · 제목 · 종류 칩 · 문서는 「게시」「다시 가져오기」(Confluence 연결 시) · 「편집」(문서·운영 노트·명령어) · 「원래 화면」. 문제 행이면 경고 한 줄(사유).
  - 가운데 본문: html(에디터 본문, `RichContent` — DOMPurify 정화) 또는 Markdown(`llm-ops/Markdown`).
  - 오른쪽 340px 패널 탭(`SegTabs`): **묻기**(질문 입력 → 어시스턴트 새 대화를 열고 질문 + 문서 본문 첨부(`<제목>.md`, 5만 자까지)를 채운다 — 보내기는 사람이) · **관련**(비슷한 문서 시트 — 제목·종류·유사도) · **정보**(키=값: 종류·분류·상태·작성자(Confluence 문서는 원본 작성자)·출처·수정일 + 종류별 값 — 문서는 마지막 수정·가져옴).
- **Backend**: `GET /api/v1/docs/index/{kind}/{id}`(색인 행 + `body_format`·`body`·`info`, 안 보이거나 없으면 404) · `GET /api/v1/docs/index/{kind}/{id}/related`(문서·운영 노트·위키 페이지는 저장된 임베딩끼리 거리순 — 임베딩 서버 없이, 없으면 제목 낱말 검색). 가시 범위는 목록과 같은 종류별 어댑터(`services/doc_index.py`).
- **연결**: 어시스턴트(`components/assistant/AssistantChat.tsx`)는 `location.state.docAsk` 를 받아 입력창·첨부를 채운다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
