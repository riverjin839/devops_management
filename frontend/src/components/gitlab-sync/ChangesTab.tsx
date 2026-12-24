// GitLab ▸ 변경 — PEP 와 클러스터 브랜치의 차이. 좌: 바뀐 정의 시트 / 우: 줄 단위 비교. 내보내기는 MR 로만 나가고, 가져오기는 병합·승인된 것만 된다.
import { useState } from 'react';
import { Download, GitPullRequest, RefreshCw, RotateCcw } from 'lucide-react';
import type { GitlabChange, GitlabDirection } from '@/types';
import { useAuthStore } from '@/stores/authStore';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useGitlabChanges, useGitlabExport, useGitlabImport, useGitlabKeep } from '@/hooks/useGitlabSync';
import { useUrlParams } from '@/hooks/useUrlParams';
import { cn, formatApiError, formatNumber } from '@/lib/utils';
import { ConfirmDialog, LoadingState, SegTabs, useToast } from '@/components/common';
import { EmptyState, ErrorState } from '@/components/common/EmptyState';
import { MacCard } from '@/components/ui/MacCard';
import { BTN, BTN_ICON, BTN_PRIMARY, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { INPUT, ROW, TABLE, fmtTime } from '@/components/k8s-inspector/inspectorMeta';
import { DiffLines } from './DiffLines';
import { ADMIN_HINT, DIR_HINT, DIR_LABEL, SPLIT, viewError } from './gitlabMeta';

interface Ask { kind: 'export' | 'import'; rows: GitlabChange[] }

export function ChangesTab({ clusterId, clusterName }: { clusterId: string; clusterName: string }) {
  const q = useGitlabChanges(clusterId);
  const [params, setParams] = useUrlParams({ dir: '', path: '' });
  const [off, setOff] = useState<Set<string>>(new Set());
  const [ask, setAsk] = useState<Ask | null>(null);
  const [title, setTitle] = useState('');
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const { canOperate, withHint } = useCanOperate(clusterId);
  const exportM = useGitlabExport(clusterId);
  const importM = useGitlabImport(clusterId);
  const keepM = useGitlabKeep(clusterId);
  const toast = useToast();
  const failure = viewError(q);
  if (q.isLoading) return <LoadingState />;
  if (failure) return <ErrorState error={failure} onRetry={() => void q.refetch()} />;

  const all = q.data?.rows ?? [];
  const head = q.data?.head ?? '';
  const dir = (['out', 'in', 'both'] as const).find((d) => d === params.dir) ?? 'all';
  const rows = all.filter((r) => dir === 'all' || r.dir === dir);
  const current = rows.find((r) => r.path === params.path) ?? rows[0];
  const count = (d: GitlabDirection) => all.filter((r) => r.dir === d).length;
  const busy = exportM.isPending || importM.isPending || keepM.isPending;
  /** 고를 수 없는 이유 — 없으면 고를 수 있다. */
  const blocked = (r: GitlabChange) => (r.dir === 'both' ? '남길 쪽을 먼저 고르세요' : r.mr ? `!${r.mr} 에 올라가 있음`
    : r.secret ?? (r.dir === 'in' && r.error ? r.error : r.dir === 'in' && r.adminOnly && !isAdmin ? ADMIN_HINT : null));
  const free = rows.filter((r) => !blocked(r));
  const picked = (d: GitlabDirection) => free.filter((r) => r.dir === d && !off.has(r.path));
  const [outs, ins] = [picked('out'), picked('in')];

  const run = () => {
    if (!ask) return;
    const paths = ask.rows.map((r) => r.path);
    if (ask.kind === 'export') {
      exportM.mutate({ paths, head, title }, {
        onSuccess: (r) => { toast.success(r.updated ? `!${r.iid} 에 더함` : `MR !${r.iid} 만듦`, '승인·병합되면 동기화됩니다'); setTitle(''); },
        onError: (e) => toast.error('MR 만들기 실패', formatApiError(e)), onSettled: () => setAsk(null),
      });
    } else {
      importM.mutate({ paths, head }, {
        onSuccess: (r) => toast.success(`${r.applied}건 가져옴`), onError: (e) => toast.error('가져오기 실패', formatApiError(e)), onSettled: () => setAsk(null),
      });
    }
  };
  const keep = (r: GitlabChange) => keepM.mutate({ paths: [r.path], head }, {
    onSuccess: () => toast.success(`${r.name} — PEP 값 유지`, '내보내기로 바뀌었습니다'), onError: (e) => toast.error('PEP 유지 실패', formatApiError(e)),
  });
  const gitBlock = current && (current.error ?? (current.adminOnly && !isAdmin ? ADMIN_HINT : null));

  return (
    <div className={SPLIT}>
      <ConfirmDialog open={!!ask} busy={busy} onConfirm={run} onCancel={() => setAsk(null)} confirmLabel={ask?.kind === 'export' ? 'MR 만들기' : '가져오기'}
        title={ask?.kind === 'export' ? `MR 만들기 — ${ask.rows.length}건` : `가져오기 — ${ask?.rows.length ?? 0}건`}
        description={ask?.kind === 'export' ? undefined : ask?.rows.some((r) => r.dir !== 'in') ? `${clusterName} 에서 고친 값을 버리고 Git 값을 바로 적용합니다.` : `Git 값을 ${clusterName} 에 바로 적용합니다.`}>
        {ask?.kind === 'export'
          ? <label className="block space-y-1 text-sm"><span className="text-muted-foreground">제목</span>
            <input className={INPUT} value={title} maxLength={200} placeholder={`${ask.rows[0].name}: ${ask.rows[0].summary}`} onChange={(e) => setTitle(e.target.value)} /></label>
          : <ul className="max-h-48 overflow-y-auto text-sm">{ask?.rows.map((r) => <li key={r.path} className="flex justify-between gap-3 py-0.5"><span className="truncate">{r.name}</span><span className="shrink-0 text-muted-foreground">{r.summary}</span></li>)}</ul>}
      </ConfirmDialog>
      <MacCard rootClassName="flex min-h-0 min-w-0 flex-col" bodyPadding="p-0" className="min-h-0 flex-1 overflow-auto"
        actions={(
          <>
            <SegTabs label="방향" value={dir} onChange={(v) => setParams({ dir: v === 'all' ? null : v, path: null })}
              options={[['all', `전체 ${all.length}`], ...(['out', 'in', 'both'] as const).map((d) => [d, `${DIR_LABEL[d]} ${count(d)}`, DIR_HINT[d]] as const)]} />
            {!!q.data?.ignored?.length && <span className="text-xs text-status-warning" title={q.data.ignored.join('\n')}>모르는 파일 {formatNumber(q.data.ignored.length)}</span>}
            <span className="ml-auto flex items-center gap-1.5">
              <button type="button" className={BTN_ICON} onClick={() => void q.refetch()} disabled={q.isFetching} title={`다시 비교 · ${fmtTime(q.data?.checkedAt)}`} aria-label="다시 비교">
                <RefreshCw className={cn('h-4 w-4', q.isFetching && 'animate-spin')} aria-hidden /></button>
              {(dir === 'all' || dir === 'in') && (
                <button type="button" className={BTN} onClick={() => setAsk({ kind: 'import', rows: ins })} disabled={!ins.length || busy || !canOperate} title={withHint('고른 변경을 PEP 로 가져오기')}>
                  <Download className="h-4 w-4" aria-hidden />가져오기 {formatNumber(ins.length)}</button>
              )}
              {(dir === 'all' || dir === 'out') && (
                <button type="button" className={BTN_PRIMARY} onClick={() => setAsk({ kind: 'export', rows: outs })} disabled={!outs.length || busy || !canOperate} title={withHint('고른 변경으로 MR')}>
                  <GitPullRequest className="h-4 w-4" aria-hidden />MR 만들기 {formatNumber(outs.length)}</button>
              )}
            </span>
          </>
        )}>
        {!rows.length ? <EmptyState compact title={all.length ? '맞는 변경 없음' : 'PEP 와 Git 이 같음'} /> : (
          <table className={TABLE}>
            <thead><tr>
              <th className={cn(SHEET_TH, 'w-9')}><input type="checkbox" className="accent-primary" aria-label="고를 수 있는 변경 모두 선택" disabled={!free.length}
                checked={free.length > 0 && free.every((r) => !off.has(r.path))} onChange={(e) => setOff(e.target.checked ? new Set() : new Set(free.map((r) => r.path)))} /></th>
              <th className={SHEET_TH}>이름</th><th className={SHEET_TH}>종류</th><th className={SHEET_TH} title="마지막으로 같았던 뒤 어느 쪽이 바뀌었나">방향</th>
              <th className={SHEET_TH}>변경</th><th className={SHEET_TH} title="PEP 에서 마지막으로 고친 사람">수정자</th><th className={SHEET_TH}>시각</th>
            </tr></thead>
            <tbody>{rows.map((r) => {
              const why = blocked(r);
              return (
                <tr key={r.path} className={cn(ROW, 'cursor-pointer', current === r && 'bg-primary/5')} onClick={() => setParams({ path: r.path })}>
                  <td className={SHEET_TD} onClick={(e) => e.stopPropagation()}><input type="checkbox" className="accent-primary" checked={!why && !off.has(r.path)} disabled={!!why}
                    aria-label={`${r.name} 선택`} title={why ?? undefined} onChange={() => setOff((s) => { const n = new Set(s); if (!n.delete(r.path)) n.add(r.path); return n; })} /></td>
                  <td className={cn(SHEET_TD, 'max-w-56 truncate')} title={r.path}><button type="button" className="font-medium text-primary hover:underline">{r.name}</button></td>
                  <td className={SHEET_TD}>{r.kind}</td>
                  <td className={cn(SHEET_TD, r.dir === 'both' && 'font-semibold text-status-critical')}>{DIR_LABEL[r.dir]}{r.mr && <span className="ml-1.5 text-xs text-muted-foreground" title="같은 내용의 MR 이 열려 있음">!{r.mr}</span>}</td>
                  <td className={cn(SHEET_TD, 'max-w-80 truncate tabular-nums', (r.error || r.secret) && 'text-status-critical')} title={r.secret ?? r.summary}>{r.secret ? '비밀값 포함' : r.summary}</td>
                  <td className={SHEET_TD}>{r.updatedBy ?? '—'}</td>
                  <td className={cn(SHEET_TD, 'tabular-nums text-muted-foreground')}>{fmtTime(r.updatedAt) || '—'}</td>
                </tr>
              );
            })}</tbody>
          </table>
        )}
      </MacCard>
      {current && (
        <MacCard title={current.name} rootClassName="flex min-h-0 min-w-0 flex-col" bodyPadding="p-0" className="min-h-0 flex-1 overflow-auto"
          actions={current.dir === 'both' ? (
            <>
              <button type="button" className={BTN} onClick={() => keep(current)} disabled={busy || !canOperate} title={withHint('PEP 값을 남기고 MR 로 내보냄')}>PEP 유지</button>
              <button type="button" className={BTN} onClick={() => setAsk({ kind: 'import', rows: [current] })} disabled={busy || !canOperate || !!gitBlock} title={gitBlock ?? withHint('PEP 값을 버리고 Git 값을 적용')}>Git 적용</button>
            </>
          ) : current.dir === 'out' ? (
            <button type="button" className={BTN} onClick={() => setAsk({ kind: 'import', rows: [current] })} disabled={busy || !canOperate || !!gitBlock} title={gitBlock ?? withHint('PEP 에서 고친 값을 버리고 Git 값으로')}>
              <RotateCcw className="h-4 w-4" aria-hidden />Git 값으로</button>
          ) : undefined}>
          {[current.error, current.secret].map((m) => m && <p key={m} className="px-3 py-2 text-sm text-status-critical" role="alert">{m}</p>)}
          {current.diffs.map((d) => (
            <section key={d.label} aria-label={d.label}>
              <div className="bg-secondary/60 px-3 py-1 text-xs font-semibold" title={current.path}>{d.label}</div>
              <DiffLines lines={d.lines} />
            </section>
          ))}
        </MacCard>
      )}
    </div>
  );
}
