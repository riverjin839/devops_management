// DevOps Manager 홈 — 서버 상태(TanStack Query). 집계는 60초, 차트는 시간창마다 따로 캐시한다.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { managerApi } from '@/services/api';
import type { ManagerChartDef } from '@/types';

const keys = {
  overview: ['manager', 'overview'] as const,
  charts: (range: string) => ['manager', 'charts', range] as const,
  settings: ['manager', 'settings'] as const,
};

export function useManagerOverview() {
  return useQuery({
    queryKey: keys.overview,
    queryFn: async () => (await managerApi.overview()).data,
    refetchInterval: 60_000,
    placeholderData: keepPreviousData,
  });
}

export function useManagerCharts(range: string, enabled = true) {
  return useQuery({
    queryKey: keys.charts(range),
    queryFn: async () => (await managerApi.charts(range)).data,
    enabled,
    refetchInterval: 60_000,
    placeholderData: keepPreviousData,
  });
}

export function useManagerSettings(enabled = true) {
  return useQuery({ queryKey: keys.settings, queryFn: async () => (await managerApi.settings()).data, enabled });
}

export function useSaveManagerSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (charts: ManagerChartDef[]) => (await managerApi.saveSettings(charts)).data,
    onSuccess: (data) => {
      qc.setQueryData(keys.settings, data);
      void qc.invalidateQueries({ queryKey: ['manager', 'charts'] });
    },
  });
}
