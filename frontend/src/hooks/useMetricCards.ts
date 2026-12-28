import { useQuery } from '@tanstack/react-query';
import { promqlApi } from '@/services/api';

export function useMetricCards() {
  return useQuery({
    queryKey: ['metricCards'],
    queryFn: async () => {
      const { data } = await promqlApi.getCards();
      return data?.data ?? [];
    },
    refetchInterval: 60000, // 1분마다
  });
}
