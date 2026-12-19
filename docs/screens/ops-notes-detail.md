# Q&A 상세 / 수정 (`/ops-notes/:id`, `/ops-notes/:id/edit`)

> 화면 명세 — 그룹 「지식 허브」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/OpsNoteDetailPage.tsx` (+ `frontend/src/components/ops-notes` 의 `OpsNoteForm`, `OpsNoteReadView`)
- **목적 / UX**: 단일 Q&A 항목을 읽기 전용으로 상세 조회하거나(`/ops-notes/:id`), 같은 라우트의 `/edit` 서브패스에서 수정 폼으로 전환하는 화면. URL(`location.pathname.endsWith('/edit')`)로 읽기/수정 모드를 판정한다.
- **UI 구성**:
  - 상단 sticky 바: 뒤로가기, "Q&A 상세"/"Q&A 수정" 라벨, (읽기 모드일 때만) 수정/삭제 버튼
  - 본문 카드: 읽기 모드는 `OpsNoteReadView`, 수정 모드는 `OpsNoteForm`
- **Frontend**: `useQuery(['ops-notes'], opsNotesApi.getAll)`로 전체 목록을 가져와 `id`로 `find`(전용 단건 조회 API를 쓰지 않음). 삭제 시 `opsNotesApi.delete` → `invalidateQueries(['ops-notes'])` 후 `/ops-notes`로 이동.
- **Backend**: 목록은 `GET /api/v1/ops-notes`, 삭제는 `DELETE /api/v1/ops-notes/{note_id}`, 저장(폼 내부)은 `PUT /api/v1/ops-notes/{note_id}` — 모두 `ops_note.py`. `GET /api/v1/ops-notes/{note_id}` 단건 엔드포인트가 라우터에 존재하지만 이 페이지는 사용하지 않고 목록에서 찾는 방식.
- **핵심 기능**:
  - 존재하지 않는 id 접근 시 안내 화면 + 목록으로 이동 버튼
  - 수정 완료/취소 시 상세 화면으로 복귀하는 내비게이션 흐름
  - 삭제 확인 다이얼로그(`confirm`) 후 목록으로 이동
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
