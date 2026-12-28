// 2단계 기능의 계산부 — 조건부 서식 판정, 자동 필터로 숨는 행, 목록 유효성 항목, 찾기.
// 화면(SheetEditor·SheetGrid)과 분리해 둔다 — 같은 규칙을 backend xlsx_extras 가 내보낼 때 쓴다.
import type { SheetCellValue, SheetCheck, SheetCond, SheetFilter } from '@/types';
import { cellKey, inRangeA1, parseRangeA1, type Range } from './addr';
import { cellValue, type Computed } from './engine';
import { XL_BAR, XL_BLACK } from './excelColors';
import { displayOf, filterKey, type WorkTab } from './model';

const HEX = /^#[0-9A-Fa-f]{6}$/;

function cmpVal(v: SheetCellValue | null, raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const n = Number(raw);
  if (raw.trim() !== '' && !Number.isNaN(n)) return typeof v === 'number' ? v - n : null;
  const a = String(v ?? '').toLowerCase();
  const b = raw.toLowerCase();
  return a === b ? 0 : a < b ? -1 : 1;
}

export function condMatches(rule: SheetCond, v: SheetCellValue | null): boolean {
  if (rule.kind === 'text') return !!rule.a && String(v ?? '').toLowerCase().includes(rule.a.toLowerCase());
  if (rule.kind !== 'cell' || v === null || v === '') return false;
  const x = cmpVal(v, rule.a);
  if (x === null) return false;
  const y = cmpVal(v, rule.b);
  switch (rule.op) {
    case 'gt': return x > 0;
    case 'lt': return x < 0;
    case 'ge': return x >= 0;
    case 'le': return x <= 0;
    case 'eq': return x === 0;
    case 'ne': return x !== 0;
    case 'between': return y !== null && x >= 0 && y <= 0;
    case 'notbetween': return y !== null && !(x >= 0 && y <= 0);
    default: return false;
  }
}

function mix(a: string, b: string, t: number): string {
  const p = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  const ch = [0, 1, 2].map((i) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * t).toString(16).padStart(2, '0'));
  return `#${ch.join('')}`;
}

export interface CondResult { css: string; classOf: Map<number, string> }

/** 시트의 조건부 서식을 판정해 칸별 클래스와 그 CSS 를 만든다(문서 단위 <style> — 셀 색은 사용자 데이터). */
export function evalConds(scope: string, tab: WorkTab, computed: Map<number, Computed> | undefined): CondResult {
  const conds = tab.extras.conds ?? [];
  const classOf = new Map<number, string>();
  if (!conds.length) return { css: '', classOf };
  const decl = new Map<number, string[]>();
  const fixed = new Set<number>(); // 값 규칙(채우기·글자색)이 이미 정해진 칸 — 앞 규칙이 우선
  const add = (k: number, d: string) => { const cur = decl.get(k) ?? []; cur.push(d); decl.set(k, cur); };
  for (const rule of conds) {
    const rg = parseRangeA1(rule.range);
    if (!rg) continue;
    const cells: { k: number; v: SheetCellValue | null }[] = [];
    for (const cell of tab.cells.values()) {
      if (cell.r < rg.r0 || cell.r > rg.r1 || cell.c < rg.c0 || cell.c > rg.c1) continue;
      const res = cellValue(cell, computed);
      if (res.err) continue;
      cells.push({ k: cellKey(cell.r, cell.c), v: res.v });
    }
    if (rule.kind === 'scale' || rule.kind === 'bar') {
      const nums = cells.filter((x) => typeof x.v === 'number') as { k: number; v: number }[];
      if (!nums.length) continue;
      const lo = Math.min(...nums.map((x) => x.v));
      const hi = Math.max(...nums.map((x) => x.v));
      for (const { k, v } of nums) {
        const t = hi === lo ? 1 : (v - lo) / (hi - lo);
        if (rule.kind === 'bar') {
          const color = HEX.test(rule.bar ?? '') ? rule.bar : XL_BAR;
          const pct = Math.max(4, Math.round(t * 100));
          add(k, `background-image:linear-gradient(90deg,${color}99 0,${color}99 ${pct}%,transparent ${pct}%)`);
        } else if (HEX.test(rule.lo ?? '') && HEX.test(rule.hi ?? '')) {
          const mid = HEX.test(rule.mid ?? '') ? rule.mid as string : null;
          const c = mid ? (t < 0.5 ? mix(rule.lo as string, mid, t * 2) : mix(mid, rule.hi as string, (t - 0.5) * 2)) : mix(rule.lo as string, rule.hi as string, t);
          if (!fixed.has(k)) add(k, `background-color:${c};color:${XL_BLACK}`);
        }
      }
      continue;
    }
    let hits = cells;
    if (rule.kind === 'dup') {
      const count = new Map<string, number>();
      for (const x of cells) if (x.v !== null && x.v !== '') count.set(filterKey(x.v).toLowerCase(), (count.get(filterKey(x.v).toLowerCase()) ?? 0) + 1);
      hits = cells.filter((x) => (count.get(filterKey(x.v).toLowerCase()) ?? 0) > 1);
    } else {
      hits = cells.filter((x) => condMatches(rule, x.v));
    }
    for (const { k } of hits) {
      if (fixed.has(k)) continue;
      fixed.add(k);
      if (HEX.test(rule.fill ?? '')) add(k, `background-color:${rule.fill};${HEX.test(rule.color ?? '') ? '' : `color:${XL_BLACK}`}`);
      if (HEX.test(rule.color ?? '')) add(k, `color:${rule.color}`);
    }
  }
  const byCss = new Map<string, string>();
  const css: string[] = [];
  for (const [k, ds] of decl) {
    const body = ds.join(';');
    let cls = byCss.get(body);
    if (!cls) {
      cls = `xcf-${byCss.size}`;
      byCss.set(body, cls);
      css.push(`.${scope} .${cls}{${body}}`);
    }
    classOf.set(k, cls);
  }
  return { css: css.join('\n'), classOf };
}

/** 자동 필터에 걸러져 숨는 행 */
export function filterHiddenRows(filter: SheetFilter | null | undefined, tab: WorkTab, computed: Map<number, Computed> | undefined): Set<number> {
  const out = new Set<number>();
  const rg = filter ? parseRangeA1(filter.range) : null;
  const rules = filter?.rules.filter((r) => r.values) ?? [];
  if (!rg || !rules.length) return out;
  const allowed = rules.map((r) => ({ c: rg.c0 + r.col, set: new Set(r.values.map(String)) }));
  for (let r = rg.r0 + 1; r <= rg.r1; r += 1) {
    for (const { c, set } of allowed) {
      const v = cellValue(tab.cells.get(cellKey(r, c)), computed).v;
      if (!set.has(filterKey(v))) { out.add(r); break; }
    }
  }
  return out;
}

/** 필터 목록에 보일 값 — 열의 고유 값(키 + 화면 글자) */
export function filterChoices(filter: SheetFilter, col: number, tab: WorkTab, computed: Map<number, Computed> | undefined) {
  const rg = parseRangeA1(filter.range);
  const seen = new Map<string, string>();
  if (!rg) return [];
  const c = rg.c0 + col;
  for (let r = rg.r0 + 1; r <= rg.r1 && seen.size < 2000; r += 1) {
    const cell = tab.cells.get(cellKey(r, c));
    const res = cellValue(cell, computed);
    const key = filterKey(res.v);
    if (!seen.has(key)) seen.set(key, key === '' ? '(빈 칸)' : displayOf(res, cell?.s !== undefined ? tab.styles[cell.s] : undefined));
  }
  return [...seen.entries()].sort((a, b) => (a[0] === '' ? 1 : b[0] === '' ? -1 : a[1].localeCompare(b[1], 'ko', { numeric: true })))
    .map(([key, label]) => ({ key, label }));
}

/** 칸에 걸린 목록 유효성 */
export const checkAt = (tab: WorkTab, r: number, c: number): SheetCheck | undefined =>
  tab.extras.checks?.find((x) => inRangeA1(x.range, r, c));

/** 목록 항목 — items 또는 source 범위(같은 시트 "A1:A9", 다른 시트 "목록!$A$1:$A$9") */
export function listItems(check: SheetCheck, tabs: WorkTab[], current: number, values: Map<number, Computed>[]): string[] {
  if (!check.source) return check.items;
  const m = /^(?:'?(.+?)'?!)?(\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?)$/.exec(check.source.replace(/^=/, ''));
  if (!m) return check.items;
  const ti = m[1] ? tabs.findIndex((t) => t.name.toLowerCase() === m[1].toLowerCase()) : current;
  const rg = parseRangeA1(m[2].replace(/\$/g, '').toUpperCase());
  if (ti < 0 || !rg) return check.items;
  const out: string[] = [];
  for (let r = rg.r0; r <= rg.r1 && out.length < 1000; r += 1) {
    for (let c = rg.c0; c <= rg.c1; c += 1) {
      const v = cellValue(tabs[ti].cells.get(cellKey(r, c)), values[ti]).v;
      if (v !== null && v !== '') out.push(filterKey(v));
    }
  }
  return [...new Set(out)];
}

export interface FindOpts { text: string; matchCase: boolean; whole: boolean; formulas: boolean; allTabs: boolean }

/** 찾기 — (시트, 행, 열) 순서로 맞는 칸 목록 */
export function findAll(tabs: WorkTab[], values: Map<number, Computed>[], active: number, o: FindOpts): { ti: number; r: number; c: number }[] {
  if (!o.text) return [];
  const needle = o.matchCase ? o.text : o.text.toLowerCase();
  const out: { ti: number; r: number; c: number }[] = [];
  const order = o.allTabs ? tabs.map((_, i) => i) : [active];
  for (const ti of order) {
    const t = tabs[ti];
    if (t.hidden && ti !== active) continue;
    const hits = [...t.cells.values()].filter((cell) => {
      const raw = o.formulas && cell.f ? `=${cell.f}` : displayOf(cellValue(cell, values[ti]), cell.s !== undefined ? t.styles[cell.s] : undefined);
      const hay = o.matchCase ? raw : raw.toLowerCase();
      return o.whole ? hay === needle : hay.includes(needle);
    }).sort((a, b) => a.r - b.r || a.c - b.c);
    for (const h of hits) out.push({ ti, r: h.r, c: h.c });
  }
  return out;
}

/** 범위 글자 → Range(없으면 null) */
export const rg = (text: string | null | undefined): Range | null => (text ? parseRangeA1(text) : null);
