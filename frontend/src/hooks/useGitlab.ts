// GitLab 연동 설정 — 저장하면 인스펙터의 브랜치 비교도 다시 읽는다.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { gitlabApi } from '@/services/api';
import type { GitlabConfigInput } from '@/types';

const KEY = ['gitlab', 'config'] as const;

export function useGitlabConfig() {
  return useQuery({ queryKey: KEY, queryFn: async () => (await gitlabApi.getConfig()).data, staleTime: 30_000 });
}

export function useSaveGitlabConfig() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: GitlabConfigInput) => (await gitlabApi.updateConfig(body)).data,
    onSuccess: (data) => {
      qc.setQueryData(KEY, data);
      void qc.invalidateQueries({ queryKey: ['inspector', 'git'] });
    },
  });
}

export function useGitlabTest() {
  return useMutation({ mutationFn: async () => (await gitlabApi.test()).data });
}
