// Excel 파일 데이터 색 — 셀 글자색·채우기·테두리는 xlsx 에 저장되는 사용자 데이터라 테마 토큰 대상이 아니다
// (docs/02-design/spreadsheet/PLAN.md §7). 이 파일만 .eslintrc.cjs HEX_ALLOWED_FILES 에 올린다.
export const XL_BLACK = '#000000';
export const XL_WHITE = '#FFFFFF';
/** HTML 붙여넣기의 이름 색 → hex */
export const XL_NAMED: Record<string, string> = {
  black: '#000000', white: '#FFFFFF', red: '#FF0000', yellow: '#FFFF00', blue: '#0000FF', green: '#008000',
};

/** 조건부 서식 기본 색 — Excel 기본 프리셋(연한 빨강 채우기·진한 빨강 글자 등)과 같은 값 */
export const XL_CF_PRESETS: { label: string; fill: string; color: string }[] = [
  { label: '연한 빨강 · 진한 빨강 글자', fill: '#FFC7CE', color: '#9C0006' },
  { label: '노랑 · 진한 노랑 글자', fill: '#FFEB9C', color: '#9C5700' },
  { label: '초록 · 진한 초록 글자', fill: '#C6EFCE', color: '#006100' },
  { label: '연한 빨강 채우기', fill: '#FFC7CE', color: '' },
  { label: '빨강 글자', fill: '', color: '#FF0000' },
];
export const XL_SCALE_LO = '#F8696B';
export const XL_SCALE_MID = '#FFEB84';
export const XL_SCALE_HI = '#63BE7B';
export const XL_BAR = '#638EC6';
/** 인쇄(PDF) — 새 창 HTML 의 격자선 색 */
export const XL_GRID = '#D4D4D4';
