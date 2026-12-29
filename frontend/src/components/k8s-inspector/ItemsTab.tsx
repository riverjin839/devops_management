// K8S 인스펙터 ▸ 항목 — 좌: 점검 항목 시트(영역·점검 항목·EXECUTOR·명령·통과 조건) / 우: 항목 상세(보기 → 수정).
// 「이 클러스터」에서 고치면 공통과 다른 값만 이 클러스터에 저장된다(D-321). 추가·가져오기는 공통에만 한다.
// 목록 머리(거르기와 한 줄)에서 JSON 으로 내보내기·가져오기(서버가 전부 검사한 뒤 한꺼번에 저장 — 일부만 저장하지 않음), 고른 항목을 그룹에 넣기.
import { useMemo, useState } from 'react';
import { Download, Plus, Search, Upload } from 'lucide-react';
import { BusyLabel } from '@/components/ui/button';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useUrlParams } from '@/hooks/useUrlParams';
import { useImportInspectorItems, useInspectorDefs, useResetInspectorDef, useSaveInspectorGroup } from '@/hooks/useInspector';
import { inspectorApi } from '@/services/api';
import { cn, formatApiError, formatNumber } from '@/lib/utils';
import { InfoHint, LoadingState, useToast } from '@/components/common';
import { EmptyState, ErrorState } from '@/components/common/EmptyState';
import { MacCard } from '@/components/ui/MacCard';
import { fieldClass } from '@/components/ui/input';
import { BTN, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { DefScopeTabs, OffBar, ScopeMark } from '@/components/cluster-defs/DefScope';
import type { InspectorItemInput } from '@/types';
import { ItemEditor } from './ItemEditor';
import {
  AREAS, AREA_LABEL, EXECUTORS, EX_LABEL, LAYOUT, ROW, TABLE, toInput,
} from './inspectorMeta';
import { CmdCell, PassCell } from './InspectorCells';

/* 좁은 화면에서는 아이콘만 — 거르기와 버튼이 한 줄에 남게. */
const WIDE = 'max-[1399px]:sr-only';
const SELECT = cn(fieldClass, 'h-8 px-2 text-xs');

interface Pending { items: InspectorItemInput[]; fresh: number; overwrite: number; errors: string[] }

export function ItemsTab({ clusterId }: { clusterId: string }) {
  const [params, setParams] = useUrlParams({ item: '', area: '', ex: '', group: '', defs: '' });
  const common = !clusterId || params.defs === 'common';
  const scopeId = common ? '' : clusterId;
  const itemsQ = useInspectorDefs(scopeId);
  const all = useMemo(() => itemsQ.data?.items ?? [], [itemsQ.data]);
  const groups = useMemo(() => itemsQ.data?.groups ?? [], [itemsQ.data]);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState<Pending | null>(null);
  const { canOperate, withHint } = useCanOperate(scopeId || null);
  const toast = useToast();
  const importM = useImportInspectorItems();
  const groupM = useSaveInspectorGroup();
  const resetM = useResetInspectorDef(clusterId);
  const isNew = params.item === '__new__';
  const current = isNew ? null : all.find((it) => it.key === params.item) ?? all[0] ?? null;
  const needle = q.trim().toLowerCase();
  const rows = all.filter((it) => (!params.area || it.area === params.area) && (!params.ex || it.executor === params.ex)
    && (!params.group || it.groups.includes(params.group))
    && (!needle || it.title.toLowerCase().includes(needle) || it.key.includes(needle) || it.command.toLowerCase().includes(needle)));

  const exportJson = () => {
    const body = JSON.stringify(rows.map(toInput), null, 2);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([body], { type: 'application/json' }));
    a.download = 'inspector-items.json';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importJson = async (f: File | undefined) => {
    if (!f) return;
    try {
      const parsed: unknown = JSON.parse(await f.text());
      const list = (Array.isArray(parsed) ? parsed : (parsed as { items?: unknown }).items) as InspectorItemInput[] | undefined;
      if (!Array.isArray(list) || !list.length) throw new Error('항목 목록(JSON 배열)이 아닙니다');
      const v = (await inspectorApi.validateItems(list)).data.items;
      const errors = v.flatMap((r) => r.errors.map((e) => `${r.index + 1}행 ${list[r.index].title ?? ''}: ${e}`));
      setPending({ items: list, fresh: v.filter((r) => !r.exists).length, overwrite: v.filter((r) => r.exists).length, errors });
    } catch (e) {
      toast.error('항목 가져오기 실패', `${f.name} — ${e instanceof SyntaxError ? 'JSON 형식 오류' : formatApiError(e)}`);
    }
  };

  const applyImport = () => {
    if (!pending) return;
    importM.mutate({ items: pending.items, overwrite: pending.overwrite > 0 }, {
      onSuccess: (r) => { toast.success(`항목 가져오기 — 새로 ${r.created} · 덮어씀 ${r.updated}`); setPending(null); },
      onError: (e) => toast.error('항목 가져오기 실패', formatApiError(e)),
    });
  };

  const addToGroup = (key: string) => {
    const g = groups.find((x) => x.key === key);
    if (!g) return;
    groupM.mutate({ key, clusterId: scopeId, body: { name: g.name, hint: g.hint, itemKeys: [...new Set([...g.itemKeys, ...picked])] } }, {
      onSuccess: () => { toast.success(`${g.name} 에 ${picked.size}개 넣음`); setPicked(new Set()); },
      onError: (e) => toast.error('그룹에 넣기 실패', formatApiError(e)),
    });
  };

  if (itemsQ.isLoading) return <LoadingState />;
  if (itemsQ.isError) return <ErrorState error={itemsQ.error} onRetry={() => void itemsQ.refetch()} />;

  return (
    <div className={cn(LAYOUT, 'lg:grid-cols-[minmax(0,1fr)_420px] min-[1400px]:grid-cols-[minmax(0,1fr)_480px]')}>
      <MacCard rootClassName="flex min-h-0 min-w-0 flex-col" bodyPadding="p-0" className="min-h-0 flex-1 overflow-auto"
        actions={(
          <>
            <DefScopeTabs clusterId={clusterId} common={common} onChange={(defs) => { setPicked(new Set()); setPending(null); setParams({ defs }); }} />
            <label className="flex min-w-24 flex-1 items-center gap-1 text-muted-foreground"><Search className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <input className="h-8 w-full min-w-0 bg-transparent text-sm outline-none" placeholder="이름·명령" value={q} onChange={(e) => setQ(e.target.value)} aria-label="항목 검색" />
            </label>
            <span className="text-xs tabular-nums text-muted-foreground">{formatNumber(rows.length)}/{formatNumber(all.length)}</span>
            <select className={SELECT} aria-label="영역" value={params.area} onChange={(e) => setParams({ area: e.target.value || null })}>
              <option value="">영역</option>{AREAS.map((a) => <option key={a} value={a}>{AREA_LABEL[a]}</option>)}
            </select>
            <select className={SELECT} aria-label="EXECUTOR" value={params.ex} onChange={(e) => setParams({ ex: e.target.value || null })}>
              <option value="">EXECUTOR</option>{EXECUTORS.map((e) => <option key={e} value={e}>{EX_LABEL[e]}</option>)}
            </select>
            <select className={SELECT} aria-label="그룹" value={params.group} onChange={(e) => setParams({ group: e.target.value || null })}>
              <option value="">그룹</option>{groups.map((g) => <option key={g.key} value={g.key}>{g.name}</option>)}
            </select>
            {picked.size > 0 ? (
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">선택 {picked.size}
                <select className={SELECT} aria-label="그룹에 넣기" value="" disabled={!canOperate || groupM.isPending} onChange={(e) => addToGroup(e.target.value)}>
                  <option value="">그룹에 넣기</option>{groups.map((g) => <option key={g.key} value={g.key}>{g.name}</option>)}
                </select>
              </span>
            ) : (
              <span className="flex items-center gap-1.5">
                <button type="button" className={BTN} onClick={exportJson} title="보이는 항목을 JSON 으로"><Download className="h-4 w-4" aria-hidden /><span className={WIDE}>내보내기</span></button>
                {common && <label className={cn(BTN, 'cursor-pointer focus-within:ring-2 focus-within:ring-ring', !canOperate && 'pointer-events-none opacity-50')} title={canOperate ? '항목 JSON 가져오기' : withHint('가져오기')}>
                  <Upload className="h-4 w-4" aria-hidden /><span className={WIDE}>가져오기</span>
                  <input type="file" accept=".json" className="sr-only" aria-label="항목 JSON 가져오기" disabled={!canOperate}
                    onChange={(e) => { void importJson(e.target.files?.[0]); e.target.value = ''; }} />
                </label>}
                <button type="button" className={BTN} onClick={() => setParams({ item: '__new__', defs: 'common' })} disabled={!canOperate} title={withHint('공통에 항목 추가 — 모든 클러스터')}>
                  <Plus className="h-4 w-4" aria-hidden />항목
                </button>
              </span>
            )}
          </>
        )}>
        {pending && (
          <div className="flex items-center gap-2 border-b border-border bg-surface-container-high px-3 py-1.5 text-sm" role={pending.errors.length ? 'alert' : 'status'}>
            {pending.errors.length ? (
              <span className="min-w-0 truncate text-status-critical" title={pending.errors.join('\n')}>가져오기 불가 — 오류 {pending.errors.length}건 · {pending.errors[0]}</span>
            ) : (
              <span>가져오기 {pending.items.length}개 — 새로 {pending.fresh}{pending.overwrite ? ` · 덮어씀 ${pending.overwrite}` : ''}</span>
            )}
            <span className="ml-auto flex gap-1.5">
              <button type="button" className={BTN} onClick={() => setPending(null)}>취소</button>
              {!pending.errors.length && <button type="button" className={BTN} onClick={applyImport} disabled={importM.isPending} aria-busy={importM.isPending}><BusyLabel busy={importM.isPending}>적용</BusyLabel></button>}
            </span>
          </div>
        )}
        {rows.length === 0 ? <EmptyState compact title="항목 없음" /> : (
          <table className={cn(TABLE, 'min-w-[720px] table-fixed')}>
            <colgroup><col className="w-9" /><col className="w-24" /><col className="w-[30%]" /><col className="w-28" /><col /><col /></colgroup>
            <thead>
              <tr>
                <th className={SHEET_TH}>
                  <input type="checkbox" aria-label="보이는 항목 모두 선택" className="accent-primary" checked={rows.every((it) => picked.has(it.key))}
                    onChange={(e) => setPicked(e.target.checked ? new Set(rows.map((it) => it.key)) : new Set())} />
                </th>
                <th className={SHEET_TH}>영역</th><th className={SHEET_TH}>점검 항목</th><th className={SHEET_TH}>EXECUTOR</th><th className={SHEET_TH}>명령</th>
                <th className={SHEET_TH}><span className="inline-flex items-center gap-1">통과 조건 <InfoHint text="출력 해석 → 연산자 → 기준값. 맞으면 통과, 아니면 심각도(실패·경고)." /></span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((it) => (
                <tr key={it.key} className={cn(ROW, 'cursor-pointer', current?.key === it.key && 'bg-primary/5', !it.enabled && 'text-muted-foreground')}
                  onClick={() => setParams({ item: it.key })}>
                  <td className={SHEET_TD} onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" className="accent-primary" aria-label={`${it.title} 선택`} checked={picked.has(it.key)}
                      onChange={() => setPicked((s) => { const n = new Set(s); if (n.has(it.key)) n.delete(it.key); else n.add(it.key); return n; })} />
                  </td>
                  <td className={cn(SHEET_TD, 'text-muted-foreground')}>{AREA_LABEL[it.area]}</td>
                  <td className={cn(SHEET_TD, 'truncate')} title={`${it.key}\n${it.hint}`}>{it.title}{!it.enabled && <span className="ml-1.5 text-xs">끔</span>}<ScopeMark scope={it.scope} by={it.updatedBy} /></td>
                  <td className={SHEET_TD}>{EX_LABEL[it.executor]}</td>
                  <CmdCell item={it} />
                  <PassCell item={it} />
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <OffBar rows={itemsQ.data?.off?.items} disabled={!canOperate || resetM.isPending} hint={canOperate ? undefined : withHint('되돌리기')}
          onRestore={(r) => resetM.mutate({ kind: 'items', key: r.key }, { onError: (e) => toast.error(`${r.name} 되돌리기 실패`, formatApiError(e)) })} />
      </MacCard>
      <ItemEditor key={`${scopeId}:${current?.key ?? '__new__'}`} item={current} groups={groups} clusterId={clusterId} common={common}
        onSaved={(key) => setParams({ item: key })} onClose={() => setParams({ item: null })} />
    </div>
  );
}
