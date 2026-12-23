// K8S 인스펙터 ▸ 그룹 — 좌: 그룹 목록(내가 만든 그룹 먼저) / 우: 고른 그룹의 항목·최근 결과·이력·설정(`GroupDetail`).
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useDropInspectorOverride, useInspectorCluster, useInspectorItems } from '@/hooks/useInspector';
import { useUrlParams } from '@/hooks/useUrlParams';
import { cn, formatApiError } from '@/lib/utils';
import { InfoHint, LoadingState, useToast } from '@/components/common';
import { ErrorState } from '@/components/common/EmptyState';
import { MacCard } from '@/components/ui/MacCard';
import { BTN, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { afterModalClose } from '@/components/service-config/afterModalClose';
import { GroupDetail } from './GroupDetail';
import { GroupDialog } from './GroupDialog';
import { OwnMark } from './InspectorCells';
import { LAYOUT, ROW, TABLE } from './inspectorMeta';
import type { RunOptions } from './runOptions';

export function GroupsTab({ clusterId, opts, onRun, onItem }: {
  clusterId: string; opts: RunOptions; onRun: (groupKey: string) => void; onItem: (itemKey: string) => void;
}) {
  const itemsQ = useInspectorItems(clusterId);
  const detailQ = useInspectorCluster(clusterId);
  const [params, setParams] = useUrlParams({ group: '', view: '' });
  const { canOperate, withHint } = useCanOperate(clusterId || null);
  const [creating, setCreating] = useState(false);
  const dropM = useDropInspectorOverride(clusterId);
  const toast = useToast();
  if (itemsQ.isLoading) return <LoadingState />;
  if (itemsQ.isError) return <ErrorState error={itemsQ.error} onRetry={() => void itemsQ.refetch()} />;
  const items = itemsQ.data?.items ?? [];
  const groups = itemsQ.data?.groups ?? [];
  const removed = itemsQ.data?.removedGroups ?? [];
  const restore = (g: { key: string; name: string }) => dropM.mutate({ kind: 'group', key: g.key }, {
    onSuccess: () => toast.success(`${g.name} 그룹 다시 사용`),
    onError: (e) => toast.error('그룹을 되살리지 못함', formatApiError(e)),
  });
  const stats = Object.fromEntries((detailQ.data?.groups ?? []).map((g) => [g.key, g]));
  const stage = detailQ.data?.state.stage;
  const mine = groups.filter((g) => !g.builtin);
  const sections = [{ label: '내가 만든 그룹', list: mine }, { label: '기본 그룹', list: groups.filter((g) => g.builtin) }].filter((s) => s.list.length);
  const current = groups.find((g) => g.key === params.group) ?? mine[0] ?? groups.find((g) => g.key === stage) ?? groups[0];

  return (
    <div className={cn(LAYOUT, 'lg:grid-cols-[320px_minmax(0,1fr)]')}>
      {creating && <GroupDialog initial={null} items={items} clusterId={clusterId} onClose={() => setCreating(false)} onSaved={(key) => afterModalClose(() => setParams({ group: key, view: null }))} />}
      <MacCard title="그룹" titleExtra={<InfoHint text="항목 묶음. DAY0~3 은 기본 그룹 — 현재 DAY 그룹의 실패 심각도 항목이 모두 통과해야 다음 DAY 로 전환합니다. 내가 만든 그룹은 전환과 무관하고 실행 탭에 나옵니다." />}
        rootClassName="flex min-h-0 min-w-0 flex-col" bodyPadding="p-0" className="min-h-0 flex-1 overflow-auto"
        actions={<button type="button" className={BTN} onClick={() => setCreating(true)} disabled={!canOperate} title={withHint('그룹 만들기')}><Plus className="h-4 w-4" aria-hidden />그룹</button>}>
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
                      <button type="button" aria-current={on || undefined} className={cn('font-medium', on && 'text-primary')}>{g.name}</button><OwnMark own={g.own} />
                      {g.clusterIds.length > 0 && <span className="ml-1.5 text-xs font-medium text-primary" title="일부 클러스터에만 있는 그룹">전용</span>}
                      {g.key === stage && <span className="ml-1.5 text-xs text-primary">현재</span>}
                    </td>
                    <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{items.filter((it) => it.groups.includes(g.key)).length}</td>
                    <td className={cn(SHEET_TD, 'text-right tabular-nums')}>
                      {s ? <>{fail > 0 && <span className="mr-1.5 font-semibold text-status-critical">{fail}</span>}{s.passed}/{s.total}</> : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          ))}
          {removed.length > 0 && (
            <tbody>
              <tr><th scope="colgroup" colSpan={3} className={cn(SHEET_TH, 'py-1 text-xs')} title="이 클러스터에서만 뺀 공통 그룹">제외 <span className="font-normal tabular-nums">{removed.length}</span></th></tr>
              {removed.map((g) => (
                <tr key={g.key} className={ROW}>
                  <td className={cn(SHEET_TD, 'truncate text-muted-foreground')}>{g.name}</td>
                  <td colSpan={2} className={cn(SHEET_TD, 'text-right')}>
                    <button type="button" className="text-primary hover:underline disabled:opacity-50" disabled={!canOperate || dropM.isPending} title={withHint('이 클러스터에서 다시 사용')} onClick={() => restore(g)}>되살리기</button>
                  </td>
                </tr>
              ))}
            </tbody>
          )}
        </table>
      </MacCard>
      {current && (
        <GroupDetail key={current.key} clusterId={clusterId} group={current} groups={groups} items={items} detail={detailQ.data} opts={opts}
          onRun={() => onRun(current.key)} onItem={onItem} onDeleted={() => afterModalClose(() => setParams({ group: null }))} />
      )}
    </div>
  );
}
