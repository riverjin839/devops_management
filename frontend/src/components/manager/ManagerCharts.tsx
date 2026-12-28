// 차트 — 클러스터별 시계열. 클러스터가 많으면 3개만 색, 나머지는 옅은 회색 선(범례 「나머지 N개」 hover).
// 색을 받는 3개는 위험·경고 클러스터가 먼저(홈은 문제 먼저 — 정상 클러스터 값이 크다고 문제 클러스터를 회색으로 묻지 않는다), 그다음 마지막 값이 큰 순.
// `ChartPanel` 은 앱 서비스·노드 OS 상세에서도 쓴다(범위 scope 별로 차트 정의가 따로 있다).
// 홈(`ManagerCharts`)은 「추이」 — 접을 수 있고, 고른 시간 범위 안에서 범위별 주기로 실시간 갱신(일시정지·탭 숨김 때 멈춤),
// 관리자는 「+ 차트 추가」로 PromQL 이나 Grafana 공유 패널을 더한다. Grafana 차트는 live(PEP 가 그림) 또는 embed(iframe).
import { formatNumber } from '@/lib/utils';
import { useEffect, useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip as RechartsTooltip, XAxis, YAxis } from 'recharts';
import { ChevronRight, ExternalLink, LineChart as LineChartIcon, Pause, Play, Plus, Settings2 } from 'lucide-react';
import { EmptyState } from '@/components/common/EmptyState';
import { cn } from '@/lib/utils';
import { MacCard } from '@/components/ui/MacCard';
import { InfoHint } from '@/components/common/InfoHint';
import { MorphText } from '@/components/common/MorphText';
import { LIVE_REFRESH_MS, useManagerCharts } from '@/hooks/useManager';
import type { ManagerChart, ManagerChartScope, ManagerCharts as ManagerChartsData, ManagerCluster, ManagerGrafanaPanelRef, ManagerLevel } from '@/types';
import { ManagerChartSettingsDialog } from './ManagerChartSettingsDialog';
import { ManagerChartAddPane } from './ManagerChartAddPane';
import { BTN, BTN_PRIMARY } from './shared';
import { CHART_TOOLTIP_PROPS, chartAxisTick } from '@/lib/chartTokens';

const RANGES = [['30m', '30분'], ['1h', '1시간'], ['6h', '6시간'], ['24h', '1일'], ['7d', '7일']] as const;
const TOP_N = 3;
const COLORS = ['hsl(var(--chart-1))', 'hsl(var(--chart-2))', 'hsl(var(--chart-3))'];
const MUTED = 'hsl(var(--muted-foreground) / 0.35)';

const fmtTime = (t: number, range: string) => {
  const d = new Date(t * 1000);
  return range === '7d' ? `${d.getMonth() + 1}/${d.getDate()}` : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const fmtVal = (v: number | null, unit: string) => (v == null ? '—' : `${formatNumber(Math.round(v * 10) / 10)}${unit === '%' ? '%' : ''}`);

/** 축 폭이 좁아 다섯 자리부터 12.5K 로 줄인다 — 전체 숫자는 툴팁·범례에 있다. */
const compactFmt = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const fmtAxis = (v: number) => (Math.abs(v) >= 10_000 ? compactFmt.format(v) : formatNumber(v));

/** Grafana 대시보드에서 이 패널 열기 */
const grafanaPanelUrl = (g: ManagerGrafanaPanelRef) =>
  `${g.base}/d/${g.uid}/${g.slug}?orgId=${g.orgId}&viewPanel=${g.panelId}${g.vars.map((v) => `&var-${encodeURIComponent(v.name)}=${encodeURIComponent(v.value)}`).join('')}`;

const EMBED_FROM: Record<string, string> = { '30m': 'now-30m', '1h': 'now-1h', '6h': 'now-6h', '24h': 'now-24h', '7d': 'now-7d' };

/** 임베드(예비) — Grafana d-solo iframe, refresh 로 Grafana 가 스스로 갱신. 변수는 저장된 고정 값($cluster 는 비움). */
function grafanaEmbedUrl(g: ManagerGrafanaPanelRef, range: string, followRange: boolean, refreshS: number, dark: boolean) {
  const from = followRange || !g.from ? (EMBED_FROM[range] ?? 'now-1h') : g.from;
  const to = followRange || !g.to ? 'now' : g.to;
  const vars = g.vars.filter((v) => v.value !== '$cluster').map((v) => `&var-${encodeURIComponent(v.name)}=${encodeURIComponent(v.value)}`).join('');
  return `${g.base}/d-solo/${g.uid}/${g.slug}?orgId=${g.orgId}&panelId=${g.panelId}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
    + `&refresh=${refreshS}s&theme=${dark ? 'dark' : 'light'}${vars}`;
}

function GrafanaLink({ g }: { g: ManagerGrafanaPanelRef }) {
  return (
    <a href={grafanaPanelUrl(g)} target="_blank" rel="noreferrer noopener" title="Grafana 에서 열기" aria-label="Grafana 에서 열기"
      className="grid h-6 w-6 place-items-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
    </a>
  );
}

function EmbedCard({ chart, range }: { chart: ManagerChart; range: string }) {
  const g = chart.grafana!;
  const dark = document.documentElement.classList.contains('dark');
  const refresh = Math.round((LIVE_REFRESH_MS[range] ?? 60_000) / 1000);
  return (
    <MacCard title={chart.title} titleExtra={<span className="text-xs text-muted-foreground">Grafana</span>}
      actions={<GrafanaLink g={g} />} bodyPadding="px-1 pb-1 pt-0">
      <iframe title={chart.title} src={grafanaEmbedUrl(g, range, chart.followRange !== false, refresh, dark)}
        className="h-40 w-full border-0" loading="lazy" referrerPolicy="no-referrer"
        sandbox="allow-scripts allow-same-origin allow-popups" />
    </MacCard>
  );
}

type LevelMap = Record<string, ManagerLevel>;
const PROBLEM_RANK: Partial<Record<ManagerLevel, number>> = { critical: 0, warning: 1 };

function ChartCard({ chart, range, levels }: { chart: ManagerChart; range: string; levels?: LevelMap }) {
  if (chart.grafana?.mode === 'embed') return <EmbedCard chart={chart} range={range} />;
  return <SeriesCard chart={chart} range={range} levels={levels} />;
}

function SeriesCard({ chart, range, levels }: { chart: ManagerChart; range: string; levels?: LevelMap }) {
  const ranked = useMemo(() => {
    const pr = (id: string) => PROBLEM_RANK[levels?.[id] ?? 'ok'] ?? 2;
    return [...chart.series].sort((a, b) => pr(a.clusterId) - pr(b.clusterId) || (b.last ?? -Infinity) - (a.last ?? -Infinity));
  }, [chart.series, levels]);
  const many = ranked.length > TOP_N + 1;
  const top = many ? ranked.slice(0, TOP_N) : ranked;
  const rest = many ? ranked.slice(TOP_N) : [];
  const data = useMemo(() => {
    const rows = new Map<number, Record<string, number>>();
    for (const s of chart.series) {
      for (const [t, v] of s.points) {
        const row = rows.get(t) ?? { t };
        row[s.clusterId] = v;
        rows.set(t, row);
      }
    }
    return [...rows.values()].sort((a, b) => a.t - b.t);
  }, [chart.series]);
  const color = (id: string) => {
    const i = top.findIndex((s) => s.clusterId === id);
    return i >= 0 ? COLORS[i % COLORS.length] : MUTED;
  };
  const errorText = chart.errors.map((e) => `${e.name}: ${e.error}`).join('\n');

  return (
    <MacCard title={chart.title} titleExtra={<span className="text-xs text-muted-foreground">{chart.unit}</span>}
      actions={(chart.errors.length || chart.grafana) ? (
        <span className="flex items-center gap-1">
          {chart.errors.length > 0 && <InfoHint text={errorText} label={`질의 실패 ${chart.errors.length}`} />}
          {chart.grafana && <GrafanaLink g={chart.grafana} />}
        </span>
      ) : undefined}
      bodyPadding="px-3 pb-2 pt-1">
      {chart.series.length === 0 ? (
        <div className="grid h-32 place-items-center text-xs text-muted-foreground">데이터 없음</div>
      ) : (
        <div className="h-32">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
              <XAxis dataKey="t" tick={chartAxisTick(10)} stroke="hsl(var(--border))"
                tickFormatter={(t: number) => fmtTime(t, range)} minTickGap={28} />
              <YAxis tick={chartAxisTick(10)} stroke="hsl(var(--border))" width={42}
                tickFormatter={fmtAxis} domain={chart.max != null ? [0, chart.max] : [0, 'auto']} />
              <RechartsTooltip
                labelFormatter={(t) => fmtTime(Number(t), range)}
                formatter={(v: number, id) => [fmtVal(v, chart.unit), ranked.find((s) => s.clusterId === id)?.name ?? String(id)]}
                {...CHART_TOOLTIP_PROPS}
              />
              {/* 회색 선을 먼저 그려 색 선이 위에 오게 */}
              {[...rest, ...top].map((s) => (
                <Line key={s.clusterId} type="monotone" dataKey={s.clusterId} stroke={color(s.clusterId)}
                  strokeWidth={top.includes(s) ? 1.6 : 1} dot={false} isAnimationActive={false} connectNulls />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
        {top.map((s, i) => (
          <span key={s.clusterId} className="inline-flex items-center gap-1">
            <i className={cn('inline-block h-0.5 w-2.5 rounded-full', ['bg-chart-1', 'bg-chart-2', 'bg-chart-3'][i % 3])} aria-hidden="true" />
            {s.name}<b className="font-semibold tabular-nums text-foreground"><MorphText text={fmtVal(s.last, chart.unit)} /></b>
          </span>
        ))}
        {rest.length > 0 && (
          <span className="inline-flex cursor-help items-center gap-1" title={rest.map((s) => `${s.name} ${fmtVal(s.last, chart.unit)}`).join('\n')}>
            <i className="inline-block h-0.5 w-2.5 rounded-full bg-muted-foreground/40" aria-hidden="true" />나머지 {rest.length}개
          </span>
        )}
      </div>
    </MacCard>
  );
}

/** 실시간 갱신 상태 — 홈 차트만. */
export interface LiveState {
  paused: boolean;
  onPause: (p: boolean) => void;
  /** 마지막으로 받은 시각(ms) */
  updatedAt: number;
  intervalMs: number;
  fetching: boolean;
}

const fmtSec = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s >= 60 ? `${Math.floor(s / 60)}분${s % 60 ? ` ${s % 60}초` : ''}` : `${s}초`;
};

function useDocumentHidden() {
  const [hidden, setHidden] = useState(() => document.visibilityState === 'hidden');
  useEffect(() => {
    const on = () => setHidden(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  return hidden;
}

/** 「실시간 · 10초마다 · 7초 뒤 갱신」 — 1초마다 이 줄만 다시 그린다. */
function LiveStatus({ live }: { live: LiveState }) {
  const hidden = useDocumentHidden();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (live.paused || hidden) return undefined;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [live.paused, hidden]);
  const left = live.updatedAt ? live.updatedAt + live.intervalMs - now : live.intervalMs;
  const text = live.paused ? '일시정지' : hidden ? '탭이 숨겨져 멈춤'
    : `실시간 · ${fmtSec(live.intervalMs)}마다 · ${live.fetching || left <= 0 ? '갱신 중' : `${fmtSec(left)} 뒤 갱신`}`;
  const off = live.paused || hidden;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs tabular-nums text-muted-foreground" title={live.updatedAt ? `마지막 갱신 ${new Date(live.updatedAt).toLocaleTimeString('ko-KR')}` : undefined}>
      <i className={cn('inline-block h-2 w-2 rounded-full', off ? 'bg-muted-foreground/50' : 'bg-primary', !off && live.fetching && 'animate-pulse')} aria-hidden="true" />
      {text}
    </span>
  );
}

interface PanelProps {
  data: ManagerChartsData | undefined;
  isLoading: boolean;
  isError: boolean;
  range: string;
  onRange: (r: string) => void;
  isAdmin: boolean;
  scope: ManagerChartScope;
  /** 카드 최소 폭 — 상세 화면 오른쪽 좁은 칸은 2열 */
  narrow?: boolean;
  /** 홈 — 제목 「추이」·접기·실시간 상태·「+ 차트 추가」 */
  title?: string;
  collapsed?: boolean;
  onCollapse?: (c: boolean) => void;
  live?: LiveState;
  onAdd?: () => void;
  /** 홈 — 클러스터 상태(문제 클러스터 선을 먼저 색칠) */
  levels?: LevelMap;
}

export function ChartPanel({ data, isLoading, isError, range, onRange, isAdmin, scope, narrow, title = '차트', collapsed, onCollapse, live, onAdd, levels }: PanelProps) {
  const [editing, setEditing] = useState(false);
  const offline = data?.offline ?? [];
  const open = !collapsed;
  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex-1 text-sm font-semibold">
          {onCollapse ? (
            <button type="button" onClick={() => onCollapse(open)} aria-expanded={open}
              className="inline-flex items-center gap-1 rounded-xl hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <ChevronRight className={cn('h-4 w-4 text-muted-foreground transition-transform', open && 'rotate-90')} aria-hidden="true" />{title}
            </button>
          ) : title}
        </h2>
        {open && live && <LiveStatus live={live} />}
        {open && live && (
          <button type="button" className={cn(BTN, 'h-7 px-2 text-xs')} onClick={() => live.onPause(!live.paused)} aria-pressed={live.paused}>
            {live.paused ? <Play className="h-3.5 w-3.5" aria-hidden="true" /> : <Pause className="h-3.5 w-3.5" aria-hidden="true" />}
            {live.paused ? '다시 시작' : '일시정지'}
          </button>
        )}
        {open && offline.length > 0 && (
          <InfoHint label={`Prometheus 연동 꺼짐 ${offline.length}`}
            text={`차트에서 빠진 클러스터(클러스터 정보 수정 ▸ 메트릭 추이에서 켠다): ${offline.map((o) => o.name).join(', ')}`} />
        )}
        {open && <div role="group" aria-label="시간 범위" className="flex gap-0.5">
          {RANGES.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={range === id} onClick={() => onRange(id)}
              className={cn('rounded-lg px-2 py-0.5 text-xs tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                range === id ? 'bg-secondary font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground')}>
              {label}
            </button>
          ))}
        </div>}
        {isAdmin && onAdd && (
          <button type="button" className={cn(BTN_PRIMARY, 'h-7 px-2.5 text-xs')} onClick={onAdd}>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />차트 추가
          </button>
        )}
        {isAdmin && (
          <button type="button" onClick={() => setEditing(true)} title="차트 편집" aria-label="차트 편집"
            className="grid h-7 w-7 place-items-center rounded-xl border border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Settings2 className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
      {!open ? null : isError && !data ? (
        <div className="text-sm text-status-critical">차트를 읽지 못했습니다.</div>
      ) : data && data.charts.every((c) => !c.series.length && !c.errors.length && c.grafana?.mode !== 'embed') ? (
        <EmptyState compact icon={LineChartIcon} title={offline.length ? 'Prometheus 연동이 꺼져 있음' : '차트 데이터 없음'} />
      ) : (
        <>
        {isError && <div className="text-xs text-status-warning">새로 읽지 못했습니다 — 마지막으로 받은 값을 보여 줍니다.</div>}
        <div className={cn('grid gap-3', narrow ? 'grid-cols-[repeat(auto-fit,minmax(220px,1fr))]' : 'grid-cols-[repeat(auto-fit,minmax(260px,1fr))]')}>
          {(data?.charts ?? []).map((c) => <ChartCard key={c.key} chart={c} range={range} levels={levels} />)}
          {isLoading && <div className="h-40 animate-pulse rounded-xl bg-secondary" />}
        </div>
        </>
      )}
      {editing && <ManagerChartSettingsDialog open={editing} scope={scope} onClose={() => setEditing(false)} />}
    </section>
  );
}

const OPEN_KEY = 'mgr:charts:open';
const readOpen = () => { try { return localStorage.getItem(OPEN_KEY) !== '0'; } catch { return true; } };

/** 홈 「추이」 — 고른 범위 안에서 실시간으로 다시 그린다. `clusters` 에 없는 클러스터의 선은 뺀다(지역별 보기). */
export function ManagerCharts({ isAdmin, clusters }: { isAdmin: boolean; clusters: ManagerCluster[] }) {
  const levels = useMemo(() => Object.fromEntries(clusters.map((c) => [c.id, c.level])), [clusters]);
  const [range, setRange] = useState<string>('1h');
  const [paused, setPaused] = useState(false);
  const [open, setOpen] = useState(readOpen);
  const [adding, setAdding] = useState(false);
  const q = useManagerCharts(range, open, undefined, { live: true, paused });
  const data = useMemo(() => {
    if (!q.data) return undefined;
    // clusterId 가 빈 오류는 클러스터와 무관한 차트 오류(Grafana 등)라 남긴다.
    const mine = (x: { clusterId: string }) => !x.clusterId || x.clusterId in levels;
    return {
      ...q.data,
      charts: q.data.charts.map((c) => ({ ...c, series: c.series.filter(mine), errors: c.errors.filter(mine) })),
      offline: q.data.offline.filter(mine),
    };
  }, [q.data, levels]);
  const setCollapsed = (c: boolean) => {
    setOpen(!c);
    try { localStorage.setItem(OPEN_KEY, c ? '0' : '1'); } catch { /* 저장 못 해도 화면은 그대로 */ }
  };
  const live: LiveState = {
    paused, onPause: setPaused, updatedAt: q.dataUpdatedAt, intervalMs: LIVE_REFRESH_MS[range] ?? 60_000, fetching: q.isFetching,
  };
  return (
    <>
      <ChartPanel data={data} isLoading={q.isLoading} isError={q.isError} range={range} onRange={setRange} isAdmin={isAdmin}
        scope="cluster" title="추이" collapsed={!open} onCollapse={setCollapsed} live={live} onAdd={() => setAdding(true)} levels={levels} />
      {adding && <ManagerChartAddPane open={adding} onClose={() => setAdding(false)} />}
    </>
  );
}
