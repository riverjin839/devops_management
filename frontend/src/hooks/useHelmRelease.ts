import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { k8sHelmApi } from '@/services/api';

export const helmKeys = {
  history: (clusterId: string, ns: string, name: string) => ['helm', 'history', clusterId, ns, name] as const,
  values: (clusterId: string, ns: string, name: string, rev: number | null) => ['helm', 'values', clusterId, ns, name, rev] as const,
  diff: (clusterId: string, ns: string, name: string, from: number, to: number) => ['helm', 'diff', clusterId, ns, name, from, to] as const,
};

export function useHelmHistory(clusterId: string, ns: string, name: string) {
  return useQuery({
    queryKey: helmKeys.history(clusterId, ns, name),
    queryFn: async () => (await k8sHelmApi.history(clusterId, ns, name)).data,
    enabled: !!clusterId,
  });
}

export function useHelmValues(clusterId: string, ns: string, name: string, rev: number | null, enabled: boolean) {
  return useQuery({
    queryKey: helmKeys.values(clusterId, ns, name, rev),
    queryFn: async () => (await k8sHelmApi.values(clusterId, ns, name, rev ?? undefined)).data,
    enabled: enabled && !!clusterId,
  });
}

export function useHelmDiff(clusterId: string, ns: string, name: string, from: number | null, to: number | null) {
  return useQuery({
    queryKey: helmKeys.diff(clusterId, ns, name, from ?? 0, to ?? 0),
    queryFn: async () => (await k8sHelmApi.diff(clusterId, ns, name, from!, to!)).data,
    enabled: !!clusterId && !!from && !!to && from !== to,
    staleTime: Infinity, // 보관된 리비전은 바뀌지 않는다
  });
}

export function useHelmRollback(clusterId: string, ns: string, name: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (revision: number) => (await k8sHelmApi.rollback(clusterId, ns, name, revision)).data,
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: helmKeys.history(clusterId, ns, name) });
      void qc.invalidateQueries({ queryKey: ['k8s-mng-helm', clusterId] });
    },
  });
}
