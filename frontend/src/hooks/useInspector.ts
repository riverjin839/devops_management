// K8S 인스펙터 — 점검 항목·그룹·실행기 설정·클러스터 결과(TanStack Query).
// 실행(SSE)은 화면이 `streamLogged` 로 돌리고 끝나면 `useInvalidateInspector` 로 여기 키를 무효화한다.
import { useMemo } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { inspectorApi } from '@/services/api';
import type { ClusterCheckSummary, InspectorExecutor, InspectorItemInput, InspectorScheduleInput } from '@/types';

const inspectorKeys = {
  all: ['inspector'] as const,
  meta: ['inspector', 'meta'] as const,
  items: ['inspector', 'items'] as const,
  executors: ['inspector', 'executors'] as const,
  cluster: (clusterId: string) => ['inspector', 'cluster', clusterId] as const,
  runs: (clusterId: string, limit: number, groupKey?: string, jobs?: boolean) => ['inspector', 'runs', clusterId, limit, groupKey ?? '', !!jobs] as const,
  schedules: ['inspector', 'schedules'] as const,
  summary: ['inspector', 'summary'] as const,
  run: (clusterId: string, runId: string) => ['inspector', 'run', clusterId, runId] as const,
};

export function useInspectorMeta() {
  return useQuery({ queryKey: inspectorKeys.meta, queryFn: async () => (await inspectorApi.meta()).data, staleTime: Infinity });
}

/** 항목·그룹. `clusterId` 를 주면 공통 정의에 그 클러스터의 차이를 합친 값, 비우면 공통 정의. */
export function useInspectorDefs(clusterId: string) {
  return useQuery({
    queryKey: [...inspectorKeys.items, clusterId],
    queryFn: async () => (clusterId ? await inspectorApi.clusterDefs(clusterId) : await inspectorApi.items()).data,
    staleTime: 30_000,
  });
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
    refetchInterval: (q) => (q.state.data?.lastRun?.status === 'running' ? 3000 : false),
  });
}

export function useInspectorRuns(clusterId: string, { enabled = true, limit = 30, groupKey, jobs, poll }: {
  enabled?: boolean; limit?: number; groupKey?: string; /** 정기 실행 JOB 만. */ jobs?: boolean; /** 도는 JOB 이 있을 때. */ poll?: boolean;
} = {}) {
  return useQuery({
    queryKey: inspectorKeys.runs(clusterId, limit, groupKey, jobs),
    queryFn: async () => (await inspectorApi.runs(clusterId, { limit, group_key: groupKey, jobs })).data.items,
    enabled: !!clusterId && enabled,
    refetchInterval: poll ? 5_000 : false,
  });
}

/** 볼 수 있는 모든 클러스터의 정기 실행. 도는 JOB 이 있으면 5초, 아니면 1분마다 다시 읽는다. */
export function useInspectorSchedules() {
  return useQuery({
    queryKey: inspectorKeys.schedules,
    queryFn: async () => (await inspectorApi.schedules()).data,
    refetchInterval: (q) => (q.state.data?.items.some((s) => ['queued', 'running'].includes(s.recent[0]?.jobStatus)) ? 5_000 : 60_000),
  });
}

/**
 * 볼 수 있는 클러스터별 점검 요약 — 클러스터 상태 아이콘의 원천. 사이드바·허브 헤더가 같은 쿼리 하나를 공유한다.
 * 반환은 clusterId → 요약 Map.
 */
export function useClusterCheckSummaries() {
  const q = useQuery({
    queryKey: inspectorKeys.summary,
    queryFn: async () => (await inspectorApi.summary()).data,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
  const byId = useMemo(() => new Map<string, ClusterCheckSummary>((q.data ?? []).map((row) => [row.clusterId, row])), [q.data]);
  return { ...q, byId };
}

/** 실행 한 번의 항목별 결과. */
export function useInspectorRun(clusterId: string, runId: string) {
  return useQuery({
    queryKey: inspectorKeys.run(clusterId, runId),
    queryFn: async () => (await inspectorApi.run(clusterId, runId)).data.run,
  });
}

export function useInvalidateInspector() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: inspectorKeys.all });
}

export function useSaveInspectorItem() {
  const invalidate = useInvalidateInspector();
  return useMutation({
    mutationFn: async (v: { key?: string; body: InspectorItemInput; /** 이 클러스터에서만 바꾼다. */ clusterId?: string }) => {
      if (!v.key) return (await inspectorApi.createItem(v.body)).data.item.key;
      await (v.clusterId ? inspectorApi.updateClusterItem(v.clusterId, v.key, v.body) : inspectorApi.updateItem(v.key, v.body));
      return v.key;
    },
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
    mutationFn: async (v: { key?: string; body: { name: string; hint: string; itemKeys?: string[] }; clusterId?: string }) => {
      if (!v.key) return (await inspectorApi.createGroup(v.body)).data.group.key;
      await (v.clusterId ? inspectorApi.updateClusterGroup(v.clusterId, v.key, v.body) : inspectorApi.updateGroup(v.key, v.body));
      return v.key;
    },
    onSuccess: invalidate,
  });
}

export function useDeleteInspectorGroup() {
  const invalidate = useInvalidateInspector();
  return useMutation({ mutationFn: async (key: string) => (await inspectorApi.deleteGroup(key)).data, onSuccess: invalidate });
}

/** 이 클러스터에서 바꾼 값을 버리고 공통 정의로. */
export function useResetInspectorDef(clusterId: string) {
  const invalidate = useInvalidateInspector();
  return useMutation({
    mutationFn: (v: { kind: 'items' | 'groups'; key: string }) => inspectorApi.resetClusterDef(clusterId, v.kind, v.key),
    onSuccess: invalidate,
  });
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

export function useSaveInspectorSchedule() {
  const invalidate = useInvalidateInspector();
  return useMutation({
    mutationFn: async (v: { clusterId: string; groupKey: string; body: InspectorScheduleInput }) =>
      (await inspectorApi.saveSchedule(v.clusterId, v.groupKey, v.body)).data.schedule,
    onSuccess: invalidate,
  });
}

export function useDeleteInspectorSchedule() {
  const invalidate = useInvalidateInspector();
  return useMutation({
    mutationFn: async (v: { clusterId: string; groupKey: string }) => (await inspectorApi.deleteSchedule(v.clusterId, v.groupKey)).data,
    onSuccess: invalidate,
  });
}

/** 저장된 설정으로 지금 한 번 — 작업자가 돌리므로 바로 돌아온다. */
export function useRunInspectorSchedule() {
  const invalidate = useInvalidateInspector();
  return useMutation({
    mutationFn: async (v: { clusterId: string; groupKey: string }) => (await inspectorApi.runSchedule(v.clusterId, v.groupKey)).data.run,
    onSuccess: invalidate,
  });
}
