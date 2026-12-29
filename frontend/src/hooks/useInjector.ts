// K8S 인젝터 — 작업·실행 기록·노드·실행기(TanStack Query). 실행(SSE)은 실행 탭이 `streamLogged` 로 돌린다.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { injectorApi } from '@/services/api';
import type { InjectorExecutor, InjectorExecutorSettings, InjectorJobInput, InjectorRun, InspectorSshAuth } from '@/types';

const keys = {
  all: ['injector'] as const,
  meta: ['injector', 'meta'] as const,
  jobs: (clusterId: string) => ['injector', 'jobs', clusterId] as const,
  runs: (clusterId: string) => ['injector', 'runs', clusterId] as const,
  run: (clusterId: string, runId: string) => ['injector', 'run', clusterId, runId] as const,
  nodes: (clusterId: string) => ['injector', 'nodes', clusterId] as const,
  plan: (clusterId: string, jobId: string) => ['injector', 'plan', clusterId, jobId] as const,
};
const ACTIVE = ['queued', 'running'];
export const isActive = (r: Pick<InjectorRun, 'status'> | null | undefined) => !!r && ACTIVE.includes(r.status);

export function useInjectorMeta() {
  return useQuery({ queryKey: keys.meta, queryFn: async () => (await injectorApi.meta()).data, staleTime: 30_000 });
}

export function useInjectorJobs(clusterId: string) {
  return useQuery({
    queryKey: keys.jobs(clusterId),
    queryFn: async () => (await injectorApi.jobs(clusterId)).data.jobs,
    enabled: !!clusterId,
    refetchInterval: (q) => (q.state.data?.some((j) => isActive(j.lastRun)) ? 3000 : 60_000),
  });
}

export function useInjectorRuns(clusterId: string) {
  return useQuery({
    queryKey: keys.runs(clusterId),
    queryFn: async () => (await injectorApi.runs(clusterId)).data.runs,
    enabled: !!clusterId,
    refetchInterval: (q) => (q.state.data?.some(isActive) ? 3000 : false),
  });
}

export function useInjectorRun(clusterId: string, runId: string | null) {
  return useQuery({
    queryKey: keys.run(clusterId, runId ?? ''),
    queryFn: async () => (await injectorApi.run(clusterId, runId as string)).data,
    enabled: !!clusterId && !!runId,
    refetchInterval: (q) => (isActive(q.state.data) ? 2000 : false),
  });
}

export function useInjectorNodes(clusterId: string, enabled = true) {
  return useQuery({
    queryKey: keys.nodes(clusterId),
    queryFn: async () => (await injectorApi.nodes(clusterId)).data.nodes,
    enabled: !!clusterId && enabled,
    staleTime: 30_000,
  });
}

/** 실행 확인창 — 열 때마다 새로 계산한다(노드가 바뀌었을 수 있다). */
export function useInjectorPlan(clusterId: string, jobId: string) {
  return useQuery({
    queryKey: keys.plan(clusterId, jobId),
    queryFn: async () => (await injectorApi.plan(clusterId, jobId)).data,
    gcTime: 0,
  });
}

export function useInvalidateInjector() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: keys.all });
}

export function useSaveInjectorJob(clusterId: string) {
  const invalidate = useInvalidateInjector();
  return useMutation({
    mutationFn: async ({ id, body }: { id?: string; body: InjectorJobInput }) =>
      (id ? await injectorApi.updateJob(clusterId, id, body) : await injectorApi.createJob(clusterId, body)).data,
    onSuccess: invalidate,
  });
}

export function useDeleteInjectorJob(clusterId: string) {
  const invalidate = useInvalidateInjector();
  return useMutation({ mutationFn: (jobId: string) => injectorApi.deleteJob(clusterId, jobId), onSuccess: invalidate });
}

export function useSaveInjectorSchedule(clusterId: string) {
  const invalidate = useInvalidateInjector();
  return useMutation({
    mutationFn: ({ jobId, body }: { jobId: string; body: Parameters<typeof injectorApi.saveSchedule>[2] }) =>
      injectorApi.saveSchedule(clusterId, jobId, body),
    onSuccess: invalidate,
  });
}

export function useSaveInjectorExecutor() {
  const invalidate = useInvalidateInjector();
  return useMutation({
    mutationFn: ({ key, body }: { key: InjectorExecutor; body: InjectorExecutorSettings }) => injectorApi.saveExecutor(key, body),
    onSuccess: invalidate,
  });
}

export function useCheckInjectorExecutor(clusterId: string) {
  return useMutation({
    mutationFn: async ({ executor, body }: { executor: InjectorExecutor; body: { node?: string; ssh?: InspectorSshAuth } }) =>
      (await injectorApi.check(clusterId, executor, body)).data.rows,
  });
}
