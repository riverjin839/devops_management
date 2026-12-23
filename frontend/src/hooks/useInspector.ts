// K8S 인스펙터 — 점검 항목·그룹·실행기 설정·클러스터 결과(TanStack Query).
// 실행(SSE)은 화면이 `streamLogged` 로 돌리고 끝나면 `useInvalidateInspector` 로 여기 키를 무효화한다.
import { useMemo } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/hooks/useCluster';
import { inspectorApi } from '@/services/api';
import type { ClusterCheckSummary, InspectorExecutor, InspectorGitPick, InspectorGitRequestInput, InspectorItemInput, InspectorScheduleInput } from '@/types';

const inspectorKeys = {
  all: ['inspector'] as const,
  meta: ['inspector', 'meta'] as const,
  items: (clusterId: string) => ['inspector', 'items', clusterId] as const,
  executors: ['inspector', 'executors'] as const,
  cluster: (clusterId: string) => ['inspector', 'cluster', clusterId] as const,
  runs: (clusterId: string, limit: number, groupKey?: string, jobs?: boolean) => ['inspector', 'runs', clusterId, limit, groupKey ?? '', !!jobs] as const,
  schedules: ['inspector', 'schedules'] as const,
  summary: ['inspector', 'summary'] as const,
  git: (clusterId: string) => ['inspector', 'git', clusterId] as const,
  gitVersions: (clusterId: string) => ['inspector', 'git', clusterId, 'versions'] as const,
  run: (clusterId: string, runId: string) => ['inspector', 'run', clusterId, runId] as const,
};

export function useInspectorMeta() {
  return useQuery({ queryKey: inspectorKeys.meta, queryFn: async () => (await inspectorApi.meta()).data, staleTime: Infinity });
}

/** 이 클러스터에서 쓰는 항목·그룹. 클러스터가 없으면 공용 값. */
export function useInspectorItems(clusterId: string) {
  return useQuery({
    queryKey: inspectorKeys.items(clusterId),
    queryFn: async () => (await (clusterId ? inspectorApi.clusterItems(clusterId) : inspectorApi.items())).data,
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

/** 클러스터 브랜치와 지금 설정의 비교 — 외부 호출이라 화면을 열 때와 「다시 읽기」에서만 부른다. */
export function useInspectorGit(clusterId: string) {
  return useQuery({
    queryKey: inspectorKeys.git(clusterId),
    queryFn: async () => (await inspectorApi.git(clusterId)).data,
    enabled: !!clusterId,
    refetchOnWindowFocus: false,
  });
}

/** 비교·버전을 GitLab 에서 다시 읽는다. */
export function useRefreshInspectorGit(clusterId: string) {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: inspectorKeys.git(clusterId) });
}

export function useCreateInspectorGitRequest(clusterId: string) {
  const refresh = useRefreshInspectorGit(clusterId);
  return useMutation({
    mutationFn: async (body: InspectorGitRequestInput) => (await inspectorApi.createGitRequest(clusterId, body)).data,
    // 실패해도 다시 읽는다 — 그 사이 바뀌어 거절됐거나, 브랜치까지는 만들어졌을 수 있다.
    onSettled: refresh,
  });
}

/** GitLab 값을 이 클러스터에 적용한다 — 지역·운영레벨도 바뀔 수 있어 클러스터 목록까지 다시 읽는다. */
export function useApplyInspectorGit(clusterId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: { head: string; files: InspectorGitPick[] }) => (await inspectorApi.applyGit(clusterId, body)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.clusters }),
    onSettled: () => qc.invalidateQueries({ queryKey: inspectorKeys.all }),
  });
}

export function useInspectorGitVersions(clusterId: string) {
  return useQuery({
    queryKey: inspectorKeys.gitVersions(clusterId),
    queryFn: async () => (await inspectorApi.gitVersions(clusterId)).data,
    refetchOnWindowFocus: false,
  });
}

/** 한 버전에서 바뀐 파일(prev), 또는 지금 브랜치를 그 버전으로 되돌릴 때 바뀌는 파일(head). */
export function useInspectorGitVersion(clusterId: string, sha: string, against: 'prev' | 'head') {
  return useQuery({
    queryKey: [...inspectorKeys.gitVersions(clusterId), sha, against],
    queryFn: async () => (await inspectorApi.gitVersion(clusterId, sha, against)).data.files,
    refetchOnWindowFocus: false,
  });
}

export function useRollbackInspectorGit(clusterId: string) {
  const refresh = useRefreshInspectorGit(clusterId);
  return useMutation({
    mutationFn: async ({ sha, ...body }: { sha: string; title: string; note: string; head: string }) => (await inspectorApi.rollbackGit(clusterId, sha, body)).data,
    onSettled: refresh,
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
    mutationFn: async ({ key, body, onlyCluster }: { key?: string; body: InspectorItemInput; /** 이 클러스터의 값만 고친다. */ onlyCluster?: string }) =>
      (!key ? await inspectorApi.createItem(body)
        : onlyCluster ? await inspectorApi.updateClusterItem(onlyCluster, key, body) : await inspectorApi.updateItem(key, body)).data.item,
    onSuccess: invalidate,
  });
}

export function useDeleteInspectorItem() {
  const invalidate = useInvalidateInspector();
  return useMutation({ mutationFn: async (key: string) => (await inspectorApi.deleteItem(key)).data, onSuccess: invalidate });
}

/** 이 클러스터만 다른 값을 지워 공통 값으로 되돌린다. */
export function useDropInspectorOverride(clusterId: string) {
  const invalidate = useInvalidateInspector();
  return useMutation({
    mutationFn: async (v: { kind: 'item' | 'group'; key: string }) => (await inspectorApi.deleteOverride(clusterId, v.kind, v.key)).data,
    onSuccess: invalidate,
  });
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
    mutationFn: async (v: { key?: string; body: { name: string; hint: string; itemKeys?: string[]; clusterId?: string } }) =>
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
