// 노드 메트릭 ▸ 현황 — 좌: 노드 × 표에 보이는 메트릭 / 우: 고른 노드의 메트릭 전부. 메트릭을 누르면 추이와 과정이 펼쳐진다.
import { Fragment, useMemo } from 'react';
import { Pencil } from 'lucide-react';
import type { NodeMetricDefinitions, NodeMetricNode, NodeMetricValue } from '@/types';
import { useNodeMetricDetail, useNodeMetricOverview, useNodeMetricProcess } from '@/hooks/useNodeMetrics';
import { cn, formatApiError, formatRelativeTime, formatNumber } from '@/lib/utils';
import { InfoHint, LoadingState, MorphText } from '@/components/common';
import { EmptyState, ErrorState } from '@/components/common/EmptyState';
import { MacCard } from '@/components/ui/MacCard';
import { BTN, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { LevelSr } from '@/components/manager/badges';
import { LAYOUT, ROW, TABLE } from '@/components/k8s-inspector/inspectorMeta';
import { fmtMetric, levelText, valueTitle } from './metricFormat';
import { MetricTrend } from './MetricTrend';
import { ProcessSteps } from './ProcessSteps';

const OLD_AGENT = '메트릭을 보내지 않는 에이전트입니다 — 2.2.0 이상 이미지로 바꾸세요. 설정 ▸ 에이전트에서 매니페스트를 받습니다.';

export function StatusTab({ clusterId, defs, node, metric, onNode, onMetric, onEdit }: {
  clusterId: string; defs: NodeMetricDefinitions; node: string; metric: string;
  onNode: (n: string) => void; onMetric: (m: string | null) => void; onEdit: (key: string) => void;
}) {
  const q = useNodeMetricOverview(clusterId);
  if (q.isLoading) return <LoadingState />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const { nodes = [], columns = [], enabled } = q.data ?? {};
  if (!nodes.length) return <EmptyState title="보고한 노드 없음" description="설정 ▸ 에이전트에서 매니페스트를 받아 클러스터에 적용하세요." />;
  const current = nodes.find((n) => n.node === node) ?? nodes[0];
  return (
    <div className={cn(LAYOUT, 'lg:grid-cols-[minmax(0,1fr)_480px]')}>
      <MacCard title="노드" titleExtra={(
        <span className="text-xs text-muted-foreground"><span className="tabular-nums">{formatNumber(nodes.length)}</span>{!enabled && ' · 수집 꺼짐'}</span>
      )} rootClassName="flex min-h-0 min-w-0 flex-col" bodyPadding="p-0" className="min-h-0 flex-1 overflow-auto">
        <table className={TABLE}>
          <thead><tr>
            <th className={SHEET_TH}>노드</th>
            {columns.map((c) => <th key={c.key} className={cn(SHEET_TH, 'text-right')}>{c.name}{c.description && <InfoHint text={c.description} />}</th>)}
            <th className={SHEET_TH}>문제</th><th className={SHEET_TH}>보고</th>
          </tr></thead>
          <tbody>
            {nodes.map((n) => <NodeRow key={n.node} n={n} columns={columns.map((c) => [c.key, c.unit])} selected={n.node === current.node} onSelect={() => onNode(n.node)} />)}
          </tbody>
        </table>
      </MacCard>
      {current.receivedAt ? <NodePanel key={current.node} clusterId={clusterId} node={current.node} defs={defs} metric={metric} onMetric={onMetric} onEdit={onEdit} />
        : <MacCard title={current.node}><p className="text-sm text-muted-foreground">{OLD_AGENT}</p></MacCard>}
    </div>
  );
}

function NodeRow({ n, columns, selected, onSelect }: { n: NodeMetricNode; columns: [string, string][]; selected: boolean; onSelect: () => void }) {
  return (
    <tr className={cn(ROW, 'cursor-pointer', selected && 'bg-primary/5', n.stale && 'text-muted-foreground')} onClick={onSelect}>
      <td className={SHEET_TD}>
        <button type="button" aria-pressed={selected} className="rounded text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{n.node}</button>
      </td>
      {columns.map(([key, unit]) => {
        const c = n.cells.find((x) => x.key === key);
        return (
          <td key={key} className={cn(SHEET_TD, 'text-right tabular-nums', c && !n.stale && levelText(c.level))} title={c ? valueTitle(c) : undefined}>
            <MorphText text={fmtMetric(c?.value, unit)} />{c?.level && <LevelSr level={c.level} />}
          </td>
        );
      })}
      <td className={SHEET_TD}>
        {n.issues.slice(0, 2).map((i) => (
          <span key={`${i.key}:${i.instance}`} className={cn('mr-2', !n.stale && levelText(i.level))}>
            {i.name}{i.instance && ` ${i.instance}`} {fmtMetric(i.value, i.unit)}
          </span>
        ))}
        {n.issues.length > 2 && <span className="text-xs text-muted-foreground" title={n.issues.slice(2).map((i) => `${i.name} ${i.instance} ${fmtMetric(i.value, i.unit)}`).join('\n')}>+{n.issues.length - 2}</span>}
      </td>
      <td className={cn(SHEET_TD, 'text-xs', n.stale ? 'text-status-warning' : 'text-muted-foreground')} title={n.agentVersion ? `에이전트 ${n.agentVersion}` : undefined}>
        {n.receivedAt ? formatRelativeTime(n.receivedAt) : <span title={OLD_AGENT}>메트릭 없음</span>}
      </td>
    </tr>
  );
}

const RANK = { critical: 0, warning: 1, ok: 2 };
const TOP = 3;
/** 디스크·NIC 가 많은 노드 — 접힌 행에는 나쁜 순, 값이 큰 순으로 몇 개만 보인다. */
const topValues = (values: NodeMetricValue[]) => (values.length <= TOP + 1 ? values
  : [...values].sort((a, b) => (a.level ? RANK[a.level] : 3) - (b.level ? RANK[b.level] : 3) || (b.value ?? 0) - (a.value ?? 0)).slice(0, TOP));

function NodePanel({ clusterId, node, defs, metric, onMetric, onEdit }: {
  clusterId: string; node: string; defs: NodeMetricDefinitions; metric: string; onMetric: (m: string | null) => void; onEdit: (key: string) => void;
}) {
  const q = useNodeMetricDetail(clusterId, node);
  const at = q.data?.receivedAt ?? '';
  const areas = useMemo(() => defs.areas.map((a) => ({ ...a, items: (q.data?.items ?? []).filter((i) => i.area === a.key) }))
    // 이 노드에 없는 것(워커 노드의 etcd)은 영역째 뺀다
    .filter((a) => a.items.some((i) => i.values.length)), [defs, q.data]);
  return (
    <MacCard title={node} titleExtra={q.data && <span className="text-xs text-muted-foreground">{formatRelativeTime(q.data.receivedAt)}</span>}
      rootClassName="flex min-h-0 min-w-0 flex-col" bodyPadding="p-0" className="min-h-0 flex-1 overflow-auto">
      {q.isLoading ? <LoadingState /> : q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : (<>
        {q.data?.notice && <p className="border-b border-border px-3 py-2 text-sm text-status-warning">{q.data.notice}</p>}
        <table className="w-full table-fixed border-collapse text-sm">
          <colgroup><col className="w-[46%]" /><col /></colgroup>
          {areas.map((a) => (
            <tbody key={a.key}>
              <tr><th colSpan={2} scope="rowgroup" className={SHEET_TH}>{a.label}</th></tr>
              {a.items.map((i) => {
                const open = metric === i.key;
                const def = defs.metrics.find((m) => m.key === i.key);
                const shown = open ? i.values : topValues(i.values);
                return (
                  <Fragment key={i.key}>
                    <tr className={cn(ROW, 'cursor-pointer', open && 'bg-primary/5')} onClick={() => onMetric(open ? null : i.key)}>
                      <td className={cn(SHEET_TD, 'truncate align-top')}>
                        <button type="button" aria-expanded={open} title={[i.key, i.description].filter(Boolean).join('\n')}
                          className="max-w-full truncate rounded text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{i.name}</button>
                      </td>
                      <td className={cn(SHEET_TD, 'text-right tabular-nums')}>
                        {i.values.length === 0 ? <span className="text-muted-foreground">—</span> : shown.map((v) => (
                          <div key={v.instance} className="truncate" title={valueTitle(v)}>
                            {v.instance && <span className="mr-2 text-xs text-muted-foreground">{v.instance}</span>}
                            <span className={levelText(v.level)}><MorphText text={fmtMetric(v.value, i.unit)} />{v.level && <LevelSr level={v.level} />}</span>
                          </div>
                        ))}
                        {shown.length < i.values.length && <div className="text-xs text-muted-foreground">+{formatNumber(i.values.length - shown.length)}</div>}
                      </td>
                    </tr>
                    {open && def && (
                      <tr><td colSpan={2} className="space-y-3 border-b border-border bg-background px-3 py-2.5">
                        <MetricTrend clusterId={clusterId} node={node} at={at} metric={def} historyHours={defs.settings.historyHours} />
                        <Process clusterId={clusterId} node={node} at={at} def={def} />
                        <button type="button" className={BTN} onClick={() => onEdit(def.key)}><Pencil className="h-4 w-4" aria-hidden />정의</button>
                      </td></tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          ))}
        </table>
      </>)}
    </MacCard>
  );
}

function Process({ clusterId, node, at, def }: { clusterId: string; node: string; at: string; def: NodeMetricDefinitions['metrics'][number] }) {
  const q = useNodeMetricProcess(clusterId, node, def.key, at);
  if (q.isError) return <p className="text-sm text-status-warning">{formatApiError(q.error)}</p>;
  return q.data ? <ProcessSteps data={q.data} metric={def} /> : <LoadingState />;
}
