// GitLab ▸ MR — 클러스터 브랜치로 가는 MR. 승인·병합은 GitLab 에서 한다.
import { Download, ExternalLink } from 'lucide-react';
import { useGitlabMrs } from '@/hooks/useGitlabSync';
import { useUrlParams } from '@/hooks/useUrlParams';
import { cn, formatNumber } from '@/lib/utils';
import { LoadingState, SegTabs } from '@/components/common';
import { EmptyState, ErrorState } from '@/components/common/EmptyState';
import { MacCard } from '@/components/ui/MacCard';
import { BTN, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { ROW, TABLE, fmtTime } from '@/components/k8s-inspector/inspectorMeta';
import { MR_LABEL, viewError } from './gitlabMeta';

export function MergeRequestsTab({ clusterId, onImport }: { clusterId: string; onImport: () => void }) {
  const q = useGitlabMrs(clusterId);
  const [params, setParams] = useUrlParams({ dir: '' });
  const failure = viewError(q);
  if (q.isLoading) return <LoadingState />;
  if (failure) return <ErrorState error={failure} onRetry={() => void q.refetch()} />;
  const all = q.data?.rows ?? [];
  const need = q.data?.need ?? 0;
  const state = (['opened', 'waiting'] as const).find((s) => s === params.dir) ?? 'all';
  const rows = all.filter((m) => state === 'all' || m.state === state);
  const count = (s: string) => all.filter((m) => m.state === s).length;
  return (
    <MacCard bodyPadding="p-0" title="MR" className="overflow-x-auto"
      actions={<SegTabs label="상태" value={state} onChange={(v) => setParams({ dir: v === 'all' ? null : v })}
        options={[['all', `전체 ${all.length}`], ['opened', `열림 ${count('opened')}`], ['waiting', `적용 전 ${count('waiting')}`, '병합됐지만 PEP 에 아직 가져오지 않음']] as const} />}>
      {!rows.length ? <EmptyState compact title="MR 없음" /> : (
        <table className={TABLE}>
          <thead><tr><th className={SHEET_TH}>MR</th><th className={SHEET_TH}>제목</th><th className={SHEET_TH}>방향</th><th className={SHEET_TH}>상태</th>
            <th className={cn(SHEET_TH, 'text-right')} title={`작성자·요청자를 뺀 승인 수 / 필요한 수(${need}). 마지막 커밋 뒤의 승인만 셉니다`}>승인</th><th className={cn(SHEET_TH, 'text-right')}>변경</th><th className={SHEET_TH}>작성자</th><th className={SHEET_TH}>시각</th><th className={SHEET_TH} aria-label="동작" /></tr></thead>
          <tbody>{rows.map((m) => (
            <tr key={m.iid} className={ROW}>
              <td className={SHEET_TD}><a href={m.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">!{m.iid}<ExternalLink className="h-3.5 w-3.5" aria-label="GitLab 에서 열기" /></a></td>
              <td className={cn(SHEET_TD, 'max-w-md truncate')} title={m.title}>{m.title}</td>
              <td className={SHEET_TD}>{m.kind}</td>
              <td className={cn(SHEET_TD, m.state === 'waiting' && 'font-semibold text-status-warning', m.state === 'closed' && 'text-muted-foreground')}>{MR_LABEL[m.state]}</td>
              <td className={cn(SHEET_TD, 'text-right tabular-nums')} title={m.approvers?.join(', ')}>{m.approvers ? `${m.approvers.length}/${need}` : '—'}</td>
              <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{formatNumber(m.count)}</td>
              <td className={SHEET_TD}>{m.author ?? '—'}</td>
              <td className={cn(SHEET_TD, 'tabular-nums text-muted-foreground')}>{fmtTime(m.updatedAt)}</td>
              <td className={cn(SHEET_TD, 'text-right')}>{m.state === 'waiting' && <button type="button" className={BTN} onClick={onImport} title="가져올 변경 보기"><Download className="h-4 w-4" aria-hidden />가져오기</button>}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </MacCard>
  );
}
