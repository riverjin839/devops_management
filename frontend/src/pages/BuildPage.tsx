// K8S 구축(`/build`) — 구축에 등록한 클러스터와 마지막 작업, 그리고 부하 테스트 현황과 합격 기준(`?tab=bench`), Kubespray·컴포넌트 버전(`?tab=versions`), 설정(`?tab=settings`). 클러스터 화면은 `/build/clusters/:id`.
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { EmptyState, ErrorState, LoadingState, PageShell, PageTabs } from '@/components/common';
import { RegisterDialog, SettingsTab, VersionsTab } from '@/components/cluster-build';
import { STATUS_LABEL, isBad, target } from '@/components/cluster-build/buildMeta';
import { ClustersTab, LoadTestSettings } from '@/components/load-test';
import { clusterBench } from '@/components/load-test/benchMeta';
import { BTN, BTN_PRIMARY } from '@/components/manager/shared';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { isLive, useBuildClusters, useBuildSettings } from '@/hooks/useClusterBuild';
import { useBenchClusters } from '@/hooks/useLoadTest';
import { useCanOperate } from '@/hooks/useCanOperate';
import { pickParam, useUrlParams } from '@/hooks/useUrlParams';
import { BUILD_NEW, buildHref } from '@/lib/clusterHref';
import { cn, formatNumber, formatRelativeTime } from '@/lib/utils';
import type { BuildClusterRow } from '@/types';

const TABS = [{ id: 'clusters', label: '클러스터' }, { id: 'bench', label: '부하 테스트' }, { id: 'versions', label: '버전' }, { id: 'settings', label: '설정' }] as const;
const IDS = ['clusters', 'bench', 'versions', 'settings'] as const;
const rank = (c: BuildClusterRow) => (isBad(c.lastRun?.status) ? 0 : isLive(c.lastRun?.status) ? 1 : 2);

function Clusters({ onNew, onSettings }: { onNew: () => void; onSettings: () => void }) {
  const q = useBuildClusters();
  const settings = useBuildSettings().data;
  const tests = useBenchClusters();
  if (q.isError && !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data || !settings) return <LoadingState />;
  const bench = new Map((tests.data?.items ?? []).map((c) => [c.clusterId, clusterBench(c)]));
  const rows = [...q.data.items].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  if (!settings.configured) return <EmptyState title="GitLab 연결 전" action={{ label: '설정', onClick: onSettings }} />;
  if (rows.length === 0) return <EmptyState title="등록된 클러스터 없음" action={{ label: '신규 구축', onClick: onNew }} />;
  return (
    <MacCard title="클러스터" titleExtra={<span className="text-xs tabular-nums text-muted-foreground">{formatNumber(rows.length)}</span>} bodyPadding="p-0">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-sm">
          <thead><tr>{['클러스터', 'Kubespray', '브랜치', '마지막 작업', '대상', '상태', '부하 테스트'].map((h) => <th key={h} scope="col" className={SHEET_TH}>{h}</th>)}<th scope="col" className={cn(SHEET_TH, 'text-right')}>시각</th></tr></thead>
          <tbody>{rows.map((c) => {
            const r = c.lastRun;
            const b = bench.get(c.clusterId);
            return (
              <tr key={c.clusterId} className="relative">
                <td className={SHEET_TD}><Link className="font-semibold text-primary after:absolute after:inset-0 hover:underline" to={buildHref(c.clusterId)}>{c.name}</Link></td>
                <td className={SHEET_TD}>{c.kubesprayVersion}</td>
                <td className={SHEET_TD}>{c.branch}</td>
                <td className={SHEET_TD}>{r ? `${r.kindLabel} #${r.seq}` : '—'}</td>
                <td className={SHEET_TD}>{r ? target(r) : '—'}</td>
                <td className={cn(SHEET_TD, isBad(r?.status) && 'text-status-critical', isLive(r?.status) && 'font-semibold')}>{r ? STATUS_LABEL[r.status] : c.preparing ? '설치 전' : '—'}</td>
                <td className={cn(SHEET_TD, b?.state === 'bad' && 'font-semibold text-status-critical')}>{b?.text ?? '—'}</td>
                <td className={cn(SHEET_TD, 'text-right tabular-nums text-muted-foreground')}>{r ? formatRelativeTime(r.finishedAt ?? r.startedAt ?? r.createdAt) : '—'}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
    </MacCard>
  );
}

export function BuildPage() {
  const [params, setParams] = useUrlParams({ tab: 'clusters', view: 'status' });
  // 합격 기준이 따로 탭이던 때의 주소(`?tab=criteria`)도 연다
  const old = params.tab === 'criteria';
  const tab = old ? 'bench' : pickParam(params.tab, IDS, 'clusters');
  const [open, setOpen] = useState(false);
  const list = useBuildClusters().data;
  const settings = useBuildSettings();
  const { canOperate, withHint } = useCanOperate();
  const navigate = useNavigate();
  const off = !canOperate || !settings.data?.configured;
  const hint = (t: string) => (settings.data?.configured ? withHint(t) : '먼저 설정에서 GitLab 을 연결하세요');
  return (
    <PageShell density="hub" className="flex flex-col gap-4">
      <h1 className="sr-only">K8S 구축</h1>
      <PageTabs label="K8S 구축" tabs={TABS} value={tab} onChange={(t) => setParams({ tab: t, view: null })} actions={(
        <div className="mb-1.5 flex items-center gap-3">
          {tab === 'clusters' && (
            <>
              <button type="button" className={BTN} disabled={off} title={hint('Kubespray 로 설치해 이미 쓰고 있는 클러스터')} onClick={() => setOpen(true)}>기존 클러스터 등록</button>
              <button type="button" className={BTN_PRIMARY} disabled={off} title={hint('노드를 골라 새 K8S 를 구축')} onClick={() => navigate(BUILD_NEW)}><Plus className="h-4 w-4" aria-hidden />신규 구축</button>
            </>
          )}
        </div>
      )} />
      {tab === 'clusters' ? <Clusters onNew={() => navigate(BUILD_NEW)} onSettings={() => setParams({ tab: 'settings' })} />
        : tab === 'bench' ? <ClustersTab view={old || params.view === 'criteria' ? 'criteria' : 'status'} onView={(v) => setParams({ tab: 'bench', view: v })} />
        : tab === 'versions' && settings.data ? <VersionsTab settings={settings.data} /> : settings.isError ? <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />
          : settings.data ? <><SettingsTab settings={settings.data} /><LoadTestSettings /></> : <LoadingState />}
      {open && <RegisterDialog existing={list?.unregistered ?? []} onClose={() => setOpen(false)} />}
    </PageShell>
  );
}
