// K8S 인스펙터 ▸ GitLab — 클러스터 브랜치에 있는 점검 설정과 지금 설정을 비교한다(읽기 전용).
import { ExternalLink, GitBranch, Loader2, RefreshCw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { EmptyState, ErrorState, InfoHint, LoadingState, SegTabs } from '@/components/common';
import { DiffText } from '@/components/k8s-helm/DiffText';
import { BTN_ICON, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { MacCard } from '@/components/ui/MacCard';
import { useInspectorGit } from '@/hooks/useInspector';
import { useUrlParams } from '@/hooks/useUrlParams';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import type { InspectorGitEntry, InspectorGitKind, InspectorGitSide, InspectorGitStatus } from '@/types';
import { ROW, TABLE, fmtTime } from './inspectorMeta';

const HINT = '이 클러스터에서 도는 점검 항목·그룹·정기 실행과 클러스터 정보를 GitLab 브랜치의 파일과 비교합니다. 읽기만 하고 어느 쪽도 바꾸지 않습니다.\n'
  + 'SSH 접속 정보와 kubeconfig 는 비교 대상이 아닙니다.';
const KIND_LABEL: Record<InspectorGitKind, string> = { item: '항목', group: '그룹', cluster: '클러스터', schedule: '정기 실행' };
const SIDE_LABEL: Record<InspectorGitSide, string> = { both: '다름', pep: 'PEP 에만', git: 'GitLab 에만' };
const SIDES: InspectorGitSide[] = ['both', 'pep', 'git'];

function Entries({ data }: { data: InspectorGitStatus }) {
  const [params, setParams] = useUrlParams({ side: '', file: '' });
  const side = SIDES.find((s) => s === params.side) ?? null;
  const rows = side ? data.entries.filter((e) => e.side === side) : data.entries;
  const current: InspectorGitEntry | undefined = rows.find((e) => e.path === params.file) ?? rows[0];
  const count = (s: InspectorGitSide) => data.entries.filter((e) => e.side === s).length;
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)] [&>*>div:first-child]:min-h-[53px]">
      <MacCard bodyPadding="p-0" className="max-h-[70vh] overflow-auto" rootClassName="min-w-0"
        actions={<SegTabs label="차이" value={side ?? 'all'} onChange={(v) => setParams({ side: v === 'all' ? null : v, file: null })} className="mr-auto"
          options={[['all', `전체 ${data.entries.length}`], ...SIDES.map((s) => [s, `${SIDE_LABEL[s]} ${count(s)}`] as const)]} />}>
        {rows.length === 0 ? <EmptyState compact title="해당하는 차이 없음" /> : (
          <table className={TABLE}>
            <thead><tr>{['종류', '이름', '차이', '내용', 'PEP 수정', '시각'].map((h) => <th key={h} className={cn(SHEET_TH, 'sticky top-0')}>{h}</th>)}</tr></thead>
            <tbody>{rows.map((e) => (
              <tr key={e.path} className={cn(ROW, 'cursor-pointer', e === current && 'bg-primary/5')} onClick={() => setParams({ file: e.path })}>
                <td className={cn(SHEET_TD, 'text-muted-foreground')}>{KIND_LABEL[e.kind]}</td>
                <td className={SHEET_TD} title={e.path}><button type="button" className="font-medium text-primary" aria-pressed={e === current}>{e.name}</button></td>
                <td className={SHEET_TD}>{SIDE_LABEL[e.side]}</td>
                <td className={SHEET_TD}>{e.error ? <span className="text-status-critical">파일 오류</span> : e.summary}</td>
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
          {current.error ? <p className="text-sm text-status-critical" role="alert">GitLab 파일을 읽을 수 없음: {current.error}</p> : (
            <>
              <p className="text-xs text-muted-foreground"><span className="font-semibold text-foreground">−</span> GitLab · <span className="font-semibold text-foreground">+</span> PEP</p>
              <DiffText text={current.diff} />
            </>
          )}
        </MacCard>
      )}
    </div>
  );
}

export function GitTab({ clusterId }: { clusterId: string }) {
  const navigate = useNavigate();
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const { data, error, isFetching, refetch } = useInspectorGit(clusterId);
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data) return <LoadingState />;
  if (data.status === 'disabled') {
    return <EmptyState icon={GitBranch} title="GitLab 연동이 꺼져 있음" description={isAdmin ? undefined : '관리자가 설정에서 켤 수 있습니다.'}
      action={isAdmin ? { label: 'GitLab 설정', onClick: () => navigate('/settings?tab=gitlab') } : undefined} />;
  }
  return (
    <div className="space-y-3">
      <MacCard title="GitLab" titleExtra={<InfoHint label="GitLab" text={HINT} />} bodyPadding="px-4 py-3"
        actions={(
          <button type="button" className={BTN_ICON} aria-label="GitLab 다시 읽기" title="GitLab 다시 읽기" disabled={isFetching} onClick={() => void refetch()}>
            {isFetching ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="h-4 w-4" aria-hidden />}
          </button>
        )}>
        {data.status === 'error' ? <p className="text-sm text-status-critical" role="alert">{data.detail}</p> : (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
            {data.branchUrl
              ? <a href={data.branchUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-mono text-xs text-primary hover:underline">{data.branch}<ExternalLink className="h-3 w-3" aria-hidden /></a>
              : <span className="font-mono text-xs">{data.branch}</span>}
            {!data.exists && <span className="text-status-warning">브랜치 없음</span>}
            {data.commit && (
              <span title={data.commit.title ?? undefined}><span className="font-semibold">최근 커밋</span> <span className="font-mono text-xs">{data.commit.id}</span>{' '}
                <span className="text-muted-foreground">{data.commit.author} · {fmtTime(data.commit.at)}</span></span>
            )}
            {data.exists && data.protected === false && <span className="text-status-warning" title="MR 없이도 이 브랜치를 바꿀 수 있습니다">보호 안 됨</span>}
            <span className="tabular-nums"><span className="font-semibold">같음</span> {data.same}</span>
            <span className="tabular-nums"><span className="font-semibold">차이</span> {data.entries.length}</span>
          </div>
        )}
      </MacCard>
      {data.status === 'ok' && (data.entries.length ? <Entries data={data} /> : <EmptyState title="GitLab 과 같음" />)}
    </div>
  );
}
