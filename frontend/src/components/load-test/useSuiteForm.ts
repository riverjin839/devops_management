// 한 번에 테스트에서 고른 것 — 강도, StorageClass, 뺀 테스트.
import { useState } from 'react';
import { useToast } from '@/components/common';
import { useBenchOptions, useStartSuite, useSuitePreview } from '@/hooks/useLoadTest';
import { formatApiError } from '@/lib/utils';
import type { BenchKind, BenchLevel, BenchSuite } from '@/types';

export function useSuiteForm(clusterId: string, onStarted: (s: BenchSuite) => void) {
  const options = useBenchOptions(clusterId);
  const [level, setLevel] = useState<BenchLevel>('light');
  const [picked, setPicked] = useState<string | null>(null);
  const [off, setOff] = useState<ReadonlySet<BenchKind>>(new Set());
  const sc = picked ?? options.data?.storageClasses[0]?.name;
  const target = { level, ...(sc ? { storageClass: sc } : {}) };
  const plan = useSuitePreview(clusterId, target);
  const start = useStartSuite(clusterId);
  const toast = useToast();
  const chosen = (plan.data?.items ?? []).filter((i) => !i.error && !off.has(i.kind));
  return {
    options, level, setLevel, sc, setPicked, plan, off, chosen, busy: start.isPending,
    toggle: (k: BenchKind) => setOff((s) => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n; }),
    ready: chosen.length > 0 && !plan.isPlaceholderData,
    start: (confirm: string) => start.mutate({ ...target, kinds: chosen.map((i) => i.kind), confirm }, { onSuccess: onStarted, onError: (e) => toast.error('테스트 시작 실패', formatApiError(e)) }),
  };
}
