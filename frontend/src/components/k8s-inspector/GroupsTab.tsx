// K8S 인스펙터 ▸ 그룹 — 좌: 그룹 목록(내가 만든 그룹 먼저) / 우: 고른 그룹의 항목·최근 결과·이력·설정(`GroupDetail`).
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useInspectorCluster, useInspectorDefs, useResetInspectorDef } from '@/hooks/useInspector';
import { useUrlParams } from '@/hooks/useUrlParams';
import { cn, formatApiError, formatNumber } from '@/lib/utils';
import { DefScopeTabs, OffBar, ScopeMark } from '@/components/cluster-defs/DefScope';
import { LoadingState, useToast } from '@/components/common';
import { ErrorState } from '@/components/common/EmptyState';
import { MacCard } from '@/components/ui/MacCard';
import { BTN, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { afterModalClose } from '@/components/service-config/afterModalClose';
import { GroupDetail } from './GroupDetail';
import { GroupDialog } from './GroupDialog';
import { LAYOUT, ROW, TABLE } from './inspectorMeta';
import type { RunOptions } from './runOptions';

export function GroupsTab({ clusterId, opts, onRun, onItem }: {
  clusterId: string; opts: RunOptions; onRun: (groupKey: string) => void; onItem: (itemKey: string) => void;
}) {
  const [params, setParams] = useUrlParams({ group: '', view: '', defs: '' });
  const common = !clusterId || params.defs === 'common';
  const itemsQ = useInspectorDefs(common ? '' : clusterId);
  const detailQ = useInspectorCluster(clusterId);
  const resetM = useResetInspectorDef(clusterId);
  const toast = useToast();
  const { canOperate, withHint } = useCanOperate(clusterId || null);
  const [creating, setCreating] = useState(false);
  if (itemsQ.isLoading) return <LoadingState />;
  if (itemsQ.isError) return <ErrorState error={itemsQ.error} onRetry={() => void itemsQ.refetch()} />;
  const items = itemsQ.data?.items ?? [];
  const groups = itemsQ.data?.groups ?? [];
  const stats = Object.fromEntries((detailQ.data?.groups ?? []).map((g) => [g.key, g]));
  const stage = detailQ.data?.state.stage;
  const mine = groups.filter((g) => !g.builtin);
  const sections = [{ label: '내가 만든 그룹', list: mine }, { label: '기본 그룹', list: groups.filter((g) => g.builtin) }].filter((s) => s.list.length);
  const current = groups.find((g) => g.key === params.group) ?? mine[0] ?? groups.find((g) => g.key === stage) ?? groups[0];

  return (
    <div className={cn(LAYOUT, 'lg:grid-cols-[320px_minmax(0,1fr)]')}>
      {creating && <GroupDialog initial={null} items={items} onClose={() => setCreating(false)} onSaved={(key) => afterModalClose(() => setParams({ group: key, view: null }))} />}
      <MacCard rootClassName="flex min-h-0 min-w-0 flex-col" bodyPadding="p-0" className="min-h-0 flex-1 overflow-auto"
        actions={(
          <>
            <DefScopeTabs clusterId={clusterId} common={common} onChange={(defs) => setParams({ defs })} />
            <button type="button" className={cn(BTN, 'ml-auto')} onClick={() => { setParams({ defs: 'common' }); setCreating(true); }} disabled={!canOperate} title={withHint('공통에 그룹 만들기 — 모든 클러스터')}><Plus className="h-4 w-4" aria-hidden />그룹</button>
          </>
        )}>
        <table className={cn(TABLE, 'table-fixed')}>
          <colgroup><col /><col className="w-14" /><col className="w-20" /></colgroup>
          <thead>
            <tr>
              <th className={SHEET_TH}>그룹명</th>
              <th className={cn(SHEET_TH, 'text-right')}>항목</th>
              <th className={cn(SHEET_TH, 'text-right')} title="이 클러스터의 최근 결과 — 앞의 빨간 수는 실패">통과</th>
            </tr>
          </thead>
          {sections.map((sec) => (
            <tbody key={sec.label}>
              <tr><th scope="colgroup" colSpan={3} className={cn(SHEET_TH, 'py-1 text-xs')}>{sec.label} <span className="font-normal tabular-nums">{sec.list.length}</span></th></tr>
              {sec.list.map((g) => {
                const s = stats[g.key];
                const fail = s ? (s.counts.fail ?? 0) + (s.counts.error ?? 0) : 0;
                const on = current?.key === g.key;
                return (
                  <tr key={g.key} className={cn(ROW, 'cursor-pointer', on && 'bg-primary/5')} onClick={() => setParams({ group: g.key })}>
                    <td className={cn(SHEET_TD, 'truncate')} title={g.hint}>
                      <button type="button" aria-current={on || undefined} className={cn('font-medium', on && 'text-primary')}>{g.name}</button>
                      {g.key === stage && <span className="ml-1.5 text-xs font-semibold">현재</span>}
                      <ScopeMark scope={g.scope} by={null} />
                    </td>
                    <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{items.filter((it) => it.groups.includes(g.key)).length}</td>
                    <td className={cn(SHEET_TD, 'text-right tabular-nums')}>
                      {s ? <>{fail > 0 && <span className="mr-1.5 font-semibold text-status-critical">{formatNumber(fail)}</span>}{s.passed}/{formatNumber(s.total)}</> : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
        <OffBar rows={itemsQ.data?.off?.groups} disabled={!canOperate || resetM.isPending} hint={canOperate ? undefined : withHint('되돌리기')}
          onRestore={(r) => resetM.mutate({ kind: 'groups', key: r.key }, { onError: (e) => toast.error(`${r.name} 되돌리기 실패`, formatApiError(e)) })} />
      </MacCard>
      {current && (
        <GroupDetail key={`${String(common)}:${current.key}`} clusterId={clusterId} common={common} group={current} groups={groups} items={items} detail={detailQ.data} opts={opts}
          onRun={() => onRun(current.key)} onItem={onItem} onDeleted={() => afterModalClose(() => setParams({ group: null }))} />
      )}
    </div>
  );
}
