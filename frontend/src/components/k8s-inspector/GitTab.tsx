// K8S 인스펙터 ▸ GitLab — 클러스터 브랜치와 지금 설정을 비교하고, PEP 에서 고친 것을 골라 MR 로 올린다.
import { useState } from 'react';
import { ExternalLink, GitBranch, GitPullRequest, Loader2, RefreshCw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { EmptyState, ErrorState, InfoHint, LoadingState, SegTabs } from '@/components/common';
import { DiffText } from '@/components/k8s-helm/DiffText';
import { BTN_ICON, BTN_PRIMARY, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { MacCard } from '@/components/ui/MacCard';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useInspectorGit } from '@/hooks/useInspector';
import { useUrlParams } from '@/hooks/useUrlParams';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import type { InspectorGitEntry, InspectorGitRequest, InspectorGitSide, InspectorGitStatus } from '@/types';
import { GitRequestDialog } from './GitRequestDialog';
import { changeText, KIND_LABEL } from './gitMeta';
import { ROW, TABLE, fmtTime } from './inspectorMeta';

const HINT = '이 클러스터에서 도는 점검 항목·그룹·정기 실행과 클러스터 정보를 GitLab 브랜치의 파일과 비교합니다. PEP 에서 고친 것은 MR 로 올리고, GitLab 에서 병합하면 브랜치에 반영됩니다.\n'
  + 'SSH 접속 정보와 kubeconfig 는 비교하지도 보내지도 않습니다.';
const SIDES: [InspectorGitSide, string, string][] = [
  ['export', '내보내기', 'PEP 에서만 바뀐 것 — MR 로 올린다'],
  ['import', '가져오기', 'GitLab 에서만 바뀐 것 — 아직 PEP 에 반영되지 않았다'],
  ['conflict', '충돌', '양쪽이 다른 것 — 골라서 올리면 PEP 값으로 바꾸는 MR 이 된다'],
];
const SIDE_LABEL = Object.fromEntries(SIDES.map(([k, label]) => [k, label])) as Record<InspectorGitSide, string>;
const STATE_LABEL: Record<InspectorGitRequest['state'], string> = { opened: '검토 중', merged: '병합됨', closed: '닫힘' };
const LINK = 'inline-flex items-center gap-1 text-primary hover:underline';

const canSend = (e: InspectorGitEntry) => e.side !== 'import' && !e.secretLines.length;
const blockedWhy = (e: InspectorGitEntry) => (e.side === 'import' ? 'GitLab 에서만 바뀌어 올릴 것이 없습니다' : e.secretLines.length ? '비밀값으로 보이는 글자가 있어 올리지 않습니다' : undefined);

function Changes({ clusterId, clusterName, data }: { clusterId: string; clusterName: string; data: InspectorGitStatus }) {
  const [params, setParams] = useUrlParams({ side: '', file: '', git: '' });
  const { canOperate, withHint } = useCanOperate(clusterId);
  const [choice, setChoice] = useState<Record<string, boolean>>({});
  const [open, setOpen] = useState(false);
  const side = SIDES.find(([s]) => s === params.side)?.[0];
  const rows = side ? data.entries.filter((e) => e.side === side) : data.entries;
  const current: InspectorGitEntry | undefined = rows.find((e) => e.path === params.file) ?? rows[0];
  const isOn = (e: InspectorGitEntry) => canSend(e) && (choice[e.path] ?? (e.side === 'export' && !e.request));
  const picked = rows.filter(isOn);
  const sendable = rows.filter(canSend);
  const count = (s: InspectorGitSide) => data.entries.filter((e) => e.side === s).length;
  const choose = (list: InspectorGitEntry[], on: boolean) => setChoice((c) => ({ ...c, ...Object.fromEntries(list.map((e) => [e.path, on])) }));
  const [minus, plus] = current?.side === 'import' ? ['PEP', 'GitLab'] : ['GitLab', 'PEP'];
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.7fr)] [&>*>div:first-child]:min-h-[53px]">
      <MacCard bodyPadding="p-0" className="max-h-[70vh] overflow-auto" rootClassName="min-w-0"
        actions={(
          <>
            <SegTabs label="방향" value={side ?? 'all'} onChange={(v) => setParams({ side: v === 'all' ? null : v, file: null })} className="mr-auto"
              options={[['all', `전체 ${data.entries.length}`], ...SIDES.map(([s, label, hint]) => [s, `${label} ${count(s)}`, hint] as const)]} />
            <button type="button" className={BTN_PRIMARY} disabled={!canOperate || !picked.length} title={withHint('고른 변경으로 MR 만들기')} onClick={() => setOpen(true)}>
              <GitPullRequest className="h-4 w-4" aria-hidden />MR 만들기 {picked.length}
            </button>
          </>
        )}>
        {rows.length === 0 ? <EmptyState compact title="해당하는 변경 없음" /> : (
          <table className={TABLE}>
            <thead><tr>
              <th className={cn(SHEET_TH, 'sticky top-0 w-9')}><input type="checkbox" className="accent-primary" aria-label="모두 선택" disabled={!sendable.length}
                checked={!!sendable.length && picked.length === sendable.length} onChange={(e) => choose(sendable, e.target.checked)} /></th>
              {['종류', '이름', '방향', '변경', 'MR', 'PEP 수정', '시각'].map((h) => <th key={h} className={cn(SHEET_TH, 'sticky top-0')}>{h}</th>)}
            </tr></thead>
            <tbody>{rows.map((e) => (
              <tr key={e.path} className={cn(ROW, 'cursor-pointer', e === current && 'bg-primary/5')} onClick={() => setParams({ file: e.path })}>
                <td className={SHEET_TD} onClick={(ev) => ev.stopPropagation()} title={blockedWhy(e)}>
                  <input type="checkbox" className="accent-primary" aria-label={`${e.name} 선택`} disabled={!canSend(e)} checked={isOn(e)} onChange={(ev) => choose([e], ev.target.checked)} />
                </td>
                <td className={cn(SHEET_TD, 'text-muted-foreground')}>{KIND_LABEL[e.kind]}</td>
                <td className={SHEET_TD} title={e.path}><button type="button" className="font-medium text-primary" aria-pressed={e === current}>{e.name}</button></td>
                <td className={cn(SHEET_TD, e.side === 'conflict' && 'text-status-warning')}>{SIDE_LABEL[e.side]}</td>
                <td className={SHEET_TD}>{e.error || e.secretLines.length ? <span className="text-status-critical">{e.error ? '파일 오류' : '비밀값'}</span> : changeText(e)}</td>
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
          {!!current.secretLines.length && <p className="text-sm text-status-critical" role="alert">비밀값으로 보이는 글자가 있어 올리지 않음: {current.secretLines.join(', ')}번째 줄</p>}
          {!current.error && (
            <>
              <p className="text-xs text-muted-foreground"><span className="font-semibold text-foreground">−</span> {minus} · <span className="font-semibold text-foreground">+</span> {plus}</p>
              <DiffText text={current.diff} />
            </>
          )}
        </MacCard>
      )}
      {open && <GitRequestDialog clusterId={clusterId} clusterName={clusterName} data={data} picked={picked} onClose={() => setOpen(false)}
        onCreated={() => { setOpen(false); setChoice({}); setParams({ git: 'mr', side: null, file: null }); }} />}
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
            <td className={SHEET_TD}>{r.title}</td>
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
  const [params, setParams] = useUrlParams({ git: '', side: '', file: '' });
  const { data, error, isFetching, refetch } = useInspectorGit(clusterId);
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data) return <LoadingState />;
  if (data.status === 'disabled') {
    return <EmptyState icon={GitBranch} title="GitLab 연동이 꺼져 있음" description={isAdmin ? undefined : '관리자가 설정에서 켤 수 있습니다.'}
      action={isAdmin ? { label: 'GitLab 설정', onClick: () => navigate('/settings?tab=gitlab') } : undefined} />;
  }
  const showRequests = params.git === 'mr';
  const reviewing = data.requests.filter((r) => r.state === 'opened').length;
  return (
    <div className="space-y-3">
      <MacCard title="GitLab" titleExtra={<InfoHint label="GitLab" text={HINT} />} bodyPadding="px-4 py-3"
        actions={(
          <>
            <SegTabs mode="tabs" label="GitLab 보기" value={showRequests ? 'mr' : 'changes'} onChange={(v) => setParams({ git: v === 'mr' ? 'mr' : null, side: null, file: null })}
              options={[['changes', data.status === 'ok' ? `변경 ${data.entries.length}` : '변경'], ['mr', reviewing ? `MR ${reviewing}` : 'MR', '검토 중인 MR 수']] as const} />
            <button type="button" className={BTN_ICON} aria-label="GitLab 다시 읽기" title="GitLab 다시 읽기" disabled={isFetching} onClick={() => void refetch()}>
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
      {showRequests
        ? (data.requests.length ? <Requests rows={data.requests} /> : <EmptyState icon={GitPullRequest} title="만든 MR 없음" />)
        : data.status === 'ok' && (data.entries.length ? <Changes clusterId={clusterId} clusterName={clusterName} data={data} /> : <EmptyState title="GitLab 과 같음" />)}
    </div>
  );
}
