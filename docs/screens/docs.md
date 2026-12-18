# 지식 허브 (`/docs`)

> 화면 명세 — 그룹 「지식 허브」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/KnowledgeHubPage.tsx` (+ 하위 임베드: `OpsNotesPage`, `MindMapPage`, `OntologyPage`, `TrendDigestPage`, 공통 `ServiceSidebar`)
- **목적 / UX**: 업무·노트·명령어·가이드·이슈·워크플로우 5종 지식 항목을 하나의 통합 표로 모아 검색·필터링하고, 상단 탭으로 Q&A/마인드맵/온톨로지/기술동향 같은 개별 분석 도구를 페이지 이동 없이 그대로 임베드해서 보여주는 허브 화면이다. CLAUDE.md 정책대로 `/ops-notes`·`/mindmap`·`/ontology`·`/trends`는 좌측 메뉴에서 제거되고 이 허브의 탭(`qa`/`mindmap`/`ontology`/`trends`)으로만 진입하는 것이 기본 동선이었으나, 2026-07 기준 지식 허브 자신도 좌측 메뉴에서 제거되어 모든 하위 화면이 직접 URL 접근으로만 남아 있다. `work-guides`는 탭에는 없고 지식 목록 표의 `guide` 종류 행 클릭으로 `/work-guides/:id`로 이동한다.
- **UI 구성**:
  - 상단 탭바: 지식 목록 / Q&A 노트 / 마인드맵 / 온톨로지 / 기술동향
  - `지식 목록` 탭: 좌측 `ServiceSidebar`(서비스별 필터) + 종류(업무/노트/명령어/가이드/이슈/워크플로우) chip 필터 + 미해결 이슈 빠른 필터 + 기간(주/월/분기) 필터 + 스프린트 select + 검색 + 정렬 가능한 테이블
  - 나머지 탭은 각 페이지 컴포넌트를 그대로 렌더(자체 레이아웃 유지)
- **Frontend**: `useQuery`로 `opsNotesApi.getAll`, `commandsApi.list`, `workGuidesApi.getAll`, `workItemsApi.getAll({limit:500})`, `workflowsApi.getAll`를 병렬 조회해 `HubItem[]`으로 정규화. `useServiceCatalog()`, `useSprints()` 훅 사용. 로컬 state로 검색어/서비스·종류·기간·스프린트 필터/정렬(key,dir)/탭을 관리.
- **Backend**: `GET /api/v1/ops-notes`(`ops_note.py`), `GET /api/v1/commands`(commands 라우터), `GET /api/v1/work-guides`(`work_guide.py`), `GET /api/v1/work-items`(work_items 라우터), `GET /api/v1/workflows`(workflows 라우터) — 5개 리소스를 조회 전용으로 묶어서 사용.
- **핵심 기능**:
  - 5종 지식 자산을 단일 테이블로 통합해 종류/제목/카테고리/상태/업데이트 정렬
  - 서비스·기간(이번 주/달/분기)·스프린트·미해결 이슈 교차 필터
  - 행 클릭 시 각 원본 화면(`/ops-notes/:id`, `/work-guides/:id`, `/tasks-mgmt/:id`, `/workflow`)으로 이동
  - 탭 전환으로 Q&A/마인드맵/온톨로지/기술동향 도구를 별도 라우팅 없이 인라인 임베드
- **URL 상태(D-029)**: `?tab=` · `q` · `service` · `kind` · `open` · `period` · `sprint` · `sort`/`dir` (탭 안 하위 화면은 로컬 상태). 새로고침·공유·뒤로가기에서 유지(`hooks/useUrlParams`, replace). 모달은 뒤로가기로 닫힌다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
