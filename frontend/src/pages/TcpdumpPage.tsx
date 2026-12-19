import { useEffect, useState } from 'react';
import { Radio } from 'lucide-react';
import { ClusterSidebar, SelectClusterEmptyState, ErrorState, PageShell } from '@/components/common';
import { PageHeader } from '@/components/common/PageHeader';
import { TcpdumpPanel } from '@/components/tcpdump/TcpdumpPanel';
import { useClusters } from '@/hooks/useCluster';
import { useRunLog } from '@/hooks/useRunLog';
import { useTerminalEnvSync } from '@/hooks/useTerminalEnvSync';
import { useK8sHub } from '@/lib/k8sHub';
import type { Cluster } from '@/types';

const EMPTY_CLUSTERS: Cluster[] = [];

/** 노드에서 tcpdump 1회 캡처 — 옛 「패킷 흐름 분석」의 tcpdump 탭을 떼어 낸 콘솔(D-269). */
export function TcpdumpPage() {
  const clustersQ = useClusters();
  const clusters = clustersQ.data ?? EMPTY_CLUSTERS;
  const [localClusterId, setClusterId] = useState('');
  // K8S 허브 안에서는 허브가 고른 클러스터가 우선.
  const hub = useK8sHub();
  const clusterId = hub ? hub.clusterId : localClusterId;
  useEffect(() => {
    if (hub || localClusterId || clusters.length === 0) return;
    setClusterId(clusters[0].id);
  }, [hub, clusters, localClusterId]);
  useTerminalEnvSync(clusters, clusterId || null);
  const runLog = useRunLog();

  return (
    <div className="app-min-h-screen bg-background">
      <PageShell density="console" className="flex gap-3">
        <ClusterSidebar
          clusters={clusters}
          selectedId={clusterId || null}
          onSelect={(id) => setClusterId(id ?? '')}
          iconOnly
        />
        <div className="flex-1 min-w-0">
          <PageHeader className="mb-5" icon={Radio} title="tcpdump" />
          {clustersQ.isError && clusters.length === 0 ? (
            <ErrorState
              error={clustersQ.error}
              title="클러스터 목록을 불러오지 못했습니다"
              onRetry={() => { void clustersQ.refetch(); }}
            />
          ) : clusterId ? (
            <TcpdumpPanel clusterId={clusterId} runLog={runLog} />
          ) : (
            <SelectClusterEmptyState />
          )}
        </div>
      </PageShell>
    </div>
  );
}
