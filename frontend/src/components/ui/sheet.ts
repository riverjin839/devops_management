/**
 * 시트(표) 공용 클래스 — DESIGN_SYSTEM §12.12.4 의 원천(D-267). 화면에서 머리글·칸 클래스를 따로 적지 않는다
 * (`scripts/ui/check_sheets.py` 가 지역 `const TH/TD` 정의를 막는다).
 *
 * - 엑셀형(대상 × 속성 — 클러스터·노드·지표): `SHEET_TD` — 한 줄 고정, 가운데 정렬.
 * - 게시판형(기록 목록 — 공지·이력·변경): `SHEET_TD_TOP` — 제목이 두 줄로 넘어가도 행 위가 맞는다.
 *
 * 행 사이 3px 공백·행 바탕·hover 는 `index.css` 「시트 행 간격」이 `sheet-cell` 표식으로 표를 찾아 입힌다(D-295) —
 * 표마다 `border-separate` 를 적지 않는다. 칸에 행 구분선(`border-b`)을 두지 않는다.
 */
export const SHEET_TH = 'sheet-cell whitespace-nowrap border-b border-border bg-secondary/60 px-3 py-1.5 text-left text-xs font-semibold text-foreground';
export const SHEET_TD = 'sheet-cell px-3 py-1.5 align-middle text-sm';
export const SHEET_TD_TOP = 'sheet-cell px-3 py-1.5 align-top text-sm';
