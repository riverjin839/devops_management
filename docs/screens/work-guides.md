# 작업 가이드 (`/work-guides`, `/work-guides/new`, `/work-guides/:id`, `/work-guides/:id/edit`)

> 화면 명세 — 그룹 「지식 허브」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **2026-12-29 (D-278)**: 읽기·작성·수정 본문이 `max-w-4xl` 가운데 정렬 대신 트리 옆부터 화면 끝까지 쓴다 — `PageShell density="console" sidebar={false}`.

- **파일**: `frontend/src/pages/WorkGuidePage.tsx` (+ `frontend/src/components/work-guides` 의 `GuideForm`, `GuidePageView`; 리치텍스트는 TipTap `RichTextEditor`/`RichContent` 사용)
- **목적 / UX**: 운영 절차·배포 가이드·트러블슈팅 등 팀 지식을 Notion 스타일 계층형 페이지 트리로 관리하는 화면. 하나의 라우트 트리(`/work-guides`, `/new`, `/:id`, `/:id/edit`)를 URL 패턴으로 판정해 목록/작성/읽기/수정 4가지 모드를 같은 레이아웃 안에서 전환한다.
- **UI 구성**:
  - 좌측 사이드바: 페이지 트리(부모-자식, 폴더/파일 아이콘, 상태 배지, 인라인 이름변경·하위 페이지 추가), "새 페이지" 버튼
  - 우측 본문: 모드별로 `GuideForm`(작성/수정) 또는 `GuidePageView`(읽기, 수정/하위추가/워크플로 추가/삭제 액션 포함) 또는 빈 상태 안내
  - 읽기 헤더에 Confluence 동기화 배지(`SyncStatusBadge`) + "게시" 버튼(`ConfluenceExportDialog`) + 연결 문서면 "다시 가져오기"(pull) 버튼 — `/documents` 화면 명세 참조
  - "워크플로에 노드로 추가" 모달(`AddToWorkflowModal`, `SidePane`) — 가이드를 기존 워크플로 스텝으로 연결
- **Frontend**: `useQuery(['work-guides'], workGuidesApi.getAll)`로 전체 트리 로드 후 `parentId` 기준 클라이언트 필터링. 워크플로 연결 시 `workflowsApi.getAll` + `workflowsApi.createStep`. 이름변경/삭제/자식생성은 `workGuidesApi.update`/`delete`/`create` 직접 호출 후 `invalidateQueries(['work-guides'])`.
- **Backend**: `GET/POST /api/v1/work-guides`, `GET/PUT/DELETE /api/v1/work-guides/{guide_id}` — `backend/app/routers/work_guide.py`. 모델은 `backend/app/models/work_guide.py`의 `WorkGuide`(`parent_id`로 계층, `status` draft/active/archived, `embedding` — pgvector 컬럼으로 유사 문서 검색용, 제목/본문 변경 시 `compute_work_guide_embedding` Celery 태스크로 비동기 재계산). 워크플로 스텝 연결은 workflows 라우터의 `createStep` 사용.
- **핵심 기능**:
  - 트리에서 더블클릭/연필 아이콘으로 인라인 이름 변경, +버튼으로 즉시 자식 페이지 생성 후 편집 진입
  - draft/active/archived 상태 배지
  - 가이드를 기존 워크플로의 액션 스텝으로 연결(`referenceType='work_guide'`)
  - 제목/본문 저장 시 백그라운드로 임베딩 재계산 큐잉(유사 가이드 추천 등에 사용될 것으로 추정)
- **12차 감사(2026-10-20)**: 하위 페이지가 있는 가이드는 삭제할 수 없다 — `DELETE /work-guides/{id}` 409(하위 N개 사유), 화면은 삭제 버튼 비활성 + 사유, 삭제는 `ConfirmDialog` danger. 부모가 목록에 없는 페이지는 루트로 표시. 수정 시 비운 본문·카테고리·태그·작성자·Confluence 는 `null` 로 비워진다(필수 필드 `null` 은 422). 트리·목록은 버튼(`aria-expanded`)으로 키보드 조작, 조회 실패는 `ErrorState`.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
