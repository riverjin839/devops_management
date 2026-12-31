import { useRef, useState } from 'react';
import { Scaling, RefreshCw, Ban, CheckCircle2 } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { MacCard } from '@/components/ui/MacCard';
import { EmptyState } from '@/components/common';
import { RoleGate } from '@/components/auth/RoleGate';
import { k8sResourcesApi } from '@/services/api';
import { ColumnToggle } from '@/components/k8s/ColumnToggle';
import { useColumnPrefs } from '@/hooks/useColumnPrefs';
import { metaColumnLabel, metaColumnTitle, useMetaColumns } from '@/hooks/useMetaColumns';
import type { K8sNodeRichRow } from '@/types';
import { CIRCLE_ICON } from '@/components/common/StatusBadge';
import { age, errMsg, keepOnMetaChange, metaValue } from './k8sManageHelpers';
import { MetaColumnDialog } from './MetaColumnDialog';
import { RowsSkeleton } from './RowsSkeleton';
import { IconBtn } from './IconBtn';
import { cn, formatNumber } from '@/lib/utils';
import { SHEET_HEAD } from '@/components/ui/sheet';

// ── Nodes 패널 (Lens 식 컬럼) ─────────────────────────────────────────────────
interface NodesPanelProps {
  clusterId: string;
  onOpenDetail: (name: string) => void;
  onCordon: (name: string, unschedulable: boolean) => void;
  onDrain: (name: string) => void;
}
export function NodesPanel({ clusterId, onOpenDetail, onCordon, onDrain }: NodesPanelProps) {
  const { columns: metaCols, toggle: toggleMeta } = useMetaColumns('nodes');
  const [customizing, setCustomizing] = useState(false);
  const baseKey = ['k8s-mng-nodes', clusterId];
  const forceRef = useRef(false);
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: [...baseKey, ...metaCols],
    queryFn: async () => {
      const refresh = forceRef.current;
      forceRef.current = false;
      return (await k8sResourcesApi.richNodes(clusterId, refresh, metaCols)).data;
    },
    placeholderData: keepOnMetaChange(baseKey),
    enabled: !!clusterId,
  });
  const forceRefetch = () => {
    forceRef.current = true;
    void refetch();
  };
  const rows: K8sNodeRichRow[] = data?.items ?? [];

  const NODES_TOGGLE_COLS: { key: string; label: string; width: string }[] = [
    { key: 'roles', label: 'Roles', width: 'minmax(80px,1fr)' },
    { key: 'version', label: 'Version', width: '90px' },
    { key: 'taints', label: 'Taints', width: '60px' },
    { key: 'cpu', label: 'CPU', width: 'minmax(80px,1fr)' },
    { key: 'memory', label: 'Memory', width: 'minmax(80px,1fr)' },
    { key: 'age', label: 'Age', width: '60px' },
  ];
  const { hidden, toggle, isHidden } = useColumnPrefs('nodes');
  const visibleCols = NODES_TOGGLE_COLS.filter((c) => !hidden.has(c.key));
  const gridStyle = {
    gridTemplateColumns: ['minmax(160px,1.4fr)', ...visibleCols.map((c) => c.width), ...metaCols.map(() => 'minmax(80px,1fr)'), '160px'].join(' '),
  };

  return (
    <MacCard
      title="노드"
      bodyPadding="p-0"
      titleExtra={<span className="text-xs text-muted-foreground tabular-nums">{formatNumber(rows.length)}개</span>}
      description={data && !data.metricsAvailable ? 'metrics-server 없음(usage 생략)' : undefined}
      actions={<>
        <ColumnToggle columns={NODES_TOGGLE_COLS} hidden={hidden} onToggle={toggle} onCustomize={() => setCustomizing(true)} />
        <button onClick={forceRefetch} title="새로고침" aria-label="새로고침" className="p-1.5 rounded-lg hover:bg-secondary text-muted-foreground">
          <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
        </button>
      </>}
    >
      <div className="overflow-x-auto">
      <div style={{ minWidth: 720 + metaCols.length * 88 }}>
      <div className={cn('grid gap-2 px-4 py-1.5', SHEET_HEAD)} style={gridStyle}>
        <span>이름</span>
        {visibleCols.map((c) => <span key={c.key} className={c.key === 'age' ? 'text-right' : ''}>{c.label}</span>)}
        {metaCols.map((c) => <span key={c} className="truncate" title={metaColumnTitle(c)}>{metaColumnLabel(c)}</span>)}
        <span className="text-right pr-2">동작</span>
      </div>
      {isLoading ? (
        <RowsSkeleton />
      ) : isError ? (
        <div className="p-6 text-sm text-status-critical">조회 실패: {errMsg(error)}</div>
      ) : rows.length === 0 ? (
        <EmptyState compact title="노드가 없습니다." description="클러스터 API 가 노드를 하나도 반환하지 않았습니다." />
      ) : (
        rows.map((n) => {
          const ready = n.conditions.includes('Ready');
          const warn = n.conditions.filter((c) => c !== 'Ready');
          return (
            <div key={n.name} className="grid gap-2 px-4 py-1.5 text-sm border-b border-border/40 hover:bg-row-hover items-center" style={gridStyle}>
              <button onClick={() => onOpenDetail(n.name)} className="truncate font-medium text-left hover:text-primary flex items-center gap-1.5">
                {ready
                  ? <span role="img" aria-label="Ready" title="Ready"><CIRCLE_ICON.healthy className="w-3.5 h-3.5" /></span>
                  : <span role="img" aria-label="NotReady" title="NotReady"><CIRCLE_ICON.critical className="w-3.5 h-3.5" /></span>}
                <span className="truncate">{n.name}</span>
                {n.unschedulable && <span className="text-xs rounded px-1 bg-status-warning/15 text-status-warning">cordoned</span>}
              </button>
              {!isHidden('roles') && <span className="truncate text-muted-foreground">{n.roles.join(', ')}</span>}
              {!isHidden('version') && <span className="truncate text-muted-foreground">{n.version ?? '—'}</span>}
              {!isHidden('taints') && <span className="text-muted-foreground tabular-nums">{n.taints}</span>}
              {!isHidden('cpu') && <span className="truncate text-muted-foreground">{n.cpuUsage ? `${n.cpuUsage} / ` : ''}{n.cpuCapacity ?? '—'}</span>}
              {!isHidden('memory') && <span className="truncate text-muted-foreground">{n.memUsage ? `${n.memUsage} / ` : ''}{n.memCapacity ?? '—'}</span>}
              {!isHidden('age') && <span className="text-right text-muted-foreground tabular-nums">{age(n.ageSeconds)}</span>}
              {metaCols.map((c) => {
                const v = metaValue(n, data?.metaColumns, c);
                return <span key={c} className="truncate text-muted-foreground" title={v ?? ''}>{v ?? '—'}</span>;
              })}
              <div className="flex items-center justify-end gap-1">
                {warn.length > 0 && <span className="inline-flex items-center gap-0.5 text-xs text-status-warning mr-1" title={warn.join(',')}>{formatNumber(warn.length)}<CIRCLE_ICON.warning className="w-3 h-3" /></span>}
                <RoleGate allow={['admin', 'operator']}>
                  <IconBtn title={n.unschedulable ? 'uncordon' : 'cordon'} onClick={() => onCordon(n.name, !n.unschedulable)}>
                    {n.unschedulable ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Ban className="w-3.5 h-3.5" />}
                  </IconBtn>
                  <IconBtn title="drain" onClick={() => onDrain(n.name)}><Scaling className="w-3.5 h-3.5" /></IconBtn>
                </RoleGate>
              </div>
            </div>
          );
        })
      )}
      </div>
      </div>
      {customizing && (
        <MetaColumnDialog clusterId={clusterId} kind="nodes" columns={metaCols} onToggle={toggleMeta} onClose={() => setCustomizing(false)} />
      )}
    </MacCard>
  );
}
