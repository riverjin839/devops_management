import { useQuery } from '@tanstack/react-query';
import { MacCard } from '@/components/ui/MacCard';
import { EmptyState } from '@/components/common';
import { MiddleTruncate } from '@/components/common/MiddleTruncate';
import { k8sHelmApi } from '@/services/api';
import type { HelmRelease } from '@/types';
import { errMsg } from './k8sManageHelpers';
import { RowsSkeleton } from './RowsSkeleton';
import { cn } from '@/lib/utils';
import { SHEET_HEAD } from '@/components/ui/sheet';

// ── Helm 패널 ─────────────────────────────────────────────────────────────────
/** Helm 릴리스 목록. `namespace` 를 주면 그 NS 의 릴리스만(NS 대시보드 임베드). */
export function HelmPanel({ clusterId, namespace, onOpen }: { clusterId: string; namespace?: string; onOpen: (r: HelmRelease) => void }) {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['k8s-mng-helm', clusterId, namespace ?? 'all'],
    queryFn: async () => (await k8sHelmApi.releases(clusterId, namespace)).data,
    enabled: !!clusterId,
    retry: false,
  });
  return (
    <MacCard title="Helm 릴리스" bodyPadding="p-0">
      <div className={cn('grid grid-cols-[1fr_140px_70px_1fr_90px] gap-2 px-4 py-1.5', SHEET_HEAD)}>
        <span>이름</span><span>네임스페이스</span><span>rev</span><span>차트</span><span />
      </div>
      {isLoading ? (
        <RowsSkeleton />
      ) : isError ? (
        <div className="p-6 text-sm text-status-critical">조회 실패: {errMsg(error)}</div>
      ) : (data?.items.length ?? 0) === 0 ? (
        <EmptyState compact title="Helm 릴리스가 없습니다." description={namespace ? '이 네임스페이스에 helm 으로 설치된 릴리스가 없습니다.' : '이 클러스터에 helm 으로 설치된 릴리스가 없습니다.'} />
      ) : (
        data!.items.map((r) => (
          <div key={`${r.namespace}/${r.name}`} className="grid grid-cols-[1fr_140px_70px_1fr_90px] gap-2 px-4 py-1.5 text-sm border-b border-border/40 items-center">
            <MiddleTruncate text={r.name} className="font-medium" />
            <span className="truncate text-muted-foreground">{r.namespace}</span>
            <span className="text-muted-foreground">{r.revision}</span>
            <span className="truncate text-muted-foreground">{r.chart} {r.status ? `· ${r.status}` : ''}</span>
            <div className="text-right">
              <button onClick={() => onOpen(r)} className="text-primary hover:underline">보기</button>
            </div>
          </div>
        ))
      )}
    </MacCard>
  );
}
