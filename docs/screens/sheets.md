# 시트 목록 (`/sheets`)

> 화면 명세 — 그룹 「지식 허브」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/SheetsPage.tsx` · `components/sheets/SheetImportDialog.tsx`
- **목적 / UX**: Excel 과 같은 모양·동작의 시트 문서를 모아 보는 목록. xlsx/csv 를 가져와 바로 편집하고 다시 xlsx 로 내보낸다. 설계·목업은 `docs/02-design/spreadsheet/PLAN.md`.
- **UI 구성**: `PageShell`(허브) + `PageHeader`(가져오기 · 새 시트) → 검색(제목·파일 이름) + 「내 문서」·「호환 경고」 칩 → 표(제목·시트 수·셀 수·호환 경고 수·출처·수정자·수정일, 행 끝 xlsx 내보내기·삭제). 빈 상태는 `EmptyState`, 삭제는 `ConfirmDialog`(operator 이상 — `useCanOperate`).
- **가져오기 대화상자**: 파일 선택 → 미리 읽기(dry run) 보고서(시트별 셀·수식·병합 수 + 버려지는 기능 목록: 차트·그림·피벗·조건부 서식·데이터 유효성·메모 등) → 가져오기. `.xls`(옛 형식)는 415 로 「xlsx 로 저장해 다시 올리기」 사유 토스트.
- **Frontend**: `hooks/useSheets.ts` `useSheetList`·`useCreateSheet`·`useDeleteSheet` → `sheetsApi`.
- **Backend**: `GET/POST /api/v1/sheets`, `DELETE /api/v1/sheets/{id}`, `POST /api/v1/sheets/import`(multipart, `dry_run`), `GET /api/v1/sheets/{id}/export?format=xlsx|csv` — `routers/sheets.py` + `services/spreadsheet/xlsx_io.py`(openpyxl). 테넌트 공유 범위는 `sheet_docs.tenant_id`(`TENANT_SCOPED_TABLES`).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
