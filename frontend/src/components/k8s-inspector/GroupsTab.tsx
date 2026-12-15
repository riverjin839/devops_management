// K8S 인스펙터 ▸ 그룹 — 그룹 시트(항목 수·이 클러스터 통과·실행기별 항목 수·전환 관문) + 만들기·고치기 대화상자.
import { useState } from 'react';
import { Pencil, Play, Plus } from 'lucide-react';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useInspectorCluster, useInspectorItems } from '@/hooks/useInspector';
import { cn } from '@/lib/utils';
import { InfoHint, LoadingState } from '@/components/common';
import { ErrorState } from '@/components/common/EmptyState';
import { MacCard } from '@/components/ui/MacCard';
import { LevelIcon } from '@/components/manager/badges';
import { BTN, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import type { InspectorGroup } from '@/types';
import { GroupDialog } from './GroupDialog';
import { EXECUTORS, EX_LABEL, LAYOUT, ROW, TABLE } from './inspectorMeta';

export function GroupsTab({ clusterId, onRun }: { clusterId: string; onRun: (groupKey: string) => void }) {
  const itemsQ = useInspectorItems();
  const detailQ = useInspectorCluster(clusterId);
  const { canOperate, withHint } = useCanOperate(clusterId || null);
  const [dialog, setDialog] = useState<{ edit: InspectorGroup | null } | null>(null);
  if (itemsQ.isLoading) return <LoadingState />;
  if (itemsQ.isError) return <ErrorState error={itemsQ.error} onRetry={() => void itemsQ.refetch()} />;
  const items = itemsQ.data?.items ?? [];
  const groups = itemsQ.data?.groups ?? [];
  const stats = Object.fromEntries((detailQ.data?.groups ?? []).map((g) => [g.key, g]));
  const stage = detailQ.data?.state.stage;

  return (
    <div className={cn(LAYOUT, 'lg:grid-cols-1')}>
      {dialog && <GroupDialog initial={dialog.edit} items={items} onClose={() => setDialog(null)} />}
      <MacCard title="그룹" titleExtra={<InfoHint text="항목 묶음. DAY0~3 은 기본 그룹 — 현재 DAY 그룹의 실패 심각도 항목이 모두 통과해야 다음 DAY 로 전환합니다. 사용자 그룹은 전환과 무관합니다." />}
        rootClassName="flex min-h-0 flex-col" bodyPadding="p-0" className="min-h-0 flex-1 overflow-auto"
        actions={<button type="button" className={BTN} onClick={() => setDialog({ edit: null })} disabled={!canOperate} title={withHint('그룹 만들기')}><Plus className="h-4 w-4" aria-hidden />그룹</button>}>
        <table className={TABLE}>
          <thead>
            <tr>
              <th className={cn(SHEET_TH, 'w-8')} aria-label="상태" />
              <th className={SHEET_TH}>그룹</th>
              <th className={cn(SHEET_TH, 'text-right')}>항목</th>
              <th className={cn(SHEET_TH, 'text-right')}>통과</th>
              {EXECUTORS.map((e) => <th key={e} className={cn(SHEET_TH, 'text-right')}>{EX_LABEL[e]}</th>)}
              <th className={SHEET_TH}>전환 관문</th>
              <th className={SHEET_TH} aria-label="동작" />
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => {
              const s = stats[g.key];
              const mine = items.filter((it) => it.groups.includes(g.key));
              const fail = s ? (s.counts.fail ?? 0) + (s.counts.error ?? 0) : 0;
              const level = !s || !s.total ? 'unknown' : fail ? 'critical' : s.counts.warn ? 'warning' : s.passed === s.total ? 'ok' : 'unknown';
              return (
                <tr key={g.key} className={ROW}>
                  <td className={SHEET_TD}><LevelIcon level={level} /></td>
                  <td className={SHEET_TD} title={g.hint}>
                    <span className="font-medium">{g.name}</span>
                    {g.key === stage && <span className="ml-1.5 text-xs text-primary">현재</span>}
                  </td>
                  <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{mine.length}</td>
                  <td className={cn(SHEET_TD, 'text-right tabular-nums')}>
                    {s ? <>{fail > 0 && <span className="mr-1.5 font-semibold text-status-critical">{fail}</span>}{s.passed}/{s.total}</> : '—'}
                  </td>
                  {EXECUTORS.map((e) => {
                    const n = mine.filter((it) => it.executor === e).length;
                    return <td key={e} className={cn(SHEET_TD, 'text-right tabular-nums text-muted-foreground')}>{n || '—'}</td>;
                  })}
                  <td className={cn(SHEET_TD, 'text-muted-foreground')}>{g.stage ? '실패 0' : '—'}</td>
                  <td className={cn(SHEET_TD, 'text-right')}>
                    <span className="inline-flex gap-1.5">
                      <button type="button" className={BTN} onClick={() => setDialog({ edit: g })} disabled={!canOperate}
                        title={withHint(`${g.name} 고치기`)} aria-label={`${g.name} 고치기`}><Pencil className="h-3.5 w-3.5" aria-hidden /></button>
                      <button type="button" className={BTN} onClick={() => onRun(g.key)} disabled={!clusterId || !mine.length}>
                        <Play className="h-3.5 w-3.5" aria-hidden />실행
                      </button>
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </MacCard>
    </div>
  );
}
