import { useQuery } from '@tanstack/react-query';
import { lifecycleApi } from '@/services/api';

/** K8S 점검 클러스터 목록 — 클러스터별 단계·인스펙터 결과·AI 진단 이슈 수. */
export function useInspectOverview() {
  return useQuery({
    queryKey: ['lifecycle', 'overview'],
    queryFn: async () => (await lifecycleApi.overview()).data.clusters,
    refetchInterval: 60_000,
  });
}
