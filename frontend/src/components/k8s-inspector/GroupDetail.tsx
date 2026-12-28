// K8S 인스펙터 ▸ 그룹 상세 — 항목(최근 결과와 함께 보고 넣고 뺀다) · 이력(이 그룹이 들어간 실행) · 설정(영역·EXECUTOR·SSH).
// 현재 DAY 그룹이면 아래에 다음 DAY 전환 줄이 붙는다.
import { Fragment, useState } from 'react';
import { ArrowRight, Minus, Pencil, Play, Plus, Search } from 'lucide-react';
import { BusyLabel } from '@/components/ui/button';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useAdvanceInspector, useDeleteInspectorGroup, useInspectorRuns, useResetInspectorDef, useSaveInspectorGroup } from '@/hooks/useInspector';
import { useUrlParams } from '@/hooks/useUrlParams';
import { cn, formatApiError, formatNumber } from '@/lib/utils';
import { ConfirmDialog, LoadingState, SegTabs, useToast } from '@/components/common';
import { EmptyState, ErrorState } from '@/components/common/EmptyState';
import { MacCard } from '@/components/ui/MacCard';
import { fieldClass } from '@/components/ui/input';
import { BTN, BTN_ICON, LEVEL_TEXT, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { afterModalClose } from '@/components/service-config/afterModalClose';
import type { InspectorClusterDetail, InspectorGroup, InspectorItem, InspectorResult } from '@/types';
import { GroupDialog } from './GroupDialog';
import { GroupSettings } from './GroupSettings';
import { ResultDetail } from './InspectorCells';
import { AREAS, AREA_LABEL, ROW, STATUS_LABEL, STATUS_LEVEL, STATUS_RANK, TABLE, fmtTime } from './inspectorMeta';
import { RunHistory } from './RunHistory';
import type { RunOptions } from './runOptions';

type View = 'items' | 'history' | 'settings';

interface Props {
  clusterId: string; /** false 면 이 클러스터에서만 바꾼다(D-321). */ common: boolean; group: InspectorGroup; groups: InspectorGroup[]; items: InspectorItem[]; detail: InspectorClusterDetail | undefined;
  opts: RunOptions; onRun: () => void; onItem: (itemKey: string) => void; onDeleted: () => void;
}

export function GroupDetail({ clusterId, common, group, groups, items, detail, opts, onRun, onItem, onDeleted }: Props) {
  const [params, setParams] = useUrlParams({ view: '' });
  const view: View = params.view === 'history' || params.view === 'settings' ? params.view : 'items';
  const [dialog, setDialog] = useState<'info' | 'items' | null>(null);
  const [deleting, setDeleting] = useState(false);
  const delM = useDeleteInspectorGroup();
  const resetM = useResetInspectorDef(clusterId);
  const removal = common || group.scope === 'own' ? '삭제' : '공통값으로';
  const removable = common ? !group.stage : group.scope !== 'common';
  const toast = useToast();
  const { canOperate, withHint } = useCanOperate(clusterId || null);
  const mine = items.filter((it) => it.groups.includes(group.key));
  // mutate 콜백은 목록이 갱신돼 이 화면이 사라지면 불리지 않으므로 끝을 직접 기다린다.
  const remove = async () => {
    try {
      await (common ? delM.mutateAsync(group.key) : resetM.mutateAsync({ kind: 'groups', key: group.key }));
      setDeleting(false);
      toast.success(`${group.name} 그룹 ${removal}`);
      onDeleted();
    } catch (e) {
      toast.error(`그룹 ${removal} 실패`, formatApiError(e));
    }
  };
  return (
    <MacCard title={group.name} description={group.hint} rootClassName="flex min-h-0 min-w-0 flex-col" bodyPadding="p-0" className="flex min-h-0 flex-1 flex-col"
      actions={(
        <>
          <SegTabs mode="tabs" label="그룹 보기" value={view} onChange={(v) => setParams({ view: v === 'items' ? null : v })}
            options={[['items', '항목'], ['history', '이력'], ['settings', '설정']] as const} />
          <button type="button" className={BTN_ICON} onClick={() => setDialog('info')} disabled={!canOperate} title={withHint('이름·설명 고치기')} aria-label="이름·설명 고치기"><Pencil className="h-4 w-4" aria-hidden /></button>
          <button type="button" className={BTN} onClick={onRun} disabled={!mine.length} title="실행 탭에서 이 그룹을 고른 채로 엽니다"><Play className="h-4 w-4" aria-hidden />실행</button>
        </>
      )}>
      {dialog && <GroupDialog initial={group} items={items} part={dialog} clusterId={common ? undefined : clusterId} onClose={() => setDialog(null)}
        removal={removal} onRemove={dialog === 'info' && removable ? () => afterModalClose(() => setDeleting(true)) : undefined} />}
      <ConfirmDialog open={deleting} danger={removal === '삭제'} title={`${group.name} 그룹 ${removal}`} confirmLabel={removal}
        description={removal === '삭제' ? '묶음과 이 그룹의 정기 실행을 지웁니다. 항목과 실행 이력은 남습니다.' : '이 클러스터에서 고친 이름과 넣고 뺀 항목을 버립니다.'} busy={delM.isPending || resetM.isPending} onConfirm={() => void remove()} onCancel={() => setDeleting(false)} />
      <div className="min-h-0 flex-1 overflow-auto">
        {view === 'history' ? <GroupHistory clusterId={clusterId} group={group} groups={groups} items={items} />
          : view === 'settings' ? <GroupSettings groupKey={group.key} items={items} opts={opts} />
          : <GroupItems clusterId={common ? undefined : clusterId} group={group} items={mine} detail={detail} canOperate={canOperate} withHint={withHint} onAdd={() => setDialog('items')} onItem={onItem} />}
      </div>
      {view === 'items' && detail?.state.stage === group.key && <StageGate clusterId={clusterId} group={group} detail={detail} />}
    </MacCard>
  );
}

function GroupItems({ clusterId, group, items, detail, canOperate, withHint, onAdd, onItem }: {
  group: InspectorGroup; items: InspectorItem[]; detail: InspectorClusterDetail | undefined;
  canOperate: boolean; withHint: (label: string) => string; clusterId?: string; onAdd: () => void; onItem: (itemKey: string) => void;
}) {
  const [q, setQ] = useState('');
  const [area, setArea] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const saveM = useSaveInspectorGroup();
  const toast = useToast();
  const saved = new Map((detail?.results ?? []).map((r) => [r.key, r]));
  const resultOf = (k: string): InspectorResult => saved.get(k) ?? { key: k, status: 'pending', value: '', nodes: [], checkedAt: null };
  const needle = q.trim().toLowerCase();
  const rows = items
    .filter((it) => (!area || it.area === area) && (!needle || it.title.toLowerCase().includes(needle) || it.command.toLowerCase().includes(needle)))
    .sort((a, b) => STATUS_RANK[resultOf(a.key).status] - STATUS_RANK[resultOf(b.key).status] || AREAS.indexOf(a.area) - AREAS.indexOf(b.area));
  const count = (...st: InspectorResult['status'][]) => items.filter((it) => st.includes(resultOf(it.key).status)).length;
  const last = items.map((it) => resultOf(it.key).checkedAt ?? '').sort().pop();
  const [fail, warn, error, pending] = [count('fail'), count('warn'), count('error'), count('pending')];
  const toggle = (k: string) => setPicked((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  const removePicked = () => {
    saveM.mutate({ key: group.key, clusterId, body: { name: group.name, hint: group.hint, itemKeys: items.map((it) => it.key).filter((k) => !picked.has(k)) } }, {
      onSuccess: () => { toast.success(`${group.name} 에서 ${picked.size}개 뺌`); setPicked(new Set()); },
      onError: (e) => toast.error('그룹에서 빼기 실패', formatApiError(e)),
    });
  };

  if (!items.length) return <EmptyState compact title="항목 없음" action={canOperate ? { label: '항목 넣기', onClick: onAdd } : undefined} />;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-1.5 text-xs text-muted-foreground">
        <span className="tabular-nums">
          {fail > 0 && <span className="font-semibold text-status-critical">실패 {formatNumber(fail)} · </span>}
          {warn > 0 && <span className="text-status-warning">경고 {formatNumber(warn)} · </span>}
          {error > 0 && <>수집 실패 {formatNumber(error)} · </>}
          통과 {formatNumber(count('pass', 'na'))}{pending > 0 && ` · 미실행 ${pending}`}
          {last && <span className="ml-2">{fmtTime(last)}</span>}
        </span>
        <label className="ml-auto flex items-center gap-1"><Search className="h-3.5 w-3.5" aria-hidden />
          <input className="h-8 w-36 bg-transparent text-sm outline-none" placeholder="이름·명령" value={q} onChange={(e) => setQ(e.target.value)} aria-label="그룹 항목 검색" />
        </label>
        <select className={cn(fieldClass, 'h-8 px-2 text-xs')} aria-label="영역" value={area} onChange={(e) => setArea(e.target.value)}>
          <option value="">영역</option>{AREAS.map((a) => <option key={a} value={a}>{AREA_LABEL[a]}</option>)}
        </select>
        {picked.size > 0
          ? <button type="button" className={cn(BTN, 'text-status-critical')} onClick={removePicked} disabled={!canOperate || saveM.isPending} title={withHint('그룹에서 빼기 — 항목은 지워지지 않습니다')}><Minus className="h-4 w-4" aria-hidden />빼기 {picked.size}</button>
          : <button type="button" className={BTN} onClick={onAdd} disabled={!canOperate} title={withHint('그룹에 항목 넣기')}><Plus className="h-4 w-4" aria-hidden />항목</button>}
      </div>
      {rows.length === 0 ? <EmptyState compact title="맞는 항목 없음" /> : (
        <table className={cn(TABLE, 'min-w-[820px] table-fixed')}>
          <colgroup><col className="w-9" /><col className="w-24" /><col className="w-[24%]" /><col /><col /><col className="w-[24%]" /></colgroup>
          <thead>
            <tr>
              <th className={SHEET_TH}><input type="checkbox" className="h-4 w-4 accent-primary" aria-label="보이는 항목 모두 선택" checked={rows.every((it) => picked.has(it.key))}
                onChange={(e) => setPicked(e.target.checked ? new Set(rows.map((it) => it.key)) : new Set())} /></th>
              <th className={SHEET_TH}>영역</th><th className={SHEET_TH}>점검 항목</th><th className={SHEET_TH}>명령</th><th className={SHEET_TH}>통과 조건</th><th className={SHEET_TH}>최근 결과</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((it) => {
              const r = resultOf(it.key);
              const expanded = open === it.key;
              return (
                <Fragment key={it.key}>
                  <tr className={cn(ROW, 'cursor-pointer', r.status === 'fail' && 'bg-status-critical/5', !it.enabled && 'text-muted-foreground')} aria-expanded={expanded} onClick={() => setOpen(expanded ? null : it.key)}>
                    <td className={SHEET_TD} onClick={(e) => e.stopPropagation()}><input type="checkbox" className="h-4 w-4 accent-primary" aria-label={`${it.title} 선택`} checked={picked.has(it.key)} onChange={() => toggle(it.key)} /></td>
                    <td className={cn(SHEET_TD, 'truncate text-muted-foreground')}>{AREA_LABEL[it.area]}</td>
                    <td className={cn(SHEET_TD, 'truncate')} title={it.hint || it.title}>
                      <button type="button" className="text-primary hover:underline" title="항목 상세" onClick={(e) => { e.stopPropagation(); onItem(it.key); }}>{it.title}</button>
                      {!it.enabled && <span className="ml-1.5 text-xs">끔</span>}
                    </td>
                    <td className={cn(SHEET_TD, 'truncate font-mono text-xs')} title={it.command}>{it.command}</td>
                    <td className={cn(SHEET_TD, 'truncate')} title={it.condition}>{it.condition}</td>
                    <td className={cn(SHEET_TD, 'truncate', LEVEL_TEXT[STATUS_LEVEL[r.status]])} title={r.value}>{STATUS_LABEL[r.status]}{r.value && r.value !== STATUS_LABEL[r.status] && ` · ${r.value}`}</td>
                  </tr>
                  {expanded && <tr><td aria-hidden /><td colSpan={5} className={cn(SHEET_TD, 'whitespace-normal')}><ResultDetail item={it} result={r} /></td></tr>}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}

function GroupHistory({ clusterId, group, groups, items }: { clusterId: string; group: InspectorGroup; groups: InspectorGroup[]; items: InspectorItem[] }) {
  const q = useInspectorRuns(clusterId, { limit: 200, groupKey: group.key });
  if (q.isLoading) return <LoadingState compact />;
  if (q.isError) return <ErrorState compact error={q.error} onRetry={() => void q.refetch()} />;
  const runs = q.data ?? [];
  if (!runs.length) return <EmptyState compact title="실행 기록 없음" />;
  return <RunHistory clusterId={clusterId} runs={runs} items={items} names={Object.fromEntries(groups.map((g) => [g.key, g.name]))} />;
}

function StageGate({ clusterId, group, detail }: { clusterId: string; group: InspectorGroup; detail: InspectorClusterDetail }) {
  const [ack, setAck] = useState(false);
  const { canOperate, withHint } = useCanOperate(clusterId);
  const advanceM = useAdvanceInspector(clusterId);
  const toast = useToast();
  const gate = detail.groups.find((g) => g.key === group.key);
  if (!gate || !detail.nextStage) return null;
  const next = detail.nextStage.toUpperCase();
  const [fails, warns] = [gate.blockers.length, gate.warns.length];
  const advance = () => advanceM.mutate({ ackWarns: ack }, {
    onSuccess: (st) => { setAck(false); toast.success(`${st.stage.toUpperCase()} 로 전환했습니다`); },
    onError: (e) => toast.error(`${next} 전환 실패`, formatApiError(e)),
  });
  return (
    <div className="flex items-center justify-end gap-3 border-t border-border px-4 py-2 text-sm">
      {fails > 0 && <span className="text-status-critical" title={gate.blockers.map((b) => b.title).join('\n')}>전환 전 해결 {formatNumber(fails)}건</span>}
      {fails === 0 && warns > 0 && (
        <label className="flex items-center gap-2" title={gate.warns.map((w) => w.title).join('\n')}><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="h-4 w-4 accent-primary" />경고 {formatNumber(warns)}건 확인</label>
      )}
      <button type="button" className={BTN} onClick={advance} disabled={!canOperate || !gate.total || fails > 0 || (warns > 0 && !ack) || advanceM.isPending}
        title={!canOperate ? withHint(`${next} 전환`) : !gate.total ? `${group.name} 그룹에 항목 없음` : fails ? `실패 ${formatNumber(fails)}건` : warns && !ack ? `경고 ${formatNumber(warns)}건 확인 필요` : `${group.name} → ${next}`} aria-busy={advanceM.isPending}>
        <BusyLabel busy={advanceM.isPending}><ArrowRight className="h-4 w-4" aria-hidden />{next} 전환</BusyLabel>
      </button>
    </div>
  );
}
