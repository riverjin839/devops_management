# 마인드맵 (`/mindmap`)

> 화면 명세 — 그룹 「지식 허브」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/MindMapPage.tsx` (SVG 캔버스를 자체 구현) + `components/mindmap/`(`MindMapCanvas`/`MindMapOutline`/`NodeEditor`/`TextInputDialog`, `layout.ts` 트리·배치 계산, `palette.ts` 노드 색)
- **목적 / UX**: 여러 개의 마인드맵을 만들고 각 맵 안에서 루트/자식 노드를 자유롭게 추가·배치해 개념 간 관계를 시각적으로 정리하는 화면. 마인드맵/트리/조직도 3가지 레이아웃, 노드 도형·색상·테두리 커스터마이즈, PNG/SVG 내보내기를 지원한다.
- **UI 구성**:
  - 좌측 사이드바: 마인드맵 목록(행은 `<button>`, 행 동작은 hover·키보드 포커스(`group-focus-within`)에서 보임 — 생성/이름변경/Confluence 링크(비우면 제거)/삭제). 이름 변경·링크 입력은 `TextInputDialog`, 삭제는 `ConfirmDialog`(native `prompt`/`confirm` 없음). 조회는 `isLoading → ErrorState → 빈 상태` 순서.
  - 우측 캔버스: 줌/팬/자동배치 툴바, 레이아웃 전환(마인드맵/트리/조직도), 커넥터 스타일(베지어/직선/꺾은선), PNG/SVG 내보내기, 키보드 단축키 도움말 패널, **"목록 보기"** 토글(개요 트리 `MindMapOutline` — `role="tree"`, 방향키 탐색·선택·편집, 선택은 localStorage). 휠 줌은 non-passive 리스너라 페이지가 함께 스크롤되지 않는다.
  - 노드 편집 모달(`NodeEditor`): 이름, 메모, 색상, 모양(8종 — 사각형·둥근 사각형·알약·원·마름모·육각형·평행사변형·구름), 테두리(실선·파선·점선), 크기(작게·보통·크게). 저장이 성공해야 닫히고, 비운 메모·색은 `null` 로 보내 해제한다.
- **Frontend**: `frontend/src/hooks/useMindMap.ts`의 `useMindMaps`, `useMindMap(id)`(탭이 보일 때 30초 refetch), `useCreateMindMap`, `useUpdateMindMap`, `useDeleteMindMap`, `useCreateNode`, `useUpdateNode`, `useDeleteNode`, `useBulkUpdatePositions` — 모두 TanStack Query 뮤테이션으로 `mindmapApi` 래핑, 실패는 `formatApiError` 토스트. 드래그로 노드 이동 시 800ms 디바운스 후 **움직인 노드만** `bulkUpdatePositions` 로 보내고, 언마운트·맵 전환 때 대기분을 flush 한다(캔버스·개요 `key={currentMap.id}`). 부모 추적(`getBranchColor`)은 방문 집합으로 순환을 끊는다.
- **Backend**: `GET/POST /api/v1/mindmaps/`, `GET/PUT/DELETE /api/v1/mindmaps/{map_id}`, `POST/PUT/DELETE /api/v1/mindmaps/{map_id}/nodes[/{node_id}]`, `PATCH /api/v1/mindmaps/{map_id}/nodes/positions` — `backend/app/routers/mindmap.py`. 수정은 보낸 필드만 반영하고 명시적 `null` 은 해제(`model_fields_set`), `title` 최소 1자. `parent_id` 는 같은 맵의 노드여야 하고 자기 자신·자손이면 422. 삭제는 감사 `mindmap.delete`·`mindmap.node.delete`. 쓰기 권한은 인증 + 테넌트 범위(12차 정책 유지). 테스트 `test_mindmap_round15.py`. 모델은 `backend/app/models/mindmap.py`의 `MindMap`/`MindMapNode`(`parent_id`로 트리, `x`/`y`로 좌표, `extra` JSONB에 모양/테두리/크기 저장).
- **핵심 기능**:
  - Insert·Ctrl+Enter(자식 추가)/Enter(형제 추가)/Delete·Backspace(삭제)/F2(수정)/방향키(인접 이동) 키보드 단축키 — **캔버스에 포커스가 있을 때만** 동작한다(모달·사이드바 입력은 가로채지 않음, Tab 은 가로채지 않음)
  - 노드 삭제는 자식 유무와 관계없이 항상 `ConfirmDialog` 를 거치고, 하위 트리 전체를 재귀적으로 함께 삭제(백엔드에서도 descendant 재귀 삭제)
  - 노드 드래그 위치를 디바운스 벌크 저장으로 서버에 영속화
  - PNG(2x 래스터)/SVG 내보내기(선택 핸들 제외하고 캡처)
- **15차 감사(2026-10-22, D-197·D-202·D-203·D-204·D-207·D-211·D-213·D-215·D-216)**: 단축키 범위를 캔버스로 좁혔다. 쓰기 실패를 알리고, 지운 값을 저장할 수 있게 했다. 조회 상태 3단, 움직인 노드만 저장, 개요 트리 대안, 순환 방지, 한국어 라벨, 생성 폼 라벨을 넣었다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
