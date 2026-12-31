// K8S 구축 ▸ 합격 기준 — 테스트 지표마다의 기준값. 기본 템플릿을 고치고, 끄고, 새 항목을 더한다. 값이 비면 판정하지 않는다.
import { useState, type ReactNode } from 'react';
import { ExternalLink, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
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

const PATH_EXAMPLE = 'jobs/0/read/clat_ns/percentile/99.900000';
const REGEX_EXAMPLE: Partial<Record<BenchKind, string>> = {
  etcd_perf: 'Stddev is ([\\d.]+)s', storage_check: 'write_iops[\\s\\S]*?avg=([\\d.]+)', cluster_load: 'PodScheduled 99th: ([\\d.]+) ms',
};

function CriterionDialog({ item, kinds, onClose }: { item: BenchCriterion | null; kinds: BenchKindMeta[]; onClose: () => void }) {
  const save = useSaveCriterion();
  const toast = useToast();
  const [d, setD] = useState<BenchCriterionInput>(() => item ?? { kind: 'storage', metric: kinds.find((k) => k.kind === 'storage')?.metrics[0]?.metric ?? '', label: '', op: '>=', value: null, unit: '', step: null, extract: null, k8sMin: null, k8sMax: null, enabled: true, source: '', sourceUrl: '', note: '' });
  const [text, setText] = useState(item?.value === null || !item ? '' : String(item.value));
  const custom = d.extract !== null;
  const meta = kinds.find((k) => k.kind === d.kind)!;
  const pick = (metric: string, m: BenchKindMeta) => {
    const found = m.metrics.find((x) => x.metric === metric);
    return { metric, label: found?.label ?? '', unit: found?.unit ?? '' };
  };
  const shown = custom || d.label ? d : { ...d, ...pick(d.metric, meta) };
  const bad = text.trim() !== '' && !Number.isFinite(Number(text));
  const submit = () => save.mutate({ id: item?.id ?? null, body: { kind: shown.kind, metric: shown.metric, label: shown.label, op: shown.op, value: text.trim() === '' ? null : Number(text), unit: shown.unit, step: shown.step, extract: shown.extract, k8sMin: shown.k8sMin, k8sMax: shown.k8sMax, enabled: shown.enabled, source: shown.source, sourceUrl: shown.sourceUrl, note: shown.note } },
    { onSuccess: onClose, onError: (e) => toast.error('기준 저장 실패', formatApiError(e)) });
  return (
    <FormDialog title={item ? '기준 수정' : '기준 추가'} ok="저장" busy={save.isPending} disabled={bad || !shown.label.trim() || !shown.metric || (custom && !shown.extract?.trim())} onSubmit={submit} onClose={onClose}>
      <Field label="테스트">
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
          <Field label="출력에서 읽을 곳" hint={meta.textOutput ? '값을 괄호 1개로 뽑는 정규식' : 'JSON 출력 안의 경로'}>
            <input className={cn(INPUT, 'font-mono text-xs')} value={d.extract ?? ''} spellCheck={false} placeholder={REGEX_EXAMPLE[d.kind] ?? PATH_EXAMPLE} onChange={(e) => setD({ ...d, extract: e.target.value })} />
          </Field>
        </>
      ) : !item && <Field label="지표"><select className={INPUT} value={d.metric} onChange={(e) => setD({ ...d, ...pick(e.target.value, meta) })}>{meta.metrics.map((m) => <option key={m.metric} value={m.metric}>{m.label}</option>)}</select></Field>}
      <Field label="이름"><input className={INPUT} value={shown.label} onChange={(e) => setD({ ...shown, label: e.target.value })} /></Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="기준값" hint="비우면 값만 보이고 판정하지 않습니다"><input className={INPUT} inputMode="decimal" value={text} aria-invalid={bad} onChange={(e) => setText(e.target.value)} /></Field>
        <Field label="단위"><input className={INPUT} value={shown.unit} disabled={!custom} onChange={(e) => setD({ ...d, unit: e.target.value })} /></Field>
        <Field label="비교"><select className={INPUT} value={d.op} onChange={(e) => setD({ ...shown, op: e.target.value as BenchOp })}>{(Object.keys(OP_NAME) as BenchOp[]).map((o) => <option key={o} value={o}>{OP_NAME[o]}</option>)}</select></Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="K8S 버전부터" hint="비우면 모든 버전. 정하면 이 버전에서는 같은 지표의 「모든 버전」 기준 대신 이 기준을 씁니다"><input className={INPUT} value={d.k8sMin ?? ''} placeholder="1.34" spellCheck={false} onChange={(e) => setD({ ...shown, k8sMin: e.target.value.trim() || null })} /></Field>
        <Field label="K8S 버전까지"><input className={INPUT} value={d.k8sMax ?? ''} placeholder="비우면 이후 모두" spellCheck={false} onChange={(e) => setD({ ...shown, k8sMax: e.target.value.trim() || null })} /></Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="출처" hint="기준을 정한 곳. 예: 사내 표준, etcd 문서"><input className={INPUT} value={d.source} maxLength={60} onChange={(e) => setD({ ...shown, source: e.target.value })} /></Field>
        <Field label="링크"><input className={INPUT} type="url" value={d.sourceUrl} placeholder="https://" spellCheck={false} onChange={(e) => setD({ ...shown, sourceUrl: e.target.value })} /></Field>
      </div>
      <Field label="설명" hint="표에서는 항목 이름에 마우스를 올리면 보입니다"><input className={INPUT} value={d.note} maxLength={500} onChange={(e) => setD({ ...shown, note: e.target.value })} /></Field>
    </FormDialog>
  );
}

const range = (c: { k8sMin: string | null; k8sMax: string | null }) => (c.k8sMin && c.k8sMax ? (c.k8sMin === c.k8sMax ? c.k8sMin : `${c.k8sMin}~${c.k8sMax}`) : c.k8sMin ? `${c.k8sMin} 이상` : c.k8sMax ? `${c.k8sMax} 이하` : '모든 버전');

export function CriteriaTab({ titleExtra }: { titleExtra: ReactNode }) {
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
  const toggle = (c: BenchCriterion, enabled: boolean) => save.mutate({ id: c.id, body: { kind: c.kind, metric: c.metric, label: c.label, op: c.op, value: c.value, unit: c.unit, step: c.step, extract: c.extract, k8sMin: c.k8sMin, k8sMax: c.k8sMax, enabled, source: c.source, sourceUrl: c.sourceUrl, note: c.note } },
    { onError: (e) => toast.error('기준 저장 실패', formatApiError(e)) });
  return (
    <>
      <MacCard title="부하 테스트" titleExtra={titleExtra} bodyPadding="p-0" actions={(
        <>
          <button type="button" className={BTN} disabled={!canOperate || restore.isPending} title={withHint('지운 기본 항목을 되살립니다. 고친 항목은 그대로 둡니다')}
            onClick={() => restore.mutate(undefined, { onSuccess: (r) => toast.success(r.added ? `기본 항목 ${r.added}개 되살림` : '빠진 기본 항목 없음'), onError: (e) => toast.error('되살리기 실패', formatApiError(e)) })}><RotateCcw className="h-4 w-4" aria-hidden />기본 항목</button>
          <button type="button" className={BTN_PRIMARY} disabled={!canOperate} title={withHint('기준 항목 추가')} onClick={() => setOpen('new')}><Plus className="h-4 w-4" aria-hidden />추가</button>
        </>
      )}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[940px] text-sm">
            <thead><tr>
              <th scope="col" className={SHEET_TH}>테스트</th><th scope="col" className={SHEET_TH}>도구</th><th scope="col" className={SHEET_TH}>항목</th>
              <th scope="col" className={cn(SHEET_TH, 'text-right')} title="비어 있으면 값만 보이고 판정하지 않습니다">기준</th><th scope="col" className={SHEET_TH} title="클러스터 버전에 맞는 기준만 씁니다. 버전을 정한 기준이 있으면 같은 지표의 「모든 버전」 기준을 대신합니다">K8S</th><th scope="col" className={SHEET_TH}>출처</th><th scope="col" className={SHEET_TH}>사용</th>
              <th scope="col" className={SHEET_TH}><span className="sr-only">동작</span></th>
            </tr></thead>
            <tbody>{items.filter((c) => !undo.hidden.has(c.id)).map((c) => {
              const k = kinds.find((x) => x.kind === c.kind)!;
              return (
                <tr key={c.id} className={undo.restoredClass(c.id)}>
                  <td className={SHEET_TD}>{k.title}</td>
                  <td className={SHEET_TD}>{k.tool}</td>
                  <td className={cn(SHEET_TD, 'font-semibold')} title={[c.note, c.extract].filter(Boolean).join('\n') || undefined}>{c.label}</td>
                  <td className={cn(SHEET_TD, 'text-right tabular-nums', c.value === null && 'text-muted-foreground')}>{limitText({ op: c.op, limit: c.value, unit: c.unit })}</td>
                  <td className={cn(SHEET_TD, 'tabular-nums', !c.k8sMin && !c.k8sMax && 'text-muted-foreground')}>{range(c)}</td>
                  <td className={SHEET_TD}>{c.sourceUrl ? <a className="inline-flex items-center gap-1 text-primary hover:underline" href={c.sourceUrl} target="_blank" rel="noopener noreferrer">{c.source || '링크'}<ExternalLink className="h-3 w-3" aria-hidden /></a> : <span className="text-muted-foreground">{c.source || '—'}</span>}</td>
                  <td className={SHEET_TD}><label className="inline-grid h-7 w-7 cursor-pointer place-items-center" title={withHint(c.enabled ? '끄면 판정에 쓰지 않습니다' : '켜면 다음 테스트부터 판정합니다')}><input type="checkbox" checked={c.enabled} aria-label={`${c.label} 사용`} disabled={!canOperate} onChange={(e) => toggle(c, e.target.checked)} /></label></td>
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
