// 시트 도구의 계산부 — 조건부 서식 규칙 이름, 피벗 집계, 차트 종류. 화면(SheetDialogs)과 분리(fast refresh).
import type { SheetCellValue, SheetChart, SheetCond } from '@/types';
import { cellKey, parseRangeA1 } from './addr';
import { cellValue, type Computed } from './engine';
import type { WorkTab } from './model';

export const PEER_BG = ['bg-chart-1', 'bg-chart-2', 'bg-chart-3', 'bg-chart-4', 'bg-chart-5', 'bg-chart-6', 'bg-chart-7', 'bg-chart-8'];
export const peerBg = (color: number) => PEER_BG[Math.abs(color) % 8];


export const OPS: [NonNullable<SheetCond['op']>, string][] = [
  ['gt', '보다 큼'], ['lt', '보다 작음'], ['ge', '크거나 같음'], ['le', '작거나 같음'], ['eq', '같음'], ['ne', '같지 않음'], ['between', '사이'], ['notbetween', '사이 아님'],
];
export const COND_KIND: [SheetCond['kind'], string][] = [['cell', '셀 값'], ['text', '텍스트 포함'], ['dup', '중복 값'], ['scale', '색조'], ['bar', '데이터 막대']];

export const condLabel = (c: SheetCond) => {
  if (c.kind === 'cell') return `${OPS.find(([o]) => o === c.op)?.[1] ?? ''} ${c.a ?? ''}${c.b ? ` ~ ${c.b}` : ''}`;
  if (c.kind === 'text') return `"${c.a ?? ''}" 포함`;
  return COND_KIND.find(([k]) => k === c.kind)?.[1] ?? c.kind;
};

export type PivotAgg = 'sum' | 'count' | 'avg' | 'max' | 'min';
export const AGGS: [PivotAgg, string][] = [['sum', '합계'], ['count', '개수'], ['avg', '평균'], ['max', '최대'], ['min', '최소']];
export interface PivotSpec { rows: number; cols: number | null; value: number; agg: PivotAgg }

/** 피벗 계산 — 첫 행을 머리글로 보고 (행 필드 × 열 필드) 로 값 필드를 집계한다. */
export function pivot(data: (SheetCellValue | null)[][], spec: PivotSpec): (SheetCellValue | null)[][] {
  const [head, ...body] = data;
  const key = (v: SheetCellValue | null) => (v === null || v === '' ? '(빈 칸)' : String(v));
  const rowKeys: string[] = [];
  const colKeys: string[] = [];
  const acc = new Map<string, number[]>();
  for (const row of body) {
    const rk = key(row[spec.rows] ?? null);
    const ck = spec.cols === null ? '' : key(row[spec.cols] ?? null);
    if (!rowKeys.includes(rk)) rowKeys.push(rk);
    if (!colKeys.includes(ck)) colKeys.push(ck);
    const v = row[spec.value];
    const list = acc.get(`${rk}\u0000${ck}`) ?? [];
    if (spec.agg === 'count') { if (v !== null && v !== '') list.push(1); } else if (typeof v === 'number') list.push(v);
    acc.set(`${rk}\u0000${ck}`, list);
  }
  const reduce = (xs: number[] | undefined): number | null => {
    if (!xs || !xs.length) return spec.agg === 'count' || spec.agg === 'sum' ? 0 : null;
    switch (spec.agg) {
      case 'sum': case 'count': return xs.reduce((a, b) => a + b, 0);
      case 'avg': return xs.reduce((a, b) => a + b, 0) / xs.length;
      case 'max': return Math.max(...xs);
      case 'min': return Math.min(...xs);
      default: return null;
    }
  };
  const sortKeys = (ks: string[]) => ks.sort((a, b) => a.localeCompare(b, 'ko', { numeric: true }));
  sortKeys(rowKeys);
  sortKeys(colKeys);
  const aggName = AGGS.find(([a]) => a === spec.agg)?.[1] ?? '';
  const title = `${aggName} : ${key(head[spec.value] ?? null)}`;
  const out: (SheetCellValue | null)[][] = [];
  out.push([spec.cols === null ? key(head[spec.rows] ?? null) : title, ...(spec.cols === null ? [title] : colKeys), ...(spec.cols === null ? [] : ['총합계'])]);
  for (const rk of rowKeys) {
    const cells = colKeys.map((ck) => reduce(acc.get(`${rk}\u0000${ck}`)));
    const all = colKeys.flatMap((ck) => acc.get(`${rk}\u0000${ck}`) ?? []);
    out.push([rk, ...cells, ...(spec.cols === null ? [] : [reduce(all)])]);
  }
  const totals = colKeys.map((ck) => reduce(rowKeys.flatMap((rk) => acc.get(`${rk}\u0000${ck}`) ?? [])));
  const grand = reduce([...acc.values()].flat());
  out.push(['총합계', ...totals, ...(spec.cols === null ? [] : [grand])]);
  return out;
}

export const CHART_KINDS: [SheetChart['kind'], string][] = [['col', '세로 막대'], ['bar', '가로 막대'], ['line', '꺾은선'], ['area', '영역'], ['pie', '원형'], ['scatter', '분산형']];


/** 범위 → 차트 데이터. 첫 행이 글자면 계열 이름, 첫 열이 글자면 항목 이름. */
export function chartData(tab: WorkTab, computed: Map<number, Computed> | undefined, range: string) {
  const rg = parseRangeA1(range);
  if (!rg) return { rows: [] as Record<string, SheetCellValue | null>[], series: [] as string[], cat: '항목' };
  const val = (r: number, c: number) => cellValue(tab.cells.get(cellKey(r, c)), computed).v;
  const r1 = Math.min(rg.r1, rg.r0 + 500);
  const c1 = Math.min(rg.c1, rg.c0 + 8);
  const headed = rg.r1 > rg.r0 && Array.from({ length: c1 - rg.c0 + 1 }, (_, k) => val(rg.r0, rg.c0 + k)).some((v) => typeof v === 'string');
  const labeled = c1 > rg.c0 && Array.from({ length: r1 - rg.r0 }, (_, k) => val(rg.r0 + 1 + k, rg.c0)).some((v) => typeof v === 'string');
  const firstData = headed ? rg.r0 + 1 : rg.r0;
  const firstCol = labeled ? rg.c0 + 1 : rg.c0;
  const series = Array.from({ length: c1 - firstCol + 1 }, (_, k) => String((headed ? val(rg.r0, firstCol + k) : null) ?? `계열${k + 1}`));
  const cat = labeled && headed ? String(val(rg.r0, rg.c0) ?? '항목') : '항목';
  const rows: Record<string, SheetCellValue | null>[] = [];
  for (let r = firstData; r <= r1; r += 1) {
    const row: Record<string, SheetCellValue | null> = { [cat]: labeled ? val(r, rg.c0) : r - firstData + 1 };
    series.forEach((s, k) => { const v = val(r, firstCol + k); row[s] = typeof v === 'number' ? v : null; });
    rows.push(row);
  }
  return { rows, series, cat };
}

