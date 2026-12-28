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

/** TSV(따옴표로 묶인 줄바꿈 포함) → 2차원 문자열. */
export function parseTsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let q = false;
  const s = text.replace(/\r\n?/g, '\n');
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (q) {
      if (ch === '"' && s[i + 1] === '"') { cur += '"'; i += 1; } else if (ch === '"') q = false; else cur += ch;
    } else if (ch === '"' && cur === '') q = true;
    else if (ch === '\t') { row.push(cur); cur = ''; } else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; } else cur += ch;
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
  doc.querySelectorAll('tr').forEach((tr) => {
    const row: { input: ParsedInput; style?: SheetStyle }[] = [];
    tr.querySelectorAll('td,th').forEach((td) => {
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
      const colspan = Number(td.getAttribute('colspan') ?? 1);
      row.push({ input, style: Object.keys(style).length ? style : undefined });
      for (let i = 1; i < colspan && i < 1000; i += 1) row.push({ input: {} });
    });
    rows.push(row);
  });
  return rows.length ? rows : null;
}
