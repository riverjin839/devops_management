// Excel 파일 데이터 색 — 셀 글자색·채우기·테두리는 xlsx 에 저장되는 사용자 데이터라 테마 토큰 대상이 아니다
// (docs/02-design/spreadsheet/PLAN.md §7). 이 파일만 .eslintrc.cjs HEX_ALLOWED_FILES 에 올린다.
export const XL_BLACK = '#000000';
export const XL_WHITE = '#FFFFFF';
/** HTML 붙여넣기의 이름 색 → hex */
export const XL_NAMED: Record<string, string> = {
  black: '#000000', white: '#FFFFFF', red: '#FF0000', yellow: '#FFFF00', blue: '#0000FF', green: '#008000',
};
