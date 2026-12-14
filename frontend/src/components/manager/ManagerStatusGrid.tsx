// 상태 그리드 — DevOps Manager 오른쪽 위 고정. 열 = 클러스터(문제 많은 순), 행 = 알람(맨 위) · 서비스(K8S 서비스·노드 OS·앱 서비스)
// + 점검(운영 점검·점검 매트릭스 영역, 영역은 펼쳐 항목별로). 정상 칸은 중립색, 상태색은 이상에만.
// 왼쪽 클러스터 목록과 hover 를 함께 쓴다(열 강조). 칸 크기·행 높이는 CSS 변수(`--sg-*`)로만 바꾼다.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { cn, formatRelativeTime } from '@/lib/utils';
import { CLUSTER_BASE } from '@/lib/clusterHref';
import { MacCard } from '@/components/ui/MacCard';
import { InfoHint } from '@/components/common/InfoHint';
import { useCheckMatrixGrid } from '@/hooks/useCheckMatrix';
import { levelColor, levelLabel, levelSectionClasses, useOperationLevels } from '@/hooks/useOperationLevels';
import { cellState, groupItems, lastRunProblem, type HeatmapState } from '@/components/check-heatmap/heatmapModel';
import type { CheckMatrixGrid, ManagerCluster, ManagerLevel } from '@/types';
import { SERVICE_NAME, alarmHref, alarmTarget, appHref, osHref, serviceHref } from './shared';

type GState = HeatmapState | 'unknown';

const CELL_CLS: Record<GState, string> = {
  ok: 'bg-secondary',
  warn: 'bg-status-warning',
  crit: 'bg-status-critical',
  fail: 'bg-status-critical bg-[image:repeating-linear-gradient(135deg,transparent_0_3px,hsl(var(--foreground)/0.22)_3px_5px)]',
  hold: 'bg-muted border border-dashed border-muted-foreground/60',
  none: 'border border-border',
  unknown: 'bg-muted-foreground/25',
};
const STATE_TEXT: Record<GState, string> = {
  ok: '정상', warn: '경고', crit: '위험', fail: '비정상', hold: '판정 보류', none: '결과 없음', unknown: '알 수 없음',
};
const RUN_DOT =
  'relative after:absolute after:right-[14%] after:top-[14%] after:h-[28%] after:w-[28%] after:min-h-1 after:min-w-1 after:max-h-2.5 after:max-w-2.5 after:rounded-full after:bg-foreground after:ring-1 after:ring-card';
const RANK: Record<GState, number> = { ok: 0, none: 0, hold: 0, unknown: 0, warn: 1, crit: 2, fail: 2 };
const EXPANDED_KEY = 'mgr:status-grid:expanded';
const HEAD = 96;
const GROUP = 24;

const fromLevel = (lv: ManagerLevel): GState => (lv === 'critical' ? 'crit' : lv === 'warning' ? 'warn' : lv === 'unknown' ? 'unknown' : 'ok');
const bad = (s: GState) => RANK[s] > 0;

interface Cell { state: GState; run?: boolean; to: string; lines: string[] }
interface Row { id: string; label: string; sub?: boolean; unit?: string; cat?: string; open?: boolean; cells: Map<string, Cell> }
interface Section { id: string; label: string; rows: Row[] }

function readExpanded(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(EXPANDED_KEY) ?? '[]') as string[]); } catch { return new Set(); }
}

function serviceRows(clusters: ManagerCluster[]): Row[] {
  const keys: { key: string; label: string }[] = [];
  for (const c of clusters) for (const s of c.k8s.services) if (!keys.some((k) => k.key === s.key)) keys.push({ key: s.key, label: s.label });
  const rows: Row[] = keys.map(({ key, label }) => ({
    id: `svc:${key}`, label: SERVICE_NAME[key] ?? label ?? key,
    cells: new Map(clusters.map((c) => {
      const s = c.k8s.services.find((x) => x.key === key);
      const state: GState = !c.hasKubeconfig ? 'unknown' : s ? fromLevel(s.level) : 'unknown';
      const lines = [...(s?.reasons ?? [])];
      if (!c.hasKubeconfig) lines.push('kubeconfig 미등록');
      if (s?.driftNodes) lines.push(`설정 다른 노드 ${s.driftNodes}개`);
      return [c.id, { state, to: serviceHref(c.id, key), lines }];
    })),
  }));
  rows.push({
    id: 'os', label: '노드 OS',
    cells: new Map(clusters.map((c) => [c.id, { state: fromLevel(c.os.level), to: osHref(c.id), lines: [...c.os.reasons, ...(c.os.osLabel ? [c.os.osLabel] : [])] }])),
  });
  rows.push({
    id: 'apps', label: '앱 서비스',
    cells: new Map(clusters.map((c) => {
      const items = c.apps.items;
      const okN = items.filter((a) => a.level === 'ok').length;
      const first = items.find((a) => a.level !== 'ok') ?? items[0];
      return [c.id, {
        state: items.length ? fromLevel(c.apps.level) : 'none',
        to: first ? appHref(first.id) : `${CLUSTER_BASE}/${c.id}/status`,
        lines: items.length
          ? [`정상 ${okN}/${items.length}`, ...items.filter((a) => a.level !== 'ok').map((a) => `${a.name}: ${a.reasons.join(', ')}`)]
          : ['등록 없음'],
      }];
    })),
  });
  return rows;
}

/** 알람 — 서비스 하나가 아니라 클러스터 전체 신호라 맨 위 자기 묶음. 툴팁 = 위험 먼저 상위 알람 이름. */
function alarmRows(clusters: ManagerCluster[]): Row[] {
  return [{
    id: 'alarms', label: '열린 알람',
    cells: new Map(clusters.map((c) => {
      const items = c.alarms.items ?? [];
      const n = c.alarms.critical + c.alarms.warning;
      const lines = n ? [`위험 ${c.alarms.critical} · 경고 ${c.alarms.warning}`, ...items.slice(0, 5).map((a) => {
        const target = alarmTarget(a);
        return `${a.severity === 'critical' ? '위험' : '경고'} ${a.alertname}${target ? ` — ${target}` : ''}`;
      })] : [];
      if (n > 5 && items.length) lines.push(`그 밖 ${n - Math.min(5, items.length)}건`);
      return [c.id, { state: c.alarms.critical ? 'crit' : c.alarms.warning ? 'warn' : 'ok', to: alarmHref(c.id), lines }];
    })),
  }];
}

function checkRows(clusters: ManagerCluster[], grid: CheckMatrixGrid | undefined, expanded: Set<string>): Row[] {
  const rows: Row[] = [{
    id: 'ops', label: '운영 점검',
    cells: new Map(clusters.map((c) => [c.id, {
      state: c.checks.status === 'none' ? 'none' : fromLevel(c.checks.level), to: `${CLUSTER_BASE}/${c.id}/checks`,
      lines: c.checks.critical || c.checks.warning
        ? [`위험 ${c.checks.critical} · 경고 ${c.checks.warning} (전체 ${c.checks.total})`, ...c.checks.problems.slice(0, 4).map((p) => p.name)]
        : c.checks.total ? [`전체 ${c.checks.total}`] : [],
    }])),
  }];
  if (!grid) return rows;
  for (const g of groupItems(grid.items)) {
    const open = expanded.has(g.key);
    const itemCells = (cid: string) => g.items.map((item) => {
      const cell = grid.cells[item.id]?.[cid];
      return { item, cell, state: cellState(item, cell) as GState, run: lastRunProblem(cell) === 'failed' };
    });
    rows.push({
      id: `cat:${g.key}`, label: g.label, unit: `${g.items.length}개`, cat: g.key, open,
      cells: new Map(clusters.map((c) => {
        const xs = itemCells(c.id);
        const worst = xs.reduce<GState>((m, x) => (RANK[x.state] > RANK[m] ? x.state : m), 'ok');
        const state: GState = xs.every((x) => x.state === 'none') ? 'none' : worst === 'fail' ? 'crit' : worst;
        const lines = xs.filter((x) => bad(x.state)).map((x) => `${x.item.name}: ${STATE_TEXT[x.state]}`);
        if (xs.some((x) => x.run)) lines.push(`최근 실행 실패: ${xs.filter((x) => x.run).map((x) => x.item.name).join(', ')}`);
        if (xs.some((x) => x.state === 'hold')) lines.push('판정 보류 항목 있음');
        return [c.id, { state, run: xs.some((x) => x.run), to: `${CLUSTER_BASE}/${c.id}/checks`, lines: [`${g.items.length}개 항목`, ...lines] }];
      })),
    });
    if (!open) continue;
    for (const item of g.items) {
      rows.push({
        id: `item:${item.id}`, label: item.name, unit: item.unit || '상태', sub: true,
        cells: new Map(clusters.map((c) => {
          const cell = grid.cells[item.id]?.[c.id];
          const run = lastRunProblem(cell);
          const lines: string[] = [];
          if (cell?.value != null) lines.push(`${cell.value.toLocaleString('ko-KR')}${item.unit ? ` ${item.unit}` : ''}`);
          if (cell?.message) lines.push(cell.message);
          if (cell?.hasResult && cell.checkedAt) lines.push(formatRelativeTime(cell.checkedAt));
          if (run) lines.push(`최근 실행 ${run === 'failed' ? '실패' : '건너뜀'}${cell?.hasResult ? ' — 표시 값은 이전 결과' : ''}`);
          return [c.id, { state: cellState(item, cell), run: run === 'failed', to: `/checks/${item.id}`, lines }];
        })),
      });
    }
  }
  return rows;
}

interface Props {
  clusters: ManagerCluster[];
  highlight: string | null;
  onHighlight: (clusterId: string | null) => void;
}

export function ManagerStatusGrid({ clusters, highlight, onHighlight }: Props) {
  const { data: grid } = useCheckMatrixGrid();
  const { data: levels } = useOperationLevels();
  const [expanded, setExpanded] = useState(readExpanded);
  const [tip, setTip] = useState<{ cluster: string; row: string; cell: Cell } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);

  const sections = useMemo<Section[]>(() => [
    { id: 'alarm', label: '알람', rows: alarmRows(clusters) },
    { id: 'svc', label: '서비스', rows: serviceRows(clusters) },
    { id: 'chk', label: '점검', rows: checkRows(clusters, grid, expanded) },
  ], [clusters, grid, expanded]);

  // 열 — 위험 칸 많은 순, 같으면 경고 많은 순(펼친 항목 행은 영역 행에 이미 들어 있으므로 빼고 센다).
  const cols = useMemo(() => {
    const score = (cid: string) => {
      let crit = 0; let warn = 0;
      for (const s of sections) for (const r of s.rows) {
        if (r.sub) continue;
        const st = r.cells.get(cid)?.state ?? 'ok';
        if (RANK[st] === 2) crit += 1; else if (RANK[st] === 1) warn += 1;
      }
      return [crit, warn] as const;
    };
    return clusters.map((c) => ({ c, s: score(c.id) }))
      .sort((a, b) => b.s[0] - a.s[0] || b.s[1] - a.s[1] || a.c.name.localeCompare(b.c.name)).map((x) => x.c);
  }, [clusters, sections]);

  const rowCount = sections.reduce((n, s) => n + s.rows.length, 0);
  // 칸 크기 — 보이는 폭에 맞춰 16~30px, 행 템플릿은 머리·그룹 줄 높이가 섞여 있어 직접 만든다.
  useEffect(() => {
    const wrap = wrapRef.current;
    const el = gridRef.current;
    if (!wrap || !el) return;
    const apply = () => {
      const n = Math.max(cols.length, 1);
      const cs = Math.max(16, Math.min(30, Math.floor((wrap.clientWidth - 176 - 40 - 8 - (n + 1) * 3) / n)));
      el.style.setProperty('--sg-cs', `${cs}px`);
      el.style.setProperty('--sg-n', String(n));
      const tpl = [`${HEAD}px`];
      for (const s of sections) tpl.push(`${GROUP}px`, ...s.rows.map(() => 'var(--sg-cs)'));
      el.style.setProperty('--sg-rows', tpl.join(' '));
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [cols.length, sections, rowCount]);

  const toggle = (cat: string) => setExpanded((prev) => {
    const next = new Set(prev);
    if (next.has(cat)) next.delete(cat); else next.add(cat);
    try { localStorage.setItem(EXPANDED_KEY, JSON.stringify([...next])); } catch { /* 저장 못 해도 화면은 그대로 */ }
    return next;
  });

  const moveTip = (e: React.PointerEvent | React.FocusEvent) => {
    const t = tipRef.current;
    if (!t) return;
    const r = 'clientX' in e ? { x: e.clientX, y: e.clientY } : (() => { const b = (e.target as HTMLElement).getBoundingClientRect(); return { x: b.right, y: b.bottom }; })();
    const x = Math.min(r.x + 14, window.innerWidth - t.offsetWidth - 8);
    const y = r.y + t.offsetHeight + 24 > window.innerHeight ? r.y - t.offsetHeight - 14 : r.y + 14;
    t.style.setProperty('--tx', `${x}px`);
    t.style.setProperty('--ty', `${y}px`);
  };

  const legend = '열 아래 색 띠 = 운영 레벨 · 정상 = 회색 칸 · 경고·위험 = 상태색 · 빗금 = 상태형 항목 실패 · 점선 = 판정 보류 · 테두리만 = 결과 없음 · 검은 점 = 최근 실행 실패(표시 값은 이전 결과). 칸을 누르면 해당 화면으로 갑니다.';

  return (
    <MacCard title="상태 그리드" actions={<InfoHint text={legend} label="범례" />} bodyPadding="pb-3 pt-1 pr-1.5">
      <div ref={wrapRef} className="overflow-x-auto" onPointerLeave={() => { setTip(null); onHighlight(null); }}>
        <div ref={gridRef}
          className="mx-auto grid w-max grid-cols-[11rem_repeat(var(--sg-n),var(--sg-cs))_2.5rem] grid-rows-[var(--sg-rows)] gap-[3px]">
          <div className="flex items-end pb-1.5 pl-3 text-xs text-muted-foreground">클러스터</div>
          {cols.map((c) => (
            <div key={c.id} className="flex flex-col items-center justify-end gap-1 pb-1">
              <Link to={`${CLUSTER_BASE}/${c.id}/status`}
                title={c.operationLevel ? `${c.name} · ${levelLabel(levels, c.operationLevel)}` : c.name} onPointerEnter={() => onHighlight(c.id)}
                className={cn('max-h-[88px] rotate-180 truncate text-xs [writing-mode:vertical-rl] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  highlight === c.id ? 'font-semibold text-foreground' : 'text-muted-foreground')}>
                {c.name}
              </Link>
              {/* 운영 레벨 띠 — 목록 그룹 머리와 같은 색. 열이 문제 순으로 섞여도 어느 환경인지 보이게. */}
              <span aria-hidden="true"
                className={cn('h-1 w-full rounded-sm', levelSectionClasses(c.operationLevel ? levelColor(levels, c.operationLevel) : 'muted').dot)} />
            </div>
          ))}
          <div className="flex items-end justify-center pb-1">
            <span className="rotate-180 text-xs text-muted-foreground [writing-mode:vertical-rl]">이상</span>
          </div>

          {sections.map((s) => [
            <div key={`g-${s.id}`} className="col-span-full flex items-end border-b border-border pb-0.5 pl-3 text-xs font-semibold text-muted-foreground">
              {s.label}
            </div>,
            ...s.rows.flatMap((r) => {
              const issues = cols.filter((c) => { const x = r.cells.get(c.id); return x && (bad(x.state) || x.run); }).length;
              // 이상 수 글자색은 그 행의 가장 나쁜 칸을 따른다(경고뿐인 행을 빨강으로 칠하지 않게).
              const rowCrit = cols.some((c) => { const x = r.cells.get(c.id); return x && (RANK[x.state] === 2 || x.run); });
              return [
                <div key={`h-${r.id}`} className={cn('flex items-center justify-between gap-1.5 overflow-hidden whitespace-nowrap pr-1.5',
                  r.sub ? 'pl-7 text-xs text-muted-foreground' : cn('pl-3 text-sm', issues ? 'font-medium text-foreground' : 'text-muted-foreground'))}>
                  {r.cat ? (
                    <button type="button" onClick={() => toggle(r.cat!)} aria-expanded={r.open}
                      className="flex min-w-0 items-center gap-1 rounded-md text-left hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <ChevronRight className={cn('h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform', r.open && 'rotate-90')} aria-hidden="true" />
                      <span className="truncate">{r.label}</span>
                    </button>
                  ) : <span className="truncate" title={r.label}>{r.label}</span>}
                  {r.unit && <span className="shrink-0 text-xs text-muted-foreground">{r.unit}</span>}
                </div>,
                ...cols.map((c) => {
                  const cell = r.cells.get(c.id) ?? { state: 'none' as GState, to: '/', lines: [] };
                  const label = `${c.name} · ${r.label}: ${STATE_TEXT[cell.state]}${cell.run ? ' · 최근 실행 실패' : ''}`;
                  const enter = (e: React.PointerEvent | React.FocusEvent) => { setTip({ cluster: c.name, row: r.label, cell }); onHighlight(c.id); moveTip(e); };
                  return (
                    <Link key={`${r.id}-${c.id}`} to={cell.to} aria-label={label}
                      onPointerEnter={enter} onPointerMove={moveTip} onFocus={enter} onBlur={() => setTip(null)}
                      className={cn('rounded-sm outline-none transition-shadow hover:ring-2 hover:ring-foreground focus-visible:ring-2 focus-visible:ring-ring',
                        CELL_CLS[cell.state], cell.run && RUN_DOT, r.open && 'ring-1 ring-inset ring-foreground/25',
                        highlight === c.id && 'ring-1 ring-foreground/40')} />
                  );
                }),
                <div key={`n-${r.id}`} className={cn('flex items-center justify-center text-xs tabular-nums',
                  !issues ? 'text-muted-foreground' : rowCrit ? 'font-semibold text-status-critical' : 'font-semibold text-status-warning')}>
                  {issues || '–'}
                </div>,
              ];
            }),
          ])}
        </div>
      </div>
      <div ref={tipRef} role="tooltip" hidden={!tip}
        className="pointer-events-none fixed left-[var(--tx)] top-[var(--ty)] z-50 max-w-72 rounded-md border border-border bg-popover px-3 py-2 text-xs leading-relaxed text-popover-foreground shadow-md">
        {tip && (
          <>
            <div className="font-semibold">{tip.cluster}</div>
            <div>{tip.row}</div>
            <div className="mt-1 flex items-center gap-1.5 font-semibold">
              <span className={cn('inline-block h-2.5 w-2.5 rounded-sm', CELL_CLS[tip.cell.state])} aria-hidden="true" />
              {STATE_TEXT[tip.cell.state]}
            </div>
            {tip.cell.lines.slice(0, 6).map((l, i) => <div key={i} className={cn('line-clamp-2', i === 0 ? 'text-foreground' : 'text-muted-foreground')}>{l}</div>)}
          </>
        )}
      </div>
    </MacCard>
  );
}
