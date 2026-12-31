// 수식 계산 — fast-formula-parser(MIT) 위에 통합 문서 전체 재계산(메모 + 순환 감지)을 얹는다.
// 셀 값 규약은 backend services/spreadsheet/model.py 와 같다(0-based 행·열, f 는 '=' 없는 수식).
import FormulaParser, { type CellRef, type RangeRef } from 'fast-formula-parser';
import type { SheetCell, SheetCellValue, SheetName } from '@/types';
import { a1, cellKey, keyCol, keyRow } from './addr';
import type { WorkTab } from './model';
import { CONTEXT_FUNCTIONS, EXTRA_FUNCTIONS, FE, SheetFnError, expandLet, isFE, patchParser } from './functions';

export interface Computed {
  v: SheetCellValue | null;
  /** Excel 오류값 표기(#DIV/0! 등) */
  err?: string;
  /** 지원하지 않는 함수 — 파일에 저장돼 있던 마지막 값을 보여 준다 */
  stale?: boolean;
  /** 오류·지원 안 함 사유(hover) */
  why?: string;
}

/** 15자리 유효숫자 — Excel 과 같은 부동소수 표시(0.1+0.2 = 0.3). */
function round15(n: number): number {
  return Number.isFinite(n) ? Number(n.toPrecision(15)) : n;
}

export interface RecalcResult {
  values: Map<number, Computed>[];
  circular: string[];
}

const NAME_CHAR = '[A-Za-z0-9_.\u3131-\uD7A3]';

/** 이름 정의 → 참조 글자로 바꾼다(문자열 상수 안은 건드리지 않음). 파서 어휘가 한글 이름을 못 읽어 미리 바꾼다. */
export function expandNames(f: string, names: SheetName[]): string {
  if (!names.length) return f;
  const sorted = [...names].sort((x, y) => y.name.length - x.name.length);
  return f.split(/("(?:""|[^"])*")/).map((part, i) => {
    if (i % 2) return part; // 문자열 상수
    let out = part;
    for (const n of sorted) {
      const esc = n.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(^|[^A-Za-z0-9_.\u3131-\uD7A3!$'])${esc}(?!${NAME_CHAR}|\\(|!)`, 'gi');
      out = out.replace(re, (_m, pre: string) => `${pre}${n.ref.replace(/^=/, '')}`);
    }
    return out;
  }).join('');
}

/** 통합 문서 전체 재계산. 수식은 행 순서로 먼저 계산해 위쪽 참조 사슬의 재귀 깊이를 줄인다. */
export function recalc(tabs: WorkTab[], names: SheetName[] = []): RecalcResult {
  const expanded = new Map<string, string>();
  // xlsx 는 새 함수에 _xlfn.·_xlfn._xlws. 를 붙여 저장한다 — 파서는 _xlfn. 만 떼므로 _xlws. 는 여기서 뗀다(저장 글자는 그대로)
  const formulaOf = (f: string) => {
    if (!names.length && !/LET\(|_xlws\./i.test(f)) return f;
    let x = expanded.get(f);
    if (x === undefined) { x = expandLet((names.length ? expandNames(f, names) : f).replace(/_xlws\./gi, '')); expanded.set(f, x); }
    return x;
  };
  const byName = new Map(tabs.map((t, i) => [t.name.toLowerCase(), i]));
  const memo: Map<number, Computed>[] = tabs.map(() => new Map());
  const visiting: Set<number>[] = tabs.map(() => new Set());
  const extents = tabs.map((t) => {
    let maxR = -1;
    let maxC = -1;
    for (const k of t.cells.keys()) {
      maxR = Math.max(maxR, keyRow(k));
      maxC = Math.max(maxC, keyCol(k));
    }
    return { maxR, maxC };
  });
  const circular = new Set<string>();
  const parsers: FormulaParser[] = [];
  let depth = 0;

  const tabOf = (sheet?: string, fallback = 0) => (sheet ? byName.get(sheet.toLowerCase()) : fallback);

  const valueOf = (ti: number, r: number, c: number): unknown => {
    const cell = tabs[ti].cells.get(cellKey(r, c));
    if (!cell) return null;
    if (cell.f) {
      const res = evalCell(ti, cell);
      return res.err ? new FE(res.err) : res.v;
    }
    if (cell.t === 'e' && typeof cell.v === 'string') return new FE(cell.v);
    return cell.v ?? null;
  };

  const config = {
    functions: EXTRA_FUNCTIONS,
    functionsNeedContext: CONTEXT_FUNCTIONS,
    onCell: (ref: CellRef) => {
      const ti = tabOf(ref.sheet);
      if (ti === undefined) return new FE('#REF!');
      return valueOf(ti, ref.row - 1, ref.col - 1);
    },
    onRange: (ref: RangeRef) => {
      const ti = tabOf(ref.sheet);
      if (ti === undefined) return [[new FE('#REF!')]];
      const ex = extents[ti];
      const r0 = ref.from.row - 1;
      const c0 = ref.from.col - 1;
      // A:A·1:1 같은 전체 열/행 범위는 쓰인 영역까지만 읽는다
      const r1 = Math.min(ref.to.row - 1, Math.max(ex.maxR, r0));
      const c1 = Math.min(ref.to.col - 1, Math.max(ex.maxC, c0));
      const rows: unknown[][] = [];
      for (let r = r0; r <= r1; r += 1) {
        const row: unknown[] = [];
        for (let c = c0; c <= c1; c += 1) row.push(valueOf(ti, r, c));
        rows.push(row);
      }
      return rows;
    },
  };

  function evalCell(ti: number, cell: SheetCell): Computed {
    const key = cellKey(cell.r, cell.c);
    const hit = memo[ti].get(key);
    if (hit) return hit;
    if (visiting[ti].has(key)) {
      circular.add(`${tabs[ti].name}!${a1(cell.r, cell.c)}`);
      return { v: 0 };
    }
    visiting[ti].add(key);
    if (!parsers[depth]) {
      parsers[depth] = new FormulaParser(config);
      patchParser(parsers[depth]);
    }
    const parser = parsers[depth];
    depth += 1;
    let out: Computed;
    try {
      const raw = parser.parse(formulaOf(cell.f as string), { sheet: tabs[ti].name, row: cell.r + 1, col: cell.c + 1 });
      // 여러 칸 결과(UNIQUE·FILTER·SORT·SEQUENCE…)는 넘쳐 채우기 없이 첫 값만 보인다
      const many = Array.isArray(raw);
      const res = many ? (raw as unknown[][])[0]?.[0] ?? null : raw;
      if (isFE(res)) out = { v: null, err: res.error };
      else if (res === null || res === undefined) out = { v: 0 };
      else if (typeof res === 'number') out = Number.isFinite(res) ? { v: round15(res) } : { v: null, err: '#NUM!' };
      else if (typeof res === 'string' || typeof res === 'boolean') out = { v: res };
      else out = { v: String(res) };
      if (many && !out.err) out.why = '여러 칸 결과 — 첫 값만 보입니다';
    } catch (e) {
      const fnErr = e instanceof SheetFnError ? e : (e as { details?: unknown })?.details instanceof SheetFnError ? (e as { details: SheetFnError }).details : null;
      const msg = e instanceof Error ? e.message : String(e);
      if (fnErr) {
        out = { v: null, err: fnErr.code, why: fnErr.message };
      } else {
        const unknownFn = /not implemented|is not defined|Function/i.test(msg);
        if (unknownFn && cell.v !== undefined && cell.v !== null) {
          out = { v: cell.v, stale: true, why: `지원하지 않는 함수 — 파일에 저장돼 있던 값을 보여 줍니다 (${msg})` };
        } else {
          out = { v: null, err: unknownFn ? '#NAME?' : '#ERROR!', why: msg };
        }
      }
    } finally {
      depth -= 1;
      visiting[ti].delete(key);
    }
    memo[ti].set(key, out);
    return out;
  }

  tabs.forEach((t, ti) => {
    const formulas = [...t.cells.values()].filter((c) => c.f).sort((x, y) => x.r - y.r || x.c - y.c);
    for (const cell of formulas) evalCell(ti, cell);
  });
  return { values: memo, circular: [...circular] };
}

/** 셀 하나의 화면 값 — 수식이면 계산 결과, 아니면 저장 값. */
export function cellValue(cell: SheetCell | undefined, computed: Map<number, Computed> | undefined): Computed {
  if (!cell) return { v: null };
  if (cell.f) return computed?.get(cellKey(cell.r, cell.c)) ?? { v: cell.v ?? null };
  if (cell.t === 'e') return { v: null, err: String(cell.v ?? '#VALUE!') };
  return { v: cell.v ?? null };
}

export const SUPPORTED_FUNCTIONS = (() => {
  try {
    return new Set([...new FormulaParser().supportedFunctions(), ...Object.keys(EXTRA_FUNCTIONS)]);
  } catch {
    return new Set<string>();
  }
})();

