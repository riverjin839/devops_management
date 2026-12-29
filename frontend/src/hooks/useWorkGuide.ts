import type { WorkGuideUpdate } from '@/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { workGuidesApi } from '@/services/api';

export const workGuideKeys = {
  all: ['work-guides'] as const,
  filtered: (params: Record<string, string | undefined>) => ['work-guides', params] as const,
  detail: (id: string) => ['work-guides', id] as const,
};

const guideKeys = workGuideKeys;

export function useWorkGuides(params?: { category?: string; status?: string; priority?: string }) {
  return useQuery({
    queryKey: params ? guideKeys.filtered(params as Record<string, string | undefined>) : guideKeys.all,
    queryFn: () => workGuidesApi.getAll(params).then((r) => r.data),
    staleTime: 1000 * 30,
  });
}


export function useGuideTree() {
  return useQuery({
    queryKey: [...guideKeys.all, 'tree'],
    queryFn: () => workGuidesApi.tree().then((r) => r.data.data),
    staleTime: 1000 * 30,
  });
}

/** 트리 끌어 놓기 — 상위 문서(순환은 서버가 422) 또는 서비스·유형만 바꾼다. */
export function useMoveGuide() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...patch }: { id: string } & Pick<WorkGuideUpdate, 'parentId' | 'serviceKey' | 'docType'>) =>
      workGuidesApi.update(id, patch),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: guideKeys.all });
      void qc.invalidateQueries({ queryKey: ['doc-index'] });
    },
  });
}
