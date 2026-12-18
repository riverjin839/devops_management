import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { docIndexApi } from '@/services/api';

export function useDocIndex(params: { q: string; kind: string; state: '' | 'problem' | 'ok' }) {
  return useQuery({
    queryKey: ['doc-index', params],
    queryFn: () => docIndexApi.list({
      q: params.q.trim() || undefined,
      kind: params.kind || undefined,
      state: params.state || undefined,
      limit: 1000,
    }).then((r) => r.data),
    placeholderData: keepPreviousData,
  });
}

export function useDocIndexSummary() {
  return useQuery({
    queryKey: ['doc-index', 'summary'],
    queryFn: () => docIndexApi.summary().then((r) => r.data),
    // 종류마다 목록을 다시 세므로 사이드바가 열릴 때마다 부르지 않는다.
    staleTime: 60_000,
  });
}

export function useDocDetail(kind: string, id: string) {
  return useQuery({
    queryKey: ['doc-index', 'detail', kind, id],
    queryFn: () => docIndexApi.detail(kind, id).then((r) => r.data),
  });
}

export function useDocRelated(kind: string, id: string, enabled: boolean) {
  return useQuery({
    queryKey: ['doc-index', 'related', kind, id],
    queryFn: () => docIndexApi.related(kind, id).then((r) => r.data.items),
    enabled,
  });
}
