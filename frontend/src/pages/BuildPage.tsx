// K8S 구축(`/build`) — 구축에 등록한 클러스터와 마지막 작업, 그리고 부하 시험 합격 기준(`?tab=criteria`), 설정(`?tab=settings`). 클러스터 화면은 `/build/clusters/:id`.
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState, ErrorState, LoadingState, ManualLink, PageShell, PageTabs } from '@/components/common';
import { RegisterDialog, SettingsTab } from '@/components/cluster-build';
import { STATUS_LABEL, isBad, target } from '@/components/cluster-build/buildMeta';
import { CriteriaTab, LoadTestSettings } from '@/components/load-test';
import { BTN_PRIMARY } from '@/components/manager/shared';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { isLive, useBuildClusters, useBuildSettings } from '@/hooks/useClusterBuild';
import { useCanOperate } from '@/hooks/useCanOperate';
import { pickParam, useUrlParams } from '@/hooks/useUrlParams';
import { buildHref } from '@/lib/clusterHref';
import { cn, formatNumber, formatRelativeTime } from '@/lib/utils';
import type { BuildClusterRow } from '@/types';

const TABS = [{ id: 'clusters', label: '클러스터' }, { id: 'criteria', label: '합격 기준' }, { id: 'settings', label: '설정' }] as const;
const IDS = ['clusters', 'criteria', 'settings'] as const;
const rank = (c: BuildClusterRow) => (isBad(c.lastRun?.status) ? 0 : isLive(c.lastRun?.status) ? 1 : 2);

function Clusters({ onRegister, onSettings }: { onRegister: () => void; onSettings: () => void }) {
  const q = useBuildClusters();
  const settings = useBuildSettings().data;
  if (q.isError && !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data || !settings) return <LoadingState />;
  const rows = [...q.data.items].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  if (!settings.configured) return <EmptyState title="GitLab 연결 전" action={{ label: '설정', onClick: onSettings }} />;
  if (rows.length === 0) return <EmptyState title="등록된 클러스터 없음" action={{ label: '구축 등록', onClick: onRegister }} />;
  return (
    <MacCard title="클러스터" titleExtra={<span className="text-xs tabular-nums text-muted-foreground">{formatNumber(rows.length)}</span>} bodyPadding="p-0">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead><tr>{['클러스터', 'Kubespray', '브랜치', '마지막 작업', '대상', '상태'].map((h) => <th key={h} scope="col" className={SHEET_TH}>{h}</th>)}<th scope="col" className={cn(SHEET_TH, 'text-right')}>시각</th></tr></thead>
          <tbody>{rows.map((c) => {
            const r = c.lastRun;
            return (
              <tr key={c.clusterId} className="relative">
                <td className={SHEET_TD}><Link className="font-semibold text-primary after:absolute after:inset-0 hover:underline" to={buildHref(c.clusterId)}>{c.name}</Link></td>
                <td className={SHEET_TD}>{c.kubesprayVersion}</td>
                <td className={SHEET_TD}>{c.branch}</td>
                <td className={SHEET_TD}>{r ? `${r.kindLabel} #${r.seq}` : '—'}</td>
                <td className={SHEET_TD}>{r ? target(r) : '—'}</td>
                <td className={cn(SHEET_TD, isBad(r?.status) && 'text-status-critical', isLive(r?.status) && 'font-semibold')}>{r ? STATUS_LABEL[r.status] : c.preparing ? '설치 전' : '—'}</td>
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
  const [params, setParams] = useUrlParams({ tab: 'clusters' });
  const tab = pickParam(params.tab, IDS, 'clusters');
  const [open, setOpen] = useState(false);
  const list = useBuildClusters().data;
  const settings = useBuildSettings();
  const { canOperate, withHint } = useCanOperate();
  return (
    <PageShell density="hub" className="flex flex-col gap-4">
      <h1 className="sr-only">K8S 구축</h1>
      <PageTabs label="K8S 구축" tabs={TABS} value={tab} onChange={(t) => setParams({ tab: t })} actions={(
        <div className="mb-1.5 flex items-center gap-3">
          <ManualLink topic="cluster-build" />
          {tab === 'clusters' && <button type="button" className={BTN_PRIMARY} disabled={!canOperate || !settings.data?.configured} title={settings.data?.configured ? withHint('구축할 클러스터를 등록') : '먼저 설정에서 GitLab 을 연결하세요'} onClick={() => setOpen(true)}>
          <Plus className="h-4 w-4" aria-hidden />구축 등록</button>}
        </div>
      )} />
      {tab === 'clusters' ? <Clusters onRegister={() => setOpen(true)} onSettings={() => setParams({ tab: 'settings' })} />
        : tab === 'criteria' ? <CriteriaTab /> : settings.isError ? <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />
          : settings.data ? <><SettingsTab key={JSON.stringify(settings.data)} settings={settings.data} /><LoadTestSettings /></> : <LoadingState />}
      {open && <RegisterDialog existing={list?.unregistered ?? []} onClose={() => setOpen(false)} />}
    </PageShell>
  );
}
