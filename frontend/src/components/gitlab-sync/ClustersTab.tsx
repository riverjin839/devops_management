// GitLab ▸ 전체 클러스터 — 클러스터별 브랜치·변경 건수(서버가 마지막으로 확인한 값)와 묶어 내보내기.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { GitBranch, GitPullRequest, Unlink } from 'lucide-react';
import type { GitlabClusterRow } from '@/types';
import { useAuthStore } from '@/stores/authStore';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useCreateGitlabBranch, useGitlabExportMany, useGitlabOverview, useUnlinkGitlab } from '@/hooks/useGitlabSync';
import { clusterHref } from '@/lib/clusterHref';
import { cn, formatApiError, formatNumber } from '@/lib/utils';
import { ConfirmDialog, LoadingState, useToast } from '@/components/common';
import { ErrorState } from '@/components/common/EmptyState';
import { MacCard } from '@/components/ui/MacCard';
import { BTN, BTN_ICON, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { INPUT, ROW, TABLE, fmtTime } from '@/components/k8s-inspector/inspectorMeta';
import { ADMIN_HINT } from './gitlabMeta';

function Count({ n, tone }: { n: number; tone?: string }) {
  return <td className={cn(SHEET_TD, 'text-right tabular-nums', n ? tone : 'text-muted-foreground')}>{n ? formatNumber(n) : '—'}</td>;
}

export function ClustersTab({ configured }: { configured: boolean }) {
  const q = useGitlabOverview();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [ask, setAsk] = useState<{ kind: 'export' } | { kind: 'unlink'; row: GitlabClusterRow } | null>(null);
  const [title, setTitle] = useState('');
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const { canOperate, withHint } = useCanOperate(null);
  const exportM = useGitlabExportMany();
  const createM = useCreateGitlabBranch();
  const unlinkM = useUnlinkGitlab();
  const toast = useToast();
  if (q.isLoading) return <LoadingState />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const rows = q.data ?? [];
  const chosen = rows.filter((r) => r.out > 0 && picked.has(r.clusterId));

  const create = (r: GitlabClusterRow) => createM.mutate(r.clusterId, {
    onSuccess: (b) => { toast.success(`${b.branch} 만듦`); if (b.note) toast.error('브랜치 보호 실패', b.note); },
    onError: (e) => toast.error(`${r.name} 브랜치 만들기 실패`, formatApiError(e)),
  });
  const run = () => {
    if (ask?.kind === 'unlink') {
      unlinkM.mutate(ask.row.clusterId, { onSuccess: () => toast.success(`${ask.row.name} 연결 해제`), onError: (e) => toast.error('연결 해제 실패', formatApiError(e)), onSettled: () => setAsk(null) });
      return;
    }
    exportM.mutate({ clusterIds: chosen.map((r) => r.clusterId), title }, {
      onSuccess: (out) => {
        const [ok, bad] = [out.filter((r) => r.iid), out.filter((r) => r.error)];
        if (ok.length) toast.success(`MR ${ok.length}개`, ok.map((r) => `${r.name} !${r.iid}`).join(' · '));
        if (bad.length) toast.error(`MR 만들기 실패 ${bad.length}개`, bad.map((r) => `${r.name} — ${r.error}`).join('\n'));
        setPicked(new Set()); setTitle('');
      },
      onError: (e) => toast.error('묶어 내보내기 실패', formatApiError(e)),
      onSettled: () => setAsk(null),
    });
  };
  return (
    <MacCard bodyPadding="p-0" title="클러스터" className="overflow-x-auto"
      actions={<button type="button" className={BTN} onClick={() => setAsk({ kind: 'export' })} disabled={!chosen.length || !canOperate} title={withHint('고른 클러스터마다 MR 하나씩')}>
        <GitPullRequest className="h-4 w-4" aria-hidden />묶어 내보내기 {chosen.length || ''}</button>}>
      <ConfirmDialog open={!!ask} danger={ask?.kind === 'unlink'} busy={exportM.isPending || unlinkM.isPending} onConfirm={run} onCancel={() => setAsk(null)}
        title={ask?.kind === 'unlink' ? `${ask.row.name} 연결 해제` : `묶어 내보내기 — 클러스터 ${chosen.length}개`} confirmLabel={ask?.kind === 'unlink' ? '해제' : 'MR 만들기'}
        description={ask?.kind === 'unlink' ? 'PEP 의 연결 정보만 지웁니다. GitLab 브랜치와 PEP 정의는 그대로 남습니다.' : '클러스터마다 내보낼 변경 전부를 MR 하나로 올립니다.'}>
        {ask?.kind === 'export' && <label className="block space-y-1 text-sm"><span className="text-muted-foreground">제목</span><input className={INPUT} value={title} maxLength={200} placeholder="비우면 첫 변경" onChange={(e) => setTitle(e.target.value)} /></label>}
      </ConfirmDialog>
      <table className={TABLE}>
        <thead><tr><th className={cn(SHEET_TH, 'w-9')} aria-label="선택" /><th className={SHEET_TH}>클러스터</th><th className={SHEET_TH}>브랜치</th><th className={SHEET_TH}>내보내기</th><th className={SHEET_TH}>가져오기</th><th className={SHEET_TH}>충돌</th>
          <th className={SHEET_TH}>열린 MR</th><th className={SHEET_TH} title="PEP 와 Git 이 마지막으로 완전히 같았던 때">동기화</th><th className={SHEET_TH}>확인</th><th className={cn(SHEET_TH, 'w-10')} aria-label="동작" /></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.clusterId} className={ROW}>
            <td className={SHEET_TD}><input type="checkbox" className="accent-primary" aria-label={`${r.name} 선택`} disabled={!r.out} title={r.out ? undefined : '내보낼 변경 없음'} checked={r.out > 0 && picked.has(r.clusterId)}
              onChange={() => setPicked((s) => { const n = new Set(s); if (!n.delete(r.clusterId)) n.add(r.clusterId); return n; })} /></td>
            <td className={SHEET_TD}>{r.branch ? <Link to={clusterHref(r.clusterId, 'gitlab')} className="font-medium text-primary hover:underline">{r.name}</Link> : r.name}</td>
            <td className={cn(SHEET_TD, r.branch && 'font-mono text-xs')}>{r.branch ?? (
              <button type="button" className={BTN} onClick={() => create(r)} disabled={!isAdmin || !configured || createM.isPending} title={!isAdmin ? ADMIN_HINT : configured ? '지금 정의로 브랜치를 만듦' : '연결 설정이 먼저 필요'}>
                <GitBranch className="h-4 w-4" aria-hidden />브랜치</button>
            )}</td>
            <Count n={r.out} /><Count n={r.in} tone="font-semibold text-status-warning" /><Count n={r.both} tone="font-semibold text-status-critical" />
            <td className={SHEET_TD}>{r.mrs.length ? r.mrs.map((m) => <a key={m.iid} href={m.url} target="_blank" rel="noreferrer" className="mr-2 text-primary hover:underline">!{m.iid}</a>) : '—'}</td>
            <td className={cn(SHEET_TD, 'tabular-nums text-muted-foreground')}>{fmtTime(r.syncedAt) || '—'}</td>
            <td className={cn(SHEET_TD, 'max-w-72 truncate tabular-nums text-muted-foreground', r.error && 'text-status-critical')} title={r.error ?? undefined}>{r.error ?? (fmtTime(r.checkedAt) || '—')}</td>
            <td className={SHEET_TD}>{r.branch && <button type="button" className={BTN_ICON} onClick={() => setAsk({ kind: 'unlink', row: r })} disabled={!isAdmin} title={isAdmin ? '연결 해제' : ADMIN_HINT} aria-label={`${r.name} 연결 해제`}><Unlink className="h-4 w-4" aria-hidden /></button>}</td>
          </tr>
        ))}</tbody>
      </table>
    </MacCard>
  );
}
