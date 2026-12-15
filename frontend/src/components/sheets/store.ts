// 통합 문서 편집 상태 — 셀 Map 은 제자리에서 바꾸고(큰 시트에서 복사 비용을 피함) rev 로 다시 그린다.
// 실행 취소: 셀 편집은 셀 단위 diff, 구조 변경(행·열 삽입, 시트 추가 등)은 탭 목록 스냅샷.
// 스냅샷이 셀 Map 을 공유해도 안전하다 — 되돌리기는 스택 순서라 뒤의 셀 diff 가 먼저 풀린다.
import type { SheetCell, SheetStyle, SheetTabData } from '@/types';
import { MAX_COLS, MAX_ROWS, adjustForInsert, cellKey, keyCol, keyRow, renameSheetRefs, shiftFormula, type Range } from './addr';
import { recalc, type RecalcResult } from './engine';
import { XL_BLACK } from './excelColors';
import { fromWork, styleIndex, type WorkTab } from './model';

type CellChange = [number, SheetCell | undefined, SheetCell | undefined];
type UndoEntry =
  | { kind: 'cells'; ti: number; changes: CellChange[] }
  | { kind: 'full'; before: WorkTab[]; after: WorkTab[]; activeBefore: number; activeAfter: number };

const UNDO_LIMIT = 100;
export const MAX_STYLE_CELLS = 200_000;
/** 틀 고정 한도 — backend services/spreadsheet/model.py normalize_tab 의 freeze 범위(0 <= n < 1000)와 같다. */
export const MAX_FREEZE = 1000;

function metaClone(t: WorkTab): WorkTab {
  return { ...t, colWidths: { ...t.colWidths }, rowHeights: { ...t.rowHeights }, merges: [...t.merges], freeze: { ...t.freeze } };
}

export class WorkbookStore {
  tabs: WorkTab[];
  active = 0;
  rev = 0;
  dirtyRev = 0;
  private undoStack: UndoEntry[] = [];
  private redoStack: UndoEntry[] = [];
  private listeners = new Set<() => void>();
  private calc: { rev: number; res: RecalcResult } | null = null;

  constructor(tabs: WorkTab[]) {
    this.tabs = tabs;
    this.active = Math.max(0, tabs.findIndex((t) => !t.hidden));
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };
  getRev = () => this.rev;

  private emit(dirty = true) {
    this.rev += 1;
    if (dirty) this.dirtyRev = this.rev;
    this.listeners.forEach((l) => l());
  }

  get tab(): WorkTab { return this.tabs[this.active]; }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }

  computed(): RecalcResult {
    if (!this.calc || this.calc.rev !== this.rev) this.calc = { rev: this.rev, res: recalc(this.tabs) };
    return this.calc.res;
  }

  /** 저장용 탭 목록 — 수식 셀엔 계산값(Excel 캐시 값)이 함께 들어간다. */
  serialize(): SheetTabData[] {
    const res = this.computed();
    return this.tabs.map((t, i) => fromWork(t, res.values[i]));
  }

  setActive(i: number) {
    if (i === this.active || !this.tabs[i]) return;
    this.active = i;
    this.emit(false);
  }

  /** 다른 곳(새로 불러오기·되돌리기)에서 온 내용으로 통째로 바꾼다 — 실행 취소 기록은 지운다. */
  reset(tabs: WorkTab[]) {
    this.tabs = tabs;
    this.active = Math.min(this.active, tabs.length - 1);
    if (this.tabs[this.active]?.hidden) this.active = Math.max(0, tabs.findIndex((t) => !t.hidden));
    this.undoStack = [];
    this.redoStack = [];
    this.emit(false);
  }

  private push(e: UndoEntry) {
    this.undoStack.push(e);
    if (this.undoStack.length > UNDO_LIMIT) this.undoStack.shift();
    this.redoStack = [];
  }

  // ── 셀 ─────────────────────────────────────────────────────────────────────
  /** 셀 여러 개를 한 번에(실행 취소 1단계). undefined = 셀 지우기. */
  setCells(entries: { r: number; c: number; cell: SheetCell | undefined }[], ti = this.active) {
    const t = this.tabs[ti];
    const changes: CellChange[] = [];
    for (const { r, c, cell } of entries) {
      const k = cellKey(r, c);
      const before = t.cells.get(k);
      const after = cell && (cell.v !== undefined || cell.f || cell.s !== undefined) ? { ...cell, r, c } : undefined;
      if (before === after) continue;
      if (after) t.cells.set(k, after); else t.cells.delete(k);
      changes.push([k, before, after]);
    }
    if (!changes.length) return;
    this.push({ kind: 'cells', ti, changes });
    this.emit();
  }

  /** 범위 안 셀에 함수 적용 — 빈 칸도 포함(서식 적용용). 너무 넓으면 쓰인 영역으로 자른다. */
  private eachInRange(rg: Range, withEmpty: boolean, fn: (r: number, c: number, cell: SheetCell | undefined) => void) {
    const t = this.tab;
    const area = (rg.r1 - rg.r0 + 1) * (rg.c1 - rg.c0 + 1);
    if (!withEmpty || area > MAX_STYLE_CELLS) {
      for (const cell of t.cells.values()) {
        if (cell.r >= rg.r0 && cell.r <= rg.r1 && cell.c >= rg.c0 && cell.c <= rg.c1) fn(cell.r, cell.c, cell);
      }
      return;
    }
    for (let r = rg.r0; r <= rg.r1; r += 1) for (let c = rg.c0; c <= rg.c1; c += 1) fn(r, c, t.cells.get(cellKey(r, c)));
  }

  clearContents(ranges: Range[]) {
    const out: { r: number; c: number; cell: SheetCell | undefined }[] = [];
    for (const rg of ranges) {
      this.eachInRange(rg, false, (r, c, cell) => {
        if (!cell) return;
        out.push({ r, c, cell: cell.s !== undefined ? { r, c, s: cell.s } : undefined });
      });
    }
    this.setCells(out);
  }

  /** 서식 바꾸기 — patch 의 undefined 키는 그 속성 끄기, null 이면 서식 전부 지우기. */
  applyStyle(ranges: Range[], patch: Partial<SheetStyle> | null) {
    const t = this.tab;
    const out: { r: number; c: number; cell: SheetCell | undefined }[] = [];
    for (const rg of ranges) {
      this.eachInRange(rg, patch !== null, (r, c, cell) => {
        const cur = cell?.s !== undefined ? t.styles[cell.s] ?? {} : {};
        let next: SheetStyle | null = null;
        if (patch) {
          next = { ...cur };
          for (const [k, v] of Object.entries(patch) as [keyof SheetStyle, unknown][]) {
            if (v === undefined) delete next[k]; else (next as Record<string, unknown>)[k] = v;
          }
        }
        const s = next ? styleIndex(t, next) : undefined;
        if (s === cell?.s) return;
        const base: SheetCell = cell ? { ...cell } : { r, c };
        if (s === undefined) delete base.s; else base.s = s;
        out.push({ r, c, cell: base });
      });
    }
    this.setCells(out);
  }

  /** 테두리 — all: 모든 칸 4면, outer: 범위 바깥선, none: 지우기. */
  applyBorder(rg: Range, mode: 'all' | 'outer' | 'none') {
    const t = this.tab;
    const side = { style: 'thin', color: XL_BLACK };
    const out: { r: number; c: number; cell: SheetCell | undefined }[] = [];
    this.eachInRange(rg, true, (r, c, cell) => {
      const cur = cell?.s !== undefined ? t.styles[cell.s] ?? {} : {};
      const border = { ...(cur.border ?? {}) };
      if (mode === 'none') {
        delete border.top; delete border.right; delete border.bottom; delete border.left;
      } else if (mode === 'all') {
        Object.assign(border, { top: side, right: side, bottom: side, left: side });
      } else {
        if (r === rg.r0) border.top = side;
        if (r === rg.r1) border.bottom = side;
        if (c === rg.c0) border.left = side;
        if (c === rg.c1) border.right = side;
      }
      const next = { ...cur, border: Object.keys(border).length ? border : undefined };
      const s = styleIndex(t, next);
      if (s === cell?.s) return;
      const base: SheetCell = cell ? { ...cell } : { r, c };
      if (s === undefined) delete base.s; else base.s = s;
      out.push({ r, c, cell: base });
    });
    this.setCells(out);
  }

  /** 아래로/오른쪽으로 채우기(Ctrl+D / Ctrl+R) — 첫 행(열)을 복사하고 수식 참조를 옮긴다.
   *  행·열 전체 선택은 쓰인 영역까지만 채운다(104만 행을 돌며 셀을 만들면 브라우저가 멈추고 서버 셀 한도를 넘는다).
   *  사유 문자열(실패) 또는 null. */
  fill(sel: Range, dir: 'down' | 'right'): string | null {
    const t = this.tab;
    let maxR = -1;
    let maxC = -1;
    for (const k of t.cells.keys()) { maxR = Math.max(maxR, keyRow(k)); maxC = Math.max(maxC, keyCol(k)); }
    const rg = { ...sel, r1: Math.min(sel.r1, Math.max(maxR, sel.r0)), c1: Math.min(sel.c1, Math.max(maxC, sel.c0)) };
    const area = (rg.r1 - rg.r0 + 1) * (rg.c1 - rg.c0 + 1);
    if (area > MAX_STYLE_CELLS) return `${area.toLocaleString()}칸 — 한 번에 ${MAX_STYLE_CELLS.toLocaleString()}칸까지 채웁니다`;
    const out: { r: number; c: number; cell: SheetCell | undefined }[] = [];
    for (let r = rg.r0; r <= rg.r1; r += 1) {
      for (let c = rg.c0; c <= rg.c1; c += 1) {
        const [sr, sc] = dir === 'down' ? [rg.r0, c] : [r, rg.c0];
        if (r === sr && c === sc) continue;
        const src = t.cells.get(cellKey(sr, sc));
        out.push({ r, c, cell: src ? { ...src, f: src.f ? shiftFormula(src.f, r - sr, c - sc) : undefined } : undefined });
      }
    }
    this.setCells(out);
    return null;
  }

  /** 범위를 한 열 기준으로 정렬(행 단위로 옮긴다 — 수식은 그대로 둔다, Excel 과 같다). */
  sort(rg: Range, col: number, asc: boolean, values: (r: number, c: number) => unknown) {
    const t = this.tab;
    const rows: number[] = [];
    for (let r = rg.r0; r <= rg.r1; r += 1) rows.push(r);
    const rank = (v: unknown) => (typeof v === 'number' ? 0 : typeof v === 'string' && v !== '' ? 1 : typeof v === 'boolean' ? 2 : 3);
    rows.sort((a, b) => {
      const va = values(a, col);
      const vb = values(b, col);
      const ra = rank(va);
      const rb = rank(vb);
      if (ra !== rb || ra === 3) return ra - rb; // 빈 칸은 항상 맨 아래
      const cmp = ra === 0 ? (va as number) - (vb as number) : String(va).localeCompare(String(vb), 'ko');
      return asc ? cmp : -cmp;
    });
    const out: { r: number; c: number; cell: SheetCell | undefined }[] = [];
    rows.forEach((src, i) => {
      const dst = rg.r0 + i;
      for (let c = rg.c0; c <= rg.c1; c += 1) {
        const cell = t.cells.get(cellKey(src, c));
        out.push({ r: dst, c, cell: cell ? { ...cell, f: cell.f ? shiftFormula(cell.f, dst - src, 0) : undefined } : undefined });
      }
    });
    this.setCells(out);
  }

  // ── 구조(스냅샷 실행 취소) ────────────────────────────────────────────────
  private structural(mutate: (tabs: WorkTab[]) => WorkTab[] | void, activeAfter?: number) {
    const before = this.tabs;
    const activeBefore = this.active;
    const next = this.tabs.map(metaClone);
    const res = mutate(next);
    this.tabs = res ?? next;
    if (activeAfter !== undefined) this.active = activeAfter;
    this.active = Math.min(this.active, this.tabs.length - 1);
    this.push({ kind: 'full', before, after: this.tabs, activeBefore, activeAfter: this.active });
    this.emit();
  }

  setColWidth(cols: number[], px: number) {
    this.structural((tabs) => { for (const c of cols) tabs[this.active].colWidths[String(c)] = Math.max(8, Math.min(2000, Math.round(px))); });
  }

  setRowHeight(rows: number[], px: number) {
    this.structural((tabs) => { for (const r of rows) tabs[this.active].rowHeights[String(r)] = Math.max(8, Math.min(2000, Math.round(px))); });
  }

  /** 병합 켜기/끄기 — 범위에 걸친 병합이 있으면 풀고, 없으면 왼쪽 위 값만 남기고 합친다(Excel 동일). */
  toggleMerge(rg: Range) {
    const t = this.tab;
    const overlapping = t.merges.filter((m) => !(m.r + m.rs - 1 < rg.r0 || m.r > rg.r1 || m.c + m.cs - 1 < rg.c0 || m.c > rg.c1));
    if (overlapping.length) {
      this.structural((tabs) => { tabs[this.active].merges = tabs[this.active].merges.filter((m) => !overlapping.includes(m)); });
      return;
    }
    if (rg.r0 === rg.r1 && rg.c0 === rg.c1) return;
    const cleared: { r: number; c: number; cell: SheetCell | undefined }[] = [];
    this.eachInRange(rg, false, (r, c, cell) => {
      if ((r !== rg.r0 || c !== rg.c0) && cell && (cell.v !== undefined || cell.f)) cleared.push({ r, c, cell: cell.s !== undefined ? { r, c, s: cell.s } : undefined });
    });
    if (cleared.length) this.setCells(cleared);
    this.structural((tabs) => {
      tabs[this.active].merges = [...tabs[this.active].merges, { r: rg.r0, c: rg.c0, rs: rg.r1 - rg.r0 + 1, cs: rg.c1 - rg.c0 + 1 }];
    });
  }

  setFreeze(rows: number, cols: number) {
    this.structural((tabs) => { tabs[this.active].freeze = { rows, cols }; });
  }

  /** 행·열 삽입(count>0)·삭제(count<0) — 셀을 옮기고 모든 시트의 수식 참조를 고친다. */
  insert(axis: 'row' | 'col', at: number, count: number) {
    const name = this.tab.name;
    this.structural((tabs) => tabs.map((t, ti) => {
      const own = ti === this.active;
      const cells = new Map<number, SheetCell>();
      for (const cell of t.cells.values()) {
        let { r, c } = cell;
        if (own) {
          const v = axis === 'row' ? r : c;
          if (count < 0 && v >= at && v < at - count) continue;
          if (v >= at) {
            if (axis === 'row') r += count; else c += count;
          }
          if (r < 0 || c < 0 || r >= MAX_ROWS || c >= MAX_COLS) continue;
        }
        const f = cell.f ? adjustForInsert(cell.f, axis, at, count, name, t.name) : undefined;
        cells.set(cellKey(r, c), f !== undefined || r !== cell.r || c !== cell.c ? { ...cell, r, c, f } : cell);
      }
      if (!own) return { ...t, cells };
      const dims = axis === 'row' ? t.rowHeights : t.colWidths;
      const moved: Record<string, number> = {};
      for (const [k, v] of Object.entries(dims)) {
        const i = Number(k);
        if (count < 0 && i >= at && i < at - count) continue;
        moved[String(i >= at ? i + count : i)] = v;
      }
      const merges = t.merges.flatMap((m) => {
        const start = axis === 'row' ? m.r : m.c;
        const span = axis === 'row' ? m.rs : m.cs;
        if (count < 0 && start >= at && start + span <= at - count) return [];
        if (start >= at) return [axis === 'row' ? { ...m, r: Math.max(at, m.r + count) } : { ...m, c: Math.max(at, m.c + count) }];
        if (start + span > at) {
          const grow = count > 0 ? count : Math.max(count, at - (start + span));
          return [axis === 'row' ? { ...m, rs: Math.max(1, m.rs + grow) } : { ...m, cs: Math.max(1, m.cs + grow) }];
        }
        return [m];
      });
      return axis === 'row' ? { ...t, cells, rowHeights: moved, merges } : { ...t, cells, colWidths: moved, merges };
    }));
  }

  // ── 시트 ───────────────────────────────────────────────────────────────────
  addTab(): number {
    const names = new Set(this.tabs.map((t) => t.name.toLowerCase()));
    let n = this.tabs.length + 1;
    while (names.has(`sheet${n}`)) n += 1;
    const tab: WorkTab = { name: `Sheet${n}`, hidden: false, cells: new Map(), styles: [], colWidths: {}, rowHeights: {}, merges: [], freeze: { rows: 0, cols: 0 } };
    const idx = this.active + 1;
    this.structural((tabs) => [...tabs.slice(0, idx), tab, ...tabs.slice(idx)], idx);
    return idx;
  }

  /** 시트 이름 바꾸기 — 사유 문자열(실패) 또는 null(성공). 다른 시트 수식의 참조 이름도 바꾼다. */
  renameTab(i: number, raw: string): string | null {
    const name = raw.trim();
    if (!name) return '시트 이름을 비울 수 없습니다';
    if (name.length > 31) return '시트 이름은 31자까지입니다';
    if (/[\\/*?:[\]]/.test(name)) return '시트 이름에 \\ / * ? : [ ] 는 쓸 수 없습니다';
    if (this.tabs.some((t, j) => j !== i && t.name.toLowerCase() === name.toLowerCase())) return `'${name}' 시트가 이미 있습니다`;
    const from = this.tabs[i].name;
    if (from === name) return null;
    this.structural((tabs) => tabs.map((t, j) => {
      let changed = false;
      const cells = new Map<number, SheetCell>();
      for (const [k, cell] of t.cells) {
        if (cell.f && cell.f.includes('!')) {
          const f = renameSheetRefs(cell.f, from, name);
          if (f !== cell.f) { changed = true; cells.set(k, { ...cell, f }); continue; }
        }
        cells.set(k, cell);
      }
      const next = changed ? { ...t, cells } : t;
      return j === i ? { ...next, name } : next;
    }));
    return null;
  }

  deleteTab(i: number): string | null {
    if (this.tabs.filter((t) => !t.hidden).length <= 1 && !this.tabs[i].hidden) return '보이는 시트가 하나뿐이라 지울 수 없습니다';
    this.structural((tabs) => tabs.filter((_, j) => j !== i), Math.max(0, i - 1));
    if (this.tab.hidden) this.active = Math.max(0, this.tabs.findIndex((t) => !t.hidden));
    return null;
  }

  setHidden(i: number, hidden: boolean): string | null {
    if (hidden && this.tabs.filter((t) => !t.hidden).length <= 1) return '보이는 시트가 하나는 있어야 합니다';
    const nextActive = hidden && i === this.active ? Math.max(0, this.tabs.findIndex((t, j) => j !== i && !t.hidden)) : this.active;
    this.structural((tabs) => { tabs[i] = { ...tabs[i], hidden }; }, hidden ? nextActive : i);
    return null;
  }

  moveTab(i: number, dir: -1 | 1) {
    const j = i + dir;
    if (j < 0 || j >= this.tabs.length) return;
    this.structural((tabs) => {
      [tabs[i], tabs[j]] = [tabs[j], tabs[i]];
    }, this.active === i ? j : this.active === j ? i : this.active);
  }

  // ── 실행 취소 ───────────────────────────────────────────────────────────────
  undo(): { ti: number; r: number; c: number } | null {
    const e = this.undoStack.pop();
    if (!e) return null;
    this.redoStack.push(e);
    return this.applyEntry(e, 'undo');
  }

  redo(): { ti: number; r: number; c: number } | null {
    const e = this.redoStack.pop();
    if (!e) return null;
    this.undoStack.push(e);
    return this.applyEntry(e, 'redo');
  }

  private applyEntry(e: UndoEntry, dir: 'undo' | 'redo') {
    if (e.kind === 'cells') {
      const t = this.tabs[e.ti];
      for (const [k, before, after] of e.changes) {
        const v = dir === 'undo' ? before : after;
        if (v) t.cells.set(k, v); else t.cells.delete(k);
      }
      this.active = e.ti;
      this.emit();
      const k = e.changes[0][0];
      return { ti: e.ti, r: keyRow(k), c: keyCol(k) };
    }
    this.tabs = dir === 'undo' ? e.before : e.after;
    this.active = Math.min(dir === 'undo' ? e.activeBefore : e.activeAfter, this.tabs.length - 1);
    this.emit();
    return null;
  }
}
