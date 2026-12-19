import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { opsCheckApi } from '@/services/api';
import type { ClusterCheckSummary } from '@/types';

export const opsCheckKeys = {
  summary: ['opsCheckSummary'] as const,
};

/**
 * 볼 수 있는 클러스터별 점검 탭 상태 요약(`GET /ops-checks/summary`) — 클러스터 상태 아이콘의 원천.
 * 사이드바·허브 헤더가 같은 쿼리 하나를 공유한다. 반환은 clusterId → 요약 Map.
 */
export function useClusterCheckSummaries(enabled = true) {
  const q = useQuery({
    queryKey: opsCheckKeys.summary,
    queryFn: async () => (await opsCheckApi.summary()).data,
    enabled,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
  const byId = useMemo(() => {
    const m = new Map<string, ClusterCheckSummary>();
    for (const row of q.data ?? []) m.set(row.clusterId, row);
    return m;
  }, [q.data]);
  return { ...q, byId };
}
