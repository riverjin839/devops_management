# 명령어 등록 / 수정 (`/commands/new`, `/commands/:id/edit`)

> 화면 명세 — 그룹 「DevOps — Playbook / Batch Job / 명령어」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/CommandFormPage.tsx` (내부 `CommandForm` 컴포넌트, `components/common/ConfluenceUrlInput`)
- **목적 / UX**: `/commands` 목록에서 진입해 명령어 항목을 상세 입력 폼으로 신규 등록하거나 수정한다. 카테고리·중요도·명령어 본문·의미·주의사항·예시·태그·Confluence 링크까지 구조화된 필드로 입력받는다.
- **UI 구성**:
  - `ClusterSidebar` 미사용.
  - sticky 상단 바: 뒤로가기(`/commands`) + "명령어 수정"/"새 명령어" 라벨.
  - 카드 폼: 카테고리/중요도/상단고정 3열, 명령어(필수, textarea, monospace), 의미, 주의사항, 예시(선택, monospace), 태그(쉼표 구분), `ConfluenceUrlInput`, 하단 취소/저장 버튼.
  - 수정 모드는 단건 fetch 엔드포인트 대신 `/commands` 목록 쿼리 캐시에서 `id`로 항목을 찾아 초기값 구성(전용 detail fetch 없음).
- **Frontend**: `useCommands()`(목록 캐시 재활용, edit 모드에서 `listData.data.find(id)`로 initial 값 도출), `useCreateCommand`, `useUpdateCommand`(`hooks/useCommands.ts`). `useToast`로 저장 성공/실패 알림, `formatApiError`로 에러 메시지 정규화. 로컬 state로 각 폼 필드(`category`, `command`, `description`, `caution`, `examples`, `tags`, `importance`, `pinned`, `confluenceUrl`) 및 `error` 관리.
- **Backend**: 신규 등록 시 `POST /api/v1/commands`, 수정 시 `PUT /api/v1/commands/{id}`(둘 다 `require_operator`) — `backend/app/routers/commands.py`. 별도의 `GET /api/v1/commands/{id}` 단건 조회 엔드포인트가 존재하지만 이 화면에서는 사용하지 않고 목록 쿼리 캐시를 재사용한다. 모델은 `CommandsPage`와 동일한 `backend/app/models/command_entry.py`(`CommandEntry`).
- **핵심 기능**:
  - 필수 필드(`command`) 미입력 시 클라이언트 사이드 유효성 검사 후 저장 차단
  - 저장 성공 시 토스트 알림 후 `/commands` 목록으로 자동 복귀
  - 수정 모드에서 목록 로딩 중/대상 없음 상태를 각각 별도 안내 문구로 표시
  - 신규/수정 공통 폼 컴포넌트(`CommandForm`) 재사용으로 로직 중복 최소화
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
