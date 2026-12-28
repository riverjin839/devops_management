import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { noticesApi } from '@/services/api';
import type { NoticeInput } from '@/types';

const KEY = ['notices'] as const;

export function useNotices(params?: { kind?: string; q?: string; limit?: number }) {
  return useQuery({
    queryKey: [...KEY, params ?? {}],
    queryFn: async () => (await noticesApi.list(params)).data,
    staleTime: 60_000,
  });
}

export function useSaveNotice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id?: string; data: NoticeInput }) =>
      id ? noticesApi.update(id, data) : noticesApi.create(data),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}

export function useDeleteNotice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => noticesApi.delete(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}
