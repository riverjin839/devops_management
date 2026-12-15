import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { chartMakerApi } from '@/services/api';

export function useChartMakerMeta() {
  return useQuery({ queryKey: ['chart-maker', 'meta'], queryFn: chartMakerApi.meta, staleTime: 60_000 });
}

export function useChartMakerList() {
  return useQuery({ queryKey: ['chart-maker', 'charts'], queryFn: () => chartMakerApi.list() });
}

/** 편집기는 차트를 한 번 읽어 자체 상태로 들고 간다 — 창 포커스마다 다시 읽어 편집 중 내용을 덮지 않게. */
export function useChartMakerChart(id: string | undefined) {
  return useQuery({
    queryKey: ['chart-maker', 'chart', id],
    queryFn: () => chartMakerApi.get(id as string),
    enabled: !!id,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

export function useDeleteChartMakerChart() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => chartMakerApi.remove(id),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['chart-maker', 'charts'] }); },
  });
}
