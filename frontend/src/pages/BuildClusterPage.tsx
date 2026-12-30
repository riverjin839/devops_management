// K8S 구축 ▸ 클러스터(`/build/clusters/:clusterId`) — 진행·업그레이드 영향·구성·테스트·이력.
// `?run=` 이면 지난 작업을, `?bench=`·`?suite=` 이면 부하 테스트의 결과를 연다.
// 업그레이드 영향은 K8S API 만 읽어 구축에 등록하지 않은 클러스터에서도 보인다(D-366).
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { isAxiosError } from 'axios';
import { useParams } from 'react-router-dom';
import { EmptyState, ErrorState, LoadingState, PageShell, PageTabs } from '@/components/common';
import { ConfigTab, HistoryTab, ModeTabs, RegisterDialog, RunTab, UpgradeTab } from '@/components/cluster-build';
import { LoadTestTab } from '@/components/load-test';
import { TOPBAR_CLUSTER_SLOT_ID } from '@/components/layout/AppTopBar';
import { useBuildCluster, useBuildClusters, useBuildRuns } from '@/hooks/useClusterBuild';
import { pickParam, useUrlParams } from '@/hooks/useUrlParams';
import { MODE_DEFAULT_VIEW, clusterHref } from '@/lib/clusterHref';

const TABS = [
  { id: 'run', label: '진행' }, { id: 'upgrade', label: '업그레이드 영향' }, { id: 'config', label: '구성' },
  { id: 'bench', label: '부하 테스트' }, { id: 'history', label: '이력' },
] as const;
const IDS = ['run', 'upgrade', 'config', 'bench', 'history'] as const;
/** 설치 전에는 읽거나 테스트할 클러스터가 없다 */
const needsCluster = (id: string) => id === 'upgrade' || id === 'bench';

function Registered({ clusterId }: { clusterId: string }) {
  const [params, setParams] = useUrlParams({ tab: 'run', run: '', bench: '', suite: '', ask: '' });
  const wanted = pickParam(params.tab, IDS, 'run');
  const build = useBuildCluster(clusterId);
  const runs = useBuildRuns(clusterId);
  if (build.isError || runs.isError) return <ErrorState error={build.error ?? runs.error} onRetry={() => { void build.refetch(); void runs.refetch(); }} />;
  if (!build.data || !runs.data) return <LoadingState />;
  const { preparing } = build.data;
  const tab = preparing && needsCluster(wanted) ? 'run' : wanted;
  return (
    <>
      <h1 className="sr-only">K8S 구축 — {build.data.name}</h1>
      <PageTabs label={build.data.name} tabs={preparing ? TABS.filter((t) => !needsCluster(t.id)) : TABS} value={tab} onChange={(t) => setParams({ tab: t, run: null, bench: null, suite: null, ask: null })} />
      {tab === 'run' ? <RunTab build={build.data} runId={params.run || null} latest={runs.data[0]?.id ?? null} />
        : tab === 'upgrade' ? <UpgradeTab clusterId={clusterId} />
        : tab === 'config' ? <ConfigTab build={build.data} />
        : tab === 'bench' ? <LoadTestTab clusterId={clusterId} view={params} onView={(v) => setParams({ tab: 'bench', ...v })} />
        : <HistoryTab clusterId={clusterId} />}
    </>
  );
}

function Unregistered({ clusterId, name, onRegister }: { clusterId: string; name: string; onRegister: () => void }) {
  const [params, setParams] = useUrlParams({ tab: 'run' });
  const tab = pickParam(params.tab, ['run', 'upgrade'] as const, 'run');
  return (
    <>
      <h1 className="sr-only">K8S 구축 — {name}</h1>
      <PageTabs label={name} tabs={TABS.filter((t) => t.id === 'run' || t.id === 'upgrade')} value={tab} onChange={(t) => setParams({ tab: t })} />
      {tab === 'upgrade' ? <UpgradeTab clusterId={clusterId} />
        : <EmptyState title="구축에 등록하지 않은 클러스터" action={{ label: '기존 클러스터 등록', onClick: onRegister }} />}
    </>
  );
}

export function BuildClusterPage() {
  const { clusterId = '' } = useParams<{ clusterId: string }>();
  const build = useBuildCluster(clusterId);
  const unregistered = useBuildClusters().data?.unregistered ?? [];
  const [open, setOpen] = useState(false);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => { setSlot(document.getElementById(TOPBAR_CLUSTER_SLOT_ID)); }, []);
  const known = unregistered.find((c) => c.id === clusterId);
  const missing = isAxiosError(build.error) && build.error.response?.status === 404;
  return (
    <PageShell density="hub" className="flex flex-col gap-3">
      {/* 설치 전 클러스터는 운영·점검 화면에 볼 것이 없다 */}
      {slot && !build.data?.preparing && createPortal(
        <ModeTabs clusterId={clusterId} value="build" hrefs={{ ops: clusterHref(clusterId, MODE_DEFAULT_VIEW.ops), check: clusterHref(clusterId, MODE_DEFAULT_VIEW.check) }} />, slot)}
      {!missing ? <Registered key={clusterId} clusterId={clusterId} />
        : known ? <Unregistered key={clusterId} clusterId={clusterId} name={known.name} onRegister={() => setOpen(true)} />
        : <EmptyState title="구축에 등록하지 않은 클러스터" />}
      {open && <RegisterDialog existing={unregistered} clusterId={clusterId} onClose={() => setOpen(false)} />}
    </PageShell>
  );
}
