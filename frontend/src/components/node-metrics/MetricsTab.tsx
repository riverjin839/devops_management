// 노드 메트릭 ▸ 메트릭 — 좌: 정의 시트(명령·계산식·기준) / 우: 편집기. 고치는 동안 고른 노드의 원문으로 결과를 바로 계산한다.
import { useMemo, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import type { NodeMetricDef, NodeMetricDefinitions, NodeMetricField, NodeMetricInput } from '@/types';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useNodeMetricProcess, useNodeMetricRaw, useSaveNodeMetric } from '@/hooks/useNodeMetrics';
import { cn, formatApiError, formatRelativeTime, formatNumber } from '@/lib/utils';
import { InfoHint, SwitchToggle, useToast } from '@/components/common';
import { EmptyState } from '@/components/common/EmptyState';
import { MacCard } from '@/components/ui/MacCard';
import { BTN, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { INPUT, LABEL, LAYOUT, MONO, ROW, TABLE } from '@/components/k8s-inspector/inspectorMeta';
import { DefScopeTabs, OffBar, ScopeMark } from '@/components/cluster-defs/DefScope';
import type { MetricScope } from './metricScope';
import { ADMIN_HINT, EditorBar, KEY_RE } from './EditorBar';
import { CalcSteps, ResultList, Step } from './ProcessSteps';
import { RawText } from './RawText';
import { NEW } from './newKey';

const SELECT = 'h-7 rounded-xl border border-border bg-background px-2 text-xs';

function limitText(m: NodeMetricDef) {
  if (m.warn == null && m.crit == null) return '';
  return `${m.direction === 'lte' ? '≤' : '≥'} ${[m.warn, m.crit].map((v) => v ?? '—').join(' / ')}`;
}

export function MetricsTab({ clusterId, scope, defs, node, nodes, isAdmin, metric, source, onMetric, onNew, onNode, onSource }: {
  clusterId: string; scope: MetricScope; defs: NodeMetricDefinitions; node: string; nodes: string[]; isAdmin: boolean; metric: string;
  /** 새 메트릭에 미리 고를 읽기 명령(명령 보기에서 넘어올 때). */
  source: string;
  onMetric: (key: string | null) => void; /** 공통에 새 메트릭. */ onNew: () => void; onNode: (n: string) => void; onSource: (key: string) => void;
}) {
  const [q, setQ] = useState('');
  const [area, setArea] = useState('');
  const [copied, setCopied] = useState<NodeMetricDef | null>(null);
  const areaLabel = useMemo(() => Object.fromEntries(defs.areas.map((a) => [a.key, a.label])), [defs]);
  const command = useMemo(() => Object.fromEntries(defs.sources.map((s) => [s.key, s.command])), [defs]);
  const needle = q.trim().toLowerCase();
  const rows = defs.metrics.filter((m) => (!area || m.area === area)
    && (!needle || [m.name, m.key, m.formula, command[m.sourceKey] ?? ''].some((t) => t.toLowerCase().includes(needle))));
  const isNew = metric === NEW;
  const current = isNew ? null : defs.metrics.find((m) => m.key === metric) ?? defs.metrics[0] ?? null;
  return (
    <div className={cn(LAYOUT, 'lg:grid-cols-[minmax(0,1fr)_520px]')}>
      <MacCard title="메트릭" titleExtra={<span className="text-xs tabular-nums text-muted-foreground">{formatNumber(rows.length)}/{formatNumber(defs.metrics.length)}</span>}
        rootClassName="flex min-h-0 min-w-0 flex-col" bodyPadding="p-0" className="min-h-0 flex-1 overflow-auto"
        actions={(
          <>
            <DefScopeTabs clusterId={clusterId} common={scope.common} onChange={scope.onChange} />
            <button type="button" className={BTN} onClick={() => { setCopied(null); onNew(); }} disabled={!isAdmin} title={isAdmin ? '공통에 메트릭 추가 — 모든 클러스터' : ADMIN_HINT}>
              <Plus className="h-4 w-4" aria-hidden />메트릭</button>
          </>
        )}>
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-1.5 text-sm">
          <label className="flex items-center gap-1 text-muted-foreground"><Search className="h-3.5 w-3.5" aria-hidden />
            <input className="h-7 w-44 bg-transparent outline-none" placeholder="이름·키·명령" value={q} onChange={(e) => setQ(e.target.value)} aria-label="메트릭 검색" />
          </label>
          <select className={SELECT} aria-label="영역" value={area} onChange={(e) => setArea(e.target.value)}>
            <option value="">영역 전체</option>{defs.areas.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
          </select>
        </div>
        {rows.length === 0 ? <EmptyState compact title="메트릭 없음" /> : (
          <table className={TABLE}>
            <thead><tr>
              <th className={SHEET_TH}>메트릭</th><th className={SHEET_TH}>영역</th><th className={SHEET_TH}>명령</th><th className={SHEET_TH}>계산</th>
              <th className={SHEET_TH}>단위</th><th className={SHEET_TH}>기준<InfoHint text="경고 / 위험" /></th>
            </tr></thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.key} className={cn(ROW, 'cursor-pointer', current?.key === m.key && 'bg-primary/5', !m.enabled && 'text-muted-foreground')} onClick={() => onMetric(m.key)}>
                  <td className={SHEET_TD}>
                    <button type="button" aria-pressed={current?.key === m.key} title={[m.key, m.description].filter(Boolean).join('\n')}
                      className="rounded text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{m.name}</button>
                    {!m.enabled && <span className="ml-1.5 text-xs">끔</span>}
                    {m.scope ? <ScopeMark scope={m.scope} by={m.updatedBy} /> : !m.builtin ? <span className="ml-1.5 text-xs text-muted-foreground">추가</span>
                      : m.changed && <span className="ml-1.5 text-xs text-muted-foreground" title={m.updatedBy ?? undefined}>고침</span>}
                  </td>
                  <td className={cn(SHEET_TD, 'text-muted-foreground')}>{areaLabel[m.area]}</td>
                  <td className={SHEET_TD}><code className="block max-w-[220px] truncate font-mono text-xs" title={command[m.sourceKey]}>{command[m.sourceKey]}</code></td>
                  <td className={SHEET_TD}><code className="block max-w-[220px] truncate font-mono text-xs" title={m.formula}>{m.formula}</code></td>
                  <td className={cn(SHEET_TD, 'text-muted-foreground')}>{m.unit}</td>
                  <td className={cn(SHEET_TD, 'tabular-nums')}>{limitText(m)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <OffBar rows={scope.off?.metrics} disabled={!isAdmin} hint={isAdmin ? undefined : ADMIN_HINT} onRestore={(r) => scope.onRestore('metrics', r)} />
      </MacCard>
      <MetricEditor key={isNew ? `${NEW}:${copied?.key ?? source}` : `${String(scope.common)}:${current?.key}:${current?.updatedAt}`} clusterId={clusterId} common={scope.common} defs={defs} item={current} isAdmin={isAdmin}
        base={copied} source={source} node={node} nodes={nodes} onNode={onNode} onSource={onSource}
        onSaved={(k) => { setCopied(null); onMetric(k); }} onDeleted={() => onMetric(null)} onCopy={scope.common ? () => { setCopied(current); onNew(); } : undefined} />
    </div>
  );
}

function toInput(m: NodeMetricDef): NodeMetricInput {
  const { name, area, sourceKey, perLine, fields, formula, unit, direction, warn, crit, alert, inTable, enabled, description } = m;
  return { name, area, sourceKey, perLine, fields, formula, unit, direction, warn, crit, alert, inTable, enabled, description: description ?? '' };
}

const isComplete = (m: NodeMetricInput) => !!m.sourceKey && m.fields.length > 0 && m.fields.every((f) => f.name) && !!m.formula.trim();
const num = (v: string) => (v.trim() === '' || Number.isNaN(Number(v)) ? null : Number(v));

function MetricEditor({ clusterId, common, defs, item, base, source, isAdmin, node, nodes, onNode, onSource, onSaved, onDeleted, onCopy }: {
  clusterId: string; common: boolean; defs: NodeMetricDefinitions; item: NodeMetricDef | null; base: NodeMetricDef | null; source: string; isAdmin: boolean;
  node: string; nodes: string[]; onNode: (n: string) => void; onSource: (key: string) => void;
  onSaved: (key: string) => void; onDeleted: () => void; onCopy?: () => void;
}) {
  const toast = useToast();
  const saveM = useSaveNodeMetric();
  const from = item ?? base;
  const [key, setKey] = useState(base ? `${base.key}_2` : '');
  const [d, setD] = useState<NodeMetricInput>(from ? { ...toInput(from), ...(base && { name: `${base.name} 2` }) } : {
    name: '', area: 'custom', sourceKey: source || defs.sources[0]?.key || '', perLine: null, fields: [], formula: '', unit: '', direction: 'gte', warn: null, crit: null,
    alert: true, inTable: false, enabled: true, description: '',
  });
  const set = (patch: Partial<NodeMetricInput>) => setD((p) => ({ ...p, ...patch }));
  const setField = (i: number, patch: Partial<NodeMetricField>) => set({ fields: d.fields.map((f, n) => (n === i ? { ...f, ...patch } : f)) });
  const pick = (f: NodeMetricField) => setD((p) => {
    let name = f.name;
    for (let i = 2; p.fields.some((x) => x.name === name); i += 1) name = `${f.name}_${i}`;
    return { ...p, fields: [...p.fields, { ...f, name }], formula: p.formula || name };
  });
  const setPerLine = (perLine: number | null) => set({ perLine, fields: perLine ? d.fields.map((f) => ({ ...f, line: '', word: Math.max(1, f.word) })) : d.fields });
  const complete = isComplete(d);
  const draft = useDebouncedValue(d, 400);
  const rawQ = useNodeMetricRaw(clusterId, node, d.sourceKey);
  // 관리자는 고치는 중인 정의로, 나머지는 저장된 정의로 과정을 본다
  const procQ = useNodeMetricProcess(clusterId, complete && isComplete(draft) ? node : '', item?.key ?? '', rawQ.data?.receivedAt ?? '', isAdmin ? { ...draft, name: draft.name || '-' } : undefined);
  const result = complete && !procQ.isError && procQ.data && !procQ.data.waiting ? procQ.data : null;
  const sourceDef = defs.sources.find((s) => s.key === d.sourceKey);
  const fromServer = !!sourceDef?.command.startsWith('pep health');
  const valid = complete && !!d.name.trim() && (!!item || KEY_RE.test(key)) && !procQ.isError;

  const save = () => {
    const k = item?.key ?? key;
    saveM.mutate({ kind: 'metrics', key: k, body: d, create: !item, clusterId: common ? undefined : clusterId }, {
      onSuccess: () => { toast.success(`${d.name} 저장`); onSaved(k); },
      onError: (e) => toast.error('메트릭 저장 실패', formatApiError(e)),
    });
  };

  return (
    <MacCard title={item?.name ?? '새 메트릭'} titleExtra={item && <span className="font-mono text-xs text-muted-foreground">{item.key}</span>}
      rootClassName="flex min-h-0 min-w-0 flex-col" bodyPadding="p-0" className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3">
        <fieldset disabled={!isAdmin} className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <label className={cn('space-y-1', item && 'col-span-2')}><span className={LABEL}>이름</span>
              <input className={INPUT} value={d.name} maxLength={100} onChange={(e) => set({ name: e.target.value })} /></label>
            {!item && (
              <label className="space-y-1"><span className={LABEL}>키 <InfoHint text="영문 소문자로 시작, 소문자·숫자·밑줄. 만든 뒤에는 바꿀 수 없습니다." /></span>
                <input className={cn(INPUT, 'font-mono text-xs')} value={key} maxLength={64} aria-invalid={!!key && !KEY_RE.test(key)} onChange={(e) => setKey(e.target.value)} /></label>
            )}
            <label className="space-y-1"><span className={LABEL}>영역</span>
              <select className={INPUT} value={d.area} onChange={(e) => set({ area: e.target.value })}>
                {defs.areas.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
              </select></label>
            <label className="space-y-1"><span className={LABEL}>단위 <InfoHint text="bytes 는 KiB·MiB·GiB 로, 초는 시간·일로 바꿔 보입니다. 그 밖에는 값 뒤에 그대로 붙습니다." /></span>
              <input className={INPUT} value={d.unit} maxLength={16} placeholder="%, bytes, 초, 개" onChange={(e) => set({ unit: e.target.value })} /></label>
          </div>
          <div className="space-y-1">
            <span className="flex items-center justify-between">
              <span className={LABEL}>명령 <InfoHint text="노드에서 읽는 명령입니다. 고치면 같은 명령을 쓰는 다른 메트릭도 바뀝니다." /></span>
              {sourceDef && <button type="button" className="text-xs text-primary hover:underline" onClick={() => onSource(sourceDef.key)}>명령 열기</button>}
            </span>
            <select className={INPUT} aria-label="명령" value={d.sourceKey} onChange={(e) => set({ sourceKey: e.target.value })}>
              {defs.sources.map((s) => <option key={s.key} value={s.key}>{s.name} — {s.command}</option>)}
            </select>
          </div>
        </fieldset>

        <section className="space-y-1.5" aria-label="원문">
          <span className="flex items-center justify-between">
            <span className={LABEL}>원문 <InfoHint text="고른 노드가 마지막으로 보낸 그대로입니다. 숫자를 누르면 꺼낼 값에 들어갑니다." /></span>
            <span className="flex items-center gap-2 text-xs text-muted-foreground">
              {rawQ.data && !rawQ.data.waiting && formatRelativeTime(rawQ.data.receivedAt)}
              {nodes.length > 0 && <select className={SELECT} aria-label="노드" value={node} onChange={(e) => onNode(e.target.value)}>{nodes.map((n) => <option key={n}>{n}</option>)}</select>}
            </span>
          </span>
          {!node ? <p className="text-sm text-muted-foreground">메트릭을 보고한 노드가 없습니다</p>
            : rawQ.isError ? <p className="text-sm text-status-warning">{formatApiError(rawQ.error)}</p>
              : rawQ.data?.waiting ? <p className="text-sm text-muted-foreground">{rawQ.data.waiting}</p>
                : rawQ.data && <RawText key={d.sourceKey} items={rawQ.data.items} fields={d.fields} perLine={!!d.perLine} onPick={isAdmin ? pick : undefined} />}
        </section>

        <fieldset disabled={!isAdmin} className="space-y-3">
          <div className="space-y-1">
            <span className="flex h-8 items-center justify-between">
              <span className={LABEL}>꺼낼 값 <InfoHint text={d.perLine ? '줄마다 몇 번째 값인지(1부터) 꺼냅니다. 구분자는 공백 말고도 나눌 글자(예: /).'
                : '줄 머리로 시작하는 첫 줄에서 몇 번째 값인지(1부터) 꺼냅니다. 줄 머리를 비우면 첫 줄. 0번째는 그렇게 시작하는 줄의 수. 구분자는 공백 말고도 나눌 글자(예: /).'} /></span>
              <span className="flex items-center gap-2">
                {d.perLine && (
                  <label className="flex items-center gap-1.5 text-xs text-muted-foreground">이름<InfoHint text="줄에서 몇 번째 단어를 대상 이름으로 쓸지. /proc/net/dev 는 1번째가 NIC 이름입니다." />
                    <input className={cn(INPUT, 'h-7 w-14')} type="number" min={1} aria-label="이름이 있는 번째" value={d.perLine} onChange={(e) => setPerLine(Math.max(1, Number(e.target.value) || 1))} /></label>
                )}
                <SwitchToggle checked={!!d.perLine} onChange={(v) => setPerLine(v ? 1 : null)} label="줄마다" disabled={!isAdmin} hint={ADMIN_HINT} title="원문의 줄마다 값을 하나씩 냅니다 (NIC 마다 한 줄 등)" />
              </span>
            </span>
            <table className="w-full border-collapse text-sm">
              <thead><tr><th className={SHEET_TH}>이름</th>{!d.perLine && <th className={SHEET_TH}>줄 머리</th>}<th className={cn(SHEET_TH, 'w-16')}>번째</th><th className={cn(SHEET_TH, 'w-16')}>구분자</th><th className={cn(SHEET_TH, 'w-9')}><span className="sr-only">빼기</span></th></tr></thead>
              <tbody>
                {d.fields.map((f, i) => (
                  <tr key={i}>
                    <td className="py-0.5 pr-1"><input className={cn(INPUT, 'font-mono text-xs')} aria-label="값 이름" value={f.name} maxLength={32} onChange={(e) => setField(i, { name: e.target.value })} /></td>
                    {!d.perLine && <td className="py-0.5 pr-1"><input className={cn(INPUT, 'font-mono text-xs')} aria-label="줄 머리" value={f.line} placeholder="첫 줄" onChange={(e) => setField(i, { line: e.target.value })} /></td>}
                    <td className="py-0.5 pr-1"><input className={INPUT} type="number" min={d.perLine ? 1 : 0} aria-label="몇 번째" value={f.word} onChange={(e) => setField(i, { word: Math.max(d.perLine ? 1 : 0, Number(e.target.value) || 0) })} /></td>
                    <td className="py-0.5 pr-1"><input className={cn(INPUT, 'font-mono text-xs')} aria-label="구분자" value={f.sep} maxLength={8} onChange={(e) => setField(i, { sep: e.target.value })} /></td>
                    <td className="py-0.5"><button type="button" className="grid h-8 w-8 place-items-center rounded-xl text-muted-foreground hover:bg-secondary disabled:opacity-50" aria-label={`${f.name} 빼기`} onClick={() => set({ fields: d.fields.filter((_, n) => n !== i) })}><X className="h-4 w-4" aria-hidden /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button type="button" className={BTN} disabled={!isAdmin} title={isAdmin ? undefined : ADMIN_HINT} onClick={() => pick({ name: 'value', line: '', word: 1, sep: '' })}><Plus className="h-4 w-4" aria-hidden />값</button>
          </div>
          <label className="block space-y-1">
            <span className={LABEL}>계산 <InfoHint text={`꺼낸 값과 + - * / ( ), 함수를 씁니다.\n${defs.functions.map((f) => `${f.name}( ) — ${f.label}`).join('\n')}`} /></span>
            <textarea className={MONO} rows={2} value={d.formula} spellCheck={false} maxLength={500} onChange={(e) => set({ formula: e.target.value })} />
          </label>
          <div className="grid grid-cols-3 gap-2">
            <label className="space-y-1"><span className={LABEL}>판정</span>
              <select className={INPUT} value={d.direction} onChange={(e) => set({ direction: e.target.value as NodeMetricInput['direction'] })}>
                <option value="gte">이상이면</option><option value="lte">이하이면</option>
              </select></label>
            <label className="space-y-1"><span className={LABEL}>경고</span>
              <input className={INPUT} type="number" step="any" value={d.warn ?? ''} placeholder="없음" onChange={(e) => set({ warn: num(e.target.value) })} /></label>
            <label className="space-y-1"><span className={LABEL}>위험</span>
              <input className={INPUT} type="number" step="any" value={d.crit ?? ''} placeholder="없음" onChange={(e) => set({ crit: num(e.target.value) })} /></label>
          </div>
          <div className="flex gap-5">
            <SwitchToggle checked={d.enabled} onChange={(v) => set({ enabled: v })} label="수집" disabled={!isAdmin} hint={ADMIN_HINT} title="끄면 읽지 않고 화면에서도 뺍니다" />
            <SwitchToggle checked={d.alert && !fromServer} onChange={(v) => set({ alert: v })} label="알림" disabled={!isAdmin || fromServer}
              hint={fromServer ? '판정 기록에서 읽은 값이라 노드 상태를 다시 정하지 않습니다' : ADMIN_HINT} title="기준을 연속으로 넘으면 노드 상태에 넣고 알립니다" />
            <SwitchToggle checked={d.inTable} onChange={(v) => set({ inTable: v })} label="노드 표" disabled={!isAdmin} hint={ADMIN_HINT} title="노드 목록 표에 열로 보입니다" />
          </div>
          <label className="block space-y-1"><span className={LABEL}>설명</span>
            <textarea className={cn(INPUT, 'h-auto py-1.5')} rows={2} value={d.description} maxLength={1000} onChange={(e) => set({ description: e.target.value })} /></label>
        </fieldset>

        {result && <section className="space-y-2.5 border-t border-border pt-3" aria-label="과정"><CalcSteps data={result} metric={isAdmin ? draft : d} /></section>}
      </div>
      <EditorBar kind="metrics" clusterId={common ? undefined : clusterId} item={item} isAdmin={isAdmin} valid={valid} saving={saveM.isPending} onSave={save} onDeleted={onDeleted} onCopy={onCopy}
        result={complete && procQ.isError ? <Step label="결과"><span className="text-status-critical" role="alert">{formatApiError(procQ.error)}</span></Step>
          : result && <Step label="결과"><ResultList data={result} unit={draft.unit} inline /></Step>} />
    </MacCard>
  );
}
