import { useQuery, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { clustersApi, healthApi } from '@/services/api';
import { useClusterStore } from '@/stores/clusterStore';
import { Cluster, ClusterManageUpdate } from '@/types';
import { parseUTC } from '@/lib/utils';

// Query Keys
export const queryKeys = {
  clusters: ['clusters'] as const,
  cluster: (id: string) => ['clusters', id] as const,
  addons: (clusterId: string) => ['addons', clusterId] as const,
  summary: ['summary'] as const,
  logs: (clusterId?: string) => ['logs', clusterId] as const,
  kubeconfig: (id: string) => ['kubeconfig', id] as const,
};

// Clusters
export function useClusters() {
  const { setClusters } = useClusterStore();

  return useQuery({
    queryKey: queryKeys.clusters,
    queryFn: async () => {
      const { data } = await clustersApi.getAll();
      // 사용자 지정 seq 우선, 동률은 createdAt 으로 안정 정렬.
      const clusters = (data?.data ?? []).sort((a, b) => {
        const sa = a.seq ?? 1000;
        const sb = b.seq ?? 1000;
        if (sa !== sb) return sa - sb;
        return parseUTC(a.createdAt).getTime() - parseUTC(b.createdAt).getTime();
      });
      setClusters(clusters);
      return clusters;
    },
    refetchInterval: 30000, // 30초마다 자동 리페치
  });
}

export function useCluster(id: string) {
  return useQuery({
    queryKey: queryKeys.cluster(id),
    queryFn: async () => {
      const { data } = await clustersApi.getById(id);
      return data.data;
    },
    enabled: !!id,
  });
}

/** 클러스터 목록과, 클러스터 이름·지역·운영 레벨을 싣는 집계(K8S 운영·점검·지역 목록)를 함께 다시 읽는다. */
export function invalidateClusterViews(qc: QueryClient) {
  for (const queryKey of [queryKeys.clusters, ['manager'], ['lifecycle', 'overview'], ['ui-settings', 'cluster-regions']]) {
    void qc.invalidateQueries({ queryKey });
  }
}

// Create Cluster
export function useCreateCluster() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: Partial<Cluster> & { kubeconfigContent?: string; skipConnectivityCheck?: boolean }) =>
      clustersApi.create(data),
    onSuccess: () => {
      invalidateClusterViews(queryClient);
    },
  });
}

// Kubeconfig
export function useKubeconfig(clusterId: string) {
  return useQuery({
    queryKey: queryKeys.kubeconfig(clusterId),
    queryFn: async () => {
      const { data } = await clustersApi.getKubeconfig(clusterId);
      return data;
    },
    enabled: !!clusterId,
    retry: false,
  });
}

export function useUpdateKubeconfig() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, content }: { id: string; content: string }) =>
      clustersApi.updateKubeconfig(id, content),
    onSuccess: (_, { id }) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.kubeconfig(id) });
      queryClient.invalidateQueries({ queryKey: queryKeys.cluster(id) });
      queryClient.invalidateQueries({ queryKey: queryKeys.clusters });
    },
  });
}

// Update Cluster
export function useUpdateCluster() {
  const queryClient = useQueryClient();

  return useMutation({
    // 값 해제는 `null` 전송이 필요하므로 `ClusterManageUpdate`(null 허용)도 받는다 (D-041).
    // 에러 고지는 호출부 책임 — SettingsPage 등이 자체 인라인 에러를 쓰므로 훅 공통 토스트는 두지 않는다.
    mutationFn: ({ id, data }: { id: string; data: Partial<Cluster> | ClusterManageUpdate }) =>
      clustersApi.update(id, data),
    onSuccess: (_, { id }) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.cluster(id) });
      invalidateClusterViews(queryClient);
    },
  });
}

// Delete Cluster
export function useDeleteCluster() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => clustersApi.delete(id),
    onSuccess: () => {
      invalidateClusterViews(queryClient);
    },
  });
}

// Summary
export function useSummary() {
  const { setSummary } = useClusterStore();

  return useQuery({
    queryKey: queryKeys.summary,
    queryFn: async () => {
      const { data } = await healthApi.getSummary();
      // Backend /health/summary는 data wrapper 없이 직접 반환
      const raw = data?.data ?? data;
      const summary = {
        totalClusters: raw?.totalClusters ?? 0,
        healthy: raw?.healthy ?? 0,
        warning: raw?.warning ?? 0,
        critical: raw?.critical ?? 0,
      };
      setSummary(summary);
      return summary;
    },
    refetchInterval: 30000,
  });
}

// Addons
export function useAddons(clusterId: string) {
  const { setAddons } = useClusterStore();

  return useQuery({
    queryKey: queryKeys.addons(clusterId),
    queryFn: async () => {
      const { data } = await healthApi.getAddons(clusterId);
      const addons = data?.data ?? [];
      setAddons(clusterId, addons);
      return addons;
    },
    enabled: !!clusterId,
    refetchInterval: 30000,
  });
}
