// K8S 인스펙터 — 점검 항목·그룹·실행기 설정·클러스터 결과(TanStack Query).
// 실행(SSE)은 화면이 `streamLogged` 로 돌리고 끝나면 `useInvalidateInspector` 로 여기 키를 무효화한다.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { inspectorApi } from '@/services/api';
import type { InspectorExecutor, InspectorItemInput } from '@/types';

const inspectorKeys = {
  all: ['inspector'] as const,
  meta: ['inspector', 'meta'] as const,
  items: ['inspector', 'items'] as const,
  executors: ['inspector', 'executors'] as const,
  cluster: (clusterId: string) => ['inspector', 'cluster', clusterId] as const,
  runs: (clusterId: string) => ['inspector', 'runs', clusterId] as const,
};

export function useInspectorMeta() {
  return useQuery({ queryKey: inspectorKeys.meta, queryFn: async () => (await inspectorApi.meta()).data, staleTime: Infinity });
}

export function useInspectorItems() {
  return useQuery({ queryKey: inspectorKeys.items, queryFn: async () => (await inspectorApi.items()).data, staleTime: 30_000 });
}

export function useInspectorExecutors() {
  return useQuery({ queryKey: inspectorKeys.executors, queryFn: async () => (await inspectorApi.executors()).data.executors });
}

export function useInspectorCluster(clusterId: string) {
  return useQuery({
    queryKey: inspectorKeys.cluster(clusterId),
    queryFn: async () => (await inspectorApi.cluster(clusterId)).data,
    enabled: !!clusterId,
    placeholderData: keepPreviousData,
  });
}

export function useInspectorRuns(clusterId: string, enabled = true) {
  return useQuery({
    queryKey: inspectorKeys.runs(clusterId),
    queryFn: async () => (await inspectorApi.runs(clusterId)).data.items,
    enabled: !!clusterId && enabled,
  });
}

export function useInvalidateInspector() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: inspectorKeys.all });
}

export function useSaveInspectorItem() {
  const invalidate = useInvalidateInspector();
  return useMutation({
    mutationFn: async (v: { key?: string; body: InspectorItemInput }) =>
      (v.key ? await inspectorApi.updateItem(v.key, v.body) : await inspectorApi.createItem(v.body)).data.item,
    onSuccess: invalidate,
  });
}

export function useDeleteInspectorItem() {
  const invalidate = useInvalidateInspector();
  return useMutation({ mutationFn: async (key: string) => (await inspectorApi.deleteItem(key)).data, onSuccess: invalidate });
}

export function useImportInspectorItems() {
  const invalidate = useInvalidateInspector();
  return useMutation({
    mutationFn: async (v: { items: InspectorItemInput[]; overwrite: boolean }) => (await inspectorApi.importItems(v.items, v.overwrite)).data,
    onSuccess: invalidate,
  });
}

export function useSaveInspectorGroup() {
  const invalidate = useInvalidateInspector();
  return useMutation({
    mutationFn: async (v: { key?: string; body: { name: string; hint: string; itemKeys?: string[] } }) =>
      (v.key ? await inspectorApi.updateGroup(v.key, v.body) : await inspectorApi.createGroup(v.body)).data.group,
    onSuccess: invalidate,
  });
}

export function useDeleteInspectorGroup() {
  const invalidate = useInvalidateInspector();
  return useMutation({ mutationFn: async (key: string) => (await inspectorApi.deleteGroup(key)).data, onSuccess: invalidate });
}

export function useSaveInspectorExecutors() {
  const invalidate = useInvalidateInspector();
  return useMutation({
    mutationFn: async (body: Partial<Record<InspectorExecutor, Record<string, string | number | boolean>>>) =>
      (await inspectorApi.saveExecutors(body)).data.executors,
    onSuccess: invalidate,
  });
}

export function useAdvanceInspector(clusterId: string) {
  const invalidate = useInvalidateInspector();
  return useMutation({
    mutationFn: async (v: { ackWarns: boolean }) => (await inspectorApi.advance(clusterId, v)).data.state,
    onSuccess: invalidate,
  });
}
