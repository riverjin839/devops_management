import { ArrowLeft } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { MacCard } from '@/components/ui/MacCard';
import { EmptyState } from '@/components/common';
import { MiddleTruncate } from '@/components/common/MiddleTruncate';
import { k8sResourcesApi } from '@/services/api';
import type { K8sResourceRow, K8sCrdInfo } from '@/types';
import { age, errMsg } from './k8sManageHelpers';
import { RowsSkeleton } from './RowsSkeleton';

// ── CRD 패널 ──────────────────────────────────────────────────────────────────
interface CrdPanelProps {
  clusterId: string;
  selectedCrd: K8sCrdInfo | null;
  setSelectedCrd: (c: K8sCrdInfo | null) => void;
  onOpenObject: (crd: K8sCrdInfo, row: K8sResourceRow) => void;
}
export function CrdPanel({ clusterId, selectedCrd, setSelectedCrd, onOpenObject }: CrdPanelProps) {
  const crds = useQuery({
    queryKey: ['k8s-mng-crds', clusterId],
    queryFn: async () => (await k8sResourcesApi.crds(clusterId)).data,
    enabled: !!clusterId,
  });
  const objects = useQuery({
    queryKey: ['k8s-mng-crd-objs', clusterId, selectedCrd?.name],
    queryFn: async () => (await k8sResourcesApi.crdObjects(clusterId, selectedCrd!.group, selectedCrd!.version, selectedCrd!.plural)).data,
    enabled: !!clusterId && !!selectedCrd,
    retry: false,
  });

  if (selectedCrd) {
    // additionalPrinterColumns 기반 동적 컬럼 (kubectl 파리티) — 없으면 summary 폴백
    const dynCols = objects.data?.columns ?? [];
    const namespaced = selectedCrd.scope === 'Namespaced';
    const grid = {
      gridTemplateColumns: [
        'minmax(160px,1.4fr)',
        ...(namespaced ? ['minmax(120px,160px)'] : []),
        ...(dynCols.length > 0 ? dynCols.map(() => 'minmax(80px,1fr)') : ['1fr']),
        '60px',
      ].join(' '),
    };
    return (
      <MacCard
        title={`${selectedCrd.kind} (${selectedCrd.group})`}
        bodyPadding="p-0"
        actions={
          <button onClick={() => setSelectedCrd(null)} className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline">
            <ArrowLeft className="w-3.5 h-3.5" /> CRD 목록
          </button>
        }
      >
        <div className="grid gap-2 px-4 py-1.5 text-xs font-semibold text-muted-foreground border-b border-border bg-secondary/30" style={grid}>
          <span>이름</span>
          {namespaced && <span>네임스페이스</span>}
          {dynCols.length > 0 ? dynCols.map((c) => <span key={c.key} className="truncate">{c.label}</span>) : <span>Summary</span>}
          <span className="text-right">Age</span>
        </div>
        {objects.isLoading ? (
          <RowsSkeleton />
        ) : objects.isError ? (
          <div className="p-6 text-sm text-status-critical">조회 실패: {errMsg(objects.error)}</div>
        ) : (objects.data?.items.length ?? 0) === 0 ? (
          <EmptyState compact title="오브젝트가 없습니다." description="이 CRD 로 만든 오브젝트가 아직 없습니다." />
        ) : (
          objects.data!.items.map((r) => (
            <button key={`${r.namespace}/${r.name}`} onClick={() => onOpenObject(selectedCrd, r)}
              className="w-full grid gap-2 px-4 py-1.5 text-sm text-left border-b border-border/40 hover:bg-secondary/30 items-center" style={grid}>
              <MiddleTruncate text={r.name} className="font-medium" />
              {namespaced && <span className="truncate text-muted-foreground">{r.namespace ?? '—'}</span>}
              {dynCols.length > 0
                ? dynCols.map((c) => (
                    <span key={c.key} className="truncate text-muted-foreground" title={r.cols?.[c.key] ?? ''}>{r.cols?.[c.key] ?? '—'}</span>
                  ))
                : <span className="truncate text-muted-foreground">{r.summary}</span>}
              <span className="text-right text-muted-foreground tabular-nums">{age(r.ageSeconds)}</span>
            </button>
          ))
        )}
      </MacCard>
    );
  }

  return (
    <MacCard title="CRD 목록" bodyPadding="p-0">
      <div className="grid grid-cols-[1fr_1fr_90px] gap-2 px-4 py-1.5 text-xs font-semibold text-muted-foreground border-b border-border bg-secondary/30">
        <span>Kind</span><span>Group</span><span>Scope</span>
      </div>
      {crds.isLoading ? (
        <RowsSkeleton />
      ) : crds.isError ? (
        <div className="p-6 text-sm text-status-critical">조회 실패: {errMsg(crds.error)}</div>
      ) : (crds.data?.items.length ?? 0) === 0 ? (
        <EmptyState compact title="CRD 가 없습니다." description="이 클러스터에 설치된 CustomResourceDefinition 이 없습니다." />
      ) : (
        crds.data!.items.map((c) => (
          <button key={c.name} onClick={() => setSelectedCrd(c)}
            className="w-full grid grid-cols-[1fr_1fr_90px] gap-2 px-4 py-1.5 text-sm text-left border-b border-border/40 hover:bg-secondary/30">
            <span className="truncate font-medium">{c.kind}</span>
            <span className="truncate text-muted-foreground">{c.group}</span>
            <span className="text-muted-foreground">{c.scope}</span>
          </button>
        ))
      )}
    </MacCard>
  );
}
