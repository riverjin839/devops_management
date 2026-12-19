// 시트 편집기의 비모달 층 — 찾기/바꾸기 패널, 자동 필터 목록, 목록 유효성 드롭다운, 차트 층, 다른 사람 커서.
// 모달이 아니라(격자를 계속 쓴다) 비모달 패널·listbox 로 둔다.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownAZ, ArrowUpAZ, ChevronDown, ChevronUp, Trash2, X } from 'lucide-react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Scatter, ScatterChart,
  Tooltip as RechartsTooltip, XAxis, YAxis,
} from 'recharts';
import type { SheetChart } from '@/types';
import { cn } from '@/lib/utils';
import type { Computed } from './engine';
import type { FindOpts } from './features';
import type { Peer } from './collab';
import type { GridGeo } from './SheetGrid';
import { BTN, BTN_PRIMARY, FIELD } from './SheetDialogs';
import { PEER_BG, chartData } from './tools';
import type { WorkTab } from './model';

const PANEL = 'fixed z-40 rounded-md border border-border bg-card p-2 shadow-lg';
const ICON = 'inline-flex h-7 w-7 items-center justify-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40';

// ── 찾기/바꾸기 ────────────────────────────────────────────────────────────────
export function FindPanel({ replace, count, index, onClose, onFind, onStep, onReplace, onReplaceAll }: {
  replace: boolean; count: number; index: number; onClose: () => void;
  onFind: (o: FindOpts) => void; onStep: (dir: 1 | -1) => void;
  onReplace: (to: string) => void; onReplaceAll: (to: string) => void;
}) {
  const [o, setO] = useState<FindOpts>({ text: '', matchCase: false, whole: false, formulas: false, allTabs: false });
  const [to, setTo] = useState('');
  const [showReplace, setShowReplace] = useState(replace);
  const input = useRef<HTMLInputElement | null>(null);
  useEffect(() => { setShowReplace(replace); input.current?.focus(); input.current?.select(); }, [replace]);
  useEffect(() => { onFind(o); }, [o]); // eslint-disable-line react-hooks/exhaustive-deps
  const opt = (k: 'matchCase' | 'whole' | 'formulas' | 'allTabs', label: string) => (
    <label className="flex items-center gap-1 text-xs text-foreground font-semibold">
      <input type="checkbox" checked={o[k]} onChange={(e) => setO({ ...o, [k]: e.target.checked })} /> {label}
    </label>
  );
  return (
    <div role="search" aria-label="찾기 및 바꾸기" className={cn(PANEL, 'right-4 top-28 w-[360px]')}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      <div className="flex items-center gap-1">
        <input ref={input} aria-label="찾을 내용" placeholder="찾을 내용" className={FIELD} value={o.text}
          onChange={(e) => setO({ ...o, text: e.target.value })}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onStep(e.shiftKey ? -1 : 1); } }} />
        <span className="w-14 shrink-0 text-center text-xs tabular-nums text-muted-foreground">{o.text ? (count ? `${index + 1}/${count}` : '0') : ''}</span>
        <button type="button" className={ICON} title="이전 (Shift+Enter)" aria-label="이전" disabled={!count} onClick={() => onStep(-1)}><ChevronUp className="h-4 w-4" /></button>
        <button type="button" className={ICON} title="다음 (Enter)" aria-label="다음" disabled={!count} onClick={() => onStep(1)}><ChevronDown className="h-4 w-4" /></button>
        <button type="button" className={ICON} title="닫기 (Esc)" aria-label="닫기" onClick={onClose}><X className="h-4 w-4" /></button>
      </div>
      {showReplace && (
        <div className="mt-1.5 flex items-center gap-1">
          <input aria-label="바꿀 내용" placeholder="바꿀 내용" className={FIELD} value={to} onChange={(e) => setTo(e.target.value)} />
          <button type="button" className={cn(BTN, 'shrink-0 px-2')} disabled={!count} onClick={() => onReplace(to)}>바꾸기</button>
          <button type="button" className={cn(BTN, 'shrink-0 px-2')} disabled={!count} onClick={() => onReplaceAll(to)}>모두</button>
        </div>
      )}
      <div className="mt-1.5 flex flex-wrap items-center gap-3">
        {opt('matchCase', '대/소문자')}{opt('whole', '전체 셀')}{opt('formulas', '수식')}{opt('allTabs', '모든 시트')}
        {!showReplace && <button type="button" className="text-xs text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setShowReplace(true)}>바꾸기</button>}
      </div>
    </div>
  );
}

// ── 자동 필터 목록 ──────────────────────────────────────────────────────────────
export function FilterPopover({ rect, choices, selected, onClose, onSort, onApply }: {
  rect: DOMRect; choices: { key: string; label: string }[]; selected: string[] | null;
  onClose: () => void; onSort: (asc: boolean) => void; onApply: (values: string[] | null) => void;
}) {
  const [q, setQ] = useState('');
  const [on, setOn] = useState<Set<string>>(() => new Set(selected ?? choices.map((c) => c.key)));
  const shown = useMemo(() => choices.filter((c) => !q || c.label.toLowerCase().includes(q.toLowerCase())), [choices, q]);
  const all = shown.every((c) => on.has(c.key));
  return (
    <div data-sheet-menu role="dialog" aria-label="필터" className={cn(PANEL, 'w-64')}
      style={{ left: Math.min(rect.left, window.innerWidth - 270), top: Math.min(rect.bottom + 2, window.innerHeight - 380) }}
      onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <button type="button" className="flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-sm hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => onSort(true)}>
        <ArrowDownAZ className="h-4 w-4" aria-hidden /> 오름차순 정렬
      </button>
      <button type="button" className="flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-sm hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => onSort(false)}>
        <ArrowUpAZ className="h-4 w-4" aria-hidden /> 내림차순 정렬
      </button>
      <div aria-hidden className="my-1 h-px bg-border" />
      <input aria-label="값 검색" placeholder="검색" className={FIELD} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="mt-1 max-h-56 overflow-auto text-sm">
        <label className="flex items-center gap-2 px-1 py-0.5">
          <input type="checkbox" checked={all} onChange={(e) => setOn((s) => { const n = new Set(s); shown.forEach((c) => { if (e.target.checked) n.add(c.key); else n.delete(c.key); }); return n; })} />
          (모두 선택)
        </label>
        {shown.map((c) => (
          <label key={c.key} className="flex items-center gap-2 px-1 py-0.5">
            <input type="checkbox" checked={on.has(c.key)} onChange={(e) => setOn((s) => { const n = new Set(s); if (e.target.checked) n.add(c.key); else n.delete(c.key); return n; })} />
            <span className="truncate">{c.label}</span>
          </label>
        ))}
      </div>
      <div className="mt-2 flex justify-end gap-1">
        <button type="button" className={BTN} onClick={() => onApply(null)}>필터 해제</button>
        <button type="button" className={BTN_PRIMARY} disabled={on.size === 0} onClick={() => onApply(on.size === choices.length ? null : [...on])}>확인</button>
      </div>
    </div>
  );
}

// ── 목록 유효성 드롭다운 ────────────────────────────────────────────────────────
export function ListDropdown({ rect, items, current, onPick, onClose }: {
  rect: DOMRect; items: string[]; current: string; onPick: (v: string) => void; onClose: () => void;
}) {
  const [i, setI] = useState(Math.max(0, items.indexOf(current)));
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return (
    <div
      ref={ref}
      data-sheet-menu
      role="listbox"
      aria-label="목록"
      tabIndex={0}
      aria-activedescendant={`sheet-list-${i}`}
      className={cn(PANEL, 'max-h-64 min-w-[140px] overflow-auto p-1 focus-visible:outline-none')}
      style={{ left: rect.left, top: Math.min(rect.bottom, window.innerHeight - 270), minWidth: rect.width }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(items.length - 1, x + 1)); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
        else if (e.key === 'Enter') { e.preventDefault(); if (items[i] !== undefined) onPick(items[i]); }
        else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
      }}
    >
      {items.map((it, k) => (
        <div key={it} id={`sheet-list-${k}`} role="option" aria-selected={k === i} tabIndex={-1}
          className={cn('cursor-pointer rounded-xl px-2 py-1 text-sm', k === i ? 'bg-secondary text-foreground' : 'text-foreground hover:bg-secondary')}
          onMouseEnter={() => setI(k)} onMouseDown={(e) => { e.preventDefault(); onPick(it); }} onKeyDown={() => undefined}>
          {it}
        </div>
      ))}
    </div>
  );
}

// ── 차트 층 ────────────────────────────────────────────────────────────────────
const SERIES = ['hsl(var(--chart-1))', 'hsl(var(--chart-2))', 'hsl(var(--chart-3))', 'hsl(var(--chart-4))', 'hsl(var(--chart-5))', 'hsl(var(--chart-6))', 'hsl(var(--chart-7))', 'hsl(var(--chart-8))'];

function ChartBody({ chart, tab, computed }: { chart: SheetChart; tab: WorkTab; computed: Map<number, Computed> | undefined }) {
  const { rows, series, cat } = useMemo(() => chartData(tab, computed, chart.range), [tab, computed, chart.range]);
  if (!rows.length || !series.length) return <p className="p-3 text-xs text-muted-foreground">데이터 없음 · {chart.range}</p>;
  const axis = { stroke: 'hsl(var(--muted-foreground))', fontSize: 11 };
  const grid = <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 3" />;
  const tip = <RechartsTooltip contentStyle={{ background: 'hsl(var(--card))', color: 'hsl(var(--foreground))', border: '1px solid hsl(var(--border))', fontSize: 12 }} />;
  const legend = series.length > 1 ? <Legend wrapperStyle={{ fontSize: 11 }} /> : null;
  switch (chart.kind) {
    case 'pie':
      return (
        <ResponsiveContainer>
          <PieChart>
            <Pie data={rows} dataKey={series[0]} nameKey={cat} outerRadius="75%" isAnimationActive={false}>
              {rows.map((row, i) => <Cell key={String(row[cat] ?? i)} fill={SERIES[i % SERIES.length]} />)}
            </Pie>
            {tip}<Legend wrapperStyle={{ fontSize: 11 }} />
          </PieChart>
        </ResponsiveContainer>
      );
    case 'line':
      return <ResponsiveContainer><LineChart data={rows}>{grid}<XAxis dataKey={cat} {...axis} /><YAxis {...axis} />{tip}{legend}{series.map((s, i) => <Line key={s} dataKey={s} stroke={SERIES[i % 8]} dot={false} isAnimationActive={false} />)}</LineChart></ResponsiveContainer>;
    case 'area':
      return <ResponsiveContainer><AreaChart data={rows}>{grid}<XAxis dataKey={cat} {...axis} /><YAxis {...axis} />{tip}{legend}{series.map((s, i) => <Area key={s} dataKey={s} stroke={SERIES[i % 8]} fill={SERIES[i % 8]} fillOpacity={0.25} isAnimationActive={false} />)}</AreaChart></ResponsiveContainer>;
    case 'scatter':
      return <ResponsiveContainer><ScatterChart>{grid}<XAxis dataKey={cat} type="number" {...axis} /><YAxis dataKey={series[0]} type="number" {...axis} />{tip}<Scatter data={rows} fill={SERIES[0]} isAnimationActive={false} /></ScatterChart></ResponsiveContainer>;
    case 'bar':
      return <ResponsiveContainer><BarChart data={rows} layout="vertical">{grid}<XAxis type="number" {...axis} /><YAxis dataKey={cat} type="category" width={70} {...axis} />{tip}{legend}{series.map((s, i) => <Bar key={s} dataKey={s} fill={SERIES[i % 8]} isAnimationActive={false} />)}</BarChart></ResponsiveContainer>;
    default:
      return <ResponsiveContainer><BarChart data={rows}>{grid}<XAxis dataKey={cat} {...axis} /><YAxis {...axis} />{tip}{legend}{series.map((s, i) => <Bar key={s} dataKey={s} fill={SERIES[i % 8]} isAnimationActive={false} />)}</BarChart></ResponsiveContainer>;
  }
}

export function ChartLayer({ geo, tab, computed, charts, readOnly, onChange, onDelete }: {
  geo: GridGeo; tab: WorkTab; computed: Map<number, Computed> | undefined; charts: SheetChart[]; readOnly: boolean;
  onChange: (c: SheetChart) => void; onDelete: (id: string) => void;
}) {
  const [drag, setDrag] = useState<{ id: string; mode: 'move' | 'size'; x: number; y: number; dx: number; dy: number } | null>(null);
  useEffect(() => {
    if (!drag) return;
    const mv = (e: MouseEvent) => setDrag((d) => (d ? { ...d, dx: e.clientX - d.x, dy: e.clientY - d.y } : d));
    const up = (e: MouseEvent) => {
      const ch = charts.find((x) => x.id === drag.id);
      setDrag(null);
      if (!ch) return;
      if (drag.mode === 'move') {
        const moved = geo.at(e.clientX, e.clientY);
        const start = geo.at(drag.x, drag.y);
        onChange({ ...ch, r: Math.max(0, ch.r + moved.r - start.r), c: Math.max(0, ch.c + moved.c - start.c) });
      } else {
        onChange({ ...ch, w: Math.max(200, Math.min(2000, ch.w + (e.clientX - drag.x))), h: Math.max(140, Math.min(1500, ch.h + (e.clientY - drag.y))) });
      }
    };
    window.addEventListener('mousemove', mv);
    window.addEventListener('mouseup', up);
    return () => { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); };
  }, [drag, charts, geo, onChange]);
  return (
    <>
      {charts.map((ch) => {
        const live = drag?.id === ch.id ? drag : null;
        const w = live?.mode === 'size' ? Math.max(200, ch.w + live.dx) : ch.w;
        const h = live?.mode === 'size' ? Math.max(140, ch.h + live.dy) : ch.h;
        const left = geo.x(ch.c) + (live?.mode === 'move' ? live.dx : 0);
        const top = geo.y(ch.r) + (live?.mode === 'move' ? live.dy : 0);
        return (
          <figure key={ch.id} aria-label={`차트 ${ch.title || ch.range}`} className="group absolute z-[6] m-0 flex flex-col rounded-md border border-border bg-card shadow-sm" style={{ left, top, width: w, height: h }}>
            <figcaption
              className={cn('flex h-7 shrink-0 items-center gap-1 border-b border-border px-2 text-xs text-foreground', !readOnly && 'cursor-move')}
              onMouseDown={(e) => { if (readOnly || e.button !== 0) return; e.preventDefault(); e.stopPropagation(); setDrag({ id: ch.id, mode: 'move', x: e.clientX, y: e.clientY, dx: 0, dy: 0 }); }}
            >
              <span className="min-w-0 flex-1 truncate">{ch.title || ch.range}</span>
              {ch.original && <span className="text-muted-foreground" title="가져온 파일의 차트 — 내보내면 원본 그대로">원본</span>}
              {!readOnly && (
                <button type="button" className={cn(ICON, 'h-5 w-5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100')} title="차트 삭제" aria-label="차트 삭제"
                  onMouseDown={(e) => e.stopPropagation()} onClick={() => onDelete(ch.id)}><Trash2 className="h-3.5 w-3.5" /></button>
              )}
            </figcaption>
            <div className="min-h-0 flex-1 p-1"><ChartBody chart={ch} tab={tab} computed={computed} /></div>
            {!readOnly && (
              <span aria-hidden className="absolute bottom-0 right-0 h-3 w-3 cursor-nwse-resize border-b-2 border-r-2 border-primary opacity-60 hover:opacity-100"
                onMouseDown={(e) => { if (e.button !== 0) return; e.preventDefault(); e.stopPropagation(); setDrag({ id: ch.id, mode: 'size', x: e.clientX, y: e.clientY, dx: 0, dy: 0 }); }} />
            )}
          </figure>
        );
      })}
    </>
  );
}

// ── 다른 사람 커서 ──────────────────────────────────────────────────────────────
const PEER_BORDER = ['border-chart-1', 'border-chart-2', 'border-chart-3', 'border-chart-4', 'border-chart-5', 'border-chart-6', 'border-chart-7', 'border-chart-8'];

export function PeerCursors({ geo, peers, tabUid }: { geo: GridGeo; peers: Peer[]; tabUid: string }) {
  return (
    <>
      {peers.filter((p) => p.tab === tabUid && p.sel).map((p) => {
        const s = p.sel as NonNullable<Peer['sel']>;
        const left = geo.x(s.c0);
        const top = geo.y(s.r0);
        const width = Math.max(4, geo.x(Math.min(s.c1 + 1, s.c0 + 200)) - left);
        const height = Math.max(4, geo.y(Math.min(s.r1 + 1, s.r0 + 2000)) - top);
        return (
          <div key={p.id} aria-hidden className={cn('pointer-events-none absolute z-[5] border-2', PEER_BORDER[Math.abs(p.color) % 8])} style={{ left, top, width, height }}>
            <span className={cn('absolute -top-4 left-[-2px] whitespace-nowrap px-1 text-xs leading-4 text-primary-foreground', PEER_BG[Math.abs(p.color) % 8])}>{p.name}</span>
          </div>
        );
      })}
    </>
  );
}
