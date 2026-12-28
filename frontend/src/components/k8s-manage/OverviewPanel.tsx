import { AlertTriangle } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { MacCard } from '@/components/ui/MacCard';
import { SkeletonCard, StatTile, StatTileRow } from '@/components/common';
import { k8sResourcesApi } from '@/services/api';
import { errMsg } from './k8sManageHelpers';
import { formatNumber } from '@/lib/utils';

// ── 개요 패널 ─────────────────────────────────────────────────────────────────
export function OverviewPanel({ clusterId }: { clusterId: string }) {
  const nodes = useQuery({
    queryKey: ['k8s-mng-list', clusterId, 'nodes', ''],
    queryFn: async () => (await k8sResourcesApi.list(clusterId, 'nodes')).data,
    enabled: !!clusterId,
  });
  const namespaces = useQuery({
    queryKey: ['k8s-mng-list', clusterId, 'namespaces', ''],
    queryFn: async () => (await k8sResourcesApi.list(clusterId, 'namespaces')).data,
    enabled: !!clusterId,
  });
  const nodeItems = nodes.data?.items ?? [];
  const readyNodes = nodeItems.filter((n) => (n.summary || '').startsWith('Ready')).length;

  // 조회 실패 시 — "노드 0·상태 점검" 위장 대신 명시적 에러 배너
  if (nodes.isError || namespaces.isError) {
    return (
      <MacCard title="클러스터 리소스 개요">
        <div className="flex items-center gap-2 p-4 text-sm text-status-critical">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" />
          조회 실패: {errMsg(nodes.error ?? namespaces.error)}
        </div>
      </MacCard>
    );
  }
  // 로딩 중 — 실제 3-스탯 그리드 구조를 흉내낸 skeleton (레이아웃 시프트 최소화)
  if (nodes.isLoading || namespaces.isLoading) {
    return (
      <StatTileRow>
        {[...Array(3)].map((_, i) => <SkeletonCard key={i} className="rounded-xl" />)}
      </StatTileRow>
    );
  }

  const healthy = readyNodes === nodeItems.length && nodeItems.length > 0;
  return (
    <StatTileRow>
      <StatTile label="노드" value={nodeItems.length} hint={`Ready ${formatNumber(readyNodes)} / ${formatNumber(nodeItems.length)}`} />
      <StatTile label="네임스페이스" value={namespaces.data?.items.length ?? '—'} />
      <StatTile label="상태" value={healthy ? '정상' : '점검 필요'} tone={healthy ? undefined : 'warning'} />
    </StatTileRow>
  );
}
