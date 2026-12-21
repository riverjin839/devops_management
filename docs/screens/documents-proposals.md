# AI 정리 제안 (`/documents/proposals`)

> 화면 명세 — 그룹 「지식 허브」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **2026-12-20 (D-292)**: 새 화면 — LLM 이 여러 문서를 묶어 새 페이지 초안을 만들고 사람이 승인한다.

- **파일**: `frontend/src/pages/DocProposalsPage.tsx` · 훅 `hooks/useDocHub.ts`(`useDocProposals`·`useCreateProposal`·`useReviewProposal`)
- **목적 / UX**: 고른 문서(최대 12건)만 근거로 요약·SOP·FAQ·장애 회고 초안을 만든다. 초안은 고쳐서 승인해야 문서가 되고(태그 「AI 정리」), 승인하면 메신저 알림 설정을 따른다. 승인한 문서는 원본의 범위를 물려받는다 — 원본이 한 테넌트면 그 테넌트, 원본에 나만 보기가 있거나 테넌트가 섞이면 승인자만 보는 「나만 보기」. LLM 이 없거나 실패하면 「실패」 행과 사유가 남는다.
- **UI 구성**:
  - 머리: 「문서 관리」 + 하위 화면 탭 · 「새 정리」(operator 이상) — 대화상자: 만들 문서·제목·문서 검색 + 체크 시트(선택 수 N/12) → 「정리」(LLM 응답까지 기다림).
  - 왼쪽 460px: 「제안」 시트(만든 날·종류·제목·상태 — 실패만 색 글자), 카드 머리에 대기/전체 토글.
  - 오른쪽: 고른 제안 — 원본 문서 링크·오류 · 대기면 서비스·상위 문서 선택 + 본문 편집기 + 「거절」「승인」, 승인된 제안은 「문서 열기」.
- **Backend**: `GET /api/v1/doc-hub/proposals?status=` · `POST /api/v1/doc-hub/proposals`(LLM 용도 `wiki_compile` 라우팅, 시크릿 마스킹·원본 경계 표지) · `POST /api/v1/doc-hub/proposals/{id}/approve`·`/reject` — `services/doc_hub.py` `generate_proposal`, 테이블 `doc_proposals`.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
