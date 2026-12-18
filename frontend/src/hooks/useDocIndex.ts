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
  });
}
