// 셀 주소(A1) ↔ 행·열(0-based), 수식 안 참조 옮기기(채우기·붙여넣기·행/열 삽입).

export const MAX_ROWS = 1_048_576;
export const MAX_COLS = 16_384;

export function colName(c: number): string {
  let s = '';
  let n = c + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export function colIndex(name: string): number {
  let n = 0;
  for (const ch of name.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export function a1(r: number, c: number): string {
  return `${colName(c)}${r + 1}`;
}

export function parseA1(ref: string): { r: number; c: number } | null {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(ref.trim());
  if (!m) return null;
  const r = Number(m[2]) - 1;
  const c = colIndex(m[1]);
  if (r < 0 || r >= MAX_ROWS || c < 0 || c >= MAX_COLS) return null;
  return { r, c };
}

export interface Range { r0: number; c0: number; r1: number; c1: number }

export function normRange(a: { r: number; c: number }, b: { r: number; c: number }): Range {
  return { r0: Math.min(a.r, b.r), c0: Math.min(a.c, b.c), r1: Math.max(a.r, b.r), c1: Math.max(a.c, b.c) };
}

export function rangeA1(rg: Range): string {
  const s = a1(rg.r0, rg.c0);
  return rg.r0 === rg.r1 && rg.c0 === rg.c1 ? s : `${s}:${a1(rg.r1, rg.c1)}`;
}

export function parseRangeA1(text: string): Range | null {
  const [a, b] = text.split(':');
  const p = parseA1(a);
  if (!p) return null;
  const q = b ? parseA1(b) : p;
  return q ? normRange(p, q) : null;
}

export const cellKey = (r: number, c: number) => r * MAX_COLS + c;
export const keyRow = (k: number) => Math.floor(k / MAX_COLS);
export const keyCol = (k: number) => k % MAX_COLS;

/** 시트 이름을 수식 참조용으로 — 공백·특수문자가 있으면 작은따옴표. */
export function quoteSheet(name: string): string {
  return /^[A-Za-z_ㄱ-힝][\w.ㄱ-힝]*$/.test(name) && !parseA1(name) ? name : `'${name.replace(/'/g, "''")}'`;
}

// 참조 토큰: [시트!]A1[:B2] | [시트!]A:B | [시트!]1:3  — 문자열 리터럴 밖, 함수 이름(LOG10( 등) 제외.
const REF_RE =
  /((?:'(?:[^']|'')+'|[A-Za-z_ㄱ-힝][\w.ㄱ-힝]*)!)?(?<![\w.$ㄱ-힝])(\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?\d+:\$?\d+)(?![\w(])/g;

export interface RefPart { col?: number; row?: number; colAbs: boolean; rowAbs: boolean }

function parsePart(p: string): RefPart {
  const m = /^(\$?)([A-Za-z]{1,3})?(\$?)(\d+)?$/.exec(p);
  if (!m) return { colAbs: false, rowAbs: false };
  return {
    colAbs: m[1] === '$' && !!m[2],
    col: m[2] ? colIndex(m[2]) : undefined,
    rowAbs: (m[2] ? m[3] === '$' : m[1] === '$') && !!m[4],
    row: m[4] ? Number(m[4]) - 1 : undefined,
  };
}

function fmtPart(p: RefPart): string {
  return `${p.col !== undefined ? `${p.colAbs ? '$' : ''}${colName(p.col)}` : ''}${p.row !== undefined ? `${p.rowAbs ? '$' : ''}${p.row + 1}` : ''}`;
}

/** 문자열 리터럴("...")을 건너뛰며 참조 토큰마다 fn 을 부른다. fn 이 null 을 주면 그 참조는 #REF!. */
export function mapRefs(
  formula: string,
  fn: (sheet: string | null, parts: RefPart[]) => RefPart[] | null,
): string {
  let out = '';
  let i = 0;
  while (i < formula.length) {
    const q = formula.indexOf('"', i);
    const chunk = q === -1 ? formula.slice(i) : formula.slice(i, q);
    out += chunk.replace(REF_RE, (_m: string, sheetPrefix: string | undefined, ref: string) => {
      const sheet = sheetPrefix ? sheetPrefix.slice(0, -1).replace(/^'|'$/g, '').replace(/''/g, "'") : null;
      const parts = ref.split(':').map(parsePart);
      const res = fn(sheet, parts);
      if (!res) return `${sheetPrefix ?? ''}#REF!`;
      return `${sheetPrefix ?? ''}${res.map(fmtPart).join(':')}`;
    });
    if (q === -1) break;
    const end = formula.indexOf('"', q + 1);
    // "" 는 문자열 안 따옴표 — 다음 닫는 따옴표까지 통째로 넘긴다
    let e = end;
    while (e !== -1 && formula[e + 1] === '"') e = formula.indexOf('"', e + 2);
    if (e === -1) { out += formula.slice(q); break; }
    out += formula.slice(q, e + 1);
    i = e + 1;
  }
  return out;
}

/** 수식을 dr·dc 만큼 옮긴다(상대 참조만) — 채우기·복사 붙여넣기. 범위를 벗어나면 #REF!. */
export function shiftFormula(formula: string, dr: number, dc: number): string {
  if (!dr && !dc) return formula;
  return mapRefs(formula, (_sheet, parts) => {
    const next = parts.map((p) => ({
      ...p,
      row: p.row !== undefined && !p.rowAbs ? p.row + dr : p.row,
      col: p.col !== undefined && !p.colAbs ? p.col + dc : p.col,
    }));
    return next.every((p) => (p.row === undefined || (p.row >= 0 && p.row < MAX_ROWS)) && (p.col === undefined || (p.col >= 0 && p.col < MAX_COLS)))
      ? next : null;
  });
}

/**
 * 행·열 삽입/삭제에 맞춰 참조를 고친다(절대·상대 모두 — Excel 과 같다).
 * axis='row': at 이상 행이 count 만큼 밀린다(count<0 이면 삭제, 지워진 칸만 가리키면 #REF!).
 */
export function adjustForInsert(
  formula: string, axis: 'row' | 'col', at: number, count: number, targetSheet: string, ownSheet: string,
): string {
  return mapRefs(formula, (sheet, parts) => {
    const s = sheet ?? ownSheet;
    if (s.toLowerCase() !== targetSheet.toLowerCase()) return parts;
    const key = axis === 'row' ? 'row' : 'col';
    const vals = parts.map((p) => p[key]);
    if (vals.some((v) => v === undefined)) return parts;
    if (count > 0) {
      return parts.map((p) => ({ ...p, [key]: (p[key] as number) >= at ? (p[key] as number) + count : p[key] }));
    }
    const del = -count;
    const end = at + del; // [at, end) 삭제
    const move = (v: number) => (v >= end ? v - del : v);
    if (parts.length === 1) {
      const v = vals[0] as number;
      if (v >= at && v < end) return null;
      return [{ ...parts[0], [key]: move(v) }];
    }
    let [a, b] = vals as number[];
    if (a > b) [a, b] = [b, a];
    if (a >= at && b < end) return null;
    const na = a >= at && a < end ? at : move(a);
    const nb = b >= at && b < end ? at - 1 : move(b);
    return [{ ...parts[0], [key]: na }, { ...parts[1], [key]: Math.max(na, nb) }];
  });
}

/** 시트 이름 변경 — 수식 안 참조의 시트 이름도 바꾼다. */
export function renameSheetRefs(formula: string, from: string, to: string): string {
  if (!formula.includes('!')) return formula;
  return formula.replace(
    /('(?:[^']|'')+'|[A-Za-z_ㄱ-힝][\w.ㄱ-힝]*)!/g,
    (whole, s: string) => (s.replace(/^'|'$/g, '').replace(/''/g, "'").toLowerCase() === from.toLowerCase() ? `${quoteSheet(to)}!` : whole),
  );
}

/** 범위 글자("A1:C9")를 행·열 삽입(count>0)·삭제(count<0)에 맞춰 옮긴다. 범위가 통째로 지워지면 null. */
export function adjustRangeStr(text: string, axis: 'row' | 'col', at: number, count: number): string | null {
  const rg = parseRangeA1(text);
  if (!rg) return text;
  let lo = axis === 'row' ? rg.r0 : rg.c0;
  let hi = axis === 'row' ? rg.r1 : rg.c1;
  if (count > 0) {
    if (lo >= at) lo += count;
    if (hi >= at) hi += count;
  } else {
    const n = -count;
    const end = at + n - 1;
    if (lo >= at && hi <= end) return null;
    const map = (v: number) => (v < at ? v : v > end ? v - n : at);
    lo = map(lo);
    hi = hi > end ? hi - n : Math.min(hi, at - 1);
    if (hi < lo) return null;
  }
  const next = axis === 'row' ? { ...rg, r0: lo, r1: hi } : { ...rg, c0: lo, c1: hi };
  return rangeA1(next);
}

/** 범위 안 칸인가 */
export const inRangeA1 = (text: string, r: number, c: number) => {
  const rg = parseRangeA1(text);
  return !!rg && r >= rg.r0 && r <= rg.r1 && c >= rg.c0 && c <= rg.c1;
};
