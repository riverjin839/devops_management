// GitLab ▸ 버전 — 클러스터 브랜치에 병합된 것 하나가 버전 하나. 되돌리기는 옛 내용으로 새 MR 을 만든다(이력은 지우지 않음).
import { useState } from 'react';
import { GitPullRequest, RotateCcw } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useGitlabRollback, useGitlabVersion, useGitlabVersions } from '@/hooks/useGitlabSync';
import { useUrlParams } from '@/hooks/useUrlParams';
import { cn, formatApiError } from '@/lib/utils';
import { ConfirmDialog, InfoHint, LoadingState, useToast } from '@/components/common';
import { EmptyState, ErrorState } from '@/components/common/EmptyState';
import { MacCard } from '@/components/ui/MacCard';
import { BTN, BTN_PRIMARY, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { ROW, TABLE, fmtTime } from '@/components/k8s-inspector/inspectorMeta';
import { DiffLines } from './DiffLines';
import { ADMIN_HINT, SPLIT, viewError } from './gitlabMeta';

export function VersionsTab({ clusterId, clusterName }: { clusterId: string; clusterName: string }) {
  const q = useGitlabVersions(clusterId);
  const [params, setParams] = useUrlParams({ path: '' });
  const [ask, setAsk] = useState<'rollback' | 'emergency' | null>(null);
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const { canOperate, withHint } = useCanOperate(clusterId);
  const rollbackM = useGitlabRollback(clusterId);
  const toast = useToast();
  const rows = q.data?.rows ?? [];
  const current = rows.find((v) => v.sha === params.path) ?? rows[1] ?? rows[0];
  const detailQ = useGitlabVersion(clusterId, current?.sha ?? '');
  const failure = viewError(q);
  if (q.isLoading) return <LoadingState />;
  if (failure) return <ErrorState error={failure} onRetry={() => void q.refetch()} />;
  if (!current) return <EmptyState title="버전 없음" />;

  const detail = detailQ.data;
  const detailFailure = viewError(detailQ);
  const pep = detail?.pepChanges;
  const run = () => {
    if (!ask || !detail?.head) return;
    rollbackM.mutate({ sha: current.sha, head: detail.head, emergency: ask === 'emergency' }, {
      onSuccess: (r) => {
        if (r.mrError) toast.error(`v${r.version} 적용됨 · MR 만들기 실패`, r.mrError);
        else toast.success(ask === 'emergency' ? `v${r.version} 적용 ${r.applied}건${r.iid ? ` · MR !${r.iid}` : ''}` : `롤백 MR !${r.iid} 만듦`);
      },
      onError: (e) => toast.error(ask === 'emergency' ? '긴급 적용 실패' : '롤백 MR 실패', formatApiError(e)),
      onSettled: () => setAsk(null),
    });
  };
  return (
    <div className={SPLIT}>
      <ConfirmDialog open={!!ask} danger={ask === 'emergency'} busy={rollbackM.isPending} onConfirm={run} onCancel={() => setAsk(null)}
        confirmLabel={ask === 'emergency' ? '적용' : 'MR 만들기'} title={ask === 'emergency' ? `v${current.version} 긴급 적용` : `v${current.version} 로 롤백 MR`}
        description={ask === 'emergency' ? `승인을 기다리지 않고 ${clusterName} 의 정의 ${pep ?? 0}건을 바로 바꿉니다. 같은 내용의 MR 도 함께 올립니다.`
          : `${detail?.rows.length ?? 0}건을 되돌리는 MR 을 올립니다. 승인·병합 뒤 가져오면 적용됩니다.`} />
      <MacCard bodyPadding="p-0" title="버전" titleExtra={<InfoHint text="클러스터 브랜치에 병합된 MR 하나가 버전 하나입니다." />} rootClassName="flex min-h-0 min-w-0 flex-col" className="min-h-0 flex-1 overflow-auto">
        <table className={TABLE}>
          <thead><tr><th className={SHEET_TH}>버전</th><th className={SHEET_TH}>제목</th><th className={SHEET_TH}>MR</th><th className={SHEET_TH}>작성자</th><th className={SHEET_TH}>병합</th><th className={SHEET_TH} title="이 클러스터가 지금 쓰는 버전">PEP</th></tr></thead>
          <tbody>{rows.map((v) => (
            <tr key={v.sha} className={cn(ROW, 'cursor-pointer', v === current && 'bg-primary/5')} onClick={() => setParams({ path: v.sha })}>
              <td className={SHEET_TD} title={v.sha}><button type="button" className="font-medium text-primary hover:underline">v{v.version}</button></td>
              <td className={cn(SHEET_TD, 'max-w-md truncate')} title={v.title}>{v.title}</td>
              <td className={SHEET_TD} onClick={(e) => e.stopPropagation()}>{v.iid && v.url ? <a href={v.url} target="_blank" rel="noreferrer" className="text-primary hover:underline">!{v.iid}</a> : '—'}</td>
              <td className={SHEET_TD}>{v.author ?? '—'}</td>
              <td className={cn(SHEET_TD, 'tabular-nums text-muted-foreground')}>{fmtTime(v.at)}</td>
              <td className={cn(SHEET_TD, v.state && 'font-semibold', v.state === 'waiting' && 'text-status-warning')}>{v.state === 'applied' ? '적용 중' : v.state === 'waiting' ? '적용 전' : '—'}</td>
            </tr>
          ))}</tbody>
        </table>
      </MacCard>
      <MacCard title={`v${rows[0].version} → v${current.version}`} titleExtra={<InfoHint text="최신 버전을 이 버전으로 되돌리면 바뀔 내용입니다." />} rootClassName="flex min-h-0 min-w-0 flex-col" bodyPadding="p-0" className="min-h-0 flex-1 overflow-auto"
        actions={(
          <>
            <button type="button" className={BTN} onClick={() => setAsk('emergency')} disabled={!isAdmin || !pep || rollbackM.isPending}
              title={!isAdmin ? ADMIN_HINT : pep === null ? '지금 PEP 가 읽지 못하는 옛 파일이 있음' : pep ? '승인 없이 PEP 에 먼저 적용하고 MR 을 올림' : '이미 이 버전과 같음'}>
              <RotateCcw className="h-4 w-4" aria-hidden />긴급 적용</button>
            <button type="button" className={BTN_PRIMARY} onClick={() => setAsk('rollback')} disabled={!canOperate || !detail?.rows.length || rollbackM.isPending} title={withHint('이 버전 내용으로 MR')}>
              <GitPullRequest className="h-4 w-4" aria-hidden />롤백 MR</button>
          </>
        )}>
        {detailQ.isLoading ? <LoadingState compact /> : detailFailure ? <ErrorState compact error={detailFailure} onRetry={() => void detailQ.refetch()} />
          : !detail?.rows.length ? <EmptyState compact title="최신 버전과 같음" />
            : detail.rows.map((r) => (
              <section key={r.path} aria-label={r.name}>
                <div className="flex items-center gap-2 bg-secondary/60 px-3 py-1 text-xs" title={r.path}><span className="font-semibold">{r.name}</span><span className="text-muted-foreground">{r.kind}</span><span className="ml-auto truncate tabular-nums">{r.summary}</span></div>
                <DiffLines lines={r.lines} />
              </section>
            ))}
      </MacCard>
    </div>
  );
}
