// 시트 편집기 — Excel 배치: 도구 모음 → 이름 상자 + fx 수식 입력줄 → 격자 → 시트 탭 + 상태 표시줄.
// 실행 로그 화면 없음 — 저장·가져오기·내보내기 실패는 오류 토스트(사유 한 줄)로만(CLAUDE.md riverjin839 요청).
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  AlignCenter, AlignLeft, AlignRight, ArrowDownAZ, ArrowUpAZ, Bold, Eraser, Grid2x2, Italic, Merge,
  PaintBucket, Pin, Plus, Redo2, Sigma, Square, BoxSelect, Strikethrough, Type, Underline, Undo2, WrapText,
} from 'lucide-react';
import type { SheetCell, SheetDoc, SheetStyle } from '@/types';
import { useToast } from '@/components/common';
import { cn } from '@/lib/utils';
import {
  MAX_COLS, MAX_ROWS, a1, cellKey, colIndex, keyCol, keyRow, normRange, parseRangeA1, rangeA1, shiftFormula, type Range,
} from './addr';
import { cellValue } from './engine';
import { XL_BLACK, XL_WHITE } from './excelColors';
import { SheetGrid, type GridSel } from './SheetGrid';
import { MAX_FREEZE, WorkbookStore } from './store';
import {
  getInternalClip, parseHtmlTable, parseTsv, sameClip, setInternalClip, toHtml, toTsv, type ClipCell,
} from './clipboard';
import { displayOf, editText, parseInput, styleIndex, todaySerial, toWork, type WorkTab } from './model';

const FORMATS: [string, string][] = [
  ['일반', ''], ['숫자', '#,##0'], ['숫자 (소수 2자리)', '#,##0.00'], ['통화', '₩#,##0'],
  ['회계', '_-₩* #,##0_-;-₩* #,##0_-;_-₩* "-"_-;_-@_-'], ['백분율', '0%'], ['백분율 (소수 2자리)', '0.00%'],
  ['날짜', 'yyyy-mm-dd'], ['날짜 시간', 'yyyy-mm-dd hh:mm'], ['시간', 'hh:mm:ss'], ['지수', '0.00E+00'], ['텍스트', '@'],
];
const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36];
const MAX_COPY_CELLS = 200_000;

const TB_BTN = 'inline-flex h-7 w-7 items-center justify-center rounded-xl text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40';
const TB_ON = 'bg-secondary text-primary';
const TB_SELECT = 'h-7 rounded-xl border border-border bg-card px-1.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

interface EditState { r: number; c: number; text: string; mode: 'enter' | 'edit'; fromBar: boolean }
interface Menu { x: number; y: number; axis?: 'row' | 'col' }
interface TabMenu { x: number; y: number; i: number }

export interface SheetEditorHandle { store: WorkbookStore }

export interface SheetEditorActions {
  saveNow: () => Promise<boolean>;
  replace: (doc: SheetDoc) => void;
  /** 지금 보는 시트 — id 는 한 번도 저장 안 된 새 시트면 없다(saveNow 뒤에 채워진다) */
  activeTab: () => { id?: string; name: string; tabCount: number };
}

interface Props {
  doc: SheetDoc;
  /** 저장 — 새 버전 번호를 돌려준다. 실패하면 throw(호출부가 토스트). */
  onSave: (tabs: ReturnType<WorkbookStore['serialize']>, baseVersion: number) => Promise<{ version: number; tabIds: string[] }>;
  onStatus: (s: { state: 'saved' | 'dirty' | 'saving' | 'error' | 'conflict'; version: number; detail?: string }) => void;
  /** 바깥(헤더)에서 「지금 저장」·「새로 불러오기」를 부를 수 있게 */
  bindActions?: (a: SheetEditorActions) => void;
}

const ctrl = (e: React.KeyboardEvent | KeyboardEvent) => e.ctrlKey || e.metaKey;

export function SheetEditor({ doc, onSave, onStatus, bindActions }: Props) {
  const toast = useToast();
  const store = useMemo(() => new WorkbookStore(doc.tabs.map(toWork)), [doc.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useSyncExternalStore(store.subscribe, store.getRev);
  const tab = store.tab;
  const ti = store.active;
  const calc = store.computed();
  const computed = calc.values[ti];

  const [anchor, setAnchor] = useState({ r: 0, c: 0 });
  const [focus, setFocus] = useState({ r: 0, c: 0 });
  const [edit, setEdit] = useState<EditState | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [tabMenu, setTabMenu] = useState<TabMenu | null>(null);
  const [renaming, setRenaming] = useState<{ i: number; text: string } | null>(null);
  const [extra, setExtra] = useState({ rows: 0, cols: 0 });
  const [nameBox, setNameBox] = useState<string | null>(null);
  const dragging = useRef<'cell' | 'row' | 'col' | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<HTMLTextAreaElement | null>(null);
  const versionRef = useRef(doc.version);
  const savedDirty = useRef(store.dirtyRev);
  const saving = useRef<Promise<boolean> | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const replaceGen = useRef(0);

  // ── 저장(디바운스 1.5초, 낙관적 잠금) ─────────────────────────────────────────
  const saveNow = useCallback(async (): Promise<boolean> => {
    // 같은 저장을 기다린 호출이 여럿이어도 한 번에 하나만 보낸다 — 같은 base_version 을 두 번 보내면 자기 저장끼리 409.
    while (saving.current) await saving.current;
    if (savedDirty.current === store.dirtyRev) return true;
    const dirtyAt = store.dirtyRev;
    const gen = replaceGen.current;
    const run = (async () => {
      // 첫 await 전에 끝나면 finally 가 아래 `saving.current = run` 보다 먼저 돌아 잠금이 풀리지 않는다
      await Promise.resolve();
      onStatus({ state: 'saving', version: versionRef.current });
      try {
        const res = await onSave(store.serialize(), versionRef.current);
        // 저장 중에 내용이 통째로 바뀌었으면(가져오기·되돌리기) 늦게 온 응답으로 버전을 되돌리지 않는다
        if (gen !== replaceGen.current) return true;
        versionRef.current = res.version;
        res.tabIds.forEach((id, i) => { if (store.tabs[i]) store.tabs[i].id = id; });
        savedDirty.current = dirtyAt;
        onStatus({ state: store.dirtyRev === dirtyAt ? 'saved' : 'dirty', version: res.version });
        return true;
      } catch (e) {
        const status = (e as { response?: { status?: number } })?.response?.status;
        const detail = (e as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
        if (gen !== replaceGen.current) return false;
        onStatus({ state: status === 409 ? 'conflict' : 'error', version: versionRef.current, detail: typeof detail === 'string' ? detail : undefined });
        return false;
      } finally {
        saving.current = null;
      }
    })();
    saving.current = run;
    return run;
  }, [store, onSave, onStatus]);

  useEffect(() => {
    if (store.dirtyRev === savedDirty.current) return;
    onStatus({ state: 'dirty', version: versionRef.current });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { void saveNow(); }, 1500);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.dirtyRev]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (store.dirtyRev !== savedDirty.current) { e.preventDefault(); e.returnValue = ''; }
    };
    window.addEventListener('beforeunload', warn);
    return () => { window.removeEventListener('beforeunload', warn); window.clearTimeout(timer.current); };
  }, [store]);

  useEffect(() => {
    bindActions?.({
      saveNow,
      activeTab: () => ({ id: store.tab?.id, name: store.tab?.name ?? '', tabCount: store.tabs.length }),
      replace: (next) => {
        replaceGen.current += 1;
        window.clearTimeout(timer.current);
        store.reset(next.tabs.map(toWork));
        versionRef.current = next.version;
        savedDirty.current = store.dirtyRev;
        onStatus({ state: 'saved', version: next.version });
      },
    });
  }, [bindActions, saveNow, store, onStatus]);

  // ── 선택 ───────────────────────────────────────────────────────────────────
  const mergeOf = useCallback((r: number, c: number) => tab.merges.find((m) => r >= m.r && r < m.r + m.rs && c >= m.c && c < m.c + m.cs), [tab.merges]);
  const range: Range = useMemo(() => {
    const rg = normRange(anchor, focus);
    // 걸친 병합은 통째로
    for (const m of tab.merges) {
      if (m.r <= rg.r1 && m.r + m.rs - 1 >= rg.r0 && m.c <= rg.c1 && m.c + m.cs - 1 >= rg.c0) {
        rg.r0 = Math.min(rg.r0, m.r); rg.c0 = Math.min(rg.c0, m.c);
        rg.r1 = Math.max(rg.r1, m.r + m.rs - 1); rg.c1 = Math.max(rg.c1, m.c + m.cs - 1);
      }
    }
    return rg;
  }, [anchor, focus, tab.merges]);
  const sel: GridSel = { range, active: anchor };

  const used = useMemo(() => {
    let maxR = -1;
    let maxC = -1;
    for (const k of tab.cells.keys()) { maxR = Math.max(maxR, keyRow(k)); maxC = Math.max(maxC, keyCol(k)); }
    return { maxR, maxC };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, store.rev]);
  // 머리글로 고른 열 전체(행 1~끝)·행 전체(A~XFD)는 끝 칸까지 격자를 늘리거나 스크롤하지 않는다
  const wholeCol = anchor.r === 0 && focus.r === MAX_ROWS - 1;
  const wholeRow = anchor.c === 0 && focus.c === MAX_COLS - 1;
  const rows = Math.min(MAX_ROWS, Math.max(used.maxR + 1, anchor.r + 1, wholeCol ? 0 : focus.r + 1, 100) + 100 + extra.rows);
  const cols = Math.min(MAX_COLS, Math.max(used.maxC + 1, anchor.c + 1, wholeRow ? 0 : focus.c + 1, 26) + 4 + extra.cols);

  const select = useCallback((r: number, c: number, extend = false) => {
    const rr = Math.max(0, Math.min(MAX_ROWS - 1, r));
    const cc = Math.max(0, Math.min(MAX_COLS - 1, c));
    if (extend) setFocus({ r: rr, c: cc });
    else { setAnchor({ r: rr, c: cc }); setFocus({ r: rr, c: cc }); }
  }, []);

  useEffect(() => { setAnchor({ r: 0, c: 0 }); setFocus({ r: 0, c: 0 }); setEdit(null); setExtra({ rows: 0, cols: 0 }); }, [ti]);

  // 선택한 칸이 보이게 스크롤
  useEffect(() => {
    const el = gridRef.current;
    if (!el || wholeCol || wholeRow) return;
    const cell = el.querySelector<HTMLElement>(`[data-r="${focus.r}"][data-c="${focus.c}"]`);
    if (cell) {
      const fr = tab.freeze;
      if (focus.r >= fr.rows || focus.c >= fr.cols) cell.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      return;
    }
    // 아직 그려지지 않은 먼 칸 — 대략 위치로
    el.scrollTop = Math.max(0, focus.r * 24 - el.clientHeight / 2);
    el.scrollLeft = Math.max(0, focus.c * 96 - el.clientWidth / 2);
  }, [focus.r, focus.c, tab.freeze, wholeCol, wholeRow]);

  const cellAt = (r: number, c: number) => tab.cells.get(cellKey(r, c));
  const styleOf = (cell: SheetCell | undefined): SheetStyle | undefined => (cell?.s !== undefined ? tab.styles[cell.s] : undefined);
  const activeCell = cellAt(anchor.r, anchor.c);
  const activeStyle = styleOf(activeCell) ?? {};
  const hasValue = (r: number, c: number) => { const x = cellAt(r, c); return !!x && (x.f !== undefined || (x.v !== undefined && x.v !== '')); };
  const valueAt = (r: number, c: number) => cellValue(cellAt(r, c), computed).v;

  // ── 편집 ───────────────────────────────────────────────────────────────────
  const startEdit = (text: string | null, mode: EditState['mode'], fromBar = false) => {
    const m = mergeOf(anchor.r, anchor.c);
    const r = m ? m.r : anchor.r;
    const c = m ? m.c : anchor.c;
    setEdit({ r, c, text: text ?? editText(cellAt(r, c), styleOf(cellAt(r, c))), mode, fromBar });
  };

  const commitValue = (r: number, c: number, text: string, ws: WorkTab = tab) => {
    const cur = ws.cells.get(cellKey(r, c));
    const parsed = parseInput(text);
    let s = cur?.s;
    if (parsed.fmt && !(s !== undefined && ws.styles[s]?.fmt)) s = styleIndex(ws, { ...(s !== undefined ? ws.styles[s] : {}), fmt: parsed.fmt });
    const next: SheetCell | undefined = parsed.f !== undefined
      ? { r, c, f: parsed.f, s }
      : parsed.v !== undefined
        ? { r, c, v: parsed.v, s }
        : s !== undefined ? { r, c, s } : undefined;
    return next;
  };

  const finishEdit = (move: [number, number] | null) => {
    if (!edit) return;
    const { r, c, text } = edit;
    const f = text.startsWith('=') ? text : null;
    if (f && !/^=.+/.test(f)) { setEdit(null); return; }
    store.setCells([{ r, c, cell: commitValue(r, c, text) }]);
    setEdit(null);
    if (move) select(r + move[0], c + move[1]);
    requestAnimationFrame(() => gridRef.current?.focus());
  };

  const cancelEdit = () => {
    setEdit(null);
    requestAnimationFrame(() => gridRef.current?.focus());
  };

  /** 수식 입력 중 셀을 누르면 참조를 넣는다(Excel 「참조 모드」). */
  const pointMode = edit !== null && edit.text.startsWith('=') && /[=(,+\-*/&<>:^\s]$/.test(edit.text);

  // ── 이동 ───────────────────────────────────────────────────────────────────
  const jump = (r: number, c: number, dr: number, dc: number) => {
    const inBounds = (rr: number, cc: number) => rr >= 0 && cc >= 0 && rr <= Math.max(used.maxR, r) && cc <= Math.max(used.maxC, c);
    let rr = r;
    let cc = c;
    if (hasValue(r, c) && inBounds(r + dr, c + dc) && hasValue(r + dr, c + dc)) {
      while (inBounds(rr + dr, cc + dc) && hasValue(rr + dr, cc + dc)) { rr += dr; cc += dc; }
      return [rr, cc];
    }
    rr += dr; cc += dc;
    while (inBounds(rr, cc) && !hasValue(rr, cc)) { rr += dr; cc += dc; }
    if (!inBounds(rr, cc)) return [dr > 0 ? Math.max(used.maxR, r) : dr < 0 ? 0 : r, dc > 0 ? Math.max(used.maxC, c) : dc < 0 ? 0 : c];
    return [rr, cc];
  };

  const move = (dr: number, dc: number, extend: boolean, jumpEdge: boolean) => {
    const from = extend ? focus : anchor;
    let r = from.r;
    let c = from.c;
    if (jumpEdge) [r, c] = jump(r, c, dr, dc);
    else {
      const m = mergeOf(r, c);
      if (m && !extend) {
        if (dr > 0) r = m.r + m.rs - 1;
        if (dc > 0) c = m.c + m.cs - 1;
        if (dr < 0) r = m.r;
        if (dc < 0) c = m.c;
      }
      r += dr;
      c += dc;
    }
    select(r, c, extend);
  };

  // ── 동작 ───────────────────────────────────────────────────────────────────
  const ranges = [range];
  const style = (patch: Partial<SheetStyle> | null) => store.applyStyle(ranges, patch);
  const toggle = (k: 'bold' | 'italic' | 'underline' | 'strike' | 'wrap') => style({ [k]: activeStyle[k] ? undefined : true });

  const autoSum = () => {
    const { r, c } = anchor;
    const isNum = (rr: number, cc: number) => typeof valueAt(rr, cc) === 'number';
    let start = r - 1;
    while (start >= 0 && isNum(start, c)) start -= 1;
    let text: string;
    if (start < r - 1) text = `=SUM(${a1(start + 1, c)}:${a1(r - 1, c)})`;
    else {
      let left = c - 1;
      while (left >= 0 && isNum(r, left)) left -= 1;
      text = left < c - 1 ? `=SUM(${a1(r, left + 1)}:${a1(r, c - 1)})` : '=SUM()';
    }
    startEdit(text, 'edit');
  };

  const fmtAndSort = (asc: boolean) => {
    let rg = range;
    if (rg.r0 === rg.r1 && rg.c0 === rg.c1) {
      // 한 칸이면 이어진 데이터 영역으로 넓힌다(Excel 동일)
      rg = { ...rg };
      let grew = true;
      while (grew) {
        grew = false;
        for (let c = rg.c0 - 1; c <= rg.c1 + 1; c += 1) {
          if (rg.r0 > 0 && hasValue(rg.r0 - 1, c)) { rg.r0 -= 1; grew = true; break; }
          if (hasValue(rg.r1 + 1, c)) { rg.r1 += 1; grew = true; break; }
        }
        for (let r = rg.r0 - 1; r <= rg.r1 + 1; r += 1) {
          if (rg.c0 > 0 && hasValue(r, rg.c0 - 1)) { rg.c0 -= 1; grew = true; break; }
          if (hasValue(r, rg.c1 + 1)) { rg.c1 += 1; grew = true; break; }
        }
      }
      // 첫 행이 모두 글자이고 둘째 행에 숫자가 있으면 머리글로 보고 뺀다
      let header = rg.r1 > rg.r0;
      for (let c = rg.c0; c <= rg.c1 && header; c += 1) if (typeof valueAt(rg.r0, c) === 'number') header = false;
      if (header) rg.r0 += 1;
    }
    if (rg.r1 - rg.r0 + 1 > 100_000) { toast.error('정렬하지 못했습니다', '10만 행 넘는 범위는 정렬하지 않습니다 — 범위를 나눠 주세요'); return; }
    store.sort(rg, anchor.c, asc, valueAt);
  };

  const toggleFreeze = () => {
    if (tab.freeze.rows || tab.freeze.cols) store.setFreeze(0, 0);
    else if (anchor.r === 0 && anchor.c === 0) store.setFreeze(1, 0);
    else if (anchor.r >= MAX_FREEZE || anchor.c >= MAX_FREEZE) {
      // 서버(services/spreadsheet/model.py)가 이 밖의 값은 0 으로 바꿔 다시 열면 고정이 사라진다
      toast.error('틀을 고정하지 못했습니다', `${a1(anchor.r, anchor.c)} — ${MAX_FREEZE.toLocaleString()}번째 행·열 안쪽에서만 고정합니다`);
    } else store.setFreeze(anchor.r, anchor.c);
  };

  const autoFit = (axis: 'row' | 'col', i: number) => {
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx) return;
    ctx.font = '13px system-ui, sans-serif';
    let max = 0;
    let lines = 1;
    for (const cell of tab.cells.values()) {
      if ((axis === 'col' ? cell.c : cell.r) !== i) continue;
      const text = displayOf(cellValue(cell, computed), styleOf(cell));
      const parts = text.split('\n');
      lines = Math.max(lines, parts.length);
      for (const p of parts) max = Math.max(max, ctx.measureText(p).width * ((styleOf(cell)?.size ?? 11) / 10));
    }
    if (axis === 'col') store.setColWidth(range.c0 <= i && i <= range.c1 ? colsOf(range) : [i], Math.max(30, Math.ceil(max + 14)));
    else store.setRowHeight([i], Math.max(20, lines * 18 + 6));
  };
  const colsOf = (rg: Range) => Array.from({ length: Math.min(rg.c1 - rg.c0 + 1, 1000) }, (_, k) => rg.c0 + k);

  const fillRange = (dir: 'down' | 'right') => {
    const err = store.fill(range, dir);
    if (err) toast.error('채우지 못했습니다', err);
  };

  const insertAt = (axis: 'row' | 'col', remove: boolean) => {
    const at = axis === 'row' ? range.r0 : range.c0;
    const n = axis === 'row' ? range.r1 - range.r0 + 1 : range.c1 - range.c0 + 1;
    const count = Math.min(n, axis === 'row' ? 10_000 : 1_000);
    store.insert(axis, at, remove ? -count : count);
  };

  // ── 클립보드 ─────────────────────────────────────────────────────────────────
  const copyRange = (e: React.ClipboardEvent) => {
    const rg = range;
    const area = (rg.r1 - rg.r0 + 1) * (rg.c1 - rg.c0 + 1);
    if (area > MAX_COPY_CELLS) { toast.error('복사하지 못했습니다', `${area.toLocaleString()}칸 — 한 번에 ${MAX_COPY_CELLS.toLocaleString()}칸까지 복사합니다`); return false; }
    const textRows: string[][] = [];
    const htmlRows: { text: string; style?: SheetStyle; num?: number }[][] = [];
    const cells: (ClipCell | null)[][] = [];
    for (let r = rg.r0; r <= rg.r1; r += 1) {
      const tr: string[] = [];
      const hr: { text: string; style?: SheetStyle; num?: number }[] = [];
      const cr: (ClipCell | null)[] = [];
      for (let c = rg.c0; c <= rg.c1; c += 1) {
        const cell = cellAt(r, c);
        const st = styleOf(cell);
        const res = cellValue(cell, computed);
        const text = cell ? displayOf(res, st) : '';
        tr.push(text);
        hr.push({ text, style: st, num: typeof res.v === 'number' && !res.err ? res.v : undefined });
        cr.push(cell ? { v: cell.v, f: cell.f, t: cell.t, style: st } : null);
      }
      textRows.push(tr);
      htmlRows.push(hr);
      cells.push(cr);
    }
    const text = toTsv(textRows);
    e.clipboardData.setData('text/plain', text);
    e.clipboardData.setData('text/html', toHtml(htmlRows));
    setInternalClip({ text, r0: rg.r0, c0: rg.c0, cells });
    e.preventDefault();
    return true;
  };

  const onPaste = (e: React.ClipboardEvent) => {
    if (edit) return;
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain');
    const html = e.clipboardData.getData('text/html');
    const clip = getInternalClip();
    const { r0, c0 } = range;
    const out: { r: number; c: number; cell: SheetCell | undefined }[] = [];
    if (clip && text && sameClip(clip.text, text)) {
      const h = clip.cells.length;
      const w = clip.cells[0]?.length ?? 0;
      // 한 칸 복사 → 선택 범위 전체에 채운다
      const reps = h === 1 && w === 1 ? { rr: range.r1 - r0 + 1, cc: range.c1 - c0 + 1 } : { rr: h, cc: w };
      for (let i = 0; i < reps.rr; i += 1) {
        for (let j = 0; j < reps.cc; j += 1) {
          const src = clip.cells[i % h][j % w];
          const r = r0 + i;
          const c = c0 + j;
          if (!src) { out.push({ r, c, cell: undefined }); continue; }
          const s = src.style ? styleIndex(tab, src.style) : undefined;
          const f = src.f ? shiftFormula(src.f, r - (clip.r0 + (i % h)), c - (clip.c0 + (j % w))) : undefined;
          out.push({ r, c, cell: { r, c, v: f ? undefined : src.v, f, t: f ? undefined : src.t, s } });
        }
      }
    } else {
      const table = html ? parseHtmlTable(html) : null;
      if (table) {
        table.forEach((row, i) => row.forEach((x, j) => {
          const r = r0 + i;
          const c = c0 + j;
          const s = x.style ? styleIndex(tab, x.style) : undefined;
          const { v, f } = x.input;
          out.push({ r, c, cell: f !== undefined ? { r, c, f, s } : v !== undefined ? { r, c, v, s } : s !== undefined ? { r, c, s } : undefined });
        }));
      } else {
        parseTsv(text).forEach((row, i) => row.forEach((raw, j) => {
          const r = r0 + i;
          const c = c0 + j;
          out.push({ r, c, cell: commitValue(r, c, raw) });
        }));
      }
    }
    if (out.length > MAX_COPY_CELLS) { toast.error('붙여넣지 못했습니다', `${out.length.toLocaleString()}칸 — 한 번에 ${MAX_COPY_CELLS.toLocaleString()}칸까지 붙여넣습니다`); return; }
    if (out.some((o) => o.r >= MAX_ROWS || o.c >= MAX_COLS)) { toast.error('붙여넣지 못했습니다', '시트 끝(1,048,576행 · XFD열)을 넘습니다'); return; }
    store.setCells(out);
    if (out.length) {
      const last = out[out.length - 1];
      setAnchor({ r: r0, c: c0 });
      setFocus({ r: last.r, c: last.c });
    }
  };

  // ── 키보드 ─────────────────────────────────────────────────────────────────
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (edit) return;
    const k = e.key;
    if (ctrl(e)) {
      const lower = k.toLowerCase();
      if (lower === 'z' && !e.shiftKey) { e.preventDefault(); const p = store.undo(); if (p) select(p.r, p.c); return; }
      if (lower === 'y' || (lower === 'z' && e.shiftKey)) { e.preventDefault(); const p = store.redo(); if (p) select(p.r, p.c); return; }
      if (lower === 'b') { e.preventDefault(); toggle('bold'); return; }
      if (lower === 'i') { e.preventDefault(); toggle('italic'); return; }
      if (lower === 'u') { e.preventDefault(); toggle('underline'); return; }
      if (k === '5') { e.preventDefault(); toggle('strike'); return; }
      if (lower === 'd') { e.preventDefault(); fillRange('down'); return; }
      if (lower === 'r') { e.preventDefault(); fillRange('right'); return; }
      if (lower === 's') { e.preventDefault(); void saveNow(); return; }
      if (k === ';') { e.preventDefault(); store.setCells([{ r: anchor.r, c: anchor.c, cell: { r: anchor.r, c: anchor.c, v: todaySerial(), s: styleIndex(tab, { ...activeStyle, fmt: activeStyle.fmt ?? 'yyyy-mm-dd' }) } }]); return; }
      if (lower === 'a') {
        e.preventDefault();
        setAnchor({ r: 0, c: 0 });
        setFocus({ r: Math.max(used.maxR, 0), c: Math.max(used.maxC, 0) });
        return;
      }
      if (k === 'Home') { e.preventDefault(); select(0, 0); return; }
      if (k === 'End') { e.preventDefault(); select(Math.max(used.maxR, 0), Math.max(used.maxC, 0)); return; }
    }
    if (e.altKey && (k === '=' || k === '+')) { e.preventDefault(); autoSum(); return; }
    switch (k) {
      case 'ArrowUp': e.preventDefault(); move(-1, 0, e.shiftKey, ctrl(e)); return;
      case 'ArrowDown': e.preventDefault(); move(1, 0, e.shiftKey, ctrl(e)); return;
      case 'ArrowLeft': e.preventDefault(); move(0, -1, e.shiftKey, ctrl(e)); return;
      case 'ArrowRight': e.preventDefault(); move(0, 1, e.shiftKey, ctrl(e)); return;
      case 'Enter': e.preventDefault(); move(e.shiftKey ? -1 : 1, 0, false, false); return;
      case 'Tab': e.preventDefault(); move(0, e.shiftKey ? -1 : 1, false, false); return;
      case 'Home': e.preventDefault(); select(anchor.r, 0, e.shiftKey); return;
      case 'PageDown': e.preventDefault(); select(focus.r + 20, focus.c, e.shiftKey); return;
      case 'PageUp': e.preventDefault(); select(focus.r - 20, focus.c, e.shiftKey); return;
      case 'F2': e.preventDefault(); startEdit(null, 'edit'); return;
      case 'Delete':
      case 'Backspace': e.preventDefault(); store.clearContents(ranges); return;
      default:
    }
    if (k.length === 1 && !ctrl(e) && !e.altKey) {
      e.preventDefault();
      startEdit(k, 'enter');
    }
  };

  const onEditorKey = (e: React.KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) => {
    if (!edit) return;
    if (e.key === 'Escape') { e.preventDefault(); cancelEdit(); return; }
    if (e.key === 'Enter' && e.altKey) {
      e.preventDefault();
      const el = e.currentTarget;
      const pos = el.selectionStart ?? edit.text.length;
      const text = `${edit.text.slice(0, pos)}\n${edit.text.slice(el.selectionEnd ?? pos)}`;
      setEdit({ ...edit, text, mode: 'edit' });
      requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = pos + 1; });
      return;
    }
    if (e.key === 'Enter') { e.preventDefault(); finishEdit([e.shiftKey ? -1 : 1, 0]); return; }
    if (e.key === 'Tab') { e.preventDefault(); finishEdit([0, e.shiftKey ? -1 : 1]); return; }
    if (edit.mode === 'enter' && !pointMode) {
      const arrows: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
      if (arrows[e.key]) { e.preventDefault(); finishEdit(arrows[e.key]); }
    }
  };

  useEffect(() => {
    if (edit && !edit.fromBar && editorRef.current && document.activeElement !== editorRef.current) {
      const el = editorRef.current;
      el.focus();
      el.selectionStart = el.selectionEnd = el.value.length;
    }
  }, [edit]);

  // ── 마우스 ─────────────────────────────────────────────────────────────────
  useEffect(() => {
    const up = () => { dragging.current = null; };
    window.addEventListener('mouseup', up);
    return () => window.removeEventListener('mouseup', up);
  }, []);

  const onCellDown = (r: number, c: number, e: React.MouseEvent) => {
    if (e.button !== 0) return;
    setMenu(null);
    if (edit && pointMode) {
      e.preventDefault();
      setEdit({ ...edit, text: edit.text + a1(r, c) });
      return;
    }
    if (edit) finishEdit(null);
    select(r, c, e.shiftKey);
    dragging.current = 'cell';
    gridRef.current?.focus();
  };
  const onCellEnter = (r: number, c: number) => { if (dragging.current === 'cell') setFocus({ r, c }); };
  const onHeaderDown = (axis: 'row' | 'col', i: number, e: React.MouseEvent) => {
    if (e.button !== 0) return;
    if (edit) finishEdit(null);
    if (axis === 'col') {
      if (e.shiftKey) setFocus({ r: MAX_ROWS - 1, c: i }); else { setAnchor({ r: 0, c: i }); setFocus({ r: MAX_ROWS - 1, c: i }); }
    } else if (e.shiftKey) setFocus({ r: i, c: MAX_COLS - 1 }); else { setAnchor({ r: i, c: 0 }); setFocus({ r: i, c: MAX_COLS - 1 }); }
    dragging.current = axis;
    gridRef.current?.focus();
  };
  const onHeaderEnter = (axis: 'row' | 'col', i: number) => {
    if (dragging.current !== axis) return;
    setFocus(axis === 'col' ? { r: MAX_ROWS - 1, c: i } : { r: i, c: MAX_COLS - 1 });
  };
  const onContext = (e: React.MouseEvent, r: number, c: number, axis?: 'row' | 'col') => {
    e.preventDefault();
    const inside = r >= range.r0 && r <= range.r1 && c >= range.c0 && c <= range.c1;
    if (!inside && !axis) select(r, c);
    if (axis && !inside) onHeaderDown(axis, axis === 'row' ? r : c, { ...e, button: 0, shiftKey: false } as React.MouseEvent);
    setMenu({ x: e.clientX, y: e.clientY, axis });
  };

  useEffect(() => {
    if (!menu && !tabMenu) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
      if (e instanceof MouseEvent && (e.target as HTMLElement).closest('[data-sheet-menu]')) return;
      setMenu(null);
      setTabMenu(null);
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', close);
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('keydown', close); };
  }, [menu, tabMenu]);

  // ── 상태 표시줄 ───────────────────────────────────────────────────────────────
  const stats = useMemo(() => {
    if (range.r0 === range.r1 && range.c0 === range.c1) return null;
    let count = 0;
    let n = 0;
    let sum = 0;
    for (const cell of tab.cells.values()) {
      if (cell.r < range.r0 || cell.r > range.r1 || cell.c < range.c0 || cell.c > range.c1) continue;
      const res = cellValue(cell, computed);
      if (res.v === null && !res.err) continue;
      count += 1;
      if (typeof res.v === 'number' && !res.err) { n += 1; sum += res.v; }
    }
    return { count, n, sum };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, store.rev, ti]);
  const fmtNum = (x: number) => Number(x.toPrecision(12)).toLocaleString('ko-KR', { maximumFractionDigits: 10 });

  const nameBoxText = nameBox ?? (range.r0 === range.r1 && range.c0 === range.c1 ? a1(anchor.r, anchor.c)
    : range.r1 === MAX_ROWS - 1 ? `${rangeA1(range).replace(/\d+/g, '')}` : rangeA1(range));
  const gotoName = () => {
    const raw = (nameBox ?? '').trim().toUpperCase();
    setNameBox(null);
    const rg = parseRangeA1(raw) ?? (/^[A-Z]{1,3}$/.test(raw) ? { r0: 0, c0: colIndex(raw), r1: 0, c1: colIndex(raw) } : null);
    if (!rg) { if (raw) toast.error('이동하지 못했습니다', `'${raw}' 는 셀 주소가 아닙니다 (예: B12, A1:C5)`); return; }
    setAnchor({ r: rg.r0, c: rg.c0 });
    setFocus({ r: rg.r1, c: rg.c1 });
    gridRef.current?.focus();
  };

  const fmtValue = activeStyle.fmt ?? '';
  const knownFmt = FORMATS.some(([, f]) => f === fmtValue);
  const visibleTabs = store.tabs.map((t, i) => ({ t, i })).filter(({ t }) => !t.hidden);
  const hiddenTabs = store.tabs.map((t, i) => ({ t, i })).filter(({ t }) => t.hidden);

  const editorNode = edit && !edit.fromBar ? (
    <textarea
      ref={editorRef}
      aria-label={`${a1(edit.r, edit.c)} 셀 편집`}
      value={edit.text}
      onChange={(e) => setEdit({ ...edit, text: e.target.value })}
      onKeyDown={onEditorKey}
      onBlur={(e) => {
        if (e.relatedTarget && (e.relatedTarget as HTMLElement).closest?.('[data-sheet-formula]')) return;
        if (pointMode) return;
        finishEdit(null);
      }}
      rows={Math.max(1, edit.text.split('\n').length)}
      className="block min-h-full w-full min-w-full resize-none border-2 border-primary bg-background px-1 text-[13px] leading-[1.35] text-foreground outline-none"
    />
  ) : null;

  const menuItem = (label: string, fn: () => void, shortcut?: string) => (
    <button
      type="button"
      role="menuitem"
      className="flex w-full items-center justify-between gap-6 rounded-xl px-2.5 py-1.5 text-left text-sm text-foreground hover:bg-secondary focus-visible:bg-secondary focus-visible:outline-none"
      onClick={() => { setMenu(null); setTabMenu(null); fn(); gridRef.current?.focus(); }}
    >
      <span>{label}</span>
      {shortcut && <span className="text-xs text-muted-foreground">{shortcut}</span>}
    </button>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* 도구 모음 */}
      <div role="toolbar" aria-label="서식 도구" className="flex flex-wrap items-center gap-0.5 border-b border-border bg-card px-2 py-1">
        <button type="button" className={TB_BTN} title="실행 취소 (Ctrl+Z)" aria-label="실행 취소" disabled={!store.canUndo}
          onClick={() => { const p = store.undo(); if (p) select(p.r, p.c); }}><Undo2 className="h-4 w-4" /></button>
        <button type="button" className={TB_BTN} title="다시 실행 (Ctrl+Y)" aria-label="다시 실행" disabled={!store.canRedo}
          onClick={() => { const p = store.redo(); if (p) select(p.r, p.c); }}><Redo2 className="h-4 w-4" /></button>
        <span aria-hidden className="mx-1 h-5 w-px bg-border" />
        <select aria-label="글꼴 크기" title="글꼴 크기" className={TB_SELECT} value={activeStyle.size ?? 11}
          onChange={(e) => style({ size: Number(e.target.value) === 11 ? undefined : Number(e.target.value) })}>
          {SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <button type="button" className={cn(TB_BTN, activeStyle.bold && TB_ON)} title="굵게 (Ctrl+B)" aria-label="굵게" aria-pressed={!!activeStyle.bold} onClick={() => toggle('bold')}><Bold className="h-4 w-4" /></button>
        <button type="button" className={cn(TB_BTN, activeStyle.italic && TB_ON)} title="기울임꼴 (Ctrl+I)" aria-label="기울임꼴" aria-pressed={!!activeStyle.italic} onClick={() => toggle('italic')}><Italic className="h-4 w-4" /></button>
        <button type="button" className={cn(TB_BTN, activeStyle.underline && TB_ON)} title="밑줄 (Ctrl+U)" aria-label="밑줄" aria-pressed={!!activeStyle.underline} onClick={() => toggle('underline')}><Underline className="h-4 w-4" /></button>
        <button type="button" className={cn(TB_BTN, activeStyle.strike && TB_ON)} title="취소선 (Ctrl+5)" aria-label="취소선" aria-pressed={!!activeStyle.strike} onClick={() => toggle('strike')}><Strikethrough className="h-4 w-4" /></button>
        <label className={cn(TB_BTN, 'relative cursor-pointer focus-within:ring-2 focus-within:ring-ring')} title="글꼴 색">
          <Type className="h-4 w-4" aria-hidden />
          <input type="color" aria-label="글꼴 색" className="absolute inset-0 cursor-pointer opacity-0" value={activeStyle.color ?? XL_BLACK}
            onChange={(e) => style({ color: e.target.value.toUpperCase() })} />
        </label>
        <label className={cn(TB_BTN, 'relative cursor-pointer focus-within:ring-2 focus-within:ring-ring')} title="채우기 색">
          <PaintBucket className="h-4 w-4" aria-hidden />
          <input type="color" aria-label="채우기 색" className="absolute inset-0 cursor-pointer opacity-0" value={activeStyle.fill ?? XL_WHITE}
            onChange={(e) => style({ fill: e.target.value.toUpperCase() })} />
        </label>
        <span aria-hidden className="mx-1 h-5 w-px bg-border" />
        <button type="button" className={cn(TB_BTN, activeStyle.h === 'left' && TB_ON)} title="왼쪽 맞춤" aria-label="왼쪽 맞춤" onClick={() => style({ h: activeStyle.h === 'left' ? undefined : 'left' })}><AlignLeft className="h-4 w-4" /></button>
        <button type="button" className={cn(TB_BTN, activeStyle.h === 'center' && TB_ON)} title="가운데 맞춤" aria-label="가운데 맞춤" onClick={() => style({ h: activeStyle.h === 'center' ? undefined : 'center' })}><AlignCenter className="h-4 w-4" /></button>
        <button type="button" className={cn(TB_BTN, activeStyle.h === 'right' && TB_ON)} title="오른쪽 맞춤" aria-label="오른쪽 맞춤" onClick={() => style({ h: activeStyle.h === 'right' ? undefined : 'right' })}><AlignRight className="h-4 w-4" /></button>
        <button type="button" className={cn(TB_BTN, activeStyle.wrap && TB_ON)} title="텍스트 줄 바꿈" aria-label="텍스트 줄 바꿈" aria-pressed={!!activeStyle.wrap} onClick={() => toggle('wrap')}><WrapText className="h-4 w-4" /></button>
        <button type="button" className={cn(TB_BTN, tab.merges.some((m) => m.r === anchor.r && m.c === anchor.c) && TB_ON)} title="병합하고 가운데 맞춤" aria-label="병합" onClick={() => { store.toggleMerge(range); }}><Merge className="h-4 w-4" /></button>
        <span aria-hidden className="mx-1 h-5 w-px bg-border" />
        <select aria-label="표시 형식" title="표시 형식" className={cn(TB_SELECT, 'w-28')} value={fmtValue}
          onChange={(e) => style({ fmt: e.target.value || undefined })}>
          {FORMATS.map(([label, f]) => <option key={label} value={f}>{label}</option>)}
          {!knownFmt && <option value={fmtValue}>사용자 지정 · {fmtValue}</option>}
        </select>
        <button type="button" className={cn(TB_BTN, 'w-auto px-1.5 text-xs')} title="소수 자릿수 늘림" aria-label="소수 자릿수 늘림"
          onClick={() => style({ fmt: /\.0*/.test(fmtValue) ? fmtValue.replace(/\.(0*)/, '.$10') : `${fmtValue && fmtValue !== '@' ? fmtValue.replace(/(0)([^0]*)$/, '$1.0$2') : '0.0'}` })}>.0+</button>
        <button type="button" className={cn(TB_BTN, 'w-auto px-1.5 text-xs')} title="소수 자릿수 줄임" aria-label="소수 자릿수 줄임"
          onClick={() => style({ fmt: fmtValue.replace(/\.0(0*)/, (_m, rest: string) => (rest ? `.${rest}` : '')) || undefined })}>.0−</button>
        <span aria-hidden className="mx-1 h-5 w-px bg-border" />
        <button type="button" className={TB_BTN} title="모든 테두리" aria-label="모든 테두리" onClick={() => store.applyBorder(range, 'all')}><Grid2x2 className="h-4 w-4" /></button>
        <button type="button" className={TB_BTN} title="바깥쪽 테두리" aria-label="바깥쪽 테두리" onClick={() => store.applyBorder(range, 'outer')}><Square className="h-4 w-4" /></button>
        <button type="button" className={TB_BTN} title="테두리 없음" aria-label="테두리 없음" onClick={() => store.applyBorder(range, 'none')}><BoxSelect className="h-4 w-4" /></button>
        <span aria-hidden className="mx-1 h-5 w-px bg-border" />
        <button type="button" className={TB_BTN} title="오름차순 정렬" aria-label="오름차순 정렬" onClick={() => fmtAndSort(true)}><ArrowDownAZ className="h-4 w-4" /></button>
        <button type="button" className={TB_BTN} title="내림차순 정렬" aria-label="내림차순 정렬" onClick={() => fmtAndSort(false)}><ArrowUpAZ className="h-4 w-4" /></button>
        <button type="button" className={cn(TB_BTN, (tab.freeze.rows || tab.freeze.cols) ? TB_ON : '')} title={tab.freeze.rows || tab.freeze.cols ? '틀 고정 취소' : '틀 고정 — 선택한 칸 위·왼쪽을 고정'} aria-label="틀 고정" onClick={toggleFreeze}><Pin className="h-4 w-4" /></button>
        <button type="button" className={TB_BTN} title="자동 합계 (Alt+=)" aria-label="자동 합계" onClick={autoSum}><Sigma className="h-4 w-4" /></button>
        <button type="button" className={TB_BTN} title="서식 지우기" aria-label="서식 지우기" onClick={() => style(null)}><Eraser className="h-4 w-4" /></button>
      </div>

      {/* 이름 상자 + 수식 입력줄 */}
      <div className="flex items-stretch border-b border-border bg-card">
        <input
          aria-label="이름 상자"
          title="이름 상자 — 셀 주소를 입력하고 Enter"
          className="w-28 border-r border-border bg-transparent px-2 py-1 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          value={nameBoxText}
          onChange={(e) => setNameBox(e.target.value)}
          onFocus={(e) => { setNameBox(nameBoxText); e.currentTarget.select(); }}
          onBlur={() => setNameBox(null)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); gotoName(); } if (e.key === 'Escape') { setNameBox(null); gridRef.current?.focus(); } }}
        />
        <span aria-hidden className="flex items-center px-2 text-xs italic text-muted-foreground">fx</span>
        <input
          data-sheet-formula
          aria-label="수식 입력줄"
          className="min-w-0 flex-1 bg-transparent px-2 py-1 text-sm text-foreground focus-visible:outline-none"
          value={edit ? edit.text : editText(activeCell, activeStyle)}
          onFocus={() => { if (!edit) startEdit(null, 'edit', true); else setEdit({ ...edit, fromBar: true }); }}
          onChange={(e) => setEdit(edit ? { ...edit, text: e.target.value, fromBar: true } : null)}
          onKeyDown={onEditorKey}
          onBlur={() => { if (edit?.fromBar && !pointMode) finishEdit(null); }}
        />
      </div>

      <SheetGrid
        ref={gridRef}
        tab={tab}
        tabIndex={ti}
        computed={computed}
        sel={sel}
        rows={rows}
        cols={cols}
        editor={editorNode && edit ? { r: edit.r, c: edit.c, node: editorNode } : undefined}
        onCellDown={onCellDown}
        onCellEnter={onCellEnter}
        onCellDouble={(r, c) => { select(r, c); requestAnimationFrame(() => startEdit(editText(cellAt(r, c), styleOf(cellAt(r, c))), 'edit')); }}
        onHeaderDown={onHeaderDown}
        onHeaderEnter={onHeaderEnter}
        onResize={(axis, i, px) => (axis === 'col'
          ? store.setColWidth(range.c0 <= i && i <= range.c1 && range.r1 === MAX_ROWS - 1 ? colsOf(range) : [i], px)
          : store.setRowHeight([i], px))}
        onAutoFit={autoFit}
        onContext={onContext}
        onScrollNearEnd={(axis) => setExtra((x) => (axis === 'row' ? { ...x, rows: Math.min(x.rows + 200, MAX_ROWS) } : { ...x, cols: Math.min(x.cols + 10, MAX_COLS) }))}
        onKeyDown={onKeyDown}
        onCopy={(e) => { if (!edit) copyRange(e); }}
        onCut={(e) => { if (!edit && copyRange(e)) store.clearContents(ranges); }}
        onPaste={onPaste}
      />

      {/* 시트 탭 + 상태 표시줄 */}
      <div className="flex items-center gap-2 border-t border-border bg-card px-2 py-1 text-xs">
        <button type="button" className={TB_BTN} title="새 시트" aria-label="새 시트" onClick={() => store.addTab()}><Plus className="h-4 w-4" /></button>
        <div role="tablist" aria-label="시트" className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
          {visibleTabs.map(({ t, i }) => (renaming?.i === i ? (
            <input
              key={`r${i}`}
              aria-label="시트 이름"
              className="h-7 w-28 rounded-xl border border-primary bg-background px-2 text-xs text-foreground focus-visible:outline-none"
              value={renaming.text}
              autoFocus
              onChange={(e) => setRenaming({ i, text: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const err = store.renameTab(i, renaming.text);
                  if (err) toast.error('시트 이름을 바꾸지 못했습니다', err); else setRenaming(null);
                }
                if (e.key === 'Escape') setRenaming(null);
              }}
              onBlur={() => {
                const err = store.renameTab(i, renaming.text);
                if (err) toast.error('시트 이름을 바꾸지 못했습니다', err);
                setRenaming(null);
              }}
            />
          ) : (
            <button
              key={`t${i}`}
              type="button"
              role="tab"
              aria-selected={i === ti}
              title="두 번 눌러 이름 바꾸기 · 오른쪽 클릭 메뉴"
              className={cn(
                'h-7 shrink-0 rounded-xl px-3 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                i === ti ? 'bg-background text-primary font-semibold border border-border' : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
              )}
              onClick={() => { if (edit) finishEdit(null); store.setActive(i); }}
              onDoubleClick={() => setRenaming({ i, text: t.name })}
              onContextMenu={(e) => { e.preventDefault(); setTabMenu({ x: e.clientX, y: e.clientY, i }); }}
            >
              {t.name}
            </button>
          )))}
        </div>
        <div className="flex shrink-0 items-center gap-3 text-muted-foreground">
          {calc.circular.length > 0 && (
            <span className="text-status-critical" title={calc.circular.join(', ')}>순환 참조: {calc.circular[0]}{calc.circular.length > 1 ? ` 외 ${calc.circular.length - 1}` : ''}</span>
          )}
          {stats && stats.n > 0 && <span>평균: {fmtNum(stats.sum / stats.n)}</span>}
          {stats && stats.count > 0 && <span>개수: {stats.count.toLocaleString()}</span>}
          {stats && stats.n > 0 && <span>합계: {fmtNum(stats.sum)}</span>}
        </div>
      </div>

      {menu && (
        <div
          data-sheet-menu
          role="menu"
          aria-label="셀 메뉴"
          className="fixed z-50 min-w-[200px] rounded-md border border-border bg-card p-1 shadow-lg"
          style={{ left: Math.min(menu.x, window.innerWidth - 220), top: Math.min(menu.y, window.innerHeight - 320) }}
        >
          {menu.axis !== 'col' && menuItem(range.r1 > range.r0 ? `위에 ${range.r1 - range.r0 + 1}행 삽입` : '위에 행 삽입', () => insertAt('row', false))}
          {menu.axis !== 'col' && menuItem('행 삭제', () => insertAt('row', true))}
          {menu.axis !== 'row' && menuItem(range.c1 > range.c0 ? `왼쪽에 ${range.c1 - range.c0 + 1}열 삽입` : '왼쪽에 열 삽입', () => insertAt('col', false))}
          {menu.axis !== 'row' && menuItem('열 삭제', () => insertAt('col', true))}
          <div aria-hidden className="my-1 h-px bg-border" />
          {menuItem('내용 지우기', () => store.clearContents(ranges), 'Delete')}
          {menuItem('서식 지우기', () => style(null))}
          {menuItem('아래로 채우기', () => fillRange('down'), 'Ctrl+D')}
          {menuItem('오른쪽으로 채우기', () => fillRange('right'), 'Ctrl+R')}
          {menuItem(tab.merges.some((m) => m.r === anchor.r && m.c === anchor.c) ? '병합 해제' : '셀 병합', () => store.toggleMerge(range))}
        </div>
      )}
      {tabMenu && (
        <div
          data-sheet-menu
          role="menu"
          aria-label="시트 메뉴"
          className="fixed z-50 min-w-[180px] rounded-md border border-border bg-card p-1 shadow-lg"
          style={{ left: Math.min(tabMenu.x, window.innerWidth - 200), top: Math.max(8, tabMenu.y - 260) }}
        >
          {menuItem('이름 바꾸기', () => setRenaming({ i: tabMenu.i, text: store.tabs[tabMenu.i].name }))}
          {menuItem('왼쪽으로 이동', () => store.moveTab(tabMenu.i, -1))}
          {menuItem('오른쪽으로 이동', () => store.moveTab(tabMenu.i, 1))}
          {menuItem('숨기기', () => { const err = store.setHidden(tabMenu.i, true); if (err) toast.error('숨기지 못했습니다', err); })}
          {hiddenTabs.map(({ t, i }) => menuItem(`숨기기 취소 · ${t.name}`, () => { store.setHidden(i, false); }))}
          <div aria-hidden className="my-1 h-px bg-border" />
          {menuItem('삭제', () => { const err = store.deleteTab(tabMenu.i); if (err) toast.error('시트를 지우지 못했습니다', err); })}
        </div>
      )}
    </div>
  );
}
