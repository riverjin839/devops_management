// K8S 구축 ▸ 합격 기준 — 시험 지표마다의 기준값. 기본 템플릿을 고치고, 끄고, 새 항목을 더한다. 값이 비면 판정하지 않는다.
import { useState } from 'react';
import { Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { ErrorState, LoadingState, SegTabs, useToast } from '@/components/common';
import { Field, FormDialog, INPUT } from '@/components/cluster-build/Field';
import { BTN, BTN_ICON, BTN_PRIMARY } from '@/components/manager/shared';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useBenchCriteria, useDeleteCriterion, useRestoreCriteria, useSaveCriterion } from '@/hooks/useLoadTest';
import { useUndoableDelete } from '@/hooks/useUndoableDelete';
import { cn, formatApiError } from '@/lib/utils';
import type { BenchCriterion, BenchCriterionInput, BenchKind, BenchKindMeta, BenchOp } from '@/types';
import { OP_NAME, limitText } from './benchMeta';

const EXTRACT_HINT: Partial<Record<BenchKind, string>> = {
  etcd_perf: '값을 괄호 1개로 뽑는 정규식. 예: Slowest request took ([\\d.]+)s',
};

function CriterionDialog({ item, kinds, onClose }: { item: BenchCriterion | null; kinds: BenchKindMeta[]; onClose: () => void }) {
  const save = useSaveCriterion();
  const toast = useToast();
  const [d, setD] = useState<BenchCriterionInput>(() => item ?? { kind: 'storage', metric: kinds.find((k) => k.kind === 'storage')?.metrics[0]?.metric ?? '', label: '', op: '>=', value: null, unit: '', step: null, extract: null, enabled: true, note: '' });
  const [text, setText] = useState(item?.value === null || !item ? '' : String(item.value));
  const custom = d.extract !== null;
  const meta = kinds.find((k) => k.kind === d.kind)!;
  const pick = (metric: string, m: BenchKindMeta) => {
    const found = m.metrics.find((x) => x.metric === metric);
    return { metric, label: found?.label ?? '', unit: found?.unit ?? '' };
  };
  const shown = custom || d.label ? d : { ...d, ...pick(d.metric, meta) };
  const bad = text.trim() !== '' && !Number.isFinite(Number(text));
  const submit = () => save.mutate({ id: item?.id ?? null, body: { kind: shown.kind, metric: shown.metric, label: shown.label, op: shown.op, value: text.trim() === '' ? null : Number(text), unit: shown.unit, step: shown.step, extract: shown.extract, enabled: shown.enabled, note: shown.note } },
    { onSuccess: onClose, onError: (e) => toast.error('기준 저장 실패', formatApiError(e)) });
  return (
    <FormDialog title={item ? '기준 수정' : '기준 추가'} ok="저장" busy={save.isPending} disabled={bad || !shown.label.trim() || !shown.metric || (custom && !shown.extract?.trim())} onSubmit={submit} onClose={onClose}>
      <Field label="시험">
        <select className={INPUT} value={d.kind} disabled={!!item} onChange={(e) => {
          const m = kinds.find((k) => k.kind === e.target.value)!;
          setD({ ...d, kind: m.kind, step: null, ...(custom ? {} : pick(m.metrics[0].metric, m)) });
        }}>{kinds.map((k) => <option key={k.kind} value={k.kind}>{k.title} · {k.tool}</option>)}</select>
      </Field>
      {!item && <SegTabs label="지표 고르기" fill value={custom ? 'custom' : 'list'} onChange={(v) => setD({ ...d, step: null, ...(v === 'custom' ? { metric: '', label: '', unit: '', extract: '' } : { extract: null, ...pick(meta.metrics[0].metric, meta) }) })}
        options={[['list', '지표 목록'], ['custom', '직접 지정', '도구 출력에서 다른 값을 뽑아 새 지표로 씁니다']] as const} />}
      {custom ? (
        <>
          <Field label="지표 이름" hint="영문 소문자·숫자·_"><input className={INPUT} value={d.metric} spellCheck={false} placeholder="randread_p999_ns" onChange={(e) => setD({ ...d, metric: e.target.value })} /></Field>
          {meta.steps.length > 0 && <Field label="단계"><select className={INPUT} value={d.step ?? ''} onChange={(e) => setD({ ...d, step: e.target.value || null })}><option value="">모든 단계</option>{meta.steps.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select></Field>}
          <Field label="출력에서 읽을 곳" hint={EXTRACT_HINT[d.kind] ?? 'JSON 출력 안의 경로. 예: jobs/0/read/clat_ns/percentile/99.900000'}>
            <input className={cn(INPUT, 'font-mono text-xs')} value={d.extract ?? ''} spellCheck={false} placeholder={d.kind === 'etcd_perf' ? 'Stddev is ([\\d.]+)s' : 'jobs/0/read/clat_ns/percentile/99.900000'} onChange={(e) => setD({ ...d, extract: e.target.value })} />
          </Field>
        </>
      ) : !item && <Field label="지표"><select className={INPUT} value={d.metric} onChange={(e) => setD({ ...d, ...pick(e.target.value, meta) })}>{meta.metrics.map((m) => <option key={m.metric} value={m.metric}>{m.label}</option>)}</select></Field>}
      <Field label="이름"><input className={INPUT} value={shown.label} onChange={(e) => setD({ ...shown, label: e.target.value })} /></Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="기준값" hint="비우면 값만 보이고 판정하지 않습니다"><input className={INPUT} inputMode="decimal" value={text} aria-invalid={bad} onChange={(e) => setText(e.target.value)} /></Field>
        <Field label="단위"><input className={INPUT} value={shown.unit} disabled={!custom} onChange={(e) => setD({ ...d, unit: e.target.value })} /></Field>
        <Field label="비교"><select className={INPUT} value={d.op} onChange={(e) => setD({ ...shown, op: e.target.value as BenchOp })}>{(Object.keys(OP_NAME) as BenchOp[]).map((o) => <option key={o} value={o}>{OP_NAME[o]}</option>)}</select></Field>
      </div>
      <Field label="근거"><input className={INPUT} value={d.note} onChange={(e) => setD({ ...shown, note: e.target.value })} /></Field>
    </FormDialog>
  );
}

export function CriteriaTab() {
  const q = useBenchCriteria();
  const save = useSaveCriterion();
  const del = useDeleteCriterion();
  const restore = useRestoreCriteria();
  const toast = useToast();
  const { canOperate, withHint } = useCanOperate();
  const [open, setOpen] = useState<BenchCriterion | 'new' | null>(null);
  const undo = useUndoableDelete<string>(async (id) => {
    try { await del.mutateAsync(id); } catch (e) { toast.error('기준 삭제 실패', formatApiError(e)); throw e; }
  });
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <LoadingState />;
  const { items, kinds } = q.data;
  const toggle = (c: BenchCriterion, enabled: boolean) => save.mutate({ id: c.id, body: { kind: c.kind, metric: c.metric, label: c.label, op: c.op, value: c.value, unit: c.unit, step: c.step, extract: c.extract, enabled, note: c.note } },
    { onError: (e) => toast.error('기준 저장 실패', formatApiError(e)) });
  return (
    <>
      <MacCard title="합격 기준" bodyPadding="p-0" actions={(
        <>
          <button type="button" className={BTN} disabled={!canOperate || restore.isPending} title={withHint('지운 기본 항목을 되살립니다. 고친 항목은 그대로 둡니다')}
            onClick={() => restore.mutate(undefined, { onSuccess: (r) => toast.success(r.added ? `기본 항목 ${r.added}개 되살림` : '빠진 기본 항목 없음'), onError: (e) => toast.error('되살리기 실패', formatApiError(e)) })}><RotateCcw className="h-4 w-4" aria-hidden />기본 항목</button>
          <button type="button" className={BTN_PRIMARY} disabled={!canOperate} title={withHint('기준 항목 추가')} onClick={() => setOpen('new')}><Plus className="h-4 w-4" aria-hidden />추가</button>
        </>
      )}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead><tr>
              <th scope="col" className={SHEET_TH}>시험</th><th scope="col" className={SHEET_TH}>도구</th><th scope="col" className={SHEET_TH}>항목</th>
              <th scope="col" className={cn(SHEET_TH, 'text-right')} title="비어 있으면 값만 보이고 판정하지 않습니다">기준</th><th scope="col" className={SHEET_TH}>근거</th><th scope="col" className={SHEET_TH}>사용</th>
              <th scope="col" className={SHEET_TH}><span className="sr-only">동작</span></th>
            </tr></thead>
            <tbody>{items.filter((c) => !undo.hidden.has(c.id)).map((c) => {
              const k = kinds.find((x) => x.kind === c.kind)!;
              return (
                <tr key={c.id} className={undo.restoredClass(c.id)}>
                  <td className={SHEET_TD}>{k.title}</td>
                  <td className={cn(SHEET_TD, !k.runnable && 'text-muted-foreground')} title={k.runnable ? undefined : '실행은 다음 단계에서 붙습니다'}>{k.tool}{!k.runnable && ' · 준비 중'}</td>
                  <td className={cn(SHEET_TD, 'font-semibold')} title={c.extract ? `${c.metric} — ${c.extract}` : c.metric}>{c.label}</td>
                  <td className={cn(SHEET_TD, 'text-right tabular-nums', c.value === null && 'text-muted-foreground')}>{c.value === null ? '—' : `${limitText({ op: c.op, limit: c.value })}${c.unit ? ` (${c.unit})` : ''}`}</td>
                  <td className={cn(SHEET_TD, 'text-muted-foreground')}>{c.note || '—'}</td>
                  <td className={SHEET_TD}><label className="inline-grid h-7 w-7 cursor-pointer place-items-center" title={withHint(c.enabled ? '끄면 판정에 쓰지 않습니다' : '켜면 다음 시험부터 판정합니다')}><input type="checkbox" checked={c.enabled} aria-label={`${c.label} 사용`} disabled={!canOperate} onChange={(e) => toggle(c, e.target.checked)} /></label></td>
                  <td className={cn(SHEET_TD, 'text-right')}><span className="inline-flex gap-3">
                    <button type="button" className={cn(BTN_ICON, 'h-7 w-7')} aria-label={`${c.label} 수정`} title={withHint('수정')} disabled={!canOperate} onClick={() => setOpen(c)}><Pencil className="h-4 w-4" aria-hidden /></button>
                    <button type="button" className={cn(BTN_ICON, 'h-7 w-7')} aria-label={`${c.label} 삭제`} title={withHint('삭제')} disabled={!canOperate} onClick={() => undo.remove(c.id, c.label)}><Trash2 className="h-4 w-4" aria-hidden /></button>
                  </span></td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      </MacCard>
      {open && <CriterionDialog item={open === 'new' ? null : open} kinds={kinds} onClose={() => setOpen(null)} />}
    </>
  );
}
