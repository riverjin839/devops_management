// K8S 인젝터 — 클러스터를 바꾸는 작업(백업·재시작·exec)을 등록·실행한다(`/injector?scope=run|jobs|schedule|exec`).
// 조회 점검은 K8S 인스펙터가 맡는다. 사전·사후 확인만 인스펙터 항목을 빌려 쓴다.
import { useState } from 'react';
import { Syringe } from 'lucide-react';
import { ClusterSidebar, LoadingState, PageShell, SegTabs, SelectClusterEmptyState } from '@/components/common';
import { PageHeader } from '@/components/common/PageHeader';
import { ExecutorsTab } from '@/components/k8s-injector/ExecutorsTab';
import { JobsTab } from '@/components/k8s-injector/JobsTab';
import { RunTab } from '@/components/k8s-injector/RunTab';
import { ScheduleTab } from '@/components/k8s-injector/ScheduleTab';
import { useClusters } from '@/hooks/useCluster';
import { pickParam, useUrlParams } from '@/hooks/useUrlParams';

const SCOPES = ['run', 'jobs', 'schedule', 'exec'] as const;
type Scope = (typeof SCOPES)[number];

export function K8sInjectorPage() {
  const { data: clusters = [], isLoading } = useClusters();
  const [selected, setSelected] = useState('');
  const clusterId = selected || clusters[0]?.id || '';
  const clusterName = clusters.find((c) => c.id === clusterId)?.name ?? '';
  const [params, setParams] = useUrlParams({ scope: 'run' });
  const scope: Scope = pickParam(params.scope, SCOPES, 'run');

  const body = () => {
    switch (scope) {
      case 'jobs': return <JobsTab clusterId={clusterId} />;
      case 'schedule': return <ScheduleTab clusterId={clusterId} />;
      case 'exec': return <ExecutorsTab clusterId={clusterId} />;
      default: return <RunTab clusterId={clusterId} clusterName={clusterName} />;
    }
  };

  return (
    <div className="app-min-h-screen bg-background">
      <PageShell density="console" className="flex gap-3">
        <ClusterSidebar clusters={clusters} selectedId={clusterId || null} onSelect={(id) => setSelected(id ?? '')} iconOnly />
        <div className="min-w-0 flex-1">
          <PageHeader className="mb-3" icon={Syringe} title="K8S 인젝터"
            titleExtra={clusterName ? <span className="text-sm font-medium" title="클러스터를 바꾸는 작업 — 조회 점검은 K8S 인스펙터">— {clusterName}</span> : undefined}
            actions={(
              <SegTabs mode="tabs" label="인젝터 보기" value={scope} onChange={(v) => setParams({ scope: v === 'run' ? null : v })} size="md"
                options={[['run', '실행'], ['jobs', '작업'], ['schedule', '정기 실행'], ['exec', 'EXECUTOR']] as const} />
            )} />
          {isLoading && !clusterId ? <LoadingState /> : !clusterId ? <SelectClusterEmptyState /> : <div key={clusterId}>{body()}</div>}
        </div>
      </PageShell>
    </div>
  );
}
