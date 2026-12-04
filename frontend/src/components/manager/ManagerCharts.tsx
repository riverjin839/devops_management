// 차트 — 클러스터별 시계열. 클러스터가 많으면 마지막 값이 큰 3개만 색, 나머지는 옅은 회색 선(범례 「나머지 N개」 hover).
// `ChartPanel` 은 앱 서비스·노드 OS 상세에서도 쓴다(범위 scope 별로 차트 정의가 따로 있다).
import { useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip as RechartsTooltip, XAxis, YAxis } from 'recharts';
import { LineChart as LineChartIcon, Settings2 } from 'lucide-react';
import { EmptyState } from '@/components/common/EmptyState';
import { cn } from '@/lib/utils';
import { MacCard } from '@/components/ui/MacCard';
import { InfoHint } from '@/components/common/InfoHint';
import { useManagerCharts } from '@/hooks/useManager';
import type { ManagerChart, ManagerChartScope, ManagerCharts as ManagerChartsData } from '@/types';
import { ManagerChartSettingsDialog } from './ManagerChartSettingsDialog';

const RANGES = [['30m', '30분'], ['1h', '1시간'], ['6h', '6시간'], ['24h', '1일'], ['7d', '7일']] as const;
const TOP_N = 3;
const COLORS = ['hsl(var(--chart-1))', 'hsl(var(--chart-2))', 'hsl(var(--chart-3))'];
const MUTED = 'hsl(var(--muted-foreground) / 0.35)';

const fmtTime = (t: number, range: string) => {
  const d = new Date(t * 1000);
  return range === '7d' ? `${d.getMonth() + 1}/${d.getDate()}` : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const fmtVal = (v: number | null, unit: string) => (v == null ? '—' : `${Math.round(v * 10) / 10}${unit === '%' ? '%' : ''}`);

function ChartCard({ chart, range }: { chart: ManagerChart; range: string }) {
  const ranked = useMemo(() => [...chart.series].sort((a, b) => (b.last ?? -Infinity) - (a.last ?? -Infinity)), [chart.series]);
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
      actions={chart.errors.length ? <InfoHint text={errorText} label={`질의 실패 ${chart.errors.length}`} /> : undefined}
      bodyPadding="px-3 pb-2 pt-1">
      {chart.series.length === 0 ? (
        <div className="grid h-32 place-items-center text-xs text-muted-foreground">데이터 없음</div>
      ) : (
        <div className="h-32">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
              <XAxis dataKey="t" tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} stroke="hsl(var(--border))"
                tickFormatter={(t: number) => fmtTime(t, range)} minTickGap={28} />
              <YAxis tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} stroke="hsl(var(--border))" width={34}
                domain={chart.max != null ? [0, chart.max] : [0, 'auto']} />
              <RechartsTooltip
                labelFormatter={(t) => fmtTime(Number(t), range)}
                formatter={(v: number, id) => [fmtVal(v, chart.unit), ranked.find((s) => s.clusterId === id)?.name ?? String(id)]}
                contentStyle={{ fontSize: 12, borderRadius: 8, background: 'hsl(var(--card))', color: 'hsl(var(--foreground))', border: '1px solid hsl(var(--border))' }}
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
            {s.name}<b className="font-semibold tabular-nums text-foreground">{fmtVal(s.last, chart.unit)}</b>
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
}

export function ChartPanel({ data, isLoading, isError, range, onRange, isAdmin, scope, narrow }: PanelProps) {
  const [editing, setEditing] = useState(false);
  const offline = data?.offline ?? [];
  return (
    <section aria-label="차트" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex-1 text-sm font-semibold">차트</h2>
        {offline.length > 0 && (
          <InfoHint label={`Prometheus 연동 꺼짐 ${offline.length}`}
            text={`차트에서 빠진 클러스터(클러스터 정보 수정 ▸ 메트릭 추이에서 켠다): ${offline.map((o) => o.name).join(', ')}`} />
        )}
        <div role="group" aria-label="시간 범위" className="flex gap-0.5">
          {RANGES.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={range === id} onClick={() => onRange(id)}
              className={cn('rounded-lg px-2 py-0.5 text-xs tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                range === id ? 'bg-secondary font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground')}>
              {label}
            </button>
          ))}
        </div>
        {isAdmin && (
          <button type="button" onClick={() => setEditing(true)} title="차트 편집" aria-label="차트 편집"
            className="grid h-7 w-7 place-items-center rounded-xl border border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Settings2 className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
      {isError ? (
        <div className="text-sm text-status-critical">차트를 읽지 못했습니다.</div>
      ) : data && data.charts.every((c) => !c.series.length && !c.errors.length) ? (
        <EmptyState compact icon={LineChartIcon} title={offline.length ? 'Prometheus 연동이 꺼져 있음' : '차트 데이터 없음'} />
      ) : (
        <div className={cn('grid gap-3', narrow ? 'grid-cols-[repeat(auto-fill,minmax(220px,1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(260px,1fr))]')}>
          {(data?.charts ?? []).map((c) => <ChartCard key={c.key} chart={c} range={range} />)}
          {isLoading && <div className="h-40 animate-pulse rounded-md bg-secondary" />}
        </div>
      )}
      {editing && <ManagerChartSettingsDialog open={editing} scope={scope} onClose={() => setEditing(false)} />}
    </section>
  );
}

export function ManagerCharts({ isAdmin }: { isAdmin: boolean }) {
  const [range, setRange] = useState<string>('1h');
  const q = useManagerCharts(range);
  return <ChartPanel data={q.data} isLoading={q.isLoading} isError={q.isError} range={range} onRange={setRange} isAdmin={isAdmin} scope="cluster" />;
}
