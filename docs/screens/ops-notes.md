# DevOps Q&A / 업무 메모 (`/ops-notes`)

> 화면 명세 — 그룹 「지식 허브」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/OpsNotesPage.tsx` (+ `frontend/src/components/ops-notes/OpsNoteTable.tsx`, `RichContent` 에디터 렌더)
- **목적 / UX**: 운영 중 마주친 질문과 해결책을 서비스별(k8s/keycloak/cilium/jenkins/argocd/nexus/기타) 포스트잇 형태 Q&A로 기록·검색하는 화면. 기본은 리스트(테이블) 뷰이며 카드 뷰(질문/답변/히스토리 탭이 있는 포스트잇 카드)로 전환 가능.
- **UI 구성**:
  - 헤더 + 뷰 모드 토글(리스트/카드) + "새 Q&A" 버튼
  - 통계 스트립(전체 Q&A, 고정 수, 답변 보유율, 작성자 수)
  - 서비스 chip 필터 + 검색창
  - 테이블 뷰: `OpsNoteTable`(정렬·인라인 셀 편집)
  - 카드 뷰: 고정 Q&A 섹션 + 최근 Q&A 그리드, 각 카드는 답변/히스토리 탭과 Confluence 링크 chip 포함
- **Frontend**: `useQuery(['ops-notes'], opsNotesApi.getAll)`. 서비스 필터/검색/정렬/뷰모드는 URL 쿼리. `opsNotesApi.update`(고정 토글, 인라인 수정). 삭제는 확인 창 없이 `useUndoableDelete` — 목록에서 바로 숨기고 「되돌리기」 토스트(6초), 토스트가 닫힐 때 `opsNotesApi.delete` → `invalidateQueries(['ops-notes'])`(D-266). 정렬하면 표 행이 새 자리로 미끄러진다(`useFlip`).
- **Backend**: `GET/POST /api/v1/ops-notes`, `PUT/DELETE /api/v1/ops-notes/{id}` — `backend/app/routers/ops_note.py`. 모델은 `backend/app/models/ops_note.py`의 `OpsNote`(`service`, `title`, `content`, `back_content`, `color`, `author`, `pinned`, `confluence_url`). 쓰기(create/update/delete)는 `require_operator` 인증 필요.
- **핵심 기능**:
  - 서비스별 필터 + 전문(질문/답변/작성자) 검색
  - 고정(pin)/해제, 카드에서 바로 인라인 수정·삭제
  - 테이블 인라인 셀 편집(서비스/제목/작성자)으로 모달 없이 즉시 저장
  - 답변 보유율 등 요약 통계 표시
- **URL 상태(D-029)**: `?q=` · `view` · `sort`/`dir` · `svc` (지식 허브 탭 안에서는 로컬 상태). 새로고침·공유·뒤로가기에서 유지(`hooks/useUrlParams`, replace). 모달은 뒤로가기로 닫힌다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
