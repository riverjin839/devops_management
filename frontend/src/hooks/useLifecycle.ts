// 클러스터 라이프사이클(Day 0~3) · K8S 인스펙터 — 서버 상태(TanStack Query).
// 실행(SSE)은 화면이 `streamLogged` 로 돌리고 끝나면 `useInvalidateLifecycle` 로 여기 키를 무효화한다.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { lifecycleApi } from '@/services/api';
import type { LifecycleKindInput, LifecycleStage } from '@/types';

export const lifecycleKeys = {
  all: ['lifecycle'] as const,
  overview: ['lifecycle', 'overview'] as const,
  kinds: ['lifecycle', 'kinds'] as const,
  cluster: (clusterId: string) => ['lifecycle', 'cluster', clusterId] as const,
  runs: (clusterId: string) => ['lifecycle', 'runs', clusterId] as const,
};

export function useLifecycleOverview() {
  return useQuery({
    queryKey: lifecycleKeys.overview,
    queryFn: async () => (await lifecycleApi.overview()).data,
    staleTime: 30_000,
  });
}

export function useLifecycleCluster(clusterId: string) {
  return useQuery({
    queryKey: lifecycleKeys.cluster(clusterId),
    queryFn: async () => (await lifecycleApi.cluster(clusterId)).data,
    enabled: !!clusterId,
    placeholderData: keepPreviousData,
  });
}

export function useLifecycleRuns(clusterId: string, enabled = true) {
  return useQuery({
    queryKey: lifecycleKeys.runs(clusterId),
    queryFn: async () => (await lifecycleApi.runs(clusterId)).data.items,
    enabled: !!clusterId && enabled,
  });
}

export function useLifecycleKinds() {
  return useQuery({
    queryKey: lifecycleKeys.kinds,
    queryFn: async () => (await lifecycleApi.kinds()).data.items,
    staleTime: 60_000,
  });
}

export function useInvalidateLifecycle() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: lifecycleKeys.all });
}

export function useConfirmLifecycleCheck(clusterId: string) {
  const invalidate = useInvalidateLifecycle();
  return useMutation({
    mutationFn: async (v: { key: string; note?: string; undo?: boolean }) =>
      (await lifecycleApi.confirm(clusterId, v.key, { note: v.note ?? null, undo: !!v.undo })).data.result,
    onSuccess: invalidate,
  });
}

export function useAdvanceLifecycle(clusterId: string) {
  const invalidate = useInvalidateLifecycle();
  return useMutation({
    mutationFn: async (v: { ackWarns: boolean; note?: string }) => (await lifecycleApi.advance(clusterId, v)).data.state,
    onSuccess: invalidate,
  });
}

export function useSetLifecycleState(clusterId: string) {
  const invalidate = useInvalidateLifecycle();
  return useMutation({
    mutationFn: async (v: { stage?: LifecycleStage; owner?: string; note?: string }) =>
      (await lifecycleApi.setState(clusterId, v)).data.state,
    onSuccess: invalidate,
  });
}

export function useSaveLifecycleKind() {
  const invalidate = useInvalidateLifecycle();
  return useMutation({
    mutationFn: async (v: { id?: string; body: LifecycleKindInput }) =>
      (v.id ? await lifecycleApi.updateKind(v.id, v.body) : await lifecycleApi.createKind(v.body)).data.kind,
    onSuccess: invalidate,
  });
}

export function useDeleteLifecycleKind() {
  const invalidate = useInvalidateLifecycle();
  return useMutation({
    mutationFn: async (id: string) => (await lifecycleApi.deleteKind(id)).data,
    onSuccess: invalidate,
  });
}
