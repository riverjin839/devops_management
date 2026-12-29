// 메트릭 추이 — 이 노드의 보고를 시간순으로 그린다. 대상이 여럿이면 선도 여럿.
import { useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip as RechartsTooltip, XAxis, YAxis } from 'recharts';
import { Link } from 'react-router-dom';
import { LineChart as ChartIcon } from 'lucide-react';
import type { NodeMetricDef } from '@/types';
import { useNodeMetricHistory } from '@/hooks/useNodeMetrics';
import { CHART_LEGEND_PROPS, CHART_TOOLTIP_PROPS, chartAxisTick } from '@/lib/chartTokens';
import { formatApiError } from '@/lib/utils';
import { SegTabs } from '@/components/common';
import { BTN } from '@/components/manager/shared';
import { fmtMetric } from './metricFormat';

const RANGES = [['60', '1시간'], ['360', '6시간'], ['1440', '24시간'], ['4320', '3일']] as const;
const LINES = 8;
type Range = (typeof RANGES)[number][0];
const hhmm = (ms: number) => new Date(ms).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });

export function MetricTrend({ clusterId, node, at, metric, historyHours }: {
  clusterId: string; node: string; at: string; metric: NodeMetricDef; historyHours: number;
}) {
  const [range, setRange] = useState<Range>('60');
  const q = useNodeMetricHistory(clusterId, node, metric.key, Number(range), at);
  const points = q.data ?? [];
  const latest = new Map(points.flatMap((p) => p.values.map((v) => [v.instance, v.value] as const)));
  const names = [...latest.keys()].sort((a, b) => (latest.get(b) ?? 0) - (latest.get(a) ?? 0)).slice(0, LINES);
  const data = points.map((p) => ({ t: Date.parse(p.at), ...Object.fromEntries(p.values.map((v) => [`v${names.indexOf(v.instance)}`, v.value])) }));
  const label = (k: string) => names[Number(k.slice(1))] || metric.name;
  // 보관 시간보다 긴 구간은 보이지 않는다 — 고르면 늘 앞이 빈다
  const ranges = RANGES.filter(([m], i) => i === 0 || Number(m) <= historyHours * 60);
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        {ranges.length > 1 && <SegTabs label="기간" value={range} onChange={setRange} options={ranges} />}
        <Link to={`/chart-maker/new?${new URLSearchParams({ cluster: clusterId, metric: metric.key })}`} className={BTN} title="이 메트릭을 모든 노드로 비교하는 차트 — 차트메이커에서 고치고 저장">
          <ChartIcon className="h-4 w-4" aria-hidden />차트
        </Link>
      </div>
      {q.isError ? <p className="text-sm text-status-warning">{formatApiError(q.error)}</p>
        : data.length < 2 ? <p className="py-3 text-sm text-muted-foreground">{q.isLoading ? '불러오는 중' : '보고 2건부터 그립니다'}</p> : (
          <ResponsiveContainer width="100%" height={140}>
            <LineChart data={data} margin={{ left: 0, right: 8, top: 6, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
              <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={hhmm} tick={chartAxisTick()} minTickGap={32} />
              <YAxis tick={chartAxisTick()} width={72} tickFormatter={(v: number) => fmtMetric(v, metric.unit)} domain={metric.unit === '%' ? [0, 100] : ['auto', 'auto']} />
              <RechartsTooltip labelFormatter={(t) => hhmm(Number(t))} formatter={(v: number, k) => [fmtMetric(v, metric.unit), label(String(k))]} {...CHART_TOOLTIP_PROPS} />
              {names.length > 1 && <Legend {...CHART_LEGEND_PROPS} formatter={(k) => label(String(k))} />}
              {metric.warn != null && <ReferenceLine y={metric.warn} stroke="hsl(var(--status-warning))" strokeDasharray="4 4" ifOverflow="hidden" />}
              {metric.crit != null && <ReferenceLine y={metric.crit} stroke="hsl(var(--status-critical))" strokeDasharray="4 4" ifOverflow="hidden" />}
              {names.map((n, i) => <Line key={n} type="linear" dataKey={`v${i}`} stroke={`hsl(var(--chart-${i + 1}))`} strokeWidth={1.5} dot={false} isAnimationActive={false} />)}
            </LineChart>
          </ResponsiveContainer>
        )}
      {latest.size > LINES && <p className="text-xs text-muted-foreground">{latest.size}개 중 지금 값이 큰 {LINES}개</p>}
    </div>
  );
}
