// 수식 계산 — fast-formula-parser(MIT) 위에 통합 문서 전체 재계산(메모 + 순환 감지)을 얹는다.
// 셀 값 규약은 backend services/spreadsheet/model.py 와 같다(0-based 행·열, f 는 '=' 없는 수식).
import FormulaParser, { type CellRef, type RangeRef } from 'fast-formula-parser';
import type { SheetCell, SheetCellValue, SheetName } from '@/types';
import { a1, cellKey, keyCol, keyRow } from './addr';
import type { WorkTab } from './model';
import { promLookup } from './promCache';

/** 오류 코드 + 사유를 함께 넘기는 함수 오류(hover 에 사유) */
export class SheetFnError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

export interface Computed {
  v: SheetCellValue | null;
  /** Excel 오류값 표기(#DIV/0! 등) */
  err?: string;
  /** 지원하지 않는 함수 — 파일에 저장돼 있던 마지막 값을 보여 준다 */
  stale?: boolean;
  /** 오류·지원 안 함 사유(hover) */
  why?: string;
}

const FE = FormulaParser.FormulaError;
const isFE = (x: unknown): x is InstanceType<typeof FE> => x instanceof FE;

interface Arg { value: unknown; isRangeRef?: boolean; isCellRef?: boolean }

function flat(a: Arg | undefined): unknown[] {
  const v = a?.value;
  if (Array.isArray(v)) return (v as unknown[][]).flat();
  return [v];
}

function num(v: unknown): number | null {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return null;
}

/** Excel 조건 문자열(">2", "<>a", "a*", 3) → 판정 함수. */
function criteria(crit: unknown): (v: unknown) => boolean {
  if (typeof crit === 'number' || typeof crit === 'boolean') return (v) => v === crit;
  const s = String(crit ?? '');
  const m = /^(<=|>=|<>|<|>|=)?(.*)$/s.exec(s);
  const op = m?.[1] ?? '=';
  const rhs = m?.[2] ?? '';
  const rn = rhs.trim() !== '' && !Number.isNaN(Number(rhs)) ? Number(rhs) : null;
  if (rn !== null) {
    return (v) => {
      const n = num(v);
      if (n === null) return op === '<>';
      switch (op) {
        case '<': return n < rn;
        case '>': return n > rn;
        case '<=': return n <= rn;
        case '>=': return n >= rn;
        case '<>': return n !== rn;
        default: return n === rn;
      }
    };
  }
  const re = new RegExp(`^${rhs.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/~\*/g, '\uE000').replace(/~\?/g, '\uE001')
    .replace(/\*/g, '.*').replace(/\?/g, '.').replace(/\uE000/g, '\\*').replace(/\uE001/g, '\\?')}$`, 'is');
  const eq = (v: unknown) => (rhs === '' ? v === null || v === undefined || v === '' : re.test(String(v ?? '')));
  if (op === '<>') return (v) => !eq(v);
  if (op === '=' || !m?.[1]) return eq;
  return (v) => {
    const a = String(v ?? '').toLowerCase();
    const b = rhs.toLowerCase();
    if (op === '<') return a < b;
    if (op === '>') return a > b;
    if (op === '<=') return a <= b;
    return a >= b;
  };
}

function ifsMask(pairs: Arg[]): boolean[] | InstanceType<typeof FE> {
  if (pairs.length === 0 || pairs.length % 2) return new FE('#VALUE!');
  let mask: boolean[] | null = null;
  for (let i = 0; i < pairs.length; i += 2) {
    const vals = flat(pairs[i]);
    const test = criteria(pairs[i + 1]?.value);
    if (mask && vals.length !== mask.length) return new FE('#VALUE!');
    mask = vals.map((v, j) => (mask ? mask[j] : true) && test(v));
  }
  return mask ?? [];
}

const EXTRA_FUNCTIONS: Record<string, (...args: unknown[]) => unknown> = {
  SUMIFS: (...a) => {
    const [sum, ...rest] = a as Arg[];
    const mask = ifsMask(rest);
    if (isFE(mask)) return mask;
    const vals = flat(sum);
    return vals.reduce<number>((acc, v, i) => acc + (mask[i] && typeof v === 'number' ? v : 0), 0);
  },
  COUNTIFS: (...a) => {
    const mask = ifsMask(a as Arg[]);
    return isFE(mask) ? mask : mask.filter(Boolean).length;
  },
  AVERAGEIFS: (...a) => {
    const [avg, ...rest] = a as Arg[];
    const mask = ifsMask(rest);
    if (isFE(mask)) return mask;
    const picked = flat(avg).filter((v, i) => mask[i] && typeof v === 'number') as number[];
    return picked.length ? picked.reduce((x, y) => x + y, 0) / picked.length : new FE('#DIV/0!');
  },
  MAXIFS: (...a) => {
    const [r, ...rest] = a as Arg[];
    const mask = ifsMask(rest);
    if (isFE(mask)) return mask;
    const picked = flat(r).filter((v, i) => mask[i] && typeof v === 'number') as number[];
    return picked.length ? Math.max(...picked) : 0;
  },
  MINIFS: (...a) => {
    const [r, ...rest] = a as Arg[];
    const mask = ifsMask(rest);
    if (isFE(mask)) return mask;
    const picked = flat(r).filter((v, i) => mask[i] && typeof v === 'number') as number[];
    return picked.length ? Math.min(...picked) : 0;
  },
  XLOOKUP: (...a) => {
    const [look, arr, ret, notFound] = a as Arg[];
    const key = look?.value;
    const keys = flat(arr);
    const k = typeof key === 'string' ? key.toLowerCase() : key;
    const idx = keys.findIndex((v) => (typeof v === 'string' ? v.toLowerCase() : v) === k);
    if (idx < 0) return notFound !== undefined ? notFound.value : new FE('#N/A');
    const rv = ret?.value;
    if (Array.isArray(rv)) {
      const rows = rv as unknown[][];
      // 세로 찾기 범위 → 같은 행 첫 값, 가로 → 같은 열 첫 값
      if (rows.length === keys.length) return rows[idx]?.[0] ?? null;
      return rows[0]?.[idx] ?? null;
    }
    return rv;
  },
  SWITCH: (...a) => {
    const args = a as Arg[];
    const expr = args[0]?.value;
    let i = 1;
    for (; i + 1 < args.length; i += 2) if (args[i].value === expr) return args[i + 1].value;
    return i < args.length ? args[i].value : new FE('#N/A');
  },
  /** PEP 데이터 — Prometheus 즉시 쿼리 값 하나(읽기 전용). =PEP.PROM("sum(up)", "클러스터") */
  'PEP.PROM': (...a) => {
    const [q, cl] = a as Arg[];
    const query = String(q?.value ?? '').trim();
    if (!query) throw new SheetFnError('#VALUE!', 'PEP.PROM — 첫 인수에 PromQL 쿼리를 넣어 주세요');
    const hit = promLookup(query, String(cl?.value ?? '').trim());
    if (!hit) throw new SheetFnError('#GETTING_DATA', 'Prometheus 에서 값을 받아 오는 중입니다');
    if (hit.error) throw new SheetFnError('#N/A', `PEP.PROM — ${hit.error}`);
    return hit.value ?? new FE('#N/A');
  },
  TEXTJOIN: (...a) => {
    const [delim, ignore, ...rest] = a as Arg[];
    const skip = !!ignore?.value;
    const parts = rest.flatMap(flat).filter((v) => !(skip && (v === null || v === undefined || v === '')))
      .map((v) => (typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v ?? '')));
    return parts.join(String(delim?.value ?? ''));
  },
};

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
  const formulaOf = (f: string) => {
    if (!names.length) return f;
    let x = expanded.get(f);
    if (x === undefined) { x = expandNames(f, names); expanded.set(f, x); }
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
    if (!parsers[depth]) parsers[depth] = new FormulaParser(config);
    const parser = parsers[depth];
    depth += 1;
    let out: Computed;
    try {
      const res = parser.parse(formulaOf(cell.f as string), { sheet: tabs[ti].name, row: cell.r + 1, col: cell.c + 1 });
      if (isFE(res)) out = { v: null, err: res.error };
      else if (res === null || res === undefined) out = { v: 0 };
      else if (typeof res === 'number') out = Number.isFinite(res) ? { v: round15(res) } : { v: null, err: '#NUM!' };
      else if (typeof res === 'string' || typeof res === 'boolean') out = { v: res };
      else out = { v: String(res) };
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

