// K8S 구축 — 등록·구성·작업(TanStack Query). 진행 중인 작업만 짧게 다시 읽는다.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { clusterBuildApi as buildApi } from '@/services/api';
import type { BuildEditInput, BuildProbe, BuildSource, BuildRegisterInput, BuildRun, BuildRunInput, BuildSettingsInput, BuildStatus } from '@/types';

const ROOT = ['cluster-build'] as const;
const LIVE: readonly BuildStatus[] = ['check', 'queued', 'running', 'post'];
export const isLive = (s: BuildStatus | undefined) => !!s && LIVE.includes(s);

export const useBuildSettings = () => useQuery({ queryKey: [...ROOT, 'settings'], queryFn: async () => (await buildApi.settings()).data });
export const useBuildProjects = (enabled: boolean) => useQuery({ queryKey: [...ROOT, 'projects'], queryFn: async () => (await buildApi.projects()).data, enabled, retry: false, staleTime: 60_000 });
export const useBuildRunners = () => useQuery({ queryKey: [...ROOT, 'runners'], queryFn: async () => (await buildApi.runners()).data });
export const useBuildServers = () => useQuery({ queryKey: [...ROOT, 'servers'], queryFn: async () => (await buildApi.servers()).data, staleTime: 60_000 });
/** 고칠 원문 — 고치는 동안 저절로 다시 읽지 않는다. */
export const useBuildSource = (id: string) => useQuery({
  queryKey: [...ROOT, id, 'source'], queryFn: async () => (await buildApi.source(id)).data, retry: false, staleTime: Infinity, gcTime: 0,
});
export const useBuildClusters = () => useQuery({
  queryKey: [...ROOT, 'list'], queryFn: async () => (await buildApi.list()).data,
  refetchInterval: (q) => (q.state.data?.items.some((c) => isLive(c.lastRun?.status)) ? 10_000 : 60_000),
});
export const useBuildCluster = (id: string) => useQuery({ queryKey: [...ROOT, id], queryFn: async () => (await buildApi.get(id)).data, retry: false });
/** GitLab 을 읽는다 — 파일이 없으면 404. */
export const useBuildConfig = (id: string) => useQuery({
  queryKey: [...ROOT, id, 'config'], queryFn: async () => (await buildApi.config(id)).data, retry: false, staleTime: 30_000,
  // 첫 구성 MR 이 병합되기를 기다리는 동안
  refetchInterval: (q) => (q.state.data?.missing && q.state.data.mrs.length ? 15_000 : false),
});
export const useBuildCommits = (id: string, enabled: boolean) => useQuery({ queryKey: [...ROOT, id, 'commits'], queryFn: async () => (await buildApi.commits(id)).data, enabled, staleTime: 30_000 });
export const useBuildDiff = (id: string, base: { base?: string; other?: string } | null) => useQuery({
  queryKey: [...ROOT, id, 'diff', base], queryFn: async () => (await buildApi.diff(id, base ?? {})).data, enabled: !!base, retry: false,
});
export const useBuildConform = (id: string, enabled: boolean) => useQuery({ queryKey: [...ROOT, id, 'conform'], queryFn: async () => (await buildApi.conform(id)).data, enabled, retry: false });
export const useBuildRuns = (id: string) => useQuery({ queryKey: [...ROOT, id, 'runs'], queryFn: async () => (await buildApi.runs(id)).data.items });
export const useUpgradePath = (id: string, enabled: boolean) => useQuery({ queryKey: [...ROOT, id, 'path'], queryFn: async () => (await buildApi.upgradePath(id)).data, enabled, retry: false });
export const useBuildConfigState = (id: string, runId: string, enabled: boolean) => useQuery({
  queryKey: [...ROOT, id, 'state', runId], queryFn: async () => (await buildApi.configState(id, runId)).data, enabled, retry: false, refetchInterval: 20_000,
});

export function useBuildRun(id: string, runId: string | null) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: [...ROOT, id, 'run', runId],
    queryFn: async () => {
      const before = qc.getQueryData<BuildRun>([...ROOT, id, 'run', runId])?.status;
      const run = (await buildApi.run(id, runId!)).data;
      // 상태가 넘어가면 목록·현재 작업·구성도 옛 값이다
      if (before && before !== run.status) void qc.invalidateQueries({ queryKey: ROOT, predicate: (q) => !q.queryKey.includes('run') && !q.queryKey.includes('log') });
      return run;
    },
    enabled: !!runId,
    refetchInterval: (q) => (isLive(q.state.data?.status) ? 2500 : false),
  });
}

/** 단계 로그 — 받은 줄 다음부터 이어 읽는다. 진행 중인 단계만 되풀이한다. */
export function useBuildLog(id: string, runId: string, attempt: number, step: number, live: boolean) {
  const qc = useQueryClient();
  const queryKey = [...ROOT, id, 'log', runId, attempt, step];
  return useQuery({
    queryKey,
    queryFn: async () => {
      const have = qc.getQueryData<{ lines: string[]; next: number; skipped: number }>(queryKey);
      const got = (await buildApi.log(id, runId, { step, attempt, after: have?.next ?? 0 })).data;
      return { lines: [...(have?.lines ?? []), ...got.lines], next: got.start + got.lines.length, skipped: have?.skipped ?? got.start };
    },
    refetchInterval: live ? 3000 : false,
  });
}

/** 바꾼 뒤에는 이 화면의 값을 모두 다시 읽는다. 다 읽기를 기다리지 않는다 — 대화상자가 늦게 닫힌다. */
function useAct<V, R>(mutationFn: (v: V) => Promise<{ data: R }>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: async (v: V) => (await mutationFn(v)).data, onSettled: () => { void qc.invalidateQueries({ queryKey: ROOT }); } });
}

/** 실행 클러스터에 확인 Job 을 띄우고 끝날 때까지 기다린다. */
export async function runProbe(body: Parameters<typeof buildApi.startProbe>[0], onStep?: (p: BuildProbe) => void): Promise<BuildProbe> {
  let p = (await buildApi.startProbe(body)).data;
  while (p.status === 'running') {
    onStep?.(p);
    await new Promise((r) => setTimeout(r, 2000));
    p = (await buildApi.probe(p.id)).data;
  }
  return p;
}
export function useProbe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ onStep, ...body }: Parameters<typeof buildApi.startProbe>[0] & { onStep?: (p: BuildProbe) => void }) => runProbe(body, onStep),
    onSettled: () => { void qc.invalidateQueries({ queryKey: [...ROOT, 'runners'] }); void qc.invalidateQueries({ queryKey: [...ROOT, 'settings'] }); },
  });
}

export const useSaveBuildSettings = () => useAct((body: BuildSettingsInput & { token: string | null; nexusPassword: string | null }) => buildApi.saveSettings(body));
export const useDiscoverRepos = () => useMutation({ mutationFn: async () => (await buildApi.discoverRepos()).data });
export const useCheckRepos = () => useMutation({ mutationFn: async () => (await buildApi.checkRepos()).data });
export const useCheckFiles = () => useMutation({ mutationFn: async (body: Parameters<typeof buildApi.checkFiles>[0]) => (await buildApi.checkFiles(body)).data });
export const useBuildReleases = (enabled: boolean) => useQuery({
  queryKey: [...ROOT, 'releases'], queryFn: async () => (await buildApi.releases(false)).data, enabled, retry: false, staleTime: 3_600_000,
});
export const useFindReleases = () => useMutation({ mutationFn: async () => (await buildApi.releases(true)).data });
/** 태그의 값은 바뀌지 않는다 — 다시 읽지 않는다. */
export const componentsQuery = (kubespray: string, k8s: string) => ({
  queryKey: [...ROOT, 'components', kubespray, k8s], queryFn: async () => (await buildApi.components(kubespray, k8s)).data,
  enabled: !!kubespray, retry: false, staleTime: Infinity,
});
export const useBuildComponents = (kubespray: string, k8s: string) => useQuery(componentsQuery(kubespray, k8s));
export const useTestBuildSettings = () => useMutation({ mutationFn: async () => (await buildApi.test()).data });
export const useRegisterBuild = () => useAct((body: BuildRegisterInput) => buildApi.register(body));
export const useUpdateBuild = (id: string) => useAct((body: Parameters<typeof buildApi.update>[1]) => buildApi.update(id, body));
export const useUnregisterBuild = (id: string) => useAct(() => buildApi.unregister(id));
export const useCreateBuildFiles = () => useAct(({ id, ...body }: BuildSource & { id: string; apiEndpoint: string }) => buildApi.createFiles(id, body));
export const useSaveBuildSource = (id: string) => useAct((body: BuildSource & { head: string }) => buildApi.saveSource(id, body));
export const useEditBuildConfig = (id: string) => useAct((body: BuildEditInput) => buildApi.edit(id, body));
export const useCreateBuildRun = () => useAct(({ id, ...body }: BuildRunInput & { id: string }) => buildApi.createRun(id, body));
export const useBuildAction = (id: string, runId: string) => useAct((v: { action: 'check' | 'waive' | 'start' | 'stop' | 'close' | 'recheck'; body?: unknown }) => buildApi.act(id, runId, v.action, v.body));
