import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { EmptyState, ErrorState, LoadingState, LogViewer, SegTabs } from '@/components/common';
import { analyzeApi } from '@/services/api';
import { cn } from '@/lib/utils';

/** 상세 서랍 「로그」 — 파드 하나의 최근 200줄(현재·이전 컨테이너). 워크로드는 관계의 파드 중에서 고른다(문제 파드가 먼저). */
export function PodLogsView({ clusterId, namespace, pods }: { clusterId: string; namespace: string; pods: string[] }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [which, setWhich] = useState<'current' | 'previous'>('current');
  const pod = picked && pods.includes(picked) ? picked : pods[0];
  const q = useQuery({
    queryKey: ['k8s-drawer-logs', clusterId, namespace, pod],
    queryFn: async () => (await analyzeApi.fetchContext(clusterId, namespace, pod, 200)).data,
    enabled: !!pod,
  });
  if (!pods.length) return <EmptyState compact title="파드 없음" />;
  const text = which === 'previous' ? q.data?.previousLogs ?? '' : q.data?.currentLogs ?? '';
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {pods.length > 1 && pods.slice(0, 12).map((p) => (
          <button key={p} type="button" onClick={() => setPicked(p)} aria-pressed={p === pod}
            className={cn('rounded border px-2 py-0.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              p === pod ? 'border-primary text-primary' : 'border-border text-muted-foreground hover:bg-secondary')}>
            {p}
          </button>
        ))}
        <SegTabs label="컨테이너" value={which} onChange={setWhich} className="ml-auto"
          options={[['current', '현재'], ['previous', '이전', '재시작 전 컨테이너']] as const} />
      </div>
      {q.isLoading ? <LoadingState compact />
        : q.isError ? <ErrorState error={q.error} onRetry={() => { void q.refetch(); }} />
        : text ? <LogViewer text={text} maxHeight="max-h-[70vh]" popoutTitle={`${pod} 로그`} />
        : <EmptyState compact title={which === 'previous' ? '이전 로그 없음' : '로그 없음'} />}
      {q.data?.container && <p className="m-0 text-xs text-muted-foreground">컨테이너 {q.data.container}</p>}
    </div>
  );
}
