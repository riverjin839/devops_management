# 문서 관리 (`/documents`)

> 화면 명세 — 그룹 「지식 허브」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **2026-10-15 (D-136) → 2026-12-14 D-261 로 대체**: Confluence 가져오기·게시·다시 가져오기는 결과만 보이고, 페이지별 오류·경고는 토스트로 모아 알린다.

> **2026-12-11**: 덮어쓰기 보호 — 「재게시 필요」 문서의 다시 가져오기는 `ConfluencePullConfirm`(먼저 게시 / 덮어쓰기 / 취소) 확인을 거치고, 게시 대화상자는 열 때 `GET /confluence/docs/remote/{id}` 로 원격 버전을 조회해 앞서 있으면 경고 + 「덮어쓰고 게시」. 서버는 두 경로 모두 `force` 없이는 `conflict`. viewer 는 가져오기·게시·다시 가져오기 비활성 + 사유(`useCanOperate`).

> **2026-12-28 (D-343·D-344)**: 머리(제목·하위 탭·버튼)는 전역 상단바 한 줄. 문서 트리에 「운영/구축 | 서비스」 탭, 서비스 × 유형 매트릭스 삭제.

> **2026-12-18 — 문서 허브 1단계**(설계 `docs/02-design/documents-hub` §5): 문서(WorkGuide)·시트 표를 **문서 종류 전체를 한 표로 보는 색인**으로 바꿨다(`GET /docs/index`). 서비스×유형 매트릭스·`work_guides` 축 컬럼은 §7 결정(서비스 축 출처·유형 목록·본문 모델) 뒤로 미룬다. `/docs` 는 여기로 redirect.

> **2026-12-29 (D-367)**: 폭 제한 없이 화면 끝까지 쓴다 — `PageShell density="console" sidebar={false}`.

> **2026-12-20 — 문서 허브 고도화(D-287~D-294)**: 머리 아래 하위 화면 탭(`DocsNav` — 문서·템플릿·작업·장애·AI 정리·연동). 왼쪽 「문서 트리」(끌어 놓아 상위 변경, 나만 보기 문서는 자물쇠)와 「서비스 × 유형」 매트릭스(칸 = 표 필터 `?svc=&type=`)를 넣고, 표 열을 제목·종류·위치(트리 경로)·유형·서비스·상태·작성자·출처·수정일로 바꿨다. 작성자를 가린 문서는 작성자 칸이 비고 hover 에 「작성자 비공개」.

- **파일**: `frontend/src/pages/DocumentsPage.tsx` (+ `frontend/src/components/documents/` 의 `ConfluenceImportModal`, `ConfluenceExportDialog`, `ConfluenceDocsSettingsDialog`, `ConfluencePullConfirm`, `SyncStatusBadge` · 다시 가져오기 흐름 `hooks/useGuardedPull.ts`) · 색인 `hooks/useDocIndex.ts`(`useDocIndex`·`useDocIndexSummary`)
- **목적 / UX**: 흩어진 문서 종류 — 문서(WorkGuide)·시트·위키 페이지·위키 원본·운영 리포트(범위별 최신 1건) — 를 한 시트로 모아 찾고, 문서는 Confluence 가져오기/게시/재동기화를 실행한다. 종류마다 원래 목록 화면과 같은 가시 범위(테넌트·클러스터)를 따른다. 문서 작성·수정은 `/documents/guide/new`·`/documents/guide/:id/edit`(D-278), 그 밖의 종류는 원래 화면에서 한다.
- **UI 구성**:
  - 「확인 필요 N건」 알림 줄 — 문제 행이 있을 때만(정상이면 없음). 「보기」= 상태 필터 확인 필요, 「재게시 N건」= 확인 뒤 재게시 필요 문서를 차례로 게시(Confluence 가 앞선 문서는 건너뜀, 실패 문서는 토스트(D-261)).
  - 검색창(제목) + "AI 검색" 토글(문서 대상 임베딩 시맨틱 검색, Ollama 미기동 시 ILIKE 폴백 안내) + 상태 필터(전체/확인 필요/정상)
  - 종류 칩 줄: 전체 + 5종, 칩마다 볼 수 있는 건수(문제가 있으면 건수가 경고색, hover 에 문제 수). 「전체」는 트렌드(외부 기사)를 뺀다.
  - 왼쪽 256px 「문서 트리」(「운영/구축」 탭)(`components/documents/DocTree.tsx`, `GET /work-guides/tree`) — 펼침/접기, 끌어 놓으면 상위 문서 변경(operator 이상, 빈 곳 = 최상위, 실패는 토스트).
  - 트리 머리의 탭 「운영/구축 | 서비스」(`?tree=svc`, D-344). 「서비스」는 문서의 서비스 → 유형으로 자동 묶는다(`components/documents/serviceTree.ts` — 상위 문서 위계를 쓰지 않고, 폴더 문서는 뺀다, 유형 묶음은 처음에 접힘, 숫자는 문서 수). 묶음 이름을 누르면 아래 표를 그 서비스·유형으로 거르고(`svc`·`type`), 검색창 왼쪽 칩으로 푼다. 문서를 다른 묶음에 끌어 놓으면 서비스·유형이, 빈 곳에 놓으면 서비스가 지워진다(operator 이상).
  - 문서 시트: 제목(링크 — 키보드로 열림, 트렌드는 새 창 외부 링크, 나만 보기면 자물쇠)·종류·위치·유형·서비스·상태(문제면 사유, 문서는 초안/활성/보관)·작성자(Confluence 문서는 원본 작성자, hover 에 마지막 수정자·가져온 사람 — 작성자를 가린 문서는 함께 가린다)·출처(PEP·Confluence·xlsx 등)·수정일, 문서 행만 동작(게시/다시 가져오기/편집). 문제 행 먼저, 문제가 있으면 정상 행은 「정상 N개」 한 줄로 접는다. 1000건을 넘으면 카드 머리에 「N건 중 1000건」.
  - 문제 기준: 문서 재게시 필요·동기화 오류, 아키텍처 현행화 실패·일부, 위키 승인 대기 제안·승인본 없음, 운영 리포트 LLM 없이 집계, 트렌드 요약 실패.
  - 행을 열면 본문이 있는 종류(문서·위키·위키 원본·운영 리포트)는 열람 화면 `/documents/:kind/:id`, 시트·마인드맵은 전용 편집기, 트렌드는 외부 기사(새 창).
  - 툴바: 새 문서(종류 고르기 — 문서·시트), Confluence 가져오기(위저드 모달), 동기화 설정(admin)
  - 가져오기 위저드(검색 결과·미리보기 행에 원본 작성자): 간편(스페이스/상위 페이지 ID/기여자/라벨/기간/문서 제목/검색어)/CQL 검색 → dry-run 미리보기(추가/갱신/변경 없음 배지 + 「로컬 수정 덮어씀」 배지·기본 해제 + changes/경고 펼침, 행 선택) → 커밋 결과(추가/갱신/건너뜀/경고). 기여자 기본값은 본인(수정 가능), 기간 기본값은 이번주(월요일부터, Jira 가져오기와 동일 패턴)
- **Backend (색인)**: `GET /api/v1/docs/index?q=&kind=&state=&offset=&limit=`(`{items,total,problems}`) · `GET /api/v1/docs/index/summary`(종류별 건수·문제 수) — `routers/doc_index.py` + `services/doc_index.py`(종류별 어댑터, 본문은 읽지 않음, 종류당 최근 2000건).
- **Backend**: `backend/app/routers/confluence.py` (`/confluence/docs/{search,import,export,pull,remote,settings}` — export·pull 은 `force` 없이는 덮어쓰기 대신 `conflict`) — 세션은 `routers/jira.py` 의 `_confluence_service_verified` 재사용(SSO 자동 재로그인 포함), storage-format ↔ 에디터 HTML 변환은 `services/confluence_storage.py`, 시맨틱 검색은 `GET /work-guides/search` (`services/knowledge_search.py`). 가져오기 커밋 시 문서별 임베딩 재계산(Celery `compute_work_guide_embedding`)이 큐잉된다.
- **핵심 기능**:
  - Confluence 페이지 → WorkGuide 가져오기 (원본 작성자·마지막 수정자 `confluence_owner`·`confluence_last_editor` — `author` 는 가져온 사람, dry-run 프리뷰, `confluence_page_id` 기준 upsert, 버전 동일 시 unchanged 스킵, 매크로 변환 경고 노출)
  - PEP 문서 → Confluence 게시 (연결 문서는 같은 페이지 새 버전, base64 이미지는 첨부 업로드 후 `ri:attachment` 치환)
  - 동기화 상태 추적: PEP 에서 수정 시 `modified`(재게시 필요) 전이, 실패 시 `error`+사유
  - 가져온 문서는 임베딩 계산 후 AI 검색·내부 LLM 학습(RAG) 소스로 편입
- **URL 상태(D-029)**: `?q=` · `kind` · `state` · `svc` · `type` · `tree` (AI 검색 모드는 로컬 — 공유 링크로 서버 검색이 자동 실행되지 않게). 새로고침·공유·뒤로가기에서 유지(`hooks/useUrlParams`, replace). 모달은 뒤로가기로 닫힌다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
