# Q&A 새로 만들기 (`/ops-notes/new`)

> 화면 명세 — 그룹 「지식 허브」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/OpsNoteFormPage.tsx` (+ `frontend/src/components/ops-notes/OpsNoteForm.tsx`)
- **목적 / UX**: 새 Q&A(서비스, 질문 제목, 답변, 히스토리)를 작성하는 전용 화면. `?service=` 쿼리 파라미터로 목록 화면에서 필터 중이던 서비스를 기본값으로 미리 채워준다.
- **UI 구성**: sticky 상단 바(뒤로가기) + 헤더 + `OpsNoteForm` 카드(서비스 선택, 제목, 리치텍스트 답변/히스토리 입력).
- **Frontend**: `useSearchParams()`로 `defaultService` 읽기. 실제 생성 API 호출은 `OpsNoteForm` 내부(`opsNotesApi.create`)에서 이뤄지며, 저장 성공 시 `onSaved(savedId)` 콜백으로 `/ops-notes/:id` 또는 `/ops-notes`로 이동.
- **Backend**: `POST /api/v1/ops-notes` — `ops_note.py`의 `create_ops_note`, `require_operator` 인증 필요. 저장 대상 모델은 `OpsNote`.
- **핵심 기능**:
  - 목록에서 선택 중이던 서비스 필터를 새 글 기본값으로 승계
  - 저장 성공 시 상세 화면으로 바로 이동해 결과 확인
  - 취소 시 목록으로 복귀
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
