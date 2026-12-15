// 클러스터 라이프사이클(Day 0~3) 개요 — 단계별 수는 K8S 인스펙터 DAY 그룹 결과로 센다.
import { useQuery } from '@tanstack/react-query';
import { lifecycleApi } from '@/services/api';

export const lifecycleKeys = {
  overview: ['lifecycle', 'overview'] as const,
};

export function useLifecycleOverview() {
  return useQuery({
    queryKey: lifecycleKeys.overview,
    queryFn: async () => (await lifecycleApi.overview()).data,
    staleTime: 30_000,
  });
}
