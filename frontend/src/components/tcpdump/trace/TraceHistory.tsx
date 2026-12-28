// 추적 이력 — 행을 누르면 그 실행의 매트릭스를 연다.
import { EmptyState, ErrorState } from '@/components/common';
import { SHEET_TD as TD, SHEET_TH as TH } from '@/components/ui/sheet';
import { useDropTraceRuns } from '@/hooks/useDropTrace';
import { cn, formatDateTime } from '@/lib/utils';
import type { DropTraceRunSummary } from '@/types';
import { VERDICT_TEXT } from './verdict';

const STATUS: Record<DropTraceRunSummary['status'], string> = { running: '실행 중', done: '', failed: '실패', cancelled: '중지' };

export function TraceHistory({ clusterId, onOpen }: { clusterId: string; onOpen: (id: string) => void }) {
  const { data, isLoading, error, refetch } = useDropTraceRuns(clusterId);
  if (error) return <ErrorState error={error} title="이력을 불러오지 못했습니다" onRetry={() => void refetch()} />;
  if (isLoading) return <p className="p-4 text-sm text-muted-foreground">불러오는 중…</p>;
  if (!data?.length) return <EmptyState compact title="추적 이력이 없습니다." />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead><tr>{['시각', '도착지', '노드', '판정', '드롭', '실행'].map((h) => <th key={h} className={TH}>{h}</th>)}</tr></thead>
        <tbody>
          {data.map((r) => {
            const v = r.verdict;
            return (
              <tr key={r.id} className={cn(r.status !== 'running' && 'cursor-pointer')} onClick={() => { if (r.status !== 'running') onOpen(r.id); }}>
                <td className={cn(TD, 'whitespace-nowrap tabular-nums')}>
                  {r.status === 'running' ? formatDateTime(r.startedAt)
                    : <button type="button" className="min-h-6 text-primary">{formatDateTime(r.startedAt)}</button>}
                </td>
                <td className={cn(TD, 'whitespace-nowrap font-mono text-xs')}>{r.target || '—'}</td>
                <td className={cn(TD, 'whitespace-nowrap')}>{v?.node || '—'}</td>
                <td className={cn(TD, v ? VERDICT_TEXT[v.level] : r.status === 'failed' ? 'text-status-critical' : 'text-muted-foreground')}
                  title={v?.text ?? r.error ?? undefined}>{v?.short ?? STATUS[r.status]}</td>
                <td className={cn(TD, 'tabular-nums')}>{v ? `${v.dropped}/${v.total}` : '—'}</td>
                <td className={cn(TD, 'whitespace-nowrap')}>{r.actor ?? '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
