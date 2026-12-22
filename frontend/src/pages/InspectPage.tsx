// K8S 점검(`/inspect`) — 탭: 점검 현황(지역 목록 → 고른 지역 `?zone=` 의 클러스터 시트) / 히트맵 / 점검 항목(관리자).
// 현황의 수는 지금 단계(DAY) 그룹의 인스펙터 저장 결과다(`GET /lifecycle/overview` — 새로 점검하지 않는다).
import { useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { cn, formatApiError, formatDateTime, formatRelativeTime } from '@/lib/utils';
import { clusterHref } from '@/lib/clusterHref';
import { EmptyState } from '@/components/common/EmptyState';
import { PageShell } from '@/components/common/PageShell';
import { PageTabs } from '@/components/common/PageTabs';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { LevelHeadRow, ZoneSheet, type ZoneStat } from '@/components/manager';
import { BTN_ICON, groupByLevel } from '@/components/manager/shared';
import { useInspectOverview } from '@/hooks/useInspectOverview';
import { useNavCatalog } from '@/hooks/useNavCatalog';
import { useOperationLevels } from '@/hooks/useOperationLevels';
import { useZones } from '@/hooks/useZones';
import { useAuthStore } from '@/stores/authStore';
import type { InspectClusterRow } from '@/types';
import { CheckHeatmapPage } from './CheckHeatmapPage';
import { DeepCheckSettingsPage } from './DeepCheckSettings';

type Tab = 'status' | 'heatmap' | 'items';
const NONE: InspectClusterRow[] = [];
const COLS = 7;
const NUM = cn(SHEET_TD, 'text-right tabular-nums');
const TH_NUM = cn(SHEET_TH, 'text-right');

const current = (c: InspectClusterRow) => c.stages[c.stage];
const bySeverity = (a: InspectClusterRow, b: InspectClusterRow) =>
  current(b).counts.fail - current(a).counts.fail || current(b).counts.warn - current(a).counts.warn || a.name.localeCompare(b.name);

function zoneStat(list: InspectClusterRow[]): ZoneStat {
  const last = list.reduce<string | null>((max, c) => (c.lastRunAt && (!max || c.lastRunAt > max) ? c.lastRunAt : max), null);
  return {
    bad: list.reduce((n, c) => n + current(c).counts.fail, 0),
    warn: list.reduce((n, c) => n + current(c).counts.warn, 0),
    problems: [...list].sort(bySeverity).filter((c) => current(c).counts.fail + current(c).counts.warn > 0).map((c) => c.name),
    last: last ? formatRelativeTime(last) : '—',
  };
}

function InspectClusterSheet({ clusters }: { clusters: InspectClusterRow[] }) {
  const { data: levels } = useOperationLevels();
  return (
    <MacCard title="클러스터" titleExtra={<span className="text-xs tabular-nums text-muted-foreground">{clusters.length}</span>} bodyPadding="p-0">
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
                    <td className={NUM}>{counts.pass + counts.na}/{total}</td>
                    <td className={cn(NUM, counts.fail ? 'text-status-critical' : 'text-muted-foreground')}>{counts.fail}</td>
                    <td className={cn(NUM, counts.warn ? 'text-status-warning' : 'text-muted-foreground')}>{counts.warn}</td>
                    <td className={cn(NUM, !c.openFindings && 'text-muted-foreground')}>
                      {c.openFindings ? <Link to={clusterHref(c.id, 'ai-diagnose')} className="text-primary hover:underline">{c.openFindings}</Link> : 0}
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
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const { featureAllowed } = useNavCatalog();
  const [params, setParams] = useSearchParams();
  const q = useInspectOverview();
  const clusters = q.data ?? NONE;
  const { groups, step, scoped } = useZones(clusters);

  const tabs: { id: Tab; label: string }[] = [{ id: 'status', label: '점검 현황' }];
  if (featureAllowed('/check-heatmap')) tabs.push({ id: 'heatmap', label: '히트맵' });
  if (isAdmin) tabs.push({ id: 'items', label: '점검 항목' });
  const tab = tabs.find((t) => t.id === params.get('tab'))?.id ?? 'status';
  const setTab = (t: Tab) => {
    const next = new URLSearchParams(params);
    if (t === 'status') next.delete('tab'); else next.set('tab', t);
    setParams(next, { replace: true });
  };

  return (
    <PageShell density="hub" className="flex flex-col gap-4">
      <h1 className="sr-only">K8S 점검</h1>
      <PageTabs<Tab> label="K8S 점검 보기" tabs={tabs} value={tab} onChange={setTab}
        actions={tab === 'status' && (
          <button type="button" className={cn(BTN_ICON, 'mb-1 shrink-0')} title="다시 읽기" aria-label="다시 읽기" disabled={q.isFetching}
            onClick={() => void qc.invalidateQueries({ queryKey: ['lifecycle', 'overview'] })}>
            <RefreshCw className={cn('h-4 w-4', q.isFetching && 'animate-spin')} aria-hidden="true" />
          </button>
        )} />
      {tab === 'heatmap' ? <CheckHeatmapPage />
        : tab === 'items' ? <DeepCheckSettingsPage />
          : q.isError && !q.data ? <EmptyState title="점검 현황을 읽지 못했습니다" description={formatApiError(q.error)} action={{ label: '다시 시도', onClick: () => void q.refetch() }} />
            : q.isLoading ? <div className="h-64 animate-pulse rounded-xl bg-secondary" />
              : clusters.length === 0 ? <EmptyState title="등록된 클러스터 없음" action={{ label: '클러스터 등록', onClick: () => navigate('/cluster-manage') }} />
                : step ? <ZoneSheet mode="check" groups={groups} stat={zoneStat} />
                  : <InspectClusterSheet clusters={scoped} />}
    </PageShell>
  );
}
