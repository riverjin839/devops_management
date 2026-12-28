// K8S 점검(`/inspect`) — 실패가 가장 많은 클러스터의 K8S 인스펙터를 바로 연다(D-313). `?zone=<지역>|all` 이면 인스펙터를 열 클러스터 목록.
// 목록의 수는 지금 단계(DAY) 그룹의 인스펙터 저장 결과다(`GET /lifecycle/overview` — 새로 점검하지 않는다).
import type { ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { cn, formatApiError, formatDateTime, formatRelativeTime, formatNumber } from '@/lib/utils';
import { clusterHref } from '@/lib/clusterHref';
import { EmptyState } from '@/components/common/EmptyState';
import { PageShell } from '@/components/common/PageShell';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { LevelHeadRow } from '@/components/manager';
import { BTN_ICON, groupByLevel } from '@/components/manager/shared';
import { useInspectOverview } from '@/hooks/useInspectOverview';
import { useOperationLevels } from '@/hooks/useOperationLevels';
import { useZones } from '@/hooks/useZones';
import type { InspectClusterRow } from '@/types';

const NONE: InspectClusterRow[] = [];
const COLS = 7;
const NUM = cn(SHEET_TD, 'text-right tabular-nums');
const TH_NUM = cn(SHEET_TH, 'text-right');

const current = (c: InspectClusterRow) => c.stages[c.stage];
const bySeverity = (a: InspectClusterRow, b: InspectClusterRow) =>
  current(b).counts.fail - current(a).counts.fail || current(b).counts.warn - current(a).counts.warn || a.name.localeCompare(b.name);

function InspectClusterSheet({ title, clusters, actions }: { title: string; clusters: InspectClusterRow[]; actions: ReactNode }) {
  const { data: levels } = useOperationLevels();
  return (
    <MacCard title={title} titleExtra={<span className="text-xs tabular-nums text-muted-foreground">{clusters.length}</span>} actions={actions} bodyPadding="p-0">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] table-fixed text-sm">
          <colgroup><col className="w-[26%]" /><col /><col /><col /><col /><col /><col className="w-32" /></colgroup>
          <thead>
            <tr>
              <th scope="col" className={SHEET_TH}>클러스터</th>
              <th scope="col" className={SHEET_TH}>단계</th>
              <th scope="col" className={TH_NUM} title="지금 단계 점검 항목 중 통과">통과</th>
              <th scope="col" className={TH_NUM}>실패</th>
              <th scope="col" className={TH_NUM}>경고</th>
              <th scope="col" className={TH_NUM} title="닫히지 않은 이슈">AI 진단</th>
              <th scope="col" className={TH_NUM}>최근 점검</th>
            </tr>
          </thead>
          {groupByLevel([...clusters].sort(bySeverity), levels).map(([lv, list]) => (
            <tbody key={lv}>
              <LevelHeadRow level={lv} count={list.length} cols={COLS} />
              {list.map((c) => {
                const { total, counts } = current(c);
                return (
                  <tr key={c.id}>
                    <th scope="row" className={cn(SHEET_TD, 'text-left font-normal')}>
                      <Link to={clusterHref(c.id, 'inspector')} className="block truncate font-semibold text-primary hover:underline">{c.name}</Link>
                    </th>
                    <td className={SHEET_TD}>{c.stage.toUpperCase()}</td>
                    <td className={NUM}>{formatNumber(counts.pass + counts.na)}/{formatNumber(total)}</td>
                    <td className={cn(NUM, counts.fail ? 'text-status-critical' : 'text-muted-foreground')}>{formatNumber(counts.fail)}</td>
                    <td className={cn(NUM, counts.warn ? 'text-status-warning' : 'text-muted-foreground')}>{formatNumber(counts.warn)}</td>
                    <td className={cn(NUM, !c.openFindings && 'text-muted-foreground')}>
                      {c.openFindings ? <Link to={clusterHref(c.id, 'ai-diagnose')} className="text-primary hover:underline">{formatNumber(c.openFindings)}</Link> : 0}
                    </td>
                    <td className={cn(NUM, 'text-muted-foreground')} title={c.lastRunAt ? formatDateTime(c.lastRunAt) : undefined}>
                      {c.lastRunAt ? formatRelativeTime(c.lastRunAt) : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      </div>
    </MacCard>
  );
}

export function InspectPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const q = useInspectOverview();
  const clusters = q.data ?? NONE;
  const { zone, scoped } = useZones(clusters);

  if (!params.has('zone') && clusters.length > 0) return <Navigate to={clusterHref([...clusters].sort(bySeverity)[0].id, 'inspector')} replace />;

  return (
    <PageShell density="hub" className="flex flex-col gap-4">
      <h1 className="sr-only">K8S 점검</h1>
      {q.isError && !q.data ? <EmptyState title="클러스터를 읽지 못했습니다" description={formatApiError(q.error)} action={{ label: '다시 시도', onClick: () => void q.refetch() }} />
        : q.isLoading ? <div className="h-64 animate-pulse rounded-xl bg-secondary" />
          : clusters.length === 0 ? <EmptyState title="등록된 클러스터 없음" action={{ label: '클러스터 등록', onClick: () => navigate('/cluster-manage') }} />
            : (
              <InspectClusterSheet title={zone ?? '전체 클러스터'} clusters={scoped} actions={(
                <button type="button" className={BTN_ICON} title="다시 읽기" aria-label="다시 읽기" disabled={q.isFetching}
                  onClick={() => void qc.invalidateQueries({ queryKey: ['lifecycle', 'overview'] })}>
                  <RefreshCw className={cn('h-4 w-4', q.isFetching && 'animate-spin')} aria-hidden="true" />
                </button>
              )} />
            )}
    </PageShell>
  );
}
