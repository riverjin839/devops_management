// 노드 메트릭 고르기 — 조회식을 써 넣는다. 식은 아래 칸에 그대로 보이고 손으로 고칠 수 있다.
import { useId } from 'react';
import type { NodeMetricDefinitions } from '@/types';
import { fieldClass } from '@/components/ui/input';
import { useNodeMetricOverview } from '@/hooks/useNodeMetrics';
import { AGGS, buildNodeExpr, readNodeExpr, type Agg } from '@/lib/nodeMetricExpr';
import { cn } from '@/lib/utils';

const INPUT = cn(fieldClass, 'h-8 min-w-0 px-2.5');

export function NodeMetricPicker({ expr, label, clusterId, defs, onMetric, onExpr }: {
  expr: string; label: string; clusterId: string; defs: NodeMetricDefinitions;
  onMetric: (key: string) => void; onExpr: (expr: string) => void;
}) {
  const listId = useId();
  const nodes = useNodeMetricOverview(clusterId).data?.nodes ?? [];
  const cur = readNodeExpr(expr);
  return (
    <div className="space-y-1">
      <select aria-label={`${label} 메트릭`} className={cn(INPUT, 'w-full')} value={cur?.metric ?? ''} onChange={(e) => onMetric(e.target.value)}>
        {!cur && <option value="" disabled>직접 입력</option>}
        {cur && !defs.metrics.some((m) => m.key === cur.metric) && <option value={cur.metric}>{cur.metric} (없음)</option>}
        {defs.areas.map((a) => {
          const group = defs.metrics.filter((m) => m.area === a.key && (m.enabled || m.key === cur?.metric));
          return group.length > 0 && (
            <optgroup key={a.key} label={a.label}>
              {group.map((m) => <option key={m.key} value={m.key}>{m.name}{m.unit ? ` (${m.unit})` : ''}</option>)}
            </optgroup>
          );
        })}
      </select>
      {cur && (
        <div className="flex gap-1">
          <select aria-label={`${label} 묶기`} title={cur.byNode ? '한 노드에 대상(디스크·NIC)이 여럿일 때 합치는 방법' : '노드·대상 여럿을 한 선으로 합치는 방법'}
            className={cn(INPUT, 'w-24 shrink-0')} value={cur.agg} onChange={(e) => onExpr(buildNodeExpr({ ...cur, agg: e.target.value as Agg }))}>
            {AGGS.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
          </select>
          <input aria-label={`${label} 노드`} title="여럿은 | 로, 이름 일부는 .* 로 — 비우면 전체 노드" list={listId} className={cn(INPUT, 'flex-1')} placeholder="전체 노드"
            value={cur.nodes} onChange={(e) => onExpr(buildNodeExpr({ ...cur, nodes: e.target.value.replace(/["\\]/g, '') }))} />
          <datalist id={listId}>{nodes.map((n) => <option key={n.node} value={n.node} aria-label={n.node} />)}</datalist>
        </div>
      )}
    </div>
  );
}
