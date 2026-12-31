// 수식 함수 — fast-formula-parser 에 없거나 비어 있는(호출하면 "not implemented") 함수를 채운다.
// 인수는 파서가 값으로 풀어 준 { value, isRangeRef, isCellRef, omitted } 이고, 범위·배열 값은 2차원 배열이다.
import FormulaParser from 'fast-formula-parser';
import { colIndex } from './addr';
import { promLookup } from './promCache';

/** 오류 코드 + 사유를 함께 넘기는 함수 오류(hover 에 사유) */
export class SheetFnError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}


export const FE = FormulaParser.FormulaError;
export const isFE = (x: unknown): x is InstanceType<typeof FE> => x instanceof FE;

export interface Arg { value: unknown; isRangeRef?: boolean; isCellRef?: boolean; omitted?: boolean }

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

const BASE_FUNCTIONS: Record<string, (...args: unknown[]) => unknown> = {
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

// ── 숫자 모으기 — Excel 규칙: 범위·배열 안의 글자·논리값은 건너뛰고, 직접 넣은 인수는 숫자로 바꿔 본다 ──
const fail = (code: string): never => { throw new FE(code); };

function asNumber(v: unknown): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (isFE(v)) throw v;
  if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) return Number(v);
  return fail('#VALUE!');
}

const isRef = (a: Arg) => a.isRangeRef || a.isCellRef || Array.isArray(a.value);

function numbers(args: Arg[], withText = false): number[] {
  const out: number[] = [];
  for (const a of args) {
    if (!a || a.omitted) continue;
    if (!isRef(a)) { out.push(asNumber(a.value)); continue; }
    for (const v of flat(a)) {
      if (isFE(v)) throw v;
      if (typeof v === 'number') out.push(v);
      else if (withText && typeof v === 'boolean') out.push(v ? 1 : 0);
      else if (withText && typeof v === 'string') out.push(0);
    }
  }
  return out;
}

/** 범위·배열 인수면 첫 칸, 아니면 값 그대로 */
const first = (a: Arg | undefined) => (Array.isArray(a?.value) ? (a?.value as unknown[][])[0]?.[0] : a?.value);

/** 인수 하나를 숫자로 — 생략이면 기본값. */
function scalar(a: Arg | undefined, def?: number): number {
  if (!a || a.omitted || a.value === '' || a.value === null) {
    if (def === undefined) fail('#VALUE!');
    return def as number;
  }
  return asNumber(first(a));
}

const grid = (a: Arg | undefined): unknown[][] => (Array.isArray(a?.value) ? (a?.value as unknown[][]) : [[a?.value ?? null]]);
const sortNum = (xs: number[]) => [...xs].sort((x, y) => x - y);
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

function variance(xs: number[], sample: boolean): number {
  if (xs.length < (sample ? 2 : 1)) fail('#DIV/0!');
  const m = mean(xs);
  return xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - (sample ? 1 : 0));
}

function percentileInc(xs: number[], k: number): number {
  if (!xs.length || k < 0 || k > 1) fail('#NUM!');
  const s = sortNum(xs);
  const h = (s.length - 1) * k;
  const lo = Math.floor(h);
  return s[lo] + (h - lo) * ((s[lo + 1] ?? s[lo]) - s[lo]);
}

function percentileExc(xs: number[], k: number): number {
  const s = sortNum(xs);
  const h = (s.length + 1) * k - 1;
  if (!s.length || h < 0 || h > s.length - 1) fail('#NUM!');
  const lo = Math.floor(h);
  return s[lo] + (h - lo) * ((s[lo + 1] ?? s[lo]) - s[lo]);
}

function percentRank(xs: number[], x: number, digits: number, exc: boolean): number {
  const s = sortNum(xs);
  if (!s.length || x < s[0] || x > s[s.length - 1]) fail('#N/A');
  const n = exc ? s.length + 1 : s.length - 1;
  let below = s.filter((v) => v < x).length;
  const at = s.indexOf(x);
  // 값 사이에 있으면 선형 보간
  if (at < 0) {
    const hi = s.findIndex((v) => v > x);
    below = hi - 1 + (x - s[hi - 1]) / (s[hi] - s[hi - 1]);
  }
  const p = (below + (exc ? 1 : 0)) / (n || 1);
  const f = 10 ** digits;
  return Math.floor(p * f) / f;
}

function rank(a: Arg[], avg: boolean): number {
  const [x, ref, ord] = a;
  const v = scalar(x);
  const xs = numbers([ref]);
  const asc = scalar(ord, 0) !== 0;
  const better = xs.filter((n) => (asc ? n < v : n > v)).length;
  const same = xs.filter((n) => n === v).length;
  if (!same) fail('#N/A');
  return avg ? better + (same + 1) / 2 : better + 1;
}

const keyOf = (v: unknown) => (typeof v === 'string' ? v.toLowerCase() : v);

/** 문자 비교용 — Excel 처럼 대소문자 무시, 와일드카드(*·?·~) 지원 */
function sameValue(wild: boolean, key: unknown): (v: unknown) => boolean {
  if (wild && typeof key === 'string' && /[*?~]/.test(key)) return criteria(`=${key}`);
  const k = keyOf(key);
  return (v) => keyOf(v) === k;
}

/** 크다/작다 비교 — 같은 종류(숫자·글자)끼리만 */
function cmp(a: unknown, b: unknown): number | null {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'string' && typeof b === 'string') return a.toLowerCase().localeCompare(b.toLowerCase());
  return null;
}

function match(key: unknown, xs: unknown[], type: number): number {
  if (type === 0) {
    const i = xs.findIndex(sameValue(true, key));
    return i < 0 ? fail('#N/A') : i + 1;
  }
  // 1 = 오름차순에서 key 이하 중 마지막, -1 = 내림차순에서 key 이상 중 마지막
  let hit = -1;
  for (let i = 0; i < xs.length; i += 1) {
    const d = cmp(xs[i], key);
    if (d === null) continue;
    if (type > 0 ? d <= 0 : d >= 0) hit = i; else break;
  }
  return hit < 0 ? fail('#N/A') : hit + 1;
}

const SUBTOTAL_FNS: Record<number, (xs: number[], all: Arg[]) => number> = {
  1: (xs) => (xs.length ? mean(xs) : fail('#DIV/0!')),
  2: (xs) => xs.length,
  3: (_xs, all) => all.flatMap(flat).filter((v) => v !== null && v !== undefined && v !== '').length,
  4: (xs) => (xs.length ? Math.max(...xs) : 0),
  5: (xs) => (xs.length ? Math.min(...xs) : 0),
  6: (xs) => xs.reduce((p, x) => p * x, 1),
  7: (xs) => Math.sqrt(variance(xs, true)),
  8: (xs) => Math.sqrt(variance(xs, false)),
  9: (xs) => xs.reduce((s, x) => s + x, 0),
  10: (xs) => variance(xs, true),
  11: (xs) => variance(xs, false),
};

function sortRows(rows: unknown[][], col: number, desc: boolean): unknown[][] {
  // 숫자 < 글자 < 논리값 < 빈 칸(Excel 정렬 순서), 같은 종류끼리 비교
  const rankOf = (v: unknown) => (typeof v === 'number' ? 0 : typeof v === 'string' && v !== '' ? 1 : typeof v === 'boolean' ? 2 : 3);
  return rows.map((r, i) => ({ r, i })).sort((x, y) => {
    const a = x.r[col];
    const b = y.r[col];
    const ra = rankOf(a);
    const rb = rankOf(b);
    if (ra === 3 || rb === 3) return ra - rb || x.i - y.i;
    const d = ra - rb || (cmp(a, b) ?? (a === b ? 0 : a ? 1 : -1));
    return (desc ? -d : d) || x.i - y.i;
  }).map((x) => x.r);
}

const transpose = (rows: unknown[][]) => (rows[0] ?? []).map((_, c) => rows.map((r) => r[c]));

function valueOfText(v: unknown): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean' || v === null || v === undefined) return fail('#VALUE!');
  let s = String(v).trim().replace(/,/g, '');
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  s = s.replace(/^[₩$€¥£]/, '');
  let n: number;
  const pct = /^([+-]?[\d.]+(?:e[+-]?\d+)?)%$/i.exec(s);
  const dt = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  const tm = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s);
  if (pct) n = Number(pct[1]) / 100;
  else if (s !== '' && !Number.isNaN(Number(s))) n = Number(s);
  else if (dt) n = (Date.UTC(Number(dt[1]), Number(dt[2]) - 1, Number(dt[3])) - Date.UTC(1899, 11, 30)) / 86_400_000;
  else if (tm) n = (Number(tm[1]) * 3600 + Number(tm[2]) * 60 + Number(tm[3] ?? 0)) / 86400;
  else return fail('#VALUE!');
  return neg ? -n : n;
}

const text = (a: Arg | undefined) => {
  const v = first(a);
  if (isFE(v)) throw v;
  return typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v ?? '');
};

function nthIndex(s: string, d: string, n: number, after: boolean): number {
  if (d === '') return n > 0 ? 0 : s.length;
  const hits: number[] = [];
  for (let i = s.indexOf(d); i >= 0; i = s.indexOf(d, i + d.length)) hits.push(i);
  const i = n > 0 ? hits[n - 1] : hits[hits.length + n];
  if (i === undefined) return -1;
  return after ? i + d.length : i;
}

export const EXTRA_FUNCTIONS: Record<string, (...args: unknown[]) => unknown> = {
  ...BASE_FUNCTIONS,
  MAX: (...a) => { const xs = numbers(a as Arg[]); return xs.length ? Math.max(...xs) : 0; },
  MIN: (...a) => { const xs = numbers(a as Arg[]); return xs.length ? Math.min(...xs) : 0; },
  MAXA: (...a) => { const xs = numbers(a as Arg[], true); return xs.length ? Math.max(...xs) : 0; },
  MINA: (...a) => { const xs = numbers(a as Arg[], true); return xs.length ? Math.min(...xs) : 0; },
  LARGE: (...a) => {
    const [arr, k] = a as Arg[];
    const s = sortNum(numbers([arr])).reverse();
    const i = Math.ceil(scalar(k));
    return i >= 1 && i <= s.length ? s[i - 1] : fail('#NUM!');
  },
  SMALL: (...a) => {
    const [arr, k] = a as Arg[];
    const s = sortNum(numbers([arr]));
    const i = Math.ceil(scalar(k));
    return i >= 1 && i <= s.length ? s[i - 1] : fail('#NUM!');
  },
  MEDIAN: (...a) => {
    const s = sortNum(numbers(a as Arg[]));
    if (!s.length) return fail('#NUM!');
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  },
  'MODE.SNGL': (...a) => {
    const xs = numbers(a as Arg[]);
    const cnt = new Map<number, number>();
    xs.forEach((x) => cnt.set(x, (cnt.get(x) ?? 0) + 1));
    let best: number | null = null;
    for (const x of xs) if ((cnt.get(x) ?? 0) > 1 && (best === null || (cnt.get(x) ?? 0) > (cnt.get(best) ?? 0))) best = x;
    return best ?? fail('#N/A');
  },
  'STDEV.S': (...a) => Math.sqrt(variance(numbers(a as Arg[]), true)),
  'STDEV.P': (...a) => Math.sqrt(variance(numbers(a as Arg[]), false)),
  'VAR.S': (...a) => variance(numbers(a as Arg[]), true),
  'VAR.P': (...a) => variance(numbers(a as Arg[]), false),
  'PERCENTILE.INC': (...a) => { const [arr, k] = a as Arg[]; return percentileInc(numbers([arr]), scalar(k)); },
  'PERCENTILE.EXC': (...a) => { const [arr, k] = a as Arg[]; return percentileExc(numbers([arr]), scalar(k)); },
  'QUARTILE.INC': (...a) => {
    const [arr, q] = a as Arg[];
    const n = Math.trunc(scalar(q));
    return n >= 0 && n <= 4 ? percentileInc(numbers([arr]), n / 4) : fail('#NUM!');
  },
  'QUARTILE.EXC': (...a) => {
    const [arr, q] = a as Arg[];
    const n = Math.trunc(scalar(q));
    return n >= 1 && n <= 3 ? percentileExc(numbers([arr]), n / 4) : fail('#NUM!');
  },
  'PERCENTRANK.INC': (...a) => { const [arr, x, d] = a as Arg[]; return percentRank(numbers([arr]), scalar(x), scalar(d, 3), false); },
  'PERCENTRANK.EXC': (...a) => { const [arr, x, d] = a as Arg[]; return percentRank(numbers([arr]), scalar(x), scalar(d, 3), true); },
  'RANK.EQ': (...a) => rank(a as Arg[], false),
  'RANK.AVG': (...a) => rank(a as Arg[], true),
  SUBTOTAL: (...a) => {
    const [fn, ...refs] = a as Arg[];
    const f = SUBTOTAL_FNS[Math.trunc(scalar(fn)) % 100];
    return f ? f(numbers(refs), refs) : fail('#VALUE!');
  },
  MATCH: (...a) => {
    const [key, arr, type] = a as Arg[];
    return match(key?.value, flat(arr), Math.sign(scalar(type, 1)));
  },
  XMATCH: (...a) => {
    const [key, arr, mode, search] = a as Arg[];
    const m = scalar(mode, 0);
    let xs = flat(arr);
    const rev = scalar(search, 1) < 0;
    if (rev) xs = [...xs].reverse();
    const at = (i: number) => (rev ? xs.length - i : i + 1);
    if (m === 0 || m === 2) {
      const i = xs.findIndex(sameValue(m === 2, key?.value));
      return i < 0 ? fail('#N/A') : at(i);
    }
    // -1 = 같거나 바로 작은 값, 1 = 같거나 바로 큰 값
    let best = -1;
    xs.forEach((v, i) => {
      const d = cmp(v, key?.value);
      if (d === null || (m < 0 ? d > 0 : d < 0)) return;
      if (best < 0) { best = i; return; }
      const cur = cmp(v, xs[best]) ?? 0;
      if (m < 0 ? cur > 0 : cur < 0) best = i;
    });
    return best < 0 ? fail('#N/A') : at(best);
  },
  COUNTA: (...a) => (a as Arg[]).reduce((n, x) => {
    if (!x || x.omitted) return n;
    if (!isRef(x)) return n + 1;
    return n + flat(x).filter((v) => v !== null && v !== undefined && v !== '').length;
  }, 0),
  COUNTBLANK: (...a) => flat((a as Arg[])[0]).filter((v) => v === null || v === undefined || v === '').length,
  UPPER: (...a) => text((a as Arg[])[0]).toUpperCase(),
  SUBSTITUTE: (...a) => {
    const [t, from, to, nth] = a as Arg[];
    const s = text(t);
    const old = text(from);
    const rep = text(to);
    if (!old) return s;
    if (!nth || nth.omitted) return s.split(old).join(rep);
    const n = Math.trunc(scalar(nth));
    if (n < 1) return fail('#VALUE!');
    const i = nthIndex(s, old, n, false);
    return i < 0 ? s : s.slice(0, i) + rep + s.slice(i + old.length);
  },
  /** Excel TRIM 은 앞뒤 공백을 지우고 가운데 연속 공백을 하나로 줄인다(라이브러리는 앞뒤만) */
  TRIM: (...a) => text((a as Arg[])[0]).replace(/ +/g, ' ').trim(),
  VALUE: (...a) => valueOfText(first((a as Arg[])[0])),
  TEXTBEFORE: (...a) => {
    const [t, d, n] = a as Arg[];
    const s = text(t);
    const i = nthIndex(s, text(d), Math.trunc(scalar(n, 1)), false);
    return i < 0 ? fail('#N/A') : s.slice(0, i);
  },
  TEXTAFTER: (...a) => {
    const [t, d, n] = a as Arg[];
    const s = text(t);
    const i = nthIndex(s, text(d), Math.trunc(scalar(n, 1)), true);
    return i < 0 ? fail('#N/A') : s.slice(i);
  },
  // ── 동적 배열 — 다른 함수 안에서 쓰면 배열로 넘기고, 칸에 바로 쓰면 첫 값을 보인다(넘쳐 채우기 없음) ──
  UNIQUE: (...a) => {
    const [arr, byCol, once] = a as Arg[];
    const cols = scalar(byCol, 0) !== 0;
    const rows = cols ? transpose(grid(arr)) : grid(arr);
    const k = (r: unknown[]) => JSON.stringify(r.map(keyOf));
    const cnt = new Map<string, number>();
    rows.forEach((r) => cnt.set(k(r), (cnt.get(k(r)) ?? 0) + 1));
    const seen = new Set<string>();
    const out = rows.filter((r) => {
      const key = k(r);
      if (seen.has(key)) return false;
      seen.add(key);
      return scalar(once, 0) === 0 || cnt.get(key) === 1;
    });
    if (!out.length) return fail('#CALC!');
    return cols ? transpose(out) : out;
  },
  FILTER: (...a) => {
    const [arr, inc, empty] = a as Arg[];
    const rows = grid(arr);
    const mask = grid(inc);
    const truthy = (v: unknown) => {
      if (isFE(v)) throw v;
      return v === true || (typeof v === 'number' && v !== 0);
    };
    let out: unknown[][];
    if (mask.length === rows.length && mask.every((r) => r.length === 1)) out = rows.filter((_, i) => truthy(mask[i][0]));
    else if (mask.length === 1 && mask[0].length === (rows[0]?.length ?? 0)) out = rows.map((r) => r.filter((_, j) => truthy(mask[0][j])));
    else return fail('#VALUE!');
    if (!out.length || !out[0].length) return empty && !empty.omitted ? empty.value : fail('#CALC!');
    return out;
  },
  SORT: (...a) => {
    const [arr, idx, order, byCol] = a as Arg[];
    const cols = scalar(byCol, 0) !== 0;
    const rows = cols ? transpose(grid(arr)) : grid(arr);
    const i = Math.trunc(scalar(idx, 1)) - 1;
    if (i < 0 || i >= (rows[0]?.length ?? 0)) return fail('#VALUE!');
    const out = sortRows(rows, i, scalar(order, 1) < 0);
    return cols ? transpose(out) : out;
  },
  SORTBY: (...a) => {
    const [arr, ...pairs] = a as Arg[];
    const rows = grid(arr);
    const keys: { col: unknown[]; desc: boolean }[] = [];
    for (let i = 0; i < pairs.length; i += 2) {
      const col = flat(pairs[i]);
      if (col.length !== rows.length) return fail('#VALUE!');
      keys.push({ col, desc: scalar(pairs[i + 1], 1) < 0 });
    }
    // 마지막 기준부터 안정 정렬을 거듭하면 첫 기준이 우선한다
    let order = rows.map((_, i) => i);
    for (const k of [...keys].reverse()) {
      const sorted = sortRows(order.map((i) => [k.col[i], i]), 0, k.desc);
      order = sorted.map((r) => r[1] as number);
    }
    return order.map((i) => rows[i]);
  },
  SEQUENCE: (...a) => {
    const [r, c, start, step] = a as Arg[];
    const rows = Math.trunc(scalar(r));
    const cols = Math.trunc(scalar(c, 1));
    if (rows < 1 || cols < 1 || rows * cols > 1_000_000) return fail('#VALUE!');
    const s0 = scalar(start, 1);
    const d = scalar(step, 1);
    return Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => s0 + (i * cols + j) * d));
  },
};
for (const [alias, name] of [['MODE', 'MODE.SNGL'], ['PERCENTILE', 'PERCENTILE.INC'], ['QUARTILE', 'QUARTILE.INC'], ['PERCENTRANK', 'PERCENTRANK.INC'], ['RANK', 'RANK.EQ'], ['STDEVP', 'STDEV.P'], ['VARP', 'VAR.P']]) {
  EXTRA_FUNCTIONS[alias] = EXTRA_FUNCTIONS[name];
}

// ── 참조를 돌려주는 함수 — 파서 문맥(현재 시트)과 풀지 않은 참조 인수가 필요하다 ──
interface Ctx { position: { sheet: string }; utils: { extractRefValue: (x: unknown) => { val: unknown } } }
interface RefArg { ref?: { sheet?: string; row?: number; col?: number; from?: { row: number; col: number }; to?: { row: number; col: number } } }

/** 'Sheet 1'!A1:B2 · A1 · B:B · 3:3 → 파서 참조 객체. 못 읽으면 null. */
function parseRefText(s: string, sheet: string): RefArg | null {
  const m = /^(?:(?:'((?:[^']|'')+)'|([^!'"]+))!)?(\$?[A-Za-z]{1,3}\$?\d+|\$?[A-Za-z]{1,3}|\$?\d+)(?::(\$?[A-Za-z]{1,3}\$?\d+|\$?[A-Za-z]{1,3}|\$?\d+))?$/.exec(s.trim());
  if (!m) return null;
  const sh = m[1]?.replace(/''/g, "'") ?? m[2] ?? sheet;
  const part = (p: string) => {
    const x = /^\$?([A-Za-z]*)\$?(\d*)$/.exec(p);
    return x ? { col: x[1] ? colIndex(x[1].toUpperCase()) + 1 : 0, row: x[2] ? Number(x[2]) : 0 } : null;
  };
  const a = part(m[3]);
  const b = m[4] ? part(m[4]) : null;
  if (!a) return null;
  if (!b) {
    if (!a.row || !a.col) return null;
    return { ref: { sheet: sh, row: a.row, col: a.col } };
  }
  const from = { row: a.row || 1, col: a.col || 1 };
  const to = { row: b.row || 1_048_576, col: b.col || 16_384 };
  return { ref: { sheet: sh, from, to } };
}

export const CONTEXT_FUNCTIONS: Record<string, (ctx: unknown, ...args: unknown[]) => unknown> = {
  /** 파서가 CHOOSE 를 문맥 함수로 부른다 — 첫 인수는 문맥 */
  CHOOSE: (_ctx, idx, ...opts) => {
    const i = Math.trunc(scalar(idx as Arg));
    return i >= 1 && i <= opts.length ? (opts[i - 1] as Arg).value : fail('#VALUE!');
  },
  INDIRECT: (ctx, t, a1) => {
    const c = ctx as Ctx;
    const val = (x: unknown) => (x && typeof x === 'object' && 'value' in x ? (x as Arg).value : c.utils.extractRefValue(x).val);
    if (a1 && val(a1) === false) return fail('#REF!');
    return parseRefText(String(val(t) ?? ''), c.position.sheet) ?? fail('#REF!');
  },
  OFFSET: (ctx, base, rows, cols, h, w) => {
    const c = ctx as Ctx;
    const ref = (base as RefArg)?.ref;
    if (!ref) return fail('#VALUE!');
    const n = (x: unknown, def: number) => (x === null || x === undefined ? def : asNumber(c.utils.extractRefValue(x).val));
    const from = ref.from ?? { row: ref.row as number, col: ref.col as number };
    const to = ref.to ?? from;
    const r0 = from.row + Math.trunc(n(rows, 0));
    const c0 = from.col + Math.trunc(n(cols, 0));
    const hh = Math.trunc(n(h, to.row - from.row + 1));
    const ww = Math.trunc(n(w, to.col - from.col + 1));
    if (r0 < 1 || c0 < 1 || hh < 1 || ww < 1) return fail('#REF!');
    if (hh === 1 && ww === 1) return { ref: { sheet: ref.sheet, row: r0, col: c0 } };
    return { ref: { sheet: ref.sheet, from: { row: r0, col: c0 }, to: { row: r0 + hh - 1, col: c0 + ww - 1 } } };
  },
};
/** 참조를 값으로 풀지 않고 그대로 받아야 하는 함수 */
const RAW_REF_FUNCTIONS = ['OFFSET'];

interface Res { val: unknown; isArray: boolean }
interface ParserUtils {
  extractRefValue: (x: unknown) => { val: unknown };
  _applyInfix: (a: Res, op: string, b: Res) => unknown;
  _applyPrefix: (prefixes: string[], val: unknown, isArray: boolean) => unknown;
  _applyPostfix: (val: unknown, isArray: boolean, postfix: string) => unknown;
}

/** 배열끼리·배열과 값을 칸마다 계산한다(Excel 배열 연산). 크기가 1인 쪽은 늘려 맞추고, 남는 칸은 #N/A. */
function broadcast(grids: unknown[][][], fn: (...xs: unknown[]) => unknown): unknown[][] {
  const rows = Math.max(...grids.map((g) => g.length));
  const cols = Math.max(...grids.map((g) => g[0]?.length ?? 0));
  const at = (m: unknown[][], i: number, j: number) => {
    const row = m[m.length === 1 ? 0 : i];
    const v = row?.[row.length === 1 ? 0 : j];
    return v === undefined ? new FE('#N/A') : v;
  };
  return Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => fn(...grids.map((g) => at(g, i, j)))));
}

// 범위 참조를 푼 값은 isArray 가 false 라도 2차원 배열이다
const many = (v: unknown): v is unknown[][] => Array.isArray(v);
const asGrid = (r: Res) => (many(r.val) ? r.val : [[r.val]]);

function negate(v: unknown): unknown {
  if (isFE(v)) return v;
  if (v === null || v === undefined || v === '') return 0;
  try { return -asNumber(v); } catch (e) { return e; }
}

/** 파서 하나에 PEP 규칙을 입힌다 — OFFSET 참조 인수, 배열 연산, `--TRUE` = 1. */
export function patchParser(parser: unknown) {
  const p = parser as { funsNeedContextAndNoDataRetrieve: string[]; utils: ParserUtils; functions: Record<string, (...a: unknown[]) => unknown> };
  // 파서는 고정 목록(INDEX·ROW…)에만 풀지 않은 참조를 넘긴다
  p.funsNeedContextAndNoDataRetrieve.push(...RAW_REF_FUNCTIONS);
  const u = p.utils;
  const value = (x: unknown) => (x === null || x === undefined ? x : u.extractRefValue(x).val);
  const infix = u._applyInfix.bind(u);
  const prefix = u._applyPrefix.bind(u);
  const postfix = u._applyPostfix.bind(u);
  const one = (v: unknown): Res => ({ val: v, isArray: false });
  u._applyInfix = (a, op, b) => (many(a.val) || many(b.val)
    ? broadcast([asGrid(a), asGrid(b)], (x, y) => infix(one(x), op, one(y)))
    : infix(a, op, b));
  u._applyPrefix = (prefixes, val, isArray) => {
    const neg = prefixes.filter((x) => x === '-').length % 2 === 1;
    const anyMinus = prefixes.includes('-');
    if (!anyMinus) return prefix(prefixes, val, isArray);
    // 빼기가 짝수 번이면 숫자로만 바꾼다(--TRUE = 1)
    const f = (v: unknown) => (neg ? negate(v) : negate(negate(v)));
    return many(val) ? val.map((r) => r.map(f)) : f(val);
  };
  // 조건이 배열이면 칸마다 고른다 — SUM(IF(B1:B5="a",A1:A5,0))
  const libIf = p.functions.IF;
  p.functions.IF = (ctx, test, yes, no) => {
    const t = value(test);
    if (!many(t)) return libIf(ctx, test, yes, no);
    const g = (x: unknown) => (many(x) ? x : [[x]]);
    const y = yes === null ? 0 : value(yes);
    const n = no === undefined ? false : no === null ? 0 : value(no);
    return broadcast([t, g(y), g(n)], (tv, yv, nv) => {
      if (isFE(tv)) return tv;
      if (typeof tv === 'string') return new FE('#VALUE!');
      return tv === true || (typeof tv === 'number' && tv !== 0) ? yv : nv;
    });
  };
  u._applyPostfix = (val, isArray, op) => (many(val)
    ? val.map((r) => r.map((v) => postfix(v, false, op)))
    : postfix(val, isArray, op));
}

// ── LET — 파서가 이름 변수를 모르므로 계산 전에 글자로 바꿔 넣는다 ──
/** s[i] 가 여는 `"` 일 때 닫는 `"` 위치(`""` 는 글자 안의 따옴표). */
function strEnd(s: string, i: number): number {
  let j = i + 1;
  while (j < s.length) {
    if (s[j] === '"') { if (s[j + 1] === '"') { j += 2; continue; } return j; }
    j += 1;
  }
  return s.length - 1;
}

/** 문자열 밖에서 최상위 쉼표로 인수를 나눈다. */
function splitArgs(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (ch === '"') { const e = strEnd(s, i); cur += s.slice(i, e + 1); i = e; continue; }
    if (ch === '(' || ch === '{') depth += 1;
    if (ch === ')' || ch === '}') depth -= 1;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur);
  return out;
}

function closeParen(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i += 1) {
    if (s[i] === '"') { i = strEnd(s, i); continue; }
    if (s[i] === '(') depth += 1;
    if (s[i] === ')') { depth -= 1; if (depth === 0) return i; }
  }
  return -1;
}

function replaceName(expr: string, name: string, value: string): string {
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(^|[^A-Za-z0-9_.\u3131-\uD7A3!$'"])(?:_xlpm\\.)?${esc}(?![A-Za-z0-9_.\u3131-\uD7A3(!])`, 'gi');
  return expr.split(/("(?:""|[^"])*")/).map((part, i) => (i % 2 ? part : part.replace(re, (_m, pre: string) => `${pre}(${value})`))).join('');
}

/** LET(x, 1, y, x+1, x*y) → ((1)*((1)+1)). 안쪽 LET 부터 풀고, 짝이 안 맞으면 그대로 둔다(파서가 #NAME?). */
export function expandLet(f: string): string {
  const re = /(?:_xlfn\.)?LET\(/gi;
  let m: RegExpExecArray | null;
  let last: RegExpExecArray | null = null;
  // 맨 마지막(가장 안쪽 또는 가장 오른쪽) LET 부터 바꾼다
  while ((m = re.exec(f))) last = m;
  if (!last) return f;
  const open = last.index + last[0].length - 1;
  const close = closeParen(f, open);
  if (close < 0) return f;
  const args = splitArgs(f.slice(open + 1, close));
  if (args.length < 3 || args.length % 2 === 0) return f;
  let body = args[args.length - 1];
  const pairs: [string, string][] = [];
  for (let i = 0; i < args.length - 1; i += 2) {
    const name = args[i].trim().replace(/^_xlpm\./i, '');
    let val = args[i + 1];
    for (const [n, v] of pairs) val = replaceName(val, n, v);
    pairs.push([name, val.trim()]);
  }
  for (const [n, v] of pairs) body = replaceName(body, n, v);
  return expandLet(`${f.slice(0, last.index)}(${body.trim()})${f.slice(close + 1)}`);
}
