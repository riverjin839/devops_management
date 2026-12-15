// 편집기 안 통합 문서 모델 — API 의 SheetTabData(셀 목록) ↔ 편집용 WorkTab(셀 Map).
import FormulaParser from 'fast-formula-parser';
import type { SheetCell, SheetCellValue, SheetExtras, SheetStyle, SheetTabData } from '@/types';
import { cellKey } from './addr';
import { XL_BLACK } from './excelColors';
import type { Computed } from './engine';

export const DEFAULT_COL_W = 96;
export const DEFAULT_ROW_H = 24;
export const HEADER_W = 48;
export const HEADER_H = 24;

export interface WorkTab {
  id?: string;
  name: string;
  hidden: boolean;
  cells: Map<number, SheetCell>;
  styles: SheetStyle[];
  colWidths: Record<string, number>;
  rowHeights: Record<string, number>;
  merges: { r: number; c: number; rs: number; cs: number }[];
  freeze: { rows: number; cols: number };
  /** 2·3단계 속성(조건부 서식·유효성·메모·필터·숨김·인쇄 영역·차트). uid 는 함께 편집에서 탭을 가리키는 고정 id. */
  extras: SheetExtras & { uid: string };
}

export const newUid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

/** 필터 값 비교 키 — backend xlsx_extras.filter_key 와 같은 규칙(정수형 실수는 정수, 논리는 TRUE/FALSE). */
export function filterKey(v: SheetCellValue | null | undefined): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return String(v);
}

export function toWork(t: SheetTabData): WorkTab {
  const cells = new Map<number, SheetCell>();
  for (const c of t.cells ?? []) cells.set(cellKey(c.r, c.c), c);
  return {
    id: t.id,
    name: t.name,
    hidden: !!t.hidden,
    cells,
    styles: t.styles ?? [],
    colWidths: t.colWidths ?? {},
    rowHeights: t.rowHeights ?? {},
    merges: t.merges ?? [],
    freeze: t.freeze ?? { rows: 0, cols: 0 },
    extras: { ...(t.extras ?? {}), uid: t.extras?.uid || newUid() },
  };
}

/** 저장용 — 수식 셀엔 계산값(Excel 캐시 값)을 함께 넣는다. 쓰이지 않는 스타일은 걷어낸다. */
export function fromWork(t: WorkTab, computed: Map<number, Computed> | undefined): SheetTabData {
  const used = new Map<number, number>();
  const styles: SheetStyle[] = [];
  const cells: SheetCell[] = [];
  const sorted = [...t.cells.values()].sort((a, b) => a.r - b.r || a.c - b.c);
  for (const c of sorted) {
    const out: SheetCell = { r: c.r, c: c.c };
    if (c.f) {
      out.f = c.f;
      const res = computed?.get(cellKey(c.r, c.c));
      if (res?.err) { out.v = res.err; out.t = 'e'; } else if (res && res.v !== null) out.v = res.v;
    } else if (c.v !== undefined && c.v !== null && c.v !== '') {
      out.v = c.v;
      if (c.t === 'e') out.t = 'e';
    }
    if (c.s !== undefined && t.styles[c.s] && Object.keys(t.styles[c.s]).length) {
      let idx = used.get(c.s);
      if (idx === undefined) {
        idx = styles.length;
        styles.push(t.styles[c.s]);
        used.set(c.s, idx);
      }
      out.s = idx;
    }
    if (out.v !== undefined || out.f || out.s !== undefined) cells.push(out);
  }
  return {
    id: t.id, name: t.name, hidden: t.hidden, cells, styles,
    colWidths: t.colWidths, rowHeights: t.rowHeights, merges: t.merges, freeze: t.freeze,
    extras: cleanExtras(t.extras),
  };
}

/** 빈 목록·null 은 빼고 보낸다(저장 크기·버전 비교를 줄인다). */
export function cleanExtras(ex: SheetExtras): SheetExtras {
  const out: SheetExtras = {};
  for (const [k, v] of Object.entries(ex) as [keyof SheetExtras, unknown][]) {
    if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) continue;
    (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

export const colW = (t: WorkTab, c: number) => t.colWidths[String(c)] ?? DEFAULT_COL_W;
export const rowH = (t: WorkTab, r: number) => t.rowHeights[String(r)] ?? DEFAULT_ROW_H;

/** 키를 모든 깊이에서 정렬한 JSON — 배열 replacer 는 안쪽 객체(border.top 등)의 키까지 걸러 다른 테두리를 같게 본다. */
function stableKey(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(stableKey).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stableKey(o[k])}`).join(',')}}`;
}

/** 스타일 표에 같은 스타일이 있으면 그 번호, 없으면 추가(표는 늘어나기만 — 저장할 때 정리). */
export function styleIndex(t: WorkTab, st: SheetStyle): number | undefined {
  const clean = Object.fromEntries(Object.entries(st).filter(([, v]) => v !== undefined && v !== false && v !== '')) as SheetStyle;
  if (!Object.keys(clean).length) return undefined;
  const key = stableKey(clean);
  const found = t.styles.findIndex((s) => stableKey(s) === key);
  if (found >= 0) return found;
  t.styles.push(clean);
  return t.styles.length - 1;
}

// ── 입력 해석 ─────────────────────────────────────────────────────────────────
const EXCEL_EPOCH = Date.UTC(1899, 11, 30);
export function dateSerial(y: number, m: number, d: number): number {
  return Math.round((Date.UTC(y, m - 1, d) - EXCEL_EPOCH) / 86_400_000);
}
export function todaySerial(): number {
  const n = new Date();
  return dateSerial(n.getFullYear(), n.getMonth() + 1, n.getDate());
}

export interface ParsedInput { v?: SheetCellValue; f?: string; fmt?: string; text?: boolean }

/** Excel 처럼 입력을 해석한다 — =수식, 숫자(1,234 · 12% · -3.5), TRUE/FALSE, 날짜(2026-12-14), '글자. */
export function parseInput(raw: string): ParsedInput {
  if (raw === '') return {};
  if (raw.startsWith("'")) return { v: raw.slice(1), text: true };
  if (raw.startsWith('=') && raw.length > 1) return { f: raw.slice(1) };
  const s = raw.trim();
  if (/^[+-]?(\d{1,3}(,\d{3})+|\d+)?(\.\d+)?([eE][+-]?\d+)?$/.test(s) && /\d/.test(s)) {
    if (/^0\d/.test(s)) return { v: raw }; // 앞자리 0(코드·전화번호)은 글자
    return { v: Number(s.replace(/,/g, '')), fmt: s.includes(',') ? '#,##0' + (s.includes('.') ? '.00' : '') : undefined };
  }
  const pct = /^([+-]?\d+(\.\d+)?)%$/.exec(s);
  if (pct) return { v: Number(pct[1]) / 100, fmt: pct[2] ? '0.00%' : '0%' };
  const cur = /^[₩$]([+-]?[\d,]+(\.\d+)?)$/.exec(s);
  if (cur) return { v: Number(cur[1].replace(/,/g, '')), fmt: s[0] === '$' ? '$#,##0.00' : '₩#,##0' };
  if (/^(TRUE|FALSE)$/i.test(s)) return { v: s.toUpperCase() === 'TRUE' };
  const dt = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (dt) {
    const [y, m, d] = [Number(dt[1]), Number(dt[2]), Number(dt[3])];
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) return { v: dateSerial(y, m, d), fmt: 'yyyy-mm-dd' };
  }
  const tm = /^(\d{1,2}):(\d{2})(:(\d{2}))?$/.exec(s);
  if (tm && Number(tm[1]) < 24 && Number(tm[2]) < 60) {
    return { v: (Number(tm[1]) * 3600 + Number(tm[2]) * 60 + Number(tm[4] ?? 0)) / 86400, fmt: tm[3] ? 'hh:mm:ss' : 'hh:mm' };
  }
  return { v: raw };
}

/** 편집할 때 보여 줄 원문 — 수식은 =..., 날짜 형식 숫자는 날짜 글자. */
export function editText(cell: SheetCell | undefined, st: SheetStyle | undefined): string {
  if (!cell) return '';
  if (cell.f) return `=${cell.f}`;
  if (cell.v === undefined || cell.v === null) return '';
  if (typeof cell.v === 'boolean') return cell.v ? 'TRUE' : 'FALSE';
  if (typeof cell.v === 'number' && st?.fmt && isDateFmt(st.fmt)) return formatValue(cell.v, st.fmt.includes('h') ? 'yyyy-mm-dd hh:mm' : 'yyyy-mm-dd');
  if (typeof cell.v === 'number' && st?.fmt?.includes('%')) return `${round(cell.v * 100)}%`;
  return String(cell.v);
}

const round = (n: number) => Number(n.toPrecision(15));

export function isDateFmt(fmt: string): boolean {
  const f = fmt.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
  return /[yd]/i.test(f) || (/m/i.test(f) && /[hs]/i.test(f)) || /^m{1,4}$/i.test(f.trim());
}

// ── 표시 ──────────────────────────────────────────────────────────────────────
function generalNumber(n: number): string {
  if (Number.isInteger(n) && Math.abs(n) < 1e11) return String(n);
  const abs = Math.abs(n);
  if (abs !== 0 && (abs >= 1e11 || abs < 1e-9)) return n.toExponential(5).replace(/\.?0+e/, 'E').replace('e', 'E');
  return String(Number(n.toPrecision(10)));
}

export function formatValue(v: SheetCellValue | null, fmt?: string): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'number') {
    if (fmt && fmt !== 'General' && fmt !== '@') {
      try {
        return FormulaParser.SSF.format(fmt, v);
      } catch {
        return generalNumber(v);
      }
    }
    return generalNumber(v);
  }
  return v;
}

export function displayOf(res: Computed, st: SheetStyle | undefined): string {
  if (res.err) return res.err;
  return formatValue(res.v, st?.fmt);
}

/** 기본 맞춤 — 숫자 오른쪽, 논리·오류 가운데, 글자 왼쪽(Excel 동일). */
export function defaultAlign(res: Computed): 'left' | 'center' | 'right' {
  if (res.err || typeof res.v === 'boolean') return 'center';
  return typeof res.v === 'number' ? 'right' : 'left';
}

// ── 셀 서식 → CSS 클래스 ───────────────────────────────────────────────────────
// 셀 서식 색은 사용자 데이터(xlsx 의 색)라 토큰이 아니다 — 문서 단위 <style> 하나로 만들고 셀은 클래스만 든다.
// 「자동」 글자색은 테마 전경색을 따르고, 채우기가 있는데 글자색이 자동이면 Excel 처럼 검정.
const HEX = /^#[0-9A-Fa-f]{6}$/;
const BORDER_CSS: Record<string, string> = {
  thin: '1px solid', hair: '1px solid', medium: '2px solid', thick: '3px solid', dashed: '1px dashed',
  mediumDashed: '2px dashed', dotted: '1px dotted', double: '3px double', dashDot: '1px dashed',
  mediumDashDot: '2px dashed', dashDotDot: '1px dotted', mediumDashDotDot: '2px dotted', slantDashDot: '2px dashed',
};

export function styleCss(scope: string, styles: SheetStyle[]): string {
  const out: string[] = [];
  styles.forEach((st, i) => {
    const sel = `.${scope} .xs-${i}`;
    const decl: string[] = [];
    if (st.bold) decl.push('font-weight:600');
    if (st.italic) decl.push('font-style:italic');
    const deco = [st.underline && 'underline', st.strike && 'line-through'].filter(Boolean).join(' ');
    if (deco) decl.push(`text-decoration:${deco}`);
    if (st.color && HEX.test(st.color)) decl.push(`color:${st.color}`);
    else if (st.fill && HEX.test(st.fill)) decl.push('color:#000000');
    if (st.fill && HEX.test(st.fill)) decl.push(`background:${st.fill}`);
    if (st.size && st.size > 0 && st.size < 200) decl.push(`font-size:${Math.round(st.size * 4 / 3 * 10) / 10}px`);
    if (st.font && /^[\w\s가-힣-]{1,60}$/.test(st.font)) decl.push(`font-family:"${st.font}",inherit`);
    if (st.h) decl.push(`justify-content:${st.h === 'left' ? 'flex-start' : st.h === 'right' ? 'flex-end' : 'center'};text-align:${st.h}`);
    if (st.v) decl.push(`align-items:${st.v === 'top' ? 'flex-start' : st.v === 'bottom' ? 'flex-end' : 'center'}`);
    if (st.wrap) decl.push('white-space:pre-wrap;word-break:break-word');
    if (st.indent) decl.push(`padding-left:${4 + st.indent * 9}px`);
    if (decl.length) out.push(`${sel}{${decl.join(';')}}`);
    if (st.border) {
      const b: string[] = [];
      for (const side of ['top', 'right', 'bottom', 'left'] as const) {
        const s = st.border[side];
        if (!s) continue;
        const css = BORDER_CSS[s.style] ?? '1px solid';
        const color = HEX.test(s.color) ? s.color : XL_BLACK;
        b.push(`border-${side}:${css} ${color}`);
      }
      if (b.length) out.push(`${sel}::after{content:"";position:absolute;inset:-1px 0 0 -1px;pointer-events:none;${b.join(';')}}`);
    }
  });
  return out.join('\n');
}
