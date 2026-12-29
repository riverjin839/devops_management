// 클립보드 — Excel ↔ PEP 복사·붙여넣기(text/plain TSV + text/html 표, 서식 유지).
import type { SheetCell, SheetStyle } from '@/types';
import { XL_BLACK, XL_NAMED, XL_WHITE } from './excelColors';
import { parseInput, type ParsedInput } from './model';

export interface ClipCell { v?: SheetCell['v']; f?: string; t?: 'e'; style?: SheetStyle; /** 계산값 — 값만 붙여넣기(Ctrl+Shift+V) */ val?: SheetCell['v'] | null }
export interface InternalClip { text: string; r0: number; c0: number; cells: (ClipCell | null)[][] }

/** 이 창에서 마지막으로 복사한 내용 — 같은 글자가 붙여넣어지면 수식·서식까지 그대로 옮긴다. */
let internal: InternalClip | null = null;
export const setInternalClip = (c: InternalClip | null) => { internal = c; };
export const getInternalClip = () => internal;

const nl = (s: string) => s.replace(/\r\n?/g, '\n').replace(/\n$/, '');
export const sameClip = (a: string, b: string) => nl(a) === nl(b);

function tsvCell(s: string): string {
  return /[\t\n"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toTsv(rows: string[][]): string {
  return rows.map((r) => r.map(tsvCell).join('\t')).join('\r\n') + '\r\n';
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');

export function toHtml(rows: { text: string; style?: SheetStyle; num?: number }[][]): string {
  const body = rows.map((r) => `<tr>${r.map(({ text, style, num }) => {
    const css: string[] = [];
    if (style?.bold) css.push('font-weight:700');
    if (style?.italic) css.push('font-style:italic');
    if (style?.underline) css.push('text-decoration:underline');
    if (style?.color) css.push(`color:${style.color}`);
    if (style?.fill) css.push(`background:${style.fill}`);
    if (style?.h) css.push(`text-align:${style.h}`);
    if (style?.fmt) css.push(`mso-number-format:"${style.fmt.replace(/"/g, '\\"')}"`);
    const attrs = `${css.length ? ` style='${css.join(';')}'` : ''}${num !== undefined ? ` x:num="${num}"` : ''}`;
    return `<td${attrs}>${esc(text)}</td>`;
  }).join('')}</tr>`).join('');
  return `<html xmlns:x="urn:schemas-microsoft-com:office:excel"><body><table>${body}</table></body></html>`;
}

/** 따옴표 칸이 닫히는 위치 — 닫는 `"` 뒤가 탭·줄바꿈·끝이어야 한다. 없으면 -1. */
function quoteEnd(s: string, open: number): number {
  // Excel 칸 글자 한도(32,767자) 안에서만 찾는다 — 닫히지 않는 `"` 가 많아도 붙여넣기가 느려지지 않게
  const stop = Math.min(s.length, open + 70_000);
  for (let i = open + 1; i < stop; i += 1) {
    if (s[i] !== '"') continue;
    if (s[i + 1] === '"') { i += 1; continue; }
    const next = s[i + 1];
    return next === undefined || next === '\t' || next === '\n' ? i : -1;
  }
  return -1;
}

/** TSV(따옴표로 묶인 줄바꿈 포함) → 2차원 문자열.
 * `"24인치` 처럼 `"` 로 시작하지만 닫히지 않는 칸은 글자 그대로 둔다 — 따옴표 칸으로 읽으면 뒤의 행을 전부 한 칸에 삼킨다. */
export function parseTsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  const s = text.replace(/\r\n?/g, '\n');
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (ch === '"' && cur === '') {
      const end = quoteEnd(s, i);
      if (end !== -1) { cur = s.slice(i + 1, end).replace(/""/g, '"'); i = end; continue; }
    }
    if (ch === '\t') { row.push(cur); cur = ''; } else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; } else cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

function cssColor(v: string | undefined): string | undefined {
  if (!v) return undefined;
  const s = v.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s.toUpperCase();
  if (/^#[0-9a-f]{3}$/.test(s)) return `#${s.slice(1).split('').map((ch) => ch + ch).join('')}`.toUpperCase();
  const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(s);
  if (m) return `#${[m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
  return XL_NAMED[s];
}

function declMap(css: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of css.split(';')) {
    const i = part.indexOf(':');
    if (i > 0) out[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim();
  }
  return out;
}

/** Excel·웹 페이지에서 복사한 HTML 표 → 값 + 기본 서식. 표가 없으면 null. */
export function parseHtmlTable(html: string): { input: ParsedInput; style?: SheetStyle }[][] | null {
  if (!/<table/i.test(html)) return null;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  // Excel 은 서식을 <style> 의 .xl65{...} 클래스로 준다
  const classes: Record<string, Record<string, string>> = {};
  doc.querySelectorAll('style').forEach((el) => {
    const re = /\.([\w-]+)\s*\{([^}]*)\}/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(el.textContent ?? ''))) classes[m[1]] = declMap(m[2]);
  });
  const rows: { input: ParsedInput; style?: SheetStyle }[][] = [];
  // 세로 병합(rowspan)이 차지한 칸 — 아래 행에는 그 <td> 가 없어서 비워 두지 않으면 열이 왼쪽으로 밀린다
  const taken = new Set<string>();
  doc.querySelectorAll('tr').forEach((tr, ri) => {
    const row: { input: ParsedInput; style?: SheetStyle }[] = [];
    const skipTaken = () => { while (taken.has(`${ri}:${row.length}`)) row.push({ input: {} }); };
    tr.querySelectorAll('td,th').forEach((td) => {
      skipTaken();
      td.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
      const decl: Record<string, string> = {};
      td.classList.forEach((cls) => Object.assign(decl, classes[cls] ?? {}));
      Object.assign(decl, declMap(td.getAttribute('style') ?? ''));
      const text = (td as HTMLElement).innerText ?? td.textContent ?? '';
      const num = td.getAttribute('x:num');
      const input = num !== null && num !== '' && !Number.isNaN(Number(num)) ? { v: Number(num) } : parseInput(text.replace(/\u00a0/g, ' ').trim());
      const style: SheetStyle = {};
      const fw = decl['font-weight'];
      if (td.tagName === 'TH' || fw === 'bold' || Number(fw) >= 600 || td.querySelector('b,strong')) style.bold = true;
      if (decl['font-style'] === 'italic' || td.querySelector('i,em')) style.italic = true;
      if ((decl['text-decoration'] ?? '').includes('underline')) style.underline = true;
      if ((decl['text-decoration'] ?? '').includes('line-through')) style.strike = true;
      const color = cssColor(decl.color);
      if (color && color !== XL_BLACK) style.color = color;
      const bg = cssColor(decl['background'] ?? decl['background-color']);
      if (bg && bg !== XL_WHITE) style.fill = bg;
      const ta = decl['text-align'];
      if (ta === 'center' || ta === 'right' || ta === 'left') style.h = ta;
      const mso = decl['mso-number-format'];
      if (mso) {
        const fmt = mso.replace(/^["']|["']$/g, '').replace(/\\(.)/g, '$1');
        if (fmt && fmt !== 'General' && fmt !== '@') style.fmt = fmt;
      } else if (input.fmt) style.fmt = input.fmt;
      const colspan = Math.min(Number(td.getAttribute('colspan')) || 1, 1000);
      const rowspan = Math.min(Number(td.getAttribute('rowspan')) || 1, 1000);
      const c0 = row.length;
      row.push({ input, style: Object.keys(style).length ? style : undefined });
      for (let i = 1; i < colspan; i += 1) row.push({ input: {} });
      for (let dr = 1; dr < rowspan; dr += 1) for (let dc = 0; dc < colspan; dc += 1) taken.add(`${ri + dr}:${c0 + dc}`);
    });
    skipTaken();
    rows.push(row);
  });
  return rows.length ? rows : null;
}
