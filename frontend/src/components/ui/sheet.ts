/**
 * 시트(표) 공용 클래스 — DESIGN_SYSTEM §12.12.4 의 원천(D-261). 화면에서 머리글·칸 클래스를 따로 적지 않는다
 * (`scripts/ui/check_sheets.py` 가 지역 `const TH/TD` 정의를 막는다).
 *
 * - 엑셀형(대상 × 속성 — 클러스터·노드·지표): `SHEET_TD` — 한 줄 고정, 가운데 정렬.
 * - 게시판형(기록 목록 — 공지·이력·변경): `SHEET_TD_TOP` — 제목이 두 줄로 넘어가도 행 위가 맞는다.
 */
export const SHEET_TH = 'whitespace-nowrap border-b border-border bg-secondary/60 px-3 py-1.5 text-left text-xs font-medium text-muted-foreground';
export const SHEET_TD = 'border-b border-border px-3 py-1.5 align-middle text-sm';
export const SHEET_TD_TOP = 'border-b border-border px-3 py-1.5 align-top text-sm';
