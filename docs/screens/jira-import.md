# Jira Excel 가져오기 (`/jira-import`)

> 화면 명세 — 그룹 「업무 관리 그룹 — 업무 관리 게시판 / 스프린트 / 워크플로우」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/JiraExcelImportPage.tsx`
- **목적 / UX**: Jira에서 내보낸 이슈 목록 Excel(.xlsx/.xls)을 업로드하거나, 표를 그대로 복사해 붙여넣어 테이블로 미리보고, 담당자(Assignee, "이름 회사" 형식)를 PEP에 등록된 담당자와 자동 매칭해 확인한 뒤 **"업무 관리에 저장"** 버튼으로 PEP 업무 관리 게시판(work_items)에 실제로 매핑 저장하는 화면. 저장 전까지는 미리보기(서버에 남지 않음).
- **UI 구성**:
  - 헤더 우측 `ViewModeBar`로 "파일 업로드" ↔ "붙여넣기" 모드 전환. 미리보기가 성공(`status: 'ok'`, 1건 이상)하면 그 옆에 **"업무 관리에 저장"** 버튼이 나타난다(`require_operator` — viewer 는 `useCanOperate` 로 비활성 + 사유).
  - **2단계 저장**: "업무 관리에 저장" → 먼저 dry-run 결과 표(행별 생성/갱신/건너뜀/오류 + 바뀌는 필드 전·후, 체크박스로 적용 대상 선택) → `ConfirmDialog`("기존 업무 N건의 필드를 바꿉니다") → 체크한 키만 적용(`onlyKeys`). 표 위에 **공유 범위** 선택(`TenantScopeSelect` — 소속 테넌트가 여러 개면 선택 필수).
  - 저장 결과 배너: 생성/갱신/스킵 건수와 "업무 관리 게시판에서 보기"(`/tasks-mgmt`) 링크. 오류가 있으면 `status-warning` "일부 실패 N건" 배너, 중복 키·행 잘림(`truncated`)도 표시한다. 오류·저장 실패 배너는 `role="alert"`.
  - 파일 업로드 모드: 파일 선택 버튼(.xlsx/.xlsm/.xls — 입력은 `sr-only` 라 Tab 으로 도달, 라벨에 포커스 링), 로딩 스피너, 파일명, 결과 요약 배지(총 건수/담당자 매칭/미매칭, 중복 키·2000행 잘림 안내), 초기화 버튼, 에러 메시지.
  - 붙여넣기 모드: 사용법 안내(Ctrl+C/Ctrl+V/Ctrl+Enter) + `<textarea>`(TSV 붙여넣기) + "가져오기" 버튼, 나머지 요약 배지/초기화/에러는 파일 모드와 공유(`ImportSummaryBadges`).
  - 결과 테이블: 키(Jira 링크)/요약/유형/상태/담당자(매칭 여부 아이콘)/생성일(날짜만)/해결일/마감일/환경/설명 — 원문 헤더는 `title`, 빈 셀은 `—`.
- **Frontend**: 전용 TanStack Query hook 없이 `jiraApi.importExcel(file)` / `jiraApi.importPaste(text)` / `jiraApi.importExcelSave({ rows, dryRun, onlyKeys, tenantId })`(구 `importSaveToBoard(rows, tenantId)` 는 업무 화면 `JiraImportModal` 엑셀 탭이 사용 — 같은 공유 범위 선택)를 로컬 `useState`(mode/loading/error/result/saving/saveError/saveResult)와 함께 직접 호출(파일은 FormData multipart, 붙여넣기·저장은 JSON body, 모두 timeout 2분). 저장은 파일을 다시 읽지 않고 이미 미리보기로 받아둔 `result.rows`(`JiraExcelRow[]`)를 그대로 되돌려 보낸다.
- **Backend**: `POST /api/v1/jira/import/excel`(파일), `POST /api/v1/jira/import/paste`(붙여넣은 TSV 텍스트, `JiraExcelPasteRequest{text}`) — 둘 다 `backend/app/routers/jira.py`의 공용 헬퍼 `_extract_jira_rows(tables, db)`로 수렴(표 목록에서 헤더를 찾아 `assigneeRaw`→이름 추출, PEP 담당자 마스터와 매칭해 `assigneeMatched`/`assigneeName` 계산, `environment`/`description`은 `_strip_inline_html()`로 HTML 태그 제거). 응답 타입은 둘 다 `JiraExcelImportResult`(`total`, `matched`, `rows: JiraExcelRow[]`). **저장**은 `POST /api/v1/jira/import/excel/save`(`JiraExcelSaveRequest{rows, dry_run, only_keys, tenant_id}`, `require_operator`) — 라이브 JQL 가져오기(`POST /jira/import`)와 달리 `jira_issue_id`가 없으므로 **`jira_issue_key`로 dedup**해 기존 work_item을 갱신하거나 새로 생성(`type`은 `jira_service.map_issue_type()` 재사용, `kanban_status`는 상태명 텍스트 매칭 `_map_excel_status_to_kanban()`, `category="Jira"` 고정, `jira_watchers`에 저장한 사용자 추가). 응답은 `JiraExcelSaveResult`(`JiraImportResult` 필드 + `dry_run`·`truncated`·`warnings`·`tenant_id`, `items[]` 행별 `action`·`changes[{field,label,before,after}]`·`error`, 상한 200). 규칙:
  - **테넌트 범위**: 사용자에게 보이지 않는 기존 항목(`work_item_visible`)은 갱신하지 않고 행 오류("다른 공유 범위의 항목과 키가 겹칩니다"). 새 항목은 `tenant_id`(`ensure_assignable`) → 비우면 소속 테넌트 1개일 때 그 테넌트, 0개면 전체 공유, 여러 개면 422. 라이브 `POST /jira/import` 도 범위를 지키되, 다중 테넌트 사용자가 `tenant_id` 를 보내지 않으면 아직 전체 공유로 만든다(라이브 화면에 범위 선택이 없음 — 후속).
  - **덮어쓰기**: 빈 셀은 기존 값 유지, 본문(`content`)·칸반 상태는 기존 값이 비었을 때만 채운다. `jira_url` 은 요청 값을 무시하고 서버 `base_url` + `/browse/{key}` 로 다시 만든다(키 형식 정규식 — 어긋나면 행 오류).
  - **원자성·상한**: 행마다 savepoint(실패 행만 롤백), 요청 안 중복 키는 첫 행만(나머지 경고). 파일 10MB·붙여넣기 2MB·2000행 초과는 413, 미리보기 응답에 `truncated`·`duplicates`. 세 핸들러는 동기 `def`(스레드풀). 감사 `details.keys`(앞 200). 테스트 `test_jira_excel_round15.py`.
- **핵심 기능**:
  - .xlsx/.xlsm/.xls 업로드 또는 표 복사·붙여넣기(TSV) → 서버 파싱 → 테이블 미리보기
  - **"업무 관리에 저장"** — 미리보기 행을 실제 work_items로 upsert(`jira_issue_key` dedup), 결과 배너 + 업무 관리 게시판 바로가기
  - 헤더 행이 1행이 아니어도(제목행/빈 행이 위에 끼어 있어도) 표마다 최대 5행까지 순서대로 `Key`/`Summary` 헤더 후보를 탐색해 자동 인식(`_EXCEL_HEADER_SCAN_ROWS`)
  - Jira의 HTML 기반 "가짜 .xls" 내보내기는 문서 안에 여러 `<table>`(요약 표 + 실제 이슈 표, 또는 레이아웃용 표에 중첩된 이슈 표)이 있을 수 있어 **모든 표를 스택 기반으로 분리 추출**한 뒤 순서대로 Key/Summary 헤더를 가진 첫 표를 사용 — 어떤 표에서도 못 찾으면 표별로 스캔한 행 후보를 에러 메시지에 그대로 노출
  - Description/Environment 셀에 이스케이프된 HTML(`&lt;p dir="auto"&gt;...`)이 그대로 텍스트로 노출되던 문제 — 태그를 제거하고 순수 텍스트만 표시(`_strip_inline_html()`)
  - Created 는 시간 없이 날짜만 표시(`_excel_date_only()` — HTML 텍스트 날짜/네이티브 Excel 날짜 셀 모두 파싱)
  - 담당자 이름 자동 추출 + PEP 등록 담당자와 매칭(매칭 성공/실패 아이콘 구분, 실패 시 원본 텍스트 tooltip)
  - Jira Key에 원본 이슈 링크(`jiraUrl`) 제공(있는 경우)
  - 총 건수 대비 매칭/미매칭 건수 요약 배지
- **15차 감사(2026-10-22, D-217·D-218·D-220~D-223·D-234)**: 테넌트 범위 우회·확인 없는 덮어쓰기·부분 실패 오보·이벤트 루프 차단·`javascript:` 링크·viewer 게이팅을 고쳤다. `<kbd>` 는 `text-xs`, 표 폭은 클래스(`table-fixed`)다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
