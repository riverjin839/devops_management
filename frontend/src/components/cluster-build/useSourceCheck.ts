import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { BuildSource } from '@/types';

/** 고치는 동안 검사한다 — 잠깐 멈추면 서버에 묻고, 그동안은 앞 결과를 보인다. */
export function useSourceCheck<R>(key: readonly unknown[], source: BuildSource | null, check: (s: BuildSource) => Promise<R>) {
  const [settled, setSettled] = useState(source);
  useEffect(() => {
    const t = setTimeout(() => setSettled(source), 400);
    return () => clearTimeout(t);
  }, [source]);
  const q = useQuery({
    queryKey: ['cluster-build-plan', 'check', ...key, settled], queryFn: () => check(settled!), enabled: !!settled,
    placeholderData: keepPreviousData, staleTime: 60_000, gcTime: 60_000, retry: false,
  });
  return { data: q.data, error: q.error, checking: settled !== source || q.isFetching };
}
