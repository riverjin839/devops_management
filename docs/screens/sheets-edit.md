# 시트 편집 (`/sheets/:id`)

> 화면 명세 — 그룹 「지식 허브」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/SheetEditorPage.tsx` · `components/sheets/`(`SheetEditor` 상태 표시줄·편집 로직 — 도구 모음 `SheetToolbar`·이름 상자·수식 입력줄 `SheetFormulaBar`·시트 탭 `SheetTabBar`·상황 메뉴 `SheetContextMenus` / `SheetGrid` 가상 스크롤 격자 / `store.ts` 통합 문서 상태·실행 취소 / `engine.ts` 수식 재계산 / `functions.ts` 라이브러리에 빠진 함수·배열 연산 / `addr.ts` A1 참조·수식 참조 이동 / `clipboard.ts` Excel ↔ PEP 복사·붙여넣기 / `SheetVersionsDialog`)
- **목적 / UX**: Excel 배치 그대로 — 도구 모음(실행 취소·글자 크기·굵게·기울임·밑줄·취소선·글자색·채우기·정렬·줄 바꿈·병합·표시 형식·소수 자릿수·테두리·정렬·틀 고정·Σ·지우기) → 이름 상자 + `fx` 수식 입력줄 → 격자(열 A·B·C / 행 1·2·3, 열 너비·행 높이 끌기·두 번 눌러 맞춤) → 시트 탭(추가·이름 바꾸기·숨기기·순서·삭제) + 상태 표시줄(평균·개수·합계, 순환 참조 경고).
- **편집 동작**: 방향키·Tab·Enter·Shift 범위·Ctrl+방향키 끝 이동·Ctrl+A·F2·Delete·Ctrl+Z/Y·Ctrl+B/I/U·Ctrl+D/R 채우기, 행·열 삽입/삭제 시 수식 참조 자동 조정, 시트 이름 변경 시 다른 시트 수식 참조도 함께 바뀜. 클립보드는 TSV + HTML 표(서식 포함)로 Excel 과 주고받는다.
- **수식**: `fast-formula-parser`(MIT) + `functions.ts` 보강 — 라이브러리가 비워 둔 함수(MAX·MIN·MATCH·CHOOSE·SUBSTITUTE·LARGE·MEDIAN·STDEV.S·PERCENTILE·RANK 등)와 없는 함수(COUNTA·UPPER·VALUE·OFFSET·INDIRECT·XMATCH·SUBTOTAL·TEXTBEFORE/AFTER·UNIQUE·FILTER·SORT·SORTBY·SEQUENCE·LET)를 채운다. 범위끼리 연산(`A1:A5*2`·`(A>1)*(B="a")`·`IF(범위=…)`)은 칸마다 계산한다. 여러 칸 결과는 넘쳐 채우기 없이 첫 값만 보인다(hover 사유). MAP·LAMBDA 는 없다. 통합 문서 전체 재계산(시트 간 참조·순환 감지). 지원하지 않는 함수는 파일에 저장돼 있던 마지막 값을 보이고 hover 로 사유.
- **셀 바탕**: 테마를 따른다(다크·유화 테마에서 흰 종이로 바꾸지 않음). 사용자가 지정한 글자색·채우기는 xlsx 데이터라 그대로 보존·표시.
- **2·3단계**: 채우기 핸들·자동 필터·셀 서식(Ctrl+1)·행/열 숨기기·값만 붙여넣기·조건부 서식·데이터 유효성(목록)·메모·찾기/바꾸기·이름 관리자(이름 상자)·인쇄 영역/인쇄·차트(Recharts 층 — `SheetPanels`)·피벗(새 시트)·PEP 데이터(`GET /sheets/sources/{kind}`)·`=PEP.PROM`(`POST /sheets/prom`, `promCache`)·범위 링크 `?sheet=&range=`. 모달은 `SheetDialogs.tsx`, 비모달 층은 `SheetPanels.tsx`. 함께 편집 `collab.ts` — WebSocket `/sheets/{id}/collab`(Yjs 중계), 다른 사람 커서, 각자 자기 변경만 저장(연결 중 409 는 현재 버전 위에 재저장). 「버전」 → 「비교」 = `GET /sheets/{id}/versions/{v}/diff`.
- **저장**: 편집 1.5초 뒤 자동 저장(`PUT /sheets/{id}/content`, `base_version`). 다른 사람이 먼저 저장했으면 409 → 「새로 불러오기」 + 수정자 이름 토스트(한 사람 저장 + 충돌 알림). 저장마다 버전 스냅샷(최근 50개) — 「버전」 대화상자에서 복원.
- **Frontend**: `hooks/useSheets.ts` `useSheetDoc`(staleTime ∞ — 편집 중 다시 받지 않음)·`useRenameSheet` → `sheetsApi.get/save/update/versions/restore/importFile(target_id)/exportFile`.
- **Backend**: `GET/PATCH /api/v1/sheets/{id}`, `PUT /api/v1/sheets/{id}/content`, `GET /api/v1/sheets/{id}/versions`, `POST /api/v1/sheets/{id}/versions/{v}/restore`, `POST /api/v1/sheets/import`(`target_id` = 이 문서에 덮어 가져오기) — `routers/sheets.py`, 검증 `services/spreadsheet/model.py`(시트 50개·시트당 셀 100만·업로드 20MB). 모델 `models/sheet.py` `SheetDoc`/`SheetTab`/`SheetVersion`. 테스트 `tests/test_sheets.py`.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
