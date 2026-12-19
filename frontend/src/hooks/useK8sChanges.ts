import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { k8sChangesApi } from '@/services/api';
import type { K8sChangeSettings } from '@/types';

export const k8sChangeKeys = {
  all: ['k8s-changes'] as const,
  list: (clusterId: string, params: object) => ['k8s-changes', 'list', clusterId, params] as const,
  resource: (clusterId: string, kind: string, ns: string, name: string) => ['k8s-changes', 'res', clusterId, kind, ns, name] as const,
  relations: (clusterId: string, kind: string, ns: string, name: string) => ['k8s-relations', clusterId, kind, ns, name] as const,
  compare: (clusterId: string, kind: string, ns: string, name: string) => ['k8s-compare', clusterId, kind, ns, name] as const,
  settings: ['k8s-changes', 'settings'] as const,
};

export interface K8sChangesFilter {
  hours: number;
  namespace: string[];
  kind: string[];
  q: string;
  events: boolean;
}

/** 변경 + (선택) 경고 이벤트 — 화면이 보일 때만 1분마다 다시 읽는다(수집 주기 기본 5분). */
export function useK8sChanges(clusterId: string, f: K8sChangesFilter) {
  return useQuery({
    queryKey: k8sChangeKeys.list(clusterId, f),
    queryFn: async () => (await k8sChangesApi.list(clusterId, f)).data,
    enabled: !!clusterId,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
}

export function useK8sResourceChanges(clusterId: string, kind: string, ns: string, name: string, enabled: boolean) {
  return useQuery({
    queryKey: k8sChangeKeys.resource(clusterId, kind, ns, name),
    queryFn: async () => (await k8sChangesApi.forResource(clusterId, kind, ns, name)).data,
    enabled: enabled && !!clusterId,
  });
}

export function useK8sRelations(clusterId: string, kind: string, ns: string, name: string, enabled: boolean) {
  return useQuery({
    queryKey: k8sChangeKeys.relations(clusterId, kind, ns, name),
    queryFn: async () => (await k8sChangesApi.relations(clusterId, kind, ns, name)).data,
    enabled: enabled && !!clusterId,
    staleTime: 30_000,
  });
}

/** 다른 클러스터의 같은 리소스와 비교 — 클러스터마다 K8S 조회라 탭을 열 때만, 30초 동안은 다시 읽지 않는다. */
export function useK8sCompare(clusterId: string, kind: string, ns: string, name: string, enabled: boolean) {
  return useQuery({
    queryKey: k8sChangeKeys.compare(clusterId, kind, ns, name),
    queryFn: async () => (await k8sChangesApi.compare(clusterId, kind, ns, name)).data,
    enabled: enabled && !!clusterId,
    staleTime: 30_000,
  });
}

export function useCollectK8sChanges() {
  return useMutation({ mutationFn: async (clusterId: string) => (await k8sChangesApi.collect(clusterId)).data });
}

export function useK8sChangeSettings(enabled = true) {
  return useQuery({
    queryKey: k8sChangeKeys.settings,
    queryFn: async () => (await k8sChangesApi.settings()).data,
    enabled,
  });
}

export function useSaveK8sChangeSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Partial<Omit<K8sChangeSettings, 'availableKinds'>>) => (await k8sChangesApi.saveSettings(body)).data,
    onSuccess: (data) => {
      qc.setQueryData(k8sChangeKeys.settings, data);
      void qc.invalidateQueries({ queryKey: k8sChangeKeys.all });
    },
  });
}
