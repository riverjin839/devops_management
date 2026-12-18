import { useId, useMemo, useState } from 'react';
import { Pencil } from 'lucide-react';
import { InfoHint } from '@/components/common/InfoHint';
import type { MetricState, ObservabilityMetricValue } from '@/types';
import type { MetricEditAction } from './MetricsTable';
import {
  ExpandButton, INCOMPLETE_HINT, OSI_LAYERS, ROW, StateDot, TD, TH, tableStatus,
  formatMetricValue, stateTextClass,
  type TableStateProps,
} from './shared';

const OTHER = { id: 'other', name: '미분류', scope: '카테고리가 L1~L7 이 아닌 지표' };

const RANK: Record<MetricState, number> = { critical: 3, warning: 2, unknown: 1, ok: 0 };

function signalState(row: ObservabilityMetricValue): MetricState {
  return row.status === 'ok' ? row.state : 'unknown';
}

const isProblem = (s: MetricState) => s === 'critical' || s === 'warning';

interface LayerMatrixProps extends TableStateProps {
  rows: ObservabilityMetricValue[];
  edit?: MetricEditAction;
}

const COLS = 6;

/** 계층(행) × 신호 — 계층 상태는 가장 나쁜 신호. 이상 있는 계층은 처음부터 펼친다. */
export function LayerMatrix({
  rows, isLoading, error, onRetry, offline, clusterId, incomplete, edit,
}: LayerMatrixProps) {
  const baseId = useId();
  const [toggled, setToggled] = useState<Record<string, boolean>>({});

  const groups = useMemo(() => {
    const byLayer = new Map<string, ObservabilityMetricValue[]>();
    for (const row of rows) {
      const id = OSI_LAYERS.some((l) => l.id === row.category.toUpperCase()) ? row.category.toUpperCase() : OTHER.id;
      byLayer.set(id, [...(byLayer.get(id) ?? []), row]);
    }
    const layers = byLayer.has(OTHER.id) ? [...OSI_LAYERS, OTHER] : OSI_LAYERS;
    return layers.map((layer) => {
      const signals = [...(byLayer.get(layer.id) ?? [])]
        .sort((a, b) => RANK[signalState(b)] - RANK[signalState(a)]);
      const worst = signals[0];
      return {
        layer,
        signals,
        worst,
        state: worst ? signalState(worst) : ('unknown' as MetricState),
        problems: signals.filter((s) => isProblem(signalState(s))).length,
      };
    });
  }, [rows]);

  const status = tableStatus({
    colSpan: COLS,
    isLoading,
    error,
    onRetry,
    offline,
    clusterId,
    isEmpty: rows.length === 0,
    emptyTitle: '표시할 신호가 없습니다',
    emptyDescription: incomplete ? INCOMPLETE_HINT : undefined,
    errorTitle: '계층 신호를 불러오지 못했습니다',
  });

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-muted/20">
          <tr>
            <th className={`${TH} w-24`}>상태</th>
            <th className={TH}>
              <span className="inline-flex items-center gap-1">
                계층
                <InfoHint text="지표의 카테고리(L1~L7)가 계층입니다. 계층 상태는 그 계층에서 가장 나쁜 신호입니다. 신호는 「지표」 보기나 연필 버튼으로 고칩니다." />
              </span>
            </th>
            <th className={`${TH} w-24 text-right`}>이상/신호</th>
            <th className={`${TH} w-40 text-right`}>현재값</th>
            <th className={`${TH} w-36`}>임계</th>
            <th className={`${TH} w-10`}><span className="sr-only">편집</span></th>
          </tr>
        </thead>
        {status ? <tbody>{status}</tbody> : groups.map(({ layer, signals, worst, state, problems }) => {
            const open = toggled[layer.id] ?? isProblem(state);
            const groupId = `${baseId}-${layer.id}`;
            const toggle = () => setToggled((prev) => ({ ...prev, [layer.id]: !open }));
            return [
              <tbody key={layer.id}>
              <tr className={`${ROW} cursor-pointer`} onClick={toggle} title={layer.scope}>
                <td className={TD}>
                  <StateDot state={state} label={signals.length === 0 ? '신호 없음' : undefined} />
                </td>
                <td className={`${TD} font-medium`}>
                  <ExpandButton open={open} controls={groupId} onToggle={toggle}>
                    {layer.id !== OTHER.id ? (
                      <span className="mr-2 font-mono text-xs text-muted-foreground">{layer.id}</span>
                    ) : null}
                    {layer.name}
                  </ExpandButton>
                </td>
                <td className={`${TD} text-right tabular-nums ${problems > 0 ? stateTextClass(state) : 'text-muted-foreground'}`}>
                  {problems}/{signals.length}
                </td>
                <td className={`${TD} text-right tabular-nums ${stateTextClass(state)}`}>
                  {worst && isProblem(state) ? formatMetricValue(worst.value, worst.displayType, worst.unit) : '—'}
                </td>
                <td colSpan={2} className={`${TD} text-xs ${stateTextClass(state)}`}>
                  {worst && isProblem(state) ? worst.label : ''}
                </td>
              </tr>
              </tbody>,
              open ? (
              <tbody key={`${layer.id}-signals`} id={groupId}>
              {signals.map((row) => {
                const failed = row.status !== 'ok';
                const editReason = edit?.disabledReason(row.metricId);
                return (
                  <tr key={row.metricId} className="border-t border-border bg-muted/10 hover:bg-muted/20">
                    <td className={`${TD} pl-6`}>
                      <StateDot
                        state={signalState(row)}
                        label={failed ? (row.status === 'offline' ? '미연결' : '오류') : undefined}
                        title={row.error ?? undefined}
                      />
                    </td>
                    <td colSpan={2} className={`${TD} pl-10`} title={[row.help, row.promql].filter(Boolean).join('\n')}>
                      {row.label}
                    </td>
                    <td className={`${TD} text-right tabular-nums ${failed ? 'text-muted-foreground' : stateTextClass(row.state)}`}>
                      {failed ? '—' : formatMetricValue(row.value, row.displayType, row.unit)}
                    </td>
                    <td className={`${TD} text-xs text-muted-foreground font-mono`}>{row.thresholds || '—'}</td>
                    <td className={TD}>
                      {edit ? (
                        <button
                          type="button"
                          onClick={() => edit.onEdit(row.metricId)}
                          disabled={!!editReason}
                          title={editReason ?? '신호 편집'}
                          aria-label={editReason ? `${row.label} 편집 — ${editReason}` : `${row.label} 편집`}
                          className="p-1 rounded-xl text-muted-foreground hover:bg-secondary focus-visible:bg-secondary transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden />
                        </button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
              </tbody>
              ) : null,
            ];
          })}
      </table>
    </div>
  );
}
