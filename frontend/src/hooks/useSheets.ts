import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { sheetsApi } from '@/services/api';

export function useSheetList(q?: string) {
  return useQuery({
    queryKey: ['sheets', q ?? ''],
    queryFn: () => sheetsApi.list(q).then((r) => r.data),
  });
}

/** 편집기는 문서를 한 번 읽어 자체 상태로 들고 간다 — 창 포커스마다 다시 읽어 편집 중 내용을 덮지 않게. */
export function useSheetDoc(id: string | undefined) {
  return useQuery({
    queryKey: ['sheet', id],
    queryFn: () => sheetsApi.get(id as string).then((r) => r.data),
    enabled: !!id,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

export function useCreateSheet() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: { title: string }) => sheetsApi.create(data).then((r) => r.data),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['sheets'] }); },
  });
}

export function useDeleteSheet() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => sheetsApi.remove(id),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['sheets'] }); },
  });
}

export function useRenameSheet() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) => sheetsApi.update(id, { title }).then((r) => r.data),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['sheets'] }); },
  });
}
