// 노드 표(A안) — 노드 한 행 = K8S 상태 · 알람 · 에이전트 보고 · DC 위치 · 유지보수. 행을 누르면 오른쪽 상세 패널.
import type { ReactNode } from 'react';
import { Wrench, Ban } from 'lucide-react';
import { StatusBadge } from '@/components/common';
import type { NodeHubRow } from '@/types';
import { STATUS_LABEL, agentLabel, locationLabel, roleLabel } from './nodeHubShared';

const VARIANT = { critical: 'critical', warning: 'warning', unknown: 'pending', healthy: 'neutral' } as const;

export function NodeStatusBadge({ row }: { row: NodeHubRow }) {
  return <StatusBadge variant={VARIANT[row.status]} label={STATUS_LABEL[row.status]} icon={row.status !== 'healthy'}
    className={row.status === 'healthy' ? 'status-ok' : ''} />;
}

export function NodeFlags({ row }: { row: NodeHubRow }) {
  if (!row.inMaintenance && !row.unschedulable) return null;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {row.inMaintenance && (
        <span className="inline-flex items-center gap-1 rounded-md bg-secondary px-1.5 py-0.5 text-xs text-foreground" title="유지보수 중 — 알림·일괄 작업 대상에서 빠진다">
          <Wrench className="h-3 w-3" aria-hidden="true" />유지보수
        </span>
      )}
      {row.unschedulable && (
        <span className="inline-flex items-center gap-1 rounded-md bg-secondary px-1.5 py-0.5 text-xs text-foreground" title="cordon — 새 파드가 스케줄되지 않는다">
          <Ban className="h-3 w-3" aria-hidden="true" />cordon
        </span>
      )}
    </span>
  );
}

export function NodeTable({ rows, selected, onSelect, rowActions }: {
  rows: NodeHubRow[];
  selected: string;
  onSelect: (name: string) => void;
  /** 행 끝 동작 메뉴(⋯) — 없으면 열을 그리지 않는다. */
  rowActions?: (row: NodeHubRow) => ReactNode;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[960px] text-sm">
        <thead>
          <tr className="border-b border-border bg-secondary/60 text-left text-xs text-muted-foreground">
            <th scope="col" className="px-3 py-2 font-medium">노드</th>
            <th scope="col" className="px-3 py-2 font-medium">역할</th>
            <th scope="col" className="px-3 py-2 font-medium">상태</th>
            <th scope="col" className="px-3 py-2 font-medium">판정 근거</th>
            <th scope="col" className="px-3 py-2 font-medium">알람</th>
            <th scope="col" className="px-3 py-2 font-medium">에이전트 보고</th>
            <th scope="col" className="px-3 py-2 font-medium">kubelet</th>
            <th scope="col" className="px-3 py-2 font-medium">위치</th>
            {rowActions && <th scope="col" className="w-10 px-2 py-2"><span className="sr-only">동작</span></th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((n) => {
            const agent = agentLabel(n);
            const isSel = n.name === selected;
            return (
              <tr key={n.name} className={`border-b border-border last:border-0 ${isSel ? 'bg-primary/5' : 'hover:bg-secondary/40'}`}>
                <td className="px-3 py-2">
                  <button type="button" onClick={() => onSelect(n.name)} aria-pressed={isSel}
                    className="rounded-xl text-left font-medium text-primary hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    {n.name}
                  </button>
                  <div className="text-xs text-muted-foreground">{n.ip ?? '—'}</div>
                </td>
                <td className="px-3 py-2 text-foreground">{roleLabel(n)}</td>
                <td className="px-3 py-2">
                  <div className="flex flex-col items-start gap-1">
                    <NodeStatusBadge row={n} />
                    <NodeFlags row={n} />
                  </div>
                </td>
                <td className="px-3 py-2 text-xs text-muted-foreground">{n.reasons.length ? n.reasons.join(' · ') : '—'}</td>
                <td className="px-3 py-2 text-xs">
                  {n.alerts.critical + n.alerts.warning === 0 ? (
                    <span className="text-muted-foreground">0</span>
                  ) : (
                    <span className="space-x-2">
                      {n.alerts.critical > 0 && <span className="font-semibold text-status-critical">critical {n.alerts.critical}</span>}
                      {n.alerts.warning > 0 && <span className="font-semibold text-status-warning">warning {n.alerts.warning}</span>}
                    </span>
                  )}
                </td>
                <td className={`px-3 py-2 text-xs ${agent.tone === 'warn' ? 'font-semibold text-status-warning' : 'text-muted-foreground'}`}>{agent.text}</td>
                <td className="px-3 py-2 text-xs text-foreground">{n.kubeletVersion ?? '—'}</td>
                <td className="px-3 py-2 text-xs text-muted-foreground">{locationLabel(n)}</td>
                {rowActions && <td className="px-2 py-2 text-right">{rowActions(n)}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
