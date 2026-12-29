import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { manualsApi } from '@/services/api';
import type { ManualDoc } from '@/types';

const KEY = ['manuals'] as const;

/** 화면에서 고쳐 저장한 매뉴얼(key → 내용). */
export function useManuals() {
  return useQuery({ queryKey: KEY, queryFn: async () => (await manualsApi.list()).data });
}

export function useSaveManual(key: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: ManualDoc & { baseUpdatedAt: string | null }) => manualsApi.save(key, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}

export function useResetManual(key: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => manualsApi.reset(key),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}
