# 주요 명령어 모음 목록 (`/commands`)

> 화면 명세 — 그룹 「DevOps — Playbook / Batch Job / 명령어」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/CommandsPage.tsx` (+ `components/commands/CommandsTable.tsx`, `components/common/ConfirmDialog`)
- **목적 / UX**: 자주 쓰는 kubectl/helm/docker/ansible 등 CLI 한 줄을 의미·주의사항·중요도(정보~치명)와 함께 기록해두는 운영 레퍼런스 라이브러리. 파괴적 명령(critical)은 시각적으로 강조되어 실수 방지에 도움을 준다. 클러스터 종속 화면이 아니라 전역 지식 목록이다.
- **UI 구성**:
  - `ClusterSidebar` 미사용 — 클러스터와 무관한 전역 목록 화면.
  - 헤더 + "새 명령어" 버튼(`/commands/new`로 이동).
  - `MacCard`(필터 바): 검색창(명령어/의미/주의사항/태그), 카테고리 드롭다운(등록된 항목에서 동적 추출), 중요도 드롭다운, 총 건수 표시.
  - `MacCard`(리스트, `bodyPadding="p-0"`): `CommandsTable` — 인라인 수정/생성/삭제/pin 토글 지원, 행 클릭 시 `/commands/{id}/edit`으로 이동해 상세 폼 오픈.
  - 삭제 시 `ConfirmDialog`.
- **Frontend**: `useCommands(queryParams)`, `useDeleteCommand`, `useUpdateCommand`, `useCreateCommand`(모두 `hooks/useCommands.ts`, TanStack Query). 로컬 state: `search`, `filterCategory`, `filterImportance`, `confirmDelete`. `queryParams`를 `useMemo`로 구성해 `commandsApi.list({q, category, importance})` 호출(테이블 인라인 편집은 `updateInline.mutate`/`createInline.mutate`로 즉시 반영).
- **Backend**: `GET /api/v1/commands`(검색/카테고리/중요도 필터, `q`는 command/description/caution/tags/category ILIKE), `POST /api/v1/commands`(`require_operator`), `PUT /api/v1/commands/{id}`(`require_operator`), `DELETE /api/v1/commands/{id}`(`require_operator`) — `backend/app/routers/commands.py`. 목록은 pinned → importance(critical 우선) → sort_order → updated_at 순으로 파이썬에서 재정렬(`_IMPORTANCE_RANK`). 모델: `backend/app/models/command_entry.py`(`CommandEntry`, PK는 UUID 문자열, `importance`/`pinned`/`sort_order`/`confluence_url` 필드 포함).
- **핵심 기능**:
  - 텍스트 검색 + 카테고리/중요도 필터 조합
  - 중요도별 색상 구분(info/low/medium/high/critical), critical은 경고 아이콘과 함께 강조
  - 상단 고정(pinned) 토글로 자주 쓰는 명령을 목록 최상단에 유지
  - 테이블에서 바로 인라인 수정/신규 추가 가능(폼 페이지 이동 없이)
  - Confluence 문서 링크 연결(`confluenceUrl`)로 상세 문서 참조
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
