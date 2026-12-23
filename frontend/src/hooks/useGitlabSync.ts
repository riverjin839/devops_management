// GitLab 동기화(D-321) — 클러스터 브랜치와의 비교·MR·버전(TanStack Query).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { gitlabSyncApi } from '@/services/api';
import type { GitlabSettingsInput } from '@/types';

const ROOT = ['gitlab-sync'] as const;

export function useGitlabSettings() {
  return useQuery({ queryKey: [...ROOT, 'settings'], queryFn: async () => (await gitlabSyncApi.settings()).data });
}

/** 볼 수 있는 클러스터 전체 — 서버가 마지막으로 확인한 건수라 GitLab 을 부르지 않는다. */
export function useGitlabOverview() {
  return useQuery({ queryKey: [...ROOT, 'overview'], queryFn: async () => (await gitlabSyncApi.overview()).data.rows, refetchInterval: 60_000 });
}

export function useGitlabChanges(clusterId: string) {
  return useQuery({ queryKey: [...ROOT, 'changes', clusterId], queryFn: async () => (await gitlabSyncApi.changes(clusterId)).data, staleTime: 0 });
}

export function useGitlabMrs(clusterId: string) {
  return useQuery({ queryKey: [...ROOT, 'mrs', clusterId], queryFn: async () => (await gitlabSyncApi.mrs(clusterId)).data });
}

export function useGitlabVersions(clusterId: string) {
  return useQuery({ queryKey: [...ROOT, 'versions', clusterId], queryFn: async () => (await gitlabSyncApi.versions(clusterId)).data });
}

export function useGitlabVersion(clusterId: string, sha: string) {
  return useQuery({
    queryKey: [...ROOT, 'version', clusterId, sha],
    queryFn: async () => (await gitlabSyncApi.version(clusterId, sha)).data,
    enabled: !!sha,
  });
}

/** 성공·실패 모두 다시 비교한다 — 실패 사유가 「그새 바뀜」일 수 있다. 가져오기는 정의 자체를 바꾸므로 그 화면도 함께. */
function useAct<V, R>(mutationFn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn,
    onSettled: () => Promise.all([ROOT, ['inspector'], ['node-metrics']].map((queryKey) => qc.invalidateQueries({ queryKey }))),
  });
}

type Pick = { paths: string[]; head: string; title?: string };
export const useSaveGitlabSettings = () => useAct((body: GitlabSettingsInput & { token: string | null }) => gitlabSyncApi.saveSettings(body));
export const useTestGitlab = () => useAct(async () => (await gitlabSyncApi.test()).data);
export const useCreateGitlabBranch = () => useAct(async (clusterId: string) => (await gitlabSyncApi.createBranch(clusterId)).data);
export const useUnlinkGitlab = () => useAct((clusterId: string) => gitlabSyncApi.unlink(clusterId));
export const useGitlabExportMany = () => useAct(async (v: { clusterIds: string[]; title: string }) => (await gitlabSyncApi.exportMany(v.clusterIds, v.title)).data.rows);
export const useGitlabExport = (clusterId: string) => useAct(async (v: Pick) => (await gitlabSyncApi.exportMr(clusterId, v)).data);
export const useGitlabImport = (clusterId: string) => useAct(async (v: Pick) => (await gitlabSyncApi.importGit(clusterId, v)).data);
export const useGitlabKeep = (clusterId: string) => useAct((v: Pick) => gitlabSyncApi.keepPep(clusterId, v));
export const useGitlabRollback = (clusterId: string) =>
  useAct(async (v: { sha: string; head: string; emergency: boolean }) => (await gitlabSyncApi.rollback(clusterId, v)).data);
