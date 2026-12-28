// 노드 허브 — 서버 상태(TanStack Query). 노드 상태는 30초마다 다시 읽는다(에이전트 보고·알람이 계속 바뀐다).
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { nodeHubApi } from '@/services/api';
import type { MaintenanceCreateInput } from '@/types';

const keys = {
  overview: (clusterId: string) => ['node-hub', 'overview', clusterId] as const,
  maintenance: (clusterId: string) => ['node-hub', 'maintenance', clusterId] as const,
};

export function useNodeOverview(clusterId: string) {
  return useQuery({
    queryKey: keys.overview(clusterId),
    queryFn: async () => (await nodeHubApi.overview(clusterId)).data,
    enabled: !!clusterId,
    refetchInterval: 30_000,
    placeholderData: keepPreviousData,
  });
}

/** K8S 목록 캐시를 건너뛰고 지금 다시 읽는다 — 결과를 같은 캐시 키에 넣는다. */
export function useRefreshNodeOverview(clusterId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => (await nodeHubApi.overview(clusterId, true)).data,
    onSuccess: (data) => qc.setQueryData(keys.overview(clusterId), data),
  });
}

export function useMaintenanceWindows(clusterId: string) {
  return useQuery({
    queryKey: keys.maintenance(clusterId),
    queryFn: async () => (await nodeHubApi.maintenance(clusterId)).data,
    enabled: !!clusterId,
    refetchInterval: 60_000,
  });
}

function useInvalidateNodeHub(clusterId: string) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: keys.overview(clusterId) });
    void qc.invalidateQueries({ queryKey: keys.maintenance(clusterId) });
  };
}

export function useStartMaintenance(clusterId: string) {
  const invalidate = useInvalidateNodeHub(clusterId);
  return useMutation({
    mutationFn: async (body: MaintenanceCreateInput) => (await nodeHubApi.startMaintenance(clusterId, body)).data,
    onSuccess: invalidate,
  });
}

export function useEndMaintenance(clusterId: string) {
  const invalidate = useInvalidateNodeHub(clusterId);
  return useMutation({
    mutationFn: async (windowId: string) => (await nodeHubApi.endMaintenance(clusterId, windowId)).data,
    onSuccess: invalidate,
  });
}
