// 파드 용량 / 상태 카드 — 개요 스냅샷에서 파생된 pods-summary(요청 스레드가 apiserver 를 치지 않음).
// 카드 2장의 프레임은 항상 유지하고 내부만 교체한다(클러스터 전환/재집계 시 blank-out 방지).
import { MacCard } from '@/components/ui/MacCard';
import { ErrorState, Skeleton } from '@/components/common';
import { usePodsSummary } from '@/hooks/useK8sAllocation';
import { fmtN } from './format';
import { StatTile } from '@/components/common/StatTile';
import { RefreshIconButton, StatTooltip } from './primitives';
import { formatNumber } from '@/lib/utils';

// tone 은 비정상 버킷에만 — Running/Succeeded 같은 정상 수치는 중립(D-118). 0 이면 StatTile 이 자동 중립.
const POD_STATUS_META: { key: string; label: string; tone?: 'warning' | 'critical' }[] = [
  { key: 'running', label: '실행 중' },
  { key: 'pending', label: '대기', tone: 'warning' },
  { key: 'error', label: '오류', tone: 'critical' },
  { key: 'failed', label: '실패', tone: 'critical' },
  { key: 'succeeded', label: '완료' },
  { key: 'unknown', label: '알 수 없음' },
];
// 0개여도 항상 노출하는 핵심 버킷
const POD_STATUS_ALWAYS = ['running', 'pending', 'error'];

export function PodCapacityStatusCards({ clusterId }: { clusterId: string }) {
  const { data, isLoading, isFetching, isError, error, refetch } = usePodsSummary(clusterId);
  const onRefresh = () => { void refetch(); };
  const loading = isLoading && !data;
  const failed = isError && !data;
  const cap = data?.capacity;
  const counts = data?.statusCounts ?? {};
  const computing = data?.status === 'computing' && !data.totalPods;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
      <MacCard title="파드 용량" bodyPadding="p-3"
        actions={<RefreshIconButton label="파드 용량" onRefresh={onRefresh} refreshing={isFetching} />}>
        <div className="min-h-16">
          {loading ? <Skeleton className="h-16 w-full" />
            : failed ? <ErrorState error={error} title="파드 용량을 불러오지 못했습니다" onRetry={onRefresh} compact />
            : computing || !cap ? <Skeleton className="h-16 w-full" />
            : (
              <div className="grid grid-cols-3 gap-2">
                <StatTile label="스케줄 가능 파드" value={fmtN(cap.schedulableFreeSlots)}
                  hint={<StatTooltip><p>Ready·비cordon 노드({formatNumber(cap.nodesSchedulable)}/{formatNumber(cap.nodesTotal)})의 할당 가능 {fmtN(cap.schedulableAllocatablePods)}개 중 남은 슬롯(현재 파드 개수 기준, 크기 무관).</p></StatTooltip>} />
                <StatTile label="전체 파드" value={fmtN(data.totalPods)}
                  hint={data.terminalCounted === false ? <StatTooltip><p>종료(완료·실패) 파드는 제외된 수입니다(K8S_ALLOC_COUNT_TERMINAL_PODS=0).</p></StatTooltip> : undefined} />
                <StatTile label="할당 가능 파드" value={fmtN(cap.allocatablePods)}
                  hint={<StatTooltip><p>전체 노드 <code>allocatable.pods</code>(max-pods) 합계.</p></StatTooltip>} />
              </div>
            )}
        </div>
      </MacCard>
      <MacCard title="파드 상태" bodyPadding="p-3"
        actions={<RefreshIconButton label="파드 상태" onRefresh={onRefresh} refreshing={isFetching} />}>
        <div className="min-h-16">
          {loading || computing || (!data && !failed) ? <Skeleton className="h-16 w-full" />
            : failed ? <ErrorState error={error} title="파드 상태를 불러오지 못했습니다" onRetry={onRefresh} compact />
            : (
              <div className="grid grid-cols-3 gap-2">
                {POD_STATUS_META
                  .filter((m) => POD_STATUS_ALWAYS.includes(m.key) || (counts[m.key] ?? 0) > 0)
                  .map((m) => (
                    <StatTile key={m.key} label={m.label} value={fmtN(counts[m.key] ?? 0)} tone={m.tone} />
                  ))}
              </div>
            )}
        </div>
      </MacCard>
    </div>
  );
}
