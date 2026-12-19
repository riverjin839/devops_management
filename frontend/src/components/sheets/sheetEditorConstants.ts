export const FORMATS: [string, string][] = [
  ['일반', ''], ['숫자', '#,##0'], ['숫자 (소수 2자리)', '#,##0.00'], ['통화', '₩#,##0'],
  ['회계', '_-₩* #,##0_-;-₩* #,##0_-;_-₩* "-"_-;_-@_-'], ['백분율', '0%'], ['백분율 (소수 2자리)', '0.00%'],
  ['날짜', 'yyyy-mm-dd'], ['날짜 시간', 'yyyy-mm-dd hh:mm'], ['시간', 'hh:mm:ss'], ['지수', '0.00E+00'], ['텍스트', '@'],
];
export const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36];
export const MAX_COPY_CELLS = 200_000;

export const TB_BTN = 'inline-flex h-7 w-7 items-center justify-center rounded-xl text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40';
export const TB_ON = 'bg-secondary text-primary';
export const TB_SELECT = 'h-7 rounded-xl border border-border bg-card px-1.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export const ctrl = (e: React.KeyboardEvent | KeyboardEvent) => e.ctrlKey || e.metaKey;
