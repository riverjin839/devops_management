# 문서 관리 (`/documents`)

> 화면 명세 — 그룹 「지식 허브」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **2026-10-15 (D-136) → 2026-12-14 D-261 로 대체**: Confluence 가져오기·게시·다시 가져오기는 결과만 보이고, 페이지별 오류·경고는 토스트로 모아 알린다.

> **2026-12-11**: 덮어쓰기 보호 — 「재게시 필요」 문서의 다시 가져오기는 `ConfluencePullConfirm`(먼저 게시 / 덮어쓰기 / 취소) 확인을 거치고, 게시 대화상자는 열 때 `GET /confluence/docs/remote/{id}` 로 원격 버전을 조회해 앞서 있으면 경고 + 「덮어쓰고 게시」. 서버는 두 경로 모두 `force` 없이는 `conflict`. viewer 는 가져오기·게시·다시 가져오기 비활성 + 사유(`useCanOperate`).

- **파일**: `frontend/src/pages/DocumentsPage.tsx` (+ `frontend/src/components/documents/` 의 `ConfluenceImportModal`, `ConfluenceExportDialog`, `ConfluenceDocsSettingsDialog`, `ConfluencePullConfirm`, `SyncStatusBadge` · 다시 가져오기 흐름 `hooks/useGuardedPull.ts`) · 시트 행은 `hooks/useSheets.ts` `useSheetList`(종류 필터 `?kind=doc|sheet` — 시트는 분류·상태·출처·AI 검색 필터를 쓰면 빠짐)
- **목적 / UX**: 파트 문서(WorkGuide)를 한 화면의 테이블로 관리하고 Confluence 가져오기/게시/재동기화를 실행하는 대시보드. 사이드바 work 모드의 신규 "문서 관리" 그룹 진입점이며, 같은 그룹에 2026-07 개편 때 고아가 됐던 지식 화면들(`/work-guides` `/docs` `/ops-notes` `/mindmap` `/ontology` `/trends`)이 복귀했다. 문서 편집 자체는 기존 `/work-guides/:id` 화면을 그대로 쓴다.
- **UI 구성**:
  - 「동기화 필요 N건」 알림 줄 — 재게시 필요·동기화 오류 문서가 있을 때만(정상이면 없음). 「보기」= 출처 필터 동기화 필요, 「재게시 N건」= 확인 뒤 재게시 필요 문서를 차례로 게시(Confluence 가 앞선 문서는 건너뜀, 실패 문서는 토스트(D-261)). (2026-12-11, 요약 타일 4개 대체)
  - 검색창 + "AI 검색" 토글(임베딩 시맨틱 검색, Ollama 미기동 시 ILIKE 폴백 안내) + 분류/상태/출처 필터
  - 문서 테이블: 제목(링크 — 키보드로 열림)·분류·상태(초안/활성/보관, `guideStatusCfg`)·작성자·출처(PEP/Confluence 배지)·동기화(`SyncStatusBadge` — synced/modified/error + 버전)·수정일, 행 동작(게시/다시 가져오기/편집), 행 클릭 → `/work-guides/:id`. 정렬은 동기화 필요 문서 먼저, 그 안에서 최근 수정 순
  - 툴바: 새 문서(`/work-guides/new`), Confluence 가져오기(위저드 모달), 동기화 설정(admin)
  - 가져오기 위저드: 간편(스페이스/상위 페이지 ID/기여자/라벨/기간/문서 제목/검색어)/CQL 검색 → dry-run 미리보기(추가/갱신/변경 없음 배지 + 「로컬 수정 덮어씀」 배지·기본 해제 + changes/경고 펼침, 행 선택) → 커밋 결과(추가/갱신/건너뜀/경고). 기여자 기본값은 본인(수정 가능), 기간 기본값은 이번주(월요일부터, Jira 가져오기와 동일 패턴)
- **Backend**: `backend/app/routers/confluence.py` (`/confluence/docs/{search,import,export,pull,remote,settings}` — export·pull 은 `force` 없이는 덮어쓰기 대신 `conflict`) — 세션은 `routers/jira.py` 의 `_confluence_service_verified` 재사용(SSO 자동 재로그인 포함), storage-format ↔ 에디터 HTML 변환은 `services/confluence_storage.py`, 시맨틱 검색은 `GET /work-guides/search` (`services/knowledge_search.py`). 가져오기 커밋 시 문서별 임베딩 재계산(Celery `compute_work_guide_embedding`)이 큐잉된다.
- **핵심 기능**:
  - Confluence 페이지 → WorkGuide 가져오기 (dry-run 프리뷰, `confluence_page_id` 기준 upsert, 버전 동일 시 unchanged 스킵, 매크로 변환 경고 노출)
  - PEP 문서 → Confluence 게시 (연결 문서는 같은 페이지 새 버전, base64 이미지는 첨부 업로드 후 `ri:attachment` 치환)
  - 동기화 상태 추적: PEP 에서 수정 시 `modified`(재게시 필요) 전이, 실패 시 `error`+사유
  - 가져온 문서는 임베딩 계산 후 AI 검색·내부 LLM 학습(RAG) 소스로 편입
- **URL 상태(D-029)**: `?q=` · `category` · `status` · `src` (AI 검색 모드는 로컬 — 공유 링크로 서버 검색이 자동 실행되지 않게). 새로고침·공유·뒤로가기에서 유지(`hooks/useUrlParams`, replace). 모달은 뒤로가기로 닫힌다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
