// 이력 — 이 클러스터에서 한 작업 전부. 행을 누르면 그 작업의 점검·단계·로그가 열린다. 주소를 그대로 공유할 수 있다.
import { Link } from 'react-router-dom';
import { EmptyState, ErrorState, LoadingState } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { useBuildRuns } from '@/hooks/useClusterBuild';
import { buildHref } from '@/lib/clusterHref';
import { cn, formatDateTime, formatNumber } from '@/lib/utils';
import { STATUS_LABEL, duration, isBad, short, target } from './buildMeta';

export function HistoryTab({ clusterId }: { clusterId: string }) {
  const q = useBuildRuns(clusterId);
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <LoadingState />;
  if (q.data.length === 0) return <EmptyState title="작업 없음" />;
  return (
    <MacCard title="이력" titleExtra={<span className="text-xs tabular-nums text-muted-foreground">{formatNumber(q.data.length)}</span>} bodyPadding="p-0">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[880px] text-sm">
          <thead><tr>
            {['작업', '대상', '결과', '실행', '승인'].map((h) => <th key={h} scope="col" className={SHEET_TH}>{h}</th>)}
            <th scope="col" className={SHEET_TH} title="실행한 구성이 이 브랜치에 있는 것을 확인한 커밋">저장</th>
            <th scope="col" className={cn(SHEET_TH, 'text-right')}>걸린 시간</th><th scope="col" className={cn(SHEET_TH, 'text-right')}>시각</th>
          </tr></thead>
          <tbody>{q.data.map((r) => (
            <tr key={r.id} className="relative">
              <td className={SHEET_TD}><Link className="font-semibold text-primary after:absolute after:inset-0 hover:underline" to={buildHref(clusterId, `?run=${r.id}`)}>{r.kindLabel} #{r.seq}</Link></td>
              <td className={SHEET_TD}>{target(r)}</td>
              <td className={cn(SHEET_TD, isBad(r.status) && 'text-status-critical')} title={r.error ?? undefined}>{STATUS_LABEL[r.status]}</td>
              <td className={SHEET_TD}>{r.startedBy ?? r.requestedBy}</td>
              <td className={SHEET_TD}>{r.mr?.approvers.join(', ') || '—'}</td>
              <td className={SHEET_TD} title={r.savedSha ? `${r.branch} · ${r.savedSha}` : undefined}>{short(r.savedSha)}</td>
              <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{r.seconds ? duration(r.seconds) : '—'}</td>
              <td className={cn(SHEET_TD, 'text-right tabular-nums text-muted-foreground')}>{formatDateTime(r.finishedAt ?? r.createdAt)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </MacCard>
  );
}
