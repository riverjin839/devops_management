// K8S 인스펙터 ▸ GitLab — 클러스터 브랜치와 지금 설정을 비교하고, PEP 에서 고친 것은 MR 로 올리고 GitLab 에서 바뀐 것은 이 클러스터에 적용한다.
import { useState } from 'react';
import { Download, ExternalLink, GitBranch, GitPullRequest, Loader2, RefreshCw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { EmptyState, ErrorState, InfoHint, LoadingState, SegTabs } from '@/components/common';
import { DiffText } from '@/components/k8s-helm/DiffText';
import { BTN, BTN_ICON, BTN_PRIMARY, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { afterModalClose } from '@/components/service-config/afterModalClose';
import { MacCard } from '@/components/ui/MacCard';
import { fieldClass } from '@/components/ui/input';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useInspectorGit, useRefreshInspectorGit } from '@/hooks/useInspector';
import { useUrlParams } from '@/hooks/useUrlParams';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import type { InspectorGitEntry, InspectorGitRequest, InspectorGitSide, InspectorGitStatus } from '@/types';
import { GitApplyDialog } from './GitApplyDialog';
import { GitRequestDialog } from './GitRequestDialog';
import { GitVersions } from './GitVersions';
import { changeText, KIND_LABEL } from './gitMeta';
import { ROW, TABLE, fmtTime } from './inspectorMeta';

const HINT = '이 클러스터에서 도는 점검 항목·그룹·정기 실행과 클러스터 정보를 GitLab 브랜치의 파일과 비교합니다. PEP 에서 고친 것은 MR 로 올리고, GitLab 에서 바뀐 것은 골라서 이 클러스터에만 적용합니다.\n'
  + 'SSH 접속 정보와 kubeconfig 는 비교하지도 보내지도 않습니다.';
const SIDES: [InspectorGitSide, string, string][] = [
  ['export', '내보내기', 'PEP 에서만 바뀐 것 — MR 로 올린다'],
  ['import', '가져오기', 'GitLab 에서만 바뀐 것 — 적용하면 이 클러스터에 반영된다'],
  ['conflict', '충돌', '양쪽이 다른 것 — PEP 를 고르면 MR 로, GitLab 을 고르면 적용으로 간다'],
];
const SIDE_LABEL = Object.fromEntries(SIDES.map(([k, label]) => [k, label])) as Record<InspectorGitSide, string>;
const STATE_LABEL: Record<InspectorGitRequest['state'], string> = { opened: '검토 중', merged: '병합됨', closed: '닫힘' };
const LINK = 'inline-flex items-center gap-1 text-primary hover:underline';

/** 남길 값 — PEP 면 MR 로 올리고, GitLab 이면 이 클러스터에 적용한다. */
type Keep = 'pep' | 'git';
/** 그 값을 고를 수 없는 사유. */
const stopOf = (e: InspectorGitEntry, keep: Keep) => (keep === 'git' ? e.blocked : e.secretLines.length ? '비밀값으로 보이는 글자가 있어 올리지 않습니다' : null);
const problemOf = (e: InspectorGitEntry) => (e.error ? '파일 오류' : e.secretLines.length ? '비밀값' : e.side === 'import' && e.blocked ? '적용 불가' : null);
/** 충돌이 아닌 줄에서 고를 수 있는 한 가지. */
const sideKeep = (e: InspectorGitEntry): Keep => (e.side === 'import' ? 'git' : 'pep');

function Changes({ clusterId, clusterName, data }: { clusterId: string; clusterName: string; data: InspectorGitStatus }) {
  const [params, setParams] = useUrlParams({ side: '', file: '', git: '' });
  const { canOperate, withHint } = useCanOperate(clusterId);
  const [choice, setChoice] = useState<Record<string, Keep | null>>({});
  const [open, setOpen] = useState<Keep | null>(null);
  const side = SIDES.find(([s]) => s === params.side)?.[0];
  const rows = side ? data.entries.filter((e) => e.side === side) : data.entries;
  const current: InspectorGitEntry | undefined = rows.find((e) => e.path === params.file) ?? rows[0];
  const keepOf = (e: InspectorGitEntry): Keep | null => {
    const keep = e.path in choice ? choice[e.path] : e.side === 'conflict' || e.request ? null : sideKeep(e);
    return keep && !stopOf(e, keep) ? keep : null;
  };
  const toSend = rows.filter((e) => keepOf(e) === 'pep');
  const toApply = rows.filter((e) => keepOf(e) === 'git');
  const free = rows.filter((e) => e.side !== 'conflict' && !stopOf(e, sideKeep(e)));
  const count = (s: InspectorGitSide) => data.entries.filter((e) => e.side === s).length;
  const check = (list: InspectorGitEntry[], on: boolean) => setChoice((c) => ({ ...c, ...Object.fromEntries(list.map((e) => [e.path, on ? sideKeep(e) : null])) }));
  const stop = current && current.side !== 'export' && !current.error ? current.blocked : null;
  const [minus, plus] = current?.side === 'import' ? ['PEP', 'GitLab'] : ['GitLab', 'PEP'];
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.7fr)] [&>*>div:first-child]:min-h-[53px]">
      <MacCard bodyPadding="p-0" className="max-h-[70vh] overflow-auto" rootClassName="min-w-0"
        actions={(
          <>
            <SegTabs label="방향" value={side ?? 'all'} onChange={(v) => setParams({ side: v === 'all' ? null : v, file: null })} className="mr-auto"
              options={[['all', `전체 ${data.entries.length}`], ...SIDES.map(([s, label, hint]) => [s, `${label} ${count(s)}`, hint] as const)]} />
            <button type="button" className={toApply.length ? BTN_PRIMARY : BTN} disabled={!canOperate || !toApply.length} title={withHint('고른 GitLab 값을 이 클러스터에 적용')} onClick={() => setOpen('git')}>
              <Download className="h-4 w-4" aria-hidden />적용 {toApply.length}
            </button>
            <button type="button" className={toSend.length ? BTN_PRIMARY : BTN} disabled={!canOperate || !toSend.length} title={withHint('고른 PEP 값으로 MR 만들기')} onClick={() => setOpen('pep')}>
              <GitPullRequest className="h-4 w-4" aria-hidden />MR 만들기 {toSend.length}
            </button>
          </>
        )}>
        {rows.length === 0 ? <EmptyState compact title="해당하는 변경 없음" /> : (
          <table className={TABLE}>
            <thead><tr>
              <th className={cn(SHEET_TH, 'sticky top-0 w-9')}><input type="checkbox" className="accent-primary" aria-label="모두 선택" disabled={!free.length}
                checked={!!free.length && free.every((e) => keepOf(e))} onChange={(e) => check(free, e.target.checked)} /></th>
              {['종류', '이름', '방향', '변경', 'MR', 'PEP 수정', '시각'].map((h) => <th key={h} className={cn(SHEET_TH, 'sticky top-0')}>{h}</th>)}
            </tr></thead>
            <tbody>{rows.map((e) => (
              <tr key={e.path} className={cn(ROW, 'cursor-pointer', e === current && 'bg-primary/5')} onClick={() => setParams({ file: e.path })}>
                <td className={SHEET_TD} onClick={(ev) => ev.stopPropagation()} title={(e.side !== 'conflict' && stopOf(e, sideKeep(e))) || undefined}>
                  {e.side !== 'conflict' && <input type="checkbox" className="accent-primary" aria-label={`${e.name} 선택`} disabled={!!stopOf(e, sideKeep(e))} checked={!!keepOf(e)} onChange={(ev) => check([e], ev.target.checked)} />}
                </td>
                <td className={cn(SHEET_TD, 'text-muted-foreground')}>{KIND_LABEL[e.kind]}</td>
                <td className={SHEET_TD} title={e.path}><button type="button" className="font-medium text-primary" aria-pressed={e === current}>{e.name}</button></td>
                {e.side !== 'conflict' ? <td className={SHEET_TD}>{SIDE_LABEL[e.side]}</td> : (
                  <td className={cn(SHEET_TD, 'py-0')} onClick={(ev) => ev.stopPropagation()}>
                    <select className={cn(fieldClass, 'h-7 px-1.5 text-xs', !keepOf(e) && 'text-status-warning')} aria-label={`${e.name} 남길 값`} value={keepOf(e) ?? ''}
                      title={e.blocked ? `GitLab 값은 적용할 수 없음 — ${e.blocked}` : '남길 값'} onChange={(ev) => setChoice((c) => ({ ...c, [e.path]: (ev.target.value || null) as Keep | null }))}>
                      <option value="">충돌</option>
                      <option value="pep" disabled={!!stopOf(e, 'pep')}>PEP</option>
                      <option value="git" disabled={!!stopOf(e, 'git')}>GitLab</option>
                    </select>
                  </td>
                )}
                <td className={cn(SHEET_TD, 'max-w-[320px] truncate', problemOf(e) && 'text-status-critical')} title={e.blocked ?? changeText(e)}>{problemOf(e) ?? changeText(e)}</td>
                <td className={SHEET_TD} onClick={(ev) => ev.stopPropagation()}>{e.request && (
                  <a href={e.request.url} target="_blank" rel="noopener noreferrer" className={cn(LINK, e.request.stale && 'text-status-warning')}
                    title={e.request.stale ? 'MR 을 만든 뒤 PEP 값이 또 바뀌었습니다' : '검토 중인 MR 에 들어 있습니다'}>!{e.request.iid}</a>
                )}</td>
                <td className={cn(SHEET_TD, 'text-muted-foreground')}>{e.updatedBy}</td>
                <td className={cn(SHEET_TD, 'tabular-nums text-muted-foreground')}>{fmtTime(e.updatedAt)}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </MacCard>
      {current && (
        <MacCard title={current.name} rootClassName="min-w-0" className="space-y-3"
          titleExtra={<span className="font-mono text-xs text-muted-foreground">{current.path}</span>}>
          {current.error && <p className="text-sm text-status-critical" role="alert">GitLab 파일을 읽을 수 없음: {current.error}</p>}
          {stop && <p className="text-sm text-status-critical" role="alert">적용할 수 없음: {stop}</p>}
          {!!current.secretLines.length && <p className="text-sm text-status-critical" role="alert">비밀값으로 보이는 글자가 있어 올리지 않음: {current.secretLines.join(', ')}번째 줄</p>}
          {!current.error && (
            <>
              <p className="text-xs text-muted-foreground"><span className="font-semibold text-foreground">−</span> {minus} · <span className="font-semibold text-foreground">+</span> {plus}</p>
              <DiffText text={current.diff} />
            </>
          )}
        </MacCard>
      )}
      {open === 'pep' && <GitRequestDialog clusterId={clusterId} clusterName={clusterName} data={data} picked={toSend} onClose={() => setOpen(null)}
        onCreated={() => { setOpen(null); setChoice({}); afterModalClose(() => setParams({ git: 'mr', side: null, file: null })); }} />}
      {open === 'git' && data.head && <GitApplyDialog clusterId={clusterId} clusterName={clusterName} head={data.head} picked={toApply} onClose={() => { setOpen(null); setChoice({}); }} />}
    </div>
  );
}

function Requests({ rows }: { rows: InspectorGitRequest[] }) {
  return (
    <MacCard bodyPadding="p-0" className="overflow-x-auto" title="MR">
      <table className={TABLE}>
        <thead><tr>{['MR', '제목', '상태', '파일', '만든 사람', '만든 시각', '끝난 시각'].map((h) => <th key={h} className={SHEET_TH}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.iid} className={ROW}>
            <td className={SHEET_TD}><a href={r.url} target="_blank" rel="noopener noreferrer" className={LINK}>!{r.iid}<ExternalLink className="h-3 w-3" aria-hidden /></a></td>
            <td className={SHEET_TD}>{r.title}{r.kind === 'rollback' && <span className="ml-1.5 text-xs text-muted-foreground" title="병합한 뒤 「변경」에서 적용해야 PEP 가 바뀝니다">되돌리기</span>}</td>
            <td className={cn(SHEET_TD, r.conflict ? 'text-status-warning' : r.state !== 'opened' && 'text-muted-foreground')}
              title={r.conflict ? 'GitLab 에서 충돌을 풀어야 병합할 수 있습니다' : undefined}>{r.conflict ? '충돌' : STATE_LABEL[r.state]}</td>
            <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{r.files}</td>
            <td className={SHEET_TD}>{r.createdBy}</td>
            <td className={cn(SHEET_TD, 'tabular-nums text-muted-foreground')}>{fmtTime(r.createdAt)}</td>
            <td className={cn(SHEET_TD, 'tabular-nums text-muted-foreground')}>{fmtTime(r.closedAt)}</td>
          </tr>
        ))}</tbody>
      </table>
    </MacCard>
  );
}

export function GitTab({ clusterId, clusterName }: { clusterId: string; clusterName: string }) {
  const navigate = useNavigate();
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const [params, setParams] = useUrlParams({ git: '', side: '', file: '', ver: '', vs: '' });
  const { data, error, isFetching, refetch } = useInspectorGit(clusterId);
  const refresh = useRefreshInspectorGit(clusterId);
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data) return <LoadingState />;
  if (data.status === 'disabled') {
    return <EmptyState icon={GitBranch} title="GitLab 연동이 꺼져 있음" description={isAdmin ? undefined : '관리자가 설정에서 켤 수 있습니다.'}
      action={isAdmin ? { label: 'GitLab 설정', onClick: () => navigate('/settings?tab=gitlab') } : undefined} />;
  }
  const view = params.git === 'mr' || params.git === 'versions' ? params.git : 'changes';
  const reviewing = data.requests.filter((r) => r.state === 'opened').length;
  return (
    <div className="space-y-3">
      <MacCard title="GitLab" titleExtra={<InfoHint label="GitLab" text={HINT} />} bodyPadding="px-4 py-3"
        actions={(
          <>
            <SegTabs mode="tabs" label="GitLab 보기" value={view} onChange={(v) => setParams({ git: v === 'changes' ? null : v, side: null, file: null, ver: null, vs: null })}
              options={[['changes', data.status === 'ok' ? `변경 ${data.entries.length}` : '변경'], ['mr', reviewing ? `MR ${reviewing}` : 'MR', '검토 중인 MR 수'], ['versions', '버전', '브랜치에 병합된 이력과 되돌리기']] as const} />
            <button type="button" className={BTN_ICON} aria-label="GitLab 다시 읽기" title="GitLab 다시 읽기" disabled={isFetching} onClick={() => void refresh()}>
              {isFetching ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="h-4 w-4" aria-hidden />}
            </button>
          </>
        )}>
        {data.status === 'error' ? <p className="text-sm text-status-critical" role="alert">{data.detail}</p> : (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
            {data.branchUrl
              ? <a href={data.branchUrl} target="_blank" rel="noopener noreferrer" className={cn(LINK, 'font-mono text-xs')}>{data.branch}<ExternalLink className="h-3 w-3" aria-hidden /></a>
              : <span className="font-mono text-xs">{data.branch}</span>}
            {!data.exists && <span className="text-status-warning" title="첫 MR 을 만들 때 기본 브랜치에서 갈라 만듭니다">브랜치 없음</span>}
            {data.commit && (
              <span title={data.commit.title ?? undefined}><span className="font-semibold">최근 커밋</span> <span className="font-mono text-xs">{data.commit.id}</span>{' '}
                <span className="text-muted-foreground">{data.commit.author} · {fmtTime(data.commit.at)}</span></span>
            )}
            {data.exists && data.protected === false && <span className="text-status-warning" title="MR 없이도 이 브랜치를 바꿀 수 있습니다. GitLab 에서 보호 브랜치로 지정하세요">보호 안 됨</span>}
            <span className="tabular-nums"><span className="font-semibold">같음</span> {data.same}</span>
          </div>
        )}
      </MacCard>
      {view === 'versions' ? data.status === 'ok' && <GitVersions clusterId={clusterId} clusterName={clusterName} onRequested={() => afterModalClose(() => setParams({ git: 'mr', file: null, ver: null, vs: null }))} />
        : view === 'mr' ? (data.requests.length ? <Requests rows={data.requests} /> : <EmptyState icon={GitPullRequest} title="만든 MR 없음" />)
        : data.status === 'ok' && (data.entries.length ? <Changes clusterId={clusterId} clusterName={clusterName} data={data} /> : <EmptyState title="GitLab 과 같음" />)}
    </div>
  );
}
