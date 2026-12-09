import { useMemo, useState } from 'react';
import { AlertTriangle, Grid3x3, Settings2 } from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';
import { PageShell } from '@/components/common/PageShell';
import { EmptyState } from '@/components/common/EmptyState';
import { MacCard } from '@/components/ui/MacCard';
import { Button } from '@/components/ui/button';
import { CheckHeatmapGrid, CheckHeatmapSettingsPane } from '@/components/check-heatmap';
import { lastCheckedAt } from '@/components/check-heatmap/heatmapModel';
import { useCheckMatrixGrid } from '@/hooks/useCheckMatrix';
import { formatApiError, formatDateTime } from '@/lib/utils';

/**
 * 점검 히트맵(`/check-heatmap`) — 점검 매트릭스(`GET /check-matrix/grid`)와 같은 결과를
 * 클러스터(X) × 점검 항목(Y) 정사각형 셀 히트맵으로 한눈에 본다. 데스크톱 전용 화면.
 */
export function CheckHeatmapPage() {
  const { data: grid, isLoading, error } = useCheckMatrixGrid();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const last = useMemo(() => (grid ? lastCheckedAt(grid) : null), [grid]);
  const empty = grid && (grid.clusters.length === 0 || !grid.items.some((i) => i.enabled));

  return (
    <div className="app-min-h-screen bg-background">
      <PageShell density="console" sidebar={false} className="space-y-3">
        <PageHeader
          title="점검 히트맵"
          icon={Grid3x3}
          description={last ? `마지막 점검 ${formatDateTime(last)}` : '아직 점검 결과가 없습니다'}
          actions={
            <Button variant="outline" size="sm" className="rounded-xl" onClick={() => setSettingsOpen(true)}>
              <Settings2 aria-hidden /> 설정
            </Button>
          }
        />
        {error && grid && (
          <p role="status" className="flex items-center gap-1.5 text-sm text-status-warning">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden />
            새로고침 실패 — 표시 중인 결과는 {last ? formatDateTime(last) : '이전 조회'} 기준입니다 ({formatApiError(error)})
          </p>
        )}
        <MacCard bodyPadding="p-0">
          {isLoading && <p className="p-4 text-sm text-muted-foreground">불러오는 중…</p>}
          {error && !grid && (
            <EmptyState title="점검 결과를 불러오지 못했습니다" description={formatApiError(error)} compact />
          )}
          {empty && (
            <EmptyState
              title="표시할 점검이 없습니다"
              description="클러스터를 등록하고 점검 매트릭스에 항목을 추가하면 여기에 나타납니다."
              compact
            />
          )}
          {grid && !empty && <CheckHeatmapGrid grid={grid} />}
        </MacCard>
      </PageShell>
      <CheckHeatmapSettingsPane open={settingsOpen} onClose={() => setSettingsOpen(false)} items={grid?.items ?? []} />
    </div>
  );
}
