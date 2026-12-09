import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { cn, formatRelativeTime } from '@/lib/utils';
import { DEFAULT_CRON_TIMEZONE } from '@/lib/cron';
import { useCheckHeatmapStore, type HeatmapColorKey } from '@/stores/checkHeatmapStore';
import { CheckMatrixCellDetailModal } from '@/components/platform-status/CheckMatrixCellDetailModal';
import type { CheckMatrixGrid, CheckMatrixGridCluster, CheckMatrixItem } from '@/types';
import { DEFAULT_COLOR_VAR, HM, STATE_LABEL, cellState, groupItems, isIssue, lastRunProblem, type HeatmapState } from './heatmapModel';

type Row =
  | { kind: 'group'; key: string; label: string }
  | { kind: 'item'; item: CheckMatrixItem; r: number; firstInGroup: boolean };

interface Range { r0: number; r1: number; c0: number; c1: number }

const STATE_CLS: Record<HeatmapState, string> = {
  ok: 'bg-[var(--hm-ok)]',
  warn: 'bg-[var(--hm-warn)]',
  crit: 'bg-[var(--hm-crit)]',
  // 상태형 실패는 같은 빨강이라도 빗금으로 지표형 위험과 구분한다.
  fail: 'bg-[var(--hm-fail)] bg-[image:repeating-linear-gradient(135deg,transparent_0_3px,hsl(var(--foreground)/0.2)_3px_5px)]',
  // 판정 보류는 상태색 없이 점선 테두리로 '결과 없음'과 구분한다.
  hold: 'bg-muted border border-dashed border-muted-foreground/60',
  none: 'bg-muted',
};

/** 최근 실행 실패/건너뜀 표식 — 결과 색은 그대로 두고 오른쪽 위에 점을 찍는다. */
const RUN_PROBLEM_CLS =
  'relative after:absolute after:right-[12%] after:top-[12%] after:w-[30%] after:h-[30%] after:min-w-1 after:min-h-1 after:max-w-3 after:max-h-3 after:rounded-full after:bg-foreground after:ring-1 after:ring-card';

const COLOR_KEYS: HeatmapColorKey[] = ['ok', 'warn', 'crit', 'fail'];

const norm = (a: number, b: number) => [Math.min(a, b), Math.max(a, b)] as const;
const inRange = (s: Range | null, r: number, c: number) => {
  if (!s) return false;
  const [r0, r1] = norm(s.r0, s.r1);
  const [c0, c1] = norm(s.c0, s.c1);
  return r >= r0 && r <= r1 && c >= c0 && c <= c1;
};

interface Props {
  grid: CheckMatrixGrid;
}

/**
 * 클러스터(X) × 점검 항목(Y) 히트맵. 셀은 항상 정사각형이다.
 * - 기본 크기 = 가로·세로 모두 스크롤 없이 한 화면에 들어오는 가장 큰 크기(창 크기를 바꾸면 다시 맞춘다).
 * - 셀 범위를 마우스로 끌면 그 범위가 보이는 영역에 꽉 차게 확대, 더블클릭 = 기본 크기로 복귀.
 * - Ctrl(⌘)+휠 = 확대/축소(축소는 기본 크기까지).
 * - 셀 클릭 = 점검 매트릭스와 같은 셀 상세(추이·실행 기록·지금 실행).
 * 셀 크기·색은 CSS 변수(`--hm-*`)로만 바꾼다 — 인라인 style 을 쓰지 않는다.
 */
export function CheckHeatmapGrid({ grid }: Props) {
  const colors = useCheckHeatmapStore((s) => s.colors);
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);

  const clusters = grid.clusters;
  const groups = useMemo(() => groupItems(grid.items), [grid.items]);
  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    let r = 0;
    for (const g of groups) {
      out.push({ kind: 'group', key: g.key, label: g.label });
      g.items.forEach((item, i) => out.push({ kind: 'item', item, r: r++, firstInGroup: i === 0 }));
    }
    return out;
  }, [groups]);
  const itemRows = useMemo(() => rows.filter((x): x is Extract<Row, { kind: 'item' }> => x.kind === 'item'), [rows]);
  const N = clusters.length;
  const M = itemRows.length;
  const G = groups.length;

  const [size, setSize] = useState(28);
  const sizeRef = useRef(28);
  const autoRef = useRef(true);
  const maxHRef = useRef(600);
  const [sel, setSel] = useState<Range | null>(null);
  const dragRef = useRef<(Range & { moved: boolean }) | null>(null);
  const suppressClickRef = useRef(false);
  const [hover, setHover] = useState<{ r: number; c: number } | null>(null);
  const [detail, setDetail] = useState<{ item: CheckMatrixItem; cluster: CheckMatrixGridCluster } | null>(null);

  const setVar = (name: string, value: string) => rootRef.current?.style.setProperty(name, value);

  const labelWidth = () => gridRef.current?.querySelector<HTMLElement>('[data-rowh]')?.offsetWidth ?? 208;

  /** 가로·세로 모두 스크롤 없이 들어가는 정사각형 셀 크기. */
  const fitSize = useCallback(() => {
    const sc = scrollerRef.current;
    if (!sc || !N || !M) return HM.min;
    const w = (sc.clientWidth - labelWidth() - HM.count - HM.pad - HM.gap * (N + 1)) / N;
    const h = (maxHRef.current - HM.head - HM.group * G - HM.pad - HM.gap * (M + G)) / M;
    return Math.floor(Math.min(w, h));
  }, [N, M, G]);

  const apply = useCallback(() => {
    const sc = scrollerRef.current;
    if (!sc) return;
    // 스크롤 영역 높이 = 창 아래 끝까지(카드 테두리·페이지 아래 여백 몫만 남긴다).
    maxHRef.current = Math.max(320, Math.floor(window.innerHeight - sc.getBoundingClientRect().top - 24));
    setVar('--hm-maxh', `${maxHRef.current}px`);
    const min = Math.min(HM.max, Math.max(HM.min, fitSize()));
    const s = Math.round(Math.min(HM.max, Math.max(min, autoRef.current ? min : sizeRef.current)));
    sizeRef.current = s;
    setVar('--hm-cs', `${s}px`);
    setSize(s);
  }, [fitSize]);

  // 행 높이 목록(헤더 · 그룹 제목 · 점검 행) — 그룹 제목 줄이 셀 높이를 따라가지 않게 명시한다.
  useLayoutEffect(() => {
    setVar('--hm-n', String(N));
    setVar('--hm-rows', [`${HM.head}px`, ...rows.map((x) => (x.kind === 'group' ? `${HM.group}px` : 'var(--hm-cs)'))].join(' '));
    apply();
  }, [N, rows, apply]);

  useEffect(() => {
    for (const k of COLOR_KEYS) setVar(`--hm-${k}`, colors[k] ?? DEFAULT_COLOR_VAR[k]);
  }, [colors]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const ro = new ResizeObserver(() => apply());
    ro.observe(root);
    window.addEventListener('resize', apply);
    return () => { ro.disconnect(); window.removeEventListener('resize', apply); };
  }, [apply]);

  // Ctrl(⌘)+휠 확대/축소 — 브라우저 확대 대신 셀 크기를 바꾼다(passive:false 가 필요해 직접 등록).
  useEffect(() => {
    const sc = scrollerRef.current;
    if (!sc) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      autoRef.current = false;
      sizeRef.current += e.deltaY < 0 ? 4 : -4;
      apply();
    };
    sc.addEventListener('wheel', onWheel, { passive: false });
    return () => sc.removeEventListener('wheel', onWheel);
  }, [apply]);

  /** 선택한 범위가 보이는 영역에 꽉 차게 확대하고 그 범위의 왼쪽 위로 스크롤한다. */
  const zoomTo = useCallback((range: Range) => {
    const sc = scrollerRef.current;
    if (!sc) return;
    const [r0, r1] = norm(range.r0, range.r1);
    const [c0, c1] = norm(range.c0, range.c1);
    const nr = r1 - r0 + 1;
    const nc = c1 - c0 + 1;
    let groupsBetween = 0;
    for (let r = r0 + 1; r <= r1; r++) if (itemRows[r]?.firstInGroup) groupsBetween++;
    const w = (sc.clientWidth - labelWidth() - HM.gap * nc) / nc;
    const h = (maxHRef.current - 16 - HM.head - HM.gap - groupsBetween * (HM.group + HM.gap) - HM.gap * (nr - 1)) / nr;
    autoRef.current = false;
    sizeRef.current = Math.floor(Math.min(w, h));
    apply();
    requestAnimationFrame(() => {
      const el = gridRef.current?.querySelector<HTMLElement>(`[data-r="${r0}"][data-c="${c0}"]`);
      if (!el) return;
      sc.scrollLeft = el.offsetLeft - labelWidth() - HM.gap;
      sc.scrollTop = el.offsetTop - HM.head - HM.gap - (itemRows[r0]?.firstInGroup ? HM.group + HM.gap : 0);
    });
  }, [apply, itemRows]);

  // 셀 클릭(상세)과 더블클릭(기본 크기 복귀)이 겹치지 않게 상세는 잠깐 늦게 연다.
  const clickTimerRef = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(clickTimerRef.current), []);

  const resetZoom = () => {
    window.clearTimeout(clickTimerRef.current);
    autoRef.current = true;
    apply();
    scrollerRef.current?.scrollTo(0, 0);
  };

  // 드래그 선택 — 셀에서 누르고 다른 셀까지 끌었다 놓으면 확대. 그냥 클릭은 셀 상세.
  useEffect(() => {
    const cellAt = (x: number, y: number) => {
      const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-r][data-c]');
      return el && gridRef.current?.contains(el) ? { r: Number(el.dataset.r), c: Number(el.dataset.c) } : null;
    };
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const at = cellAt(e.clientX, e.clientY);
      if (!at || (at.r === d.r1 && at.c === d.c1)) return;
      d.r1 = at.r; d.c1 = at.c; d.moved = true;
      setSel({ r0: d.r0, r1: d.r1, c0: d.c0, c1: d.c1 });
    };
    const onUp = () => {
      const d = dragRef.current;
      if (!d) return;
      dragRef.current = null;
      setSel(null);
      if (d.moved && (d.r0 !== d.r1 || d.c0 !== d.c1)) {
        suppressClickRef.current = true;
        zoomTo(d);
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); };
  }, [zoomTo]);

  const showTip = (e: React.PointerEvent) => {
    const tip = tipRef.current;
    if (!tip) return;
    const x = Math.min(e.clientX + 14, window.innerWidth - tip.offsetWidth - 8);
    const y = e.clientY + tip.offsetHeight + 24 > window.innerHeight ? e.clientY - tip.offsetHeight - 14 : e.clientY + 14;
    tip.style.setProperty('--tx', `${x}px`);
    tip.style.setProperty('--ty', `${y}px`);
  };

  const issueCount = (item: CheckMatrixItem) =>
    clusters.reduce((n, cl) => {
      const cell = grid.cells[item.id]?.[cl.id];
      return n + (isIssue(cellState(item, cell), cell) ? 1 : 0);
    }, 0);

  const tiny = size < 16;
  const hoverCell = hover && !dragRef.current ? { item: itemRows[hover.r]?.item, cluster: clusters[hover.c] } : null;
  const hoverData = hoverCell?.item && hoverCell.cluster ? grid.cells[hoverCell.item.id]?.[hoverCell.cluster.id] : undefined;

  return (
    <div ref={rootRef}>
      <div
        ref={scrollerRef}
        className="relative overflow-auto overscroll-contain [scrollbar-gutter:stable] max-h-[var(--hm-maxh)]"
        onScroll={() => setHover(null)}
      >
        <div
          ref={gridRef}
          onDoubleClick={resetZoom}
          className={cn(
            'grid w-max mx-auto gap-1 pb-3 pr-3',
            'grid-cols-[13rem_repeat(var(--hm-n),var(--hm-cs))_2.75rem] grid-rows-[var(--hm-rows)]',
            sel && 'select-none',
          )}
        >
          <div className="sticky left-0 top-0 z-30 bg-card flex items-end pl-3 pb-2 text-xs text-muted-foreground">
            클러스터
          </div>
          {clusters.map((cl, c) => (
            <div key={cl.id} className="sticky top-0 z-20 bg-card flex items-end justify-center pb-1.5">
              <Link
                to={`/clusters/${cl.id}`}
                title={cl.name}
                className={cn(
                  '[writing-mode:vertical-rl] rotate-180 max-h-[108px] truncate text-xs hover:text-foreground',
                  hover?.c === c ? 'text-foreground font-semibold' : 'text-muted-foreground',
                  tiny && 'invisible',
                )}
              >
                {cl.name}
              </Link>
            </div>
          ))}
          <div className="sticky top-0 z-20 bg-card flex items-end justify-center pb-1.5">
            <span className="[writing-mode:vertical-rl] rotate-180 text-xs text-muted-foreground">이상</span>
          </div>

          {rows.map((row) => {
            if (row.kind === 'group') {
              return (
                <div key={`g-${row.key}`} className="col-span-full flex items-end border-b border-border">
                  <span className="sticky left-3 text-xs font-semibold text-muted-foreground">{row.label}</span>
                </div>
              );
            }
            const { item, r } = row;
            const issues = issueCount(item);
            return [
              <div
                key={`h-${item.id}`}
                data-rowh
                className={cn(
                  'sticky left-0 z-10 bg-card flex items-center justify-between gap-2 px-3 overflow-hidden whitespace-nowrap',
                  tiny ? 'text-[0px]' : 'text-sm',
                )}
              >
                <Link
                  to={`/checks/${item.id}`}
                  className={cn('truncate hover:underline', hover?.r === r && 'font-semibold')}
                >
                  {item.name}
                </Link>
                {!tiny && <span className="text-xs text-muted-foreground shrink-0">{item.unit || '상태'}</span>}
              </div>,
              ...clusters.map((cl, c) => {
                const cell = grid.cells[item.id]?.[cl.id];
                const state = cellState(item, cell);
                const selected = inRange(sel, r, c);
                const runProblem = lastRunProblem(cell);
                return (
                  <button
                    key={`${item.id}-${cl.id}`}
                    type="button"
                    data-r={r}
                    data-c={c}
                    aria-label={`${cl.name} · ${item.name}: ${STATE_LABEL[state]}${runProblem ? ` · 최근 실행 ${runProblem === 'failed' ? '실패' : '건너뜀'}` : ''}`}
                    className={cn(
                      'rounded-sm cursor-crosshair outline-none transition-shadow',
                      STATE_CLS[state],
                      runProblem && RUN_PROBLEM_CLS,
                      'hover:ring-2 hover:ring-foreground focus-visible:ring-2 focus-visible:ring-ring',
                      hover && !selected && (hover.r === r || hover.c === c) && 'ring-1 ring-foreground/30',
                      selected && 'ring-2 ring-foreground brightness-90',
                    )}
                    onPointerDown={(e) => {
                      if (e.button !== 0 || e.pointerType === 'touch') return;
                      e.preventDefault();
                      // 드래그 확대 뒤에는 다른 셀에서 손을 떼 click 이 생기지 않을 수 있다 — 누를 때마다 초기화.
                      suppressClickRef.current = false;
                      dragRef.current = { r0: r, r1: r, c0: c, c1: c, moved: false };
                      setHover(null);
                    }}
                    onPointerEnter={(e) => { if (!dragRef.current) { setHover({ r, c }); showTip(e); } }}
                    onPointerMove={showTip}
                    onPointerLeave={() => setHover(null)}
                    onClick={() => {
                      if (suppressClickRef.current) { suppressClickRef.current = false; return; }
                      window.clearTimeout(clickTimerRef.current);
                      clickTimerRef.current = window.setTimeout(() => setDetail({ item, cluster: cl }), 250);
                    }}
                  />
                );
              }),
              <div
                key={`n-${item.id}`}
                className={cn(
                  'flex items-center justify-center text-xs tabular-nums',
                  issues ? 'text-status-critical font-semibold' : 'text-muted-foreground',
                  tiny && 'text-[0px]',
                )}
              >
                {issues || '–'}
              </div>,
            ];
          })}
        </div>
      </div>

      <div
        ref={tipRef}
        role="tooltip"
        hidden={!hoverCell?.item}
        className="fixed z-50 pointer-events-none left-[var(--tx)] top-[var(--ty)] max-w-64 rounded-md border border-border bg-popover text-popover-foreground shadow-md px-3 py-2 text-xs leading-relaxed"
      >
        {hoverCell?.item && hoverCell.cluster && (
          <>
            <div className="font-semibold">{hoverCell.cluster.name}</div>
            <div>
              {hoverCell.item.name}
              {hoverData?.value != null && (
                <>: <span className="font-semibold tabular-nums">{hoverData.value.toLocaleString('ko-KR')}{hoverCell.item.unit ? ` ${hoverCell.item.unit}` : ''}</span></>
              )}
            </div>
            {hoverData?.message && <div className="text-muted-foreground line-clamp-2">{hoverData.message}</div>}
            <div className="mt-1 flex items-center gap-1.5 font-semibold">
              <span className={cn('inline-block w-2.5 h-2.5 rounded-sm', STATE_CLS[cellState(hoverCell.item, hoverData)])} aria-hidden />
              {STATE_LABEL[cellState(hoverCell.item, hoverData)]}
              {hoverData?.hasResult && hoverData.checkedAt && <span className="font-normal text-muted-foreground">· {formatRelativeTime(hoverData.checkedAt)}</span>}
            </div>
            {lastRunProblem(hoverData) && (
              <div className="mt-1 text-status-critical">
                최근 실행 {lastRunProblem(hoverData) === 'failed' ? '실패' : '건너뜀'}
                {hoverData?.lastRunAt && ` (${formatRelativeTime(hoverData.lastRunAt)})`}
                {hoverData?.hasResult ? ' — 표시 값은 이전 결과' : ''}
              </div>
            )}
          </>
        )}
      </div>

      {detail && (
        <CheckMatrixCellDetailModal
          item={detail.item}
          cluster={detail.cluster}
          cell={grid.cells[detail.item.id]?.[detail.cluster.id]}
          timezone={grid.timezone ?? DEFAULT_CRON_TIMEZONE}
          onClose={() => setDetail(null)}
        />
      )}
    </div>
  );
}
