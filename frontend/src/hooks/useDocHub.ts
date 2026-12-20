import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { docHubApi } from '@/services/api';
import type { DocHubSettings } from '@/types';

export const docHubKeys = {
  settings: ['doc-hub', 'settings'] as const,
};

export function useDocHubSettings() {
  return useQuery({
    queryKey: docHubKeys.settings,
    queryFn: () => docHubApi.settings().then((r) => r.data),
    staleTime: 5 * 60_000,
  });
}

export function useSaveDocHubSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: DocHubSettings) => docHubApi.saveSettings(data).then((r) => r.data),
    onSuccess: (data) => qc.setQueryData(docHubKeys.settings, data),
  });
}
