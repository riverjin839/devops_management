// 시트 격자 — 보이는 행·열만 그린다(가상 스크롤). 머리글·틀 고정은 sticky 층으로 겹친다.
//   content(relative, 전체 크기)
//   ├─ 위 층(sticky top)  : 열 머리글 + 고정 행  └─ 모서리(sticky left): 모서리 + 고정 행×고정 열
//   ├─ 왼쪽 층(sticky left): 행 머리글 + 고정 열
//   └─ 본문 셀(absolute)
// 셀 서식은 문서 단위 <style>(model.styleCss) 의 클래스로만 입힌다. 위치·크기만 style 로 준다(가상 스크롤).
import { forwardRef, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Filter } from 'lucide-react';
import type { SheetCell } from '@/types';
import { cn } from '@/lib/utils';
import { colName, cellKey, MAX_COLS, MAX_ROWS, type Range } from './addr';
import { cellValue, type Computed } from './engine';
import {
  DEFAULT_COL_W, DEFAULT_ROW_H, HEADER_H, HEADER_W, defaultAlign, displayOf, styleCss, type WorkTab,
} from './model';

/** 기본 크기 + 일부만 다른 크기 — 위치·역위치를 이진 탐색으로. */
export class Axis {
  private keys: number[];
  private cum: number[]; // keys[i] 이전까지 누적 차이
  private sizes: Record<string, number>;
  constructor(overrides: Record<string, number>, readonly def: number, readonly count: number) {
    this.keys = Object.keys(overrides).map(Number).filter((k) => k >= 0 && k < count).sort((a, b) => a - b);
    this.cum = [0];
    for (const k of this.keys) this.cum.push(this.cum[this.cum.length - 1] + (overrides[String(k)] - def));
    this.sizes = overrides;
  }
  size(i: number) { return this.sizes[String(i)] ?? this.def; }
  /** i 번째의 시작 위치 */
  pos(i: number) {
    let lo = 0;
    let hi = this.keys.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.keys[m] < i) lo = m + 1; else hi = m; }
    return i * this.def + this.cum[lo];
  }
  total() { return this.pos(this.count); }
  /** 위치 px 에 있는 인덱스 */
  at(px: number) {
    let lo = 0;
    let hi = this.count - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (this.pos(m) <= px) lo = m; else hi = m - 1;
    }
    return Math.max(0, lo);
  }
}

export interface GridSel { range: Range; active: { r: number; c: number } }

/** 겹쳐 그리는 층(차트·다른 사람 커서)이 쓰는 좌표 — 내용 영역 기준 px */
export interface GridGeo {
  x: (c: number) => number;
  y: (r: number) => number;
  /** 화면 좌표 → 칸 */
  at: (clientX: number, clientY: number) => { r: number; c: number };
}

interface Props {
  tab: WorkTab;
  tabIndex: number;
  computed: Map<number, Computed> | undefined;
  sel: GridSel;
  /** 격자 크기(쓰인 영역 + 여유) */
  rows: number;
  cols: number;
  editor?: { r: number; c: number; node: ReactNode };
  hiddenRows?: Set<number>;
  hiddenCols?: Set<number>;
  /** 조건부 서식 결과 클래스(extraCss 가 정의) */
  cellClass?: (r: number, c: number) => string | undefined;
  extraCss?: string;
  /** 메모가 있는 칸 — 오른쪽 위 삼각형 + hover 글 */
  noteAt?: (r: number, c: number) => string | undefined;
  /** 목록 유효성 칸 — 활성 칸에 ▼ 버튼 */
  hasList?: (r: number, c: number) => boolean;
  onListOpen?: (r: number, c: number, rect: DOMRect) => void;
  /** 자동 필터 — 머리글 행·열 범위, 걸러진 열 */
  filter?: { row: number; c0: number; c1: number; active: Set<number> };
  onFilterOpen?: (c: number, rect: DOMRect) => void;
  /** 채우기 핸들 끌기 미리보기 */
  fillPreview?: Range | null;
  onFillStart?: (e: React.MouseEvent) => void;
  /** 링크로 연 범위 강조 */
  highlight?: Range | null;
  overlay?: (geo: GridGeo) => ReactNode;
  onCellDown: (r: number, c: number, e: React.MouseEvent) => void;
  onCellEnter: (r: number, c: number) => void;
  onCellDouble: (r: number, c: number) => void;
  onHeaderDown: (axis: 'row' | 'col', i: number, e: React.MouseEvent) => void;
  onHeaderEnter: (axis: 'row' | 'col', i: number) => void;
  onResize: (axis: 'row' | 'col', i: number, px: number) => void;
  onAutoFit: (axis: 'row' | 'col', i: number) => void;
  onContext: (e: React.MouseEvent, r: number, c: number, axis?: 'row' | 'col') => void;
  onScrollNearEnd: (axis: 'row' | 'col') => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
  onCopy: (e: React.ClipboardEvent) => void;
  onCut: (e: React.ClipboardEvent) => void;
  onPaste: (e: React.ClipboardEvent) => void;
}

const inRange = (rg: Range, r: number, c: number) => r >= rg.r0 && r <= rg.r1 && c >= rg.c0 && c <= rg.c1;

export const SheetGrid = forwardRef<HTMLDivElement, Props>(function SheetGrid(p, ref) {
  const scroller = useRef<HTMLDivElement | null>(null);
  const [view, setView] = useState({ top: 0, left: 0, w: 1200, h: 600 });
  const [drag, setDrag] = useState<{ axis: 'row' | 'col'; i: number; start: number; size: number; px: number } | null>(null);
  const { tab, sel } = p;
  const scope = `xs-scope-${p.tabIndex}`;
  // 스타일 표는 제자리에서 늘어나므로(model.styleIndex) 메모하지 않고 매 렌더 만든다 — 서식 수만큼만 돈다
  const css = styleCss(scope, tab.styles);

  const { hiddenRows, hiddenCols } = p;
  // 숨긴 행·열은 크기 0 — 위치 계산(Axis)이 그대로 건너뛴다
  const colAxis = useMemo(() => {
    const o: Record<string, number> = { ...tab.colWidths };
    hiddenCols?.forEach((c) => { o[String(c)] = 0; });
    return new Axis(o, DEFAULT_COL_W, Math.min(p.cols, MAX_COLS));
  }, [tab.colWidths, hiddenCols, p.cols]);
  const rowAxis = useMemo(() => {
    const o: Record<string, number> = { ...tab.rowHeights };
    hiddenRows?.forEach((r) => { o[String(r)] = 0; });
    return new Axis(o, DEFAULT_ROW_H, Math.min(p.rows, MAX_ROWS));
  }, [tab.rowHeights, hiddenRows, p.rows]);
  const fr = Math.min(tab.freeze.rows, p.rows);
  const fc = Math.min(tab.freeze.cols, p.cols);
  const frozenH = rowAxis.pos(fr);
  const frozenW = colAxis.pos(fc);
  const totalW = HEADER_W + colAxis.total();
  const totalH = HEADER_H + rowAxis.total();
  const topH = HEADER_H + frozenH;
  const leftW = HEADER_W + frozenW;

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setView((v) => ({ ...v, w: el.clientWidth, h: el.clientHeight })));
    ro.observe(el);
    setView((v) => ({ ...v, w: el.clientWidth, h: el.clientHeight }));
    return () => ro.disconnect();
  }, []);

  // 머리글 테두리 끌기 — 열 너비·행 높이
  useEffect(() => {
    if (!drag) return;
    const move = (e: MouseEvent) => {
      const cur = drag.axis === 'col' ? e.clientX : e.clientY;
      setDrag((d) => (d ? { ...d, px: Math.max(8, d.size + cur - d.start) } : d));
    };
    const up = () => {
      setDrag((d) => {
        if (d && d.px !== d.size) p.onResize(d.axis, d.i, d.px);
        return null;
      });
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up, { once: true });
    return () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag?.axis, drag?.i]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    setView((v) => ({ ...v, top: el.scrollTop, left: el.scrollLeft }));
    if (el.scrollTop + el.clientHeight > el.scrollHeight - 400) p.onScrollNearEnd('row');
    if (el.scrollLeft + el.clientWidth > el.scrollWidth - 400) p.onScrollNearEnd('col');
  };

  // 보이는 창(본문) — 고정 영역 뒤부터
  const r0 = Math.max(fr, rowAxis.at(view.top + frozenH));
  const r1 = Math.min(p.rows - 1, rowAxis.at(view.top + view.h) + 1);
  const c0 = Math.max(fc, colAxis.at(view.left + frozenW));
  const c1 = Math.min(p.cols - 1, colAxis.at(view.left + view.w) + 1);

  const mergeAt = useMemo(() => {
    const anchors = new Map<number, { rs: number; cs: number }>();
    const covered = new Set<number>();
    for (const m of tab.merges) {
      anchors.set(cellKey(m.r, m.c), { rs: m.rs, cs: m.cs });
      if (m.rs * m.cs > 50_000) continue;
      for (let r = m.r; r < m.r + m.rs; r += 1) for (let c = m.c; c < m.c + m.cs; c += 1) if (r !== m.r || c !== m.c) covered.add(cellKey(r, c));
    }
    return { anchors, covered };
  }, [tab.merges]);

  const cellEl = (r: number, c: number, x: number, y: number) => {
    const k = cellKey(r, c);
    if (mergeAt.covered.has(k)) return null;
    const m = mergeAt.anchors.get(k);
    const w = m ? colAxis.pos(c + m.cs) - colAxis.pos(c) : colAxis.size(c);
    const h = m ? rowAxis.pos(r + m.rs) - rowAxis.pos(r) : rowAxis.size(r);
    if (w <= 0 || h <= 0) return null;
    const cell: SheetCell | undefined = tab.cells.get(k);
    const st = cell?.s !== undefined ? tab.styles[cell.s] : undefined;
    const note = p.noteAt?.(r, c);
    const cf = p.cellClass?.(r, c);
    const isFilterHead = !!p.filter && r === p.filter.row && c >= p.filter.c0 && c <= p.filter.c1;
    const res = cellValue(cell, p.computed);
    const text = cell ? displayOf(res, st) : '';
    const align = st?.h ?? defaultAlign(res);
    const isActive = sel.active.r === r && sel.active.c === c;
    const selected = inRange(sel.range, r, c) && !(sel.range.r0 === sel.range.r1 && sel.range.c0 === sel.range.c1);
    const narrowNum = typeof res.v === 'number' && !res.err && text.length * 7 > w && !st?.wrap;
    return (
      <div
        key={k}
        data-r={r}
        data-c={c}
        role="gridcell"
        tabIndex={-1}
        aria-selected={isActive || selected}
        title={[note, res.why ?? (cell?.f ? `=${cell.f}` : undefined)].filter(Boolean).join('\n\n') || undefined}
        className={cn(
          'absolute flex items-end overflow-hidden whitespace-pre px-1 text-[13px] leading-[1.35] border-r border-b border-border/70 bg-background text-foreground select-none',
          align === 'right' ? 'justify-end' : align === 'center' ? 'justify-center' : 'justify-start',
          (res.err || res.stale) && 'text-muted-foreground',
          cell?.s !== undefined && `xs-${cell.s}`,
          cf,
          note && 'xs-note',
          isFilterHead && 'pr-5',
          m && 'z-[1]',
        )}
        style={{ left: x, top: y, width: w, height: h }}
        onMouseDown={(e) => p.onCellDown(r, c, e)}
        onMouseEnter={() => p.onCellEnter(r, c)}
        onDoubleClick={() => p.onCellDouble(r, c)}
        onContextMenu={(e) => p.onContext(e, r, c)}
      >
        {narrowNum ? '#'.repeat(Math.max(1, Math.floor((w - 6) / 7))) : text}
        {selected && <span aria-hidden className="pointer-events-none absolute inset-0 bg-primary/10" />}
        {isActive && <span aria-hidden className="pointer-events-none absolute inset-0 outline outline-2 -outline-offset-1 outline-primary" />}
        {isFilterHead && (
          <button
            type="button"
            tabIndex={-1}
            aria-label={`${colName(c)} 열 필터`}
            title="필터·정렬"
            className={cn(
              'absolute right-0.5 top-1/2 z-[2] flex h-4 w-4 -translate-y-1/2 items-center justify-center rounded border border-border bg-card text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              p.filter?.active.has(c) && 'text-primary',
            )}
            onMouseDown={(e) => { e.stopPropagation(); e.preventDefault(); p.onFilterOpen?.(c, e.currentTarget.getBoundingClientRect()); }}
          >
            {p.filter?.active.has(c) ? <Filter className="h-3 w-3" aria-hidden /> : <ChevronDown className="h-3 w-3" aria-hidden />}
          </button>
        )}
        {isActive && !isFilterHead && p.hasList?.(r, c) && (
          <button
            type="button"
            tabIndex={-1}
            aria-label="목록에서 고르기 (Alt+↓)"
            title="목록에서 고르기 (Alt+↓)"
            className="absolute right-0 top-0 z-[2] flex h-full w-4 items-center justify-center border-l border-border bg-card text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onMouseDown={(e) => { e.stopPropagation(); e.preventDefault(); p.onListOpen?.(r, c, e.currentTarget.getBoundingClientRect()); }}
          >
            <ChevronDown className="h-3 w-3" aria-hidden />
          </button>
        )}
      </div>
    );
  };

  // 범위 밖이지만 창에 걸친 병합 머리 셀도 그린다
  const mergeAnchorsIn = (ra: number, rb: number, ca: number, cb: number) =>
    tab.merges.filter((m) => (m.r < ra || m.c < ca) && m.r <= rb && m.c <= cb && m.r + m.rs - 1 >= ra && m.c + m.cs - 1 >= ca);

  const body: ReactNode[] = [];
  for (let r = r0; r <= r1; r += 1) {
    const y = HEADER_H + rowAxis.pos(r);
    for (let c = c0; c <= c1; c += 1) body.push(cellEl(r, c, HEADER_W + colAxis.pos(c), y));
  }
  for (const m of mergeAnchorsIn(r0, r1, c0, c1)) {
    if (m.r >= fr && m.c >= fc) body.push(cellEl(m.r, m.c, HEADER_W + colAxis.pos(m.c), HEADER_H + rowAxis.pos(m.r)));
  }

  // 고정 행(위 층) — 위 층 기준 좌표
  const frozenRowCells: ReactNode[] = [];
  for (let r = 0; r < fr; r += 1) for (let c = c0; c <= c1; c += 1) frozenRowCells.push(cellEl(r, c, HEADER_W + colAxis.pos(c), HEADER_H + rowAxis.pos(r)));
  // 고정 열(왼쪽 층) — 왼쪽 층은 topH 아래에서 시작
  const frozenColCells: ReactNode[] = [];
  for (let r = r0; r <= r1; r += 1) for (let c = 0; c < fc; c += 1) frozenColCells.push(cellEl(r, c, HEADER_W + colAxis.pos(c), HEADER_H + rowAxis.pos(r) - topH));
  const cornerCells: ReactNode[] = [];
  for (let r = 0; r < fr; r += 1) for (let c = 0; c < fc; c += 1) cornerCells.push(cellEl(r, c, HEADER_W + colAxis.pos(c), HEADER_H + rowAxis.pos(r)));

  const selCols = (c: number) => c >= sel.range.c0 && c <= sel.range.c1;
  const selRows = (r: number) => r >= sel.range.r0 && r <= sel.range.r1;
  const colHeader = (c: number) => {
    const w = drag?.axis === 'col' && drag.i === c ? drag.px : colAxis.size(c);
    if (w <= 0) return null;
    const afterHidden = c > 0 && hiddenCols?.has(c - 1);
    return (
      <div
        key={`ch${c}`}
        role="columnheader"
        tabIndex={-1}
        className={cn(
          'absolute top-0 flex items-center justify-center border-r border-b border-border text-xs select-none',
          selCols(c) ? 'bg-primary/15 text-foreground' : 'bg-secondary text-muted-foreground',
          afterHidden && 'border-l-2 border-l-primary/60',
        )}
        title={afterHidden ? '앞 열이 숨겨져 있음 — 양옆을 골라 오른쪽 클릭 「숨기기 취소」' : undefined}
        style={{ left: HEADER_W + colAxis.pos(c), width: w, height: HEADER_H }}
        onMouseDown={(e) => p.onHeaderDown('col', c, e)}
        onMouseEnter={() => p.onHeaderEnter('col', c)}
        onContextMenu={(e) => p.onContext(e, 0, c, 'col')}
      >
        {colName(c)}
        <span
          aria-hidden
          className="absolute -right-1 top-0 z-10 h-full w-2 cursor-col-resize hover:bg-primary/40"
          onMouseDown={(e) => { e.stopPropagation(); setDrag({ axis: 'col', i: c, start: e.clientX, size: colAxis.size(c), px: colAxis.size(c) }); }}
          onDoubleClick={(e) => { e.stopPropagation(); p.onAutoFit('col', c); }}
        />
      </div>
    );
  };
  const rowHeader = (r: number, y: number) => {
    const h = drag?.axis === 'row' && drag.i === r ? drag.px : rowAxis.size(r);
    if (h <= 0) return null;
    const afterHidden = r > 0 && hiddenRows?.has(r - 1);
    return (
      <div
        key={`rh${r}`}
        role="rowheader"
        tabIndex={-1}
        className={cn(
          'absolute left-0 flex items-center justify-center border-r border-b border-border text-xs select-none',
          selRows(r) ? 'bg-primary/15 text-foreground' : 'bg-secondary text-muted-foreground',
          afterHidden && 'border-t-2 border-t-primary/60',
        )}
        title={afterHidden ? '위 행이 숨겨져 있음 — 위아래를 골라 오른쪽 클릭 「숨기기 취소」' : undefined}
        style={{ top: y, width: HEADER_W, height: h }}
        onMouseDown={(e) => p.onHeaderDown('row', r, e)}
        onMouseEnter={() => p.onHeaderEnter('row', r)}
        onContextMenu={(e) => p.onContext(e, r, 0, 'row')}
      >
        {r + 1}
        <span
          aria-hidden
          className="absolute -bottom-1 left-0 z-10 h-2 w-full cursor-row-resize hover:bg-primary/40"
          onMouseDown={(e) => { e.stopPropagation(); setDrag({ axis: 'row', i: r, start: e.clientY, size: rowAxis.size(r), px: rowAxis.size(r) }); }}
          onDoubleClick={(e) => { e.stopPropagation(); p.onAutoFit('row', r); }}
        />
      </div>
    );
  };

  const colHeaders: ReactNode[] = [];
  for (let c = c0; c <= c1; c += 1) colHeaders.push(colHeader(c));
  const frozenColHeaders: ReactNode[] = [];
  for (let c = 0; c < fc; c += 1) frozenColHeaders.push(colHeader(c));
  const rowHeaders: ReactNode[] = [];
  for (let r = r0; r <= r1; r += 1) rowHeaders.push(rowHeader(r, HEADER_H + rowAxis.pos(r) - topH));
  const frozenRowHeaders: ReactNode[] = [];
  for (let r = 0; r < fr; r += 1) frozenRowHeaders.push(rowHeader(r, HEADER_H + rowAxis.pos(r)));

  // 편집기 위치 — 고정 영역 안이면 스크롤만큼 따라 내려간다
  let editorNode: ReactNode = null;
  if (p.editor) {
    const { r, c } = p.editor;
    const m = mergeAt.anchors.get(cellKey(r, c));
    const x = HEADER_W + colAxis.pos(c) + (c < fc ? view.left : 0);
    const y = HEADER_H + rowAxis.pos(r) + (r < fr ? view.top : 0);
    const w = Math.max(m ? colAxis.pos(c + m.cs) - colAxis.pos(c) : colAxis.size(c), 60);
    const h = m ? rowAxis.pos(r + m.rs) - rowAxis.pos(r) : rowAxis.size(r);
    editorNode = (
      <div className="absolute z-40" style={{ left: x, top: y, minWidth: w, minHeight: h }}>
        {p.editor.node}
      </div>
    );
  }

  // 채우기 핸들·미리보기·강조 — 본문 좌표
  const rgRect = (rg: Range) => ({
    left: HEADER_W + colAxis.pos(rg.c0), top: HEADER_H + rowAxis.pos(rg.r0),
    width: colAxis.pos(Math.min(rg.c1 + 1, colAxis.count)) - colAxis.pos(rg.c0),
    height: rowAxis.pos(Math.min(rg.r1 + 1, rowAxis.count)) - rowAxis.pos(rg.r0),
  });
  const showHandle = !p.editor && p.onFillStart && sel.range.r1 < MAX_ROWS - 1 && sel.range.c1 < MAX_COLS - 1
    && sel.range.r1 < p.rows && sel.range.c1 < p.cols;
  const handle = showHandle ? (() => {
    const b = rgRect(sel.range);
    return (
      <span
        aria-hidden
        title="끌어서 채우기"
        className="absolute z-[5] h-2 w-2 cursor-crosshair border border-background bg-primary"
        style={{ left: b.left + b.width - 4, top: b.top + b.height - 4 }}
        onMouseDown={(e) => { e.stopPropagation(); e.preventDefault(); p.onFillStart?.(e); }}
      />
    );
  })() : null;
  const fillBox = p.fillPreview ? (
    <span aria-hidden className="pointer-events-none absolute z-[4] border-2 border-dashed border-primary" style={rgRect(p.fillPreview)} />
  ) : null;
  const highlightBox = p.highlight ? (
    <span aria-hidden className="pointer-events-none absolute z-[4] border-2 border-primary bg-primary/10" style={rgRect(p.highlight)} />
  ) : null;
  const geo: GridGeo = {
    x: (c) => HEADER_W + colAxis.pos(c),
    y: (r) => HEADER_H + rowAxis.pos(r),
    at: (cx, cy) => {
      const el = scroller.current;
      const rect = el?.getBoundingClientRect();
      const x = cx - (rect?.left ?? 0) + (el?.scrollLeft ?? 0) - HEADER_W;
      const y = cy - (rect?.top ?? 0) + (el?.scrollTop ?? 0) - HEADER_H;
      return { r: rowAxis.at(Math.max(0, y)), c: colAxis.at(Math.max(0, x)) };
    },
  };

  return (
    <div
      ref={(el) => {
        scroller.current = el;
        if (typeof ref === 'function') ref(el); else if (ref) ref.current = el;
      }}
      tabIndex={0}
      role="grid"
      aria-label={`${tab.name} 시트`}
      aria-rowcount={p.rows}
      aria-colcount={p.cols}
      className={cn('relative min-h-0 flex-1 overflow-auto bg-background paper outline-none', scope, drag && (drag.axis === 'col' ? 'cursor-col-resize' : 'cursor-row-resize'))}
      onScroll={onScroll}
      onKeyDown={p.onKeyDown}
      onCopy={p.onCopy}
      onCut={p.onCut}
      onPaste={p.onPaste}
    >
      <style>{css}{p.extraCss ?? ''}{`.${scope} .xs-note::before{content:"";position:absolute;top:0;right:0;border-style:solid;border-width:0 6px 6px 0;border-color:transparent hsl(var(--status-critical)) transparent transparent;z-index:1}`}</style>
      <div className="relative" style={{ width: totalW, height: totalH }}>
        <div className="sticky top-0 z-20 bg-background" style={{ width: totalW, height: topH }}>
          <div className="sticky left-0 z-30 bg-background" style={{ width: leftW, height: topH }}>
            <div aria-hidden className="absolute left-0 top-0 border-r border-b border-border bg-secondary" style={{ width: HEADER_W, height: HEADER_H }} />
            {frozenColHeaders}
            {frozenRowHeaders}
            {cornerCells}
            {(fr > 0 || fc > 0) && <div aria-hidden className="absolute inset-0 pointer-events-none border-b-2 border-r-2 border-border" />}
          </div>
          {colHeaders}
          {frozenRowCells}
          {fr > 0 && <div aria-hidden className="absolute left-0 bottom-0 w-full border-b-2 border-border pointer-events-none" />}
        </div>
        <div className="sticky left-0 z-10 bg-background" style={{ width: leftW, height: Math.max(0, totalH - topH) }}>
          {rowHeaders}
          {frozenColCells}
          {fc > 0 && <div aria-hidden className="absolute right-0 top-0 h-full border-r-2 border-border pointer-events-none" />}
        </div>
        {body}
        {highlightBox}
        {fillBox}
        {handle}
        {p.overlay?.(geo)}
        {editorNode}
      </div>
    </div>
  );
});
