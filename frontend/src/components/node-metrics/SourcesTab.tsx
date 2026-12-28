// 노드 메트릭 ▸ 명령 — 에이전트가 노드에서 읽는 명령. 좌: 목록 / 우: 편집기와 고른 노드의 마지막 원문.
import { useState } from 'react';
import { Plus } from 'lucide-react';
import type { NodeMetricDefinitions, NodeMetricSource, NodeMetricSourceInput } from '@/types';
import { useNodeMetricRaw, useSaveNodeMetric } from '@/hooks/useNodeMetrics';
import { cn, formatApiError, formatRelativeTime, formatNumber } from '@/lib/utils';
import { InfoHint, useToast } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import { BTN, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { INPUT, LABEL, LAYOUT, MONO, ROW, TABLE } from '@/components/k8s-inspector/inspectorMeta';
import { DefScopeTabs, OffBar, ScopeMark } from '@/components/cluster-defs/DefScope';
import type { MetricScope } from './metricScope';
import { ADMIN_HINT, EditorBar, KEY_RE } from './EditorBar';
import { NEW } from './newKey';
import { RawText } from './RawText';

export function SourcesTab({ clusterId, scope, defs, node, nodes, isAdmin, source, onSource, onNew, onNode, onMetric, onNewMetric }: {
  clusterId: string; scope: MetricScope; defs: NodeMetricDefinitions; node: string; nodes: string[]; isAdmin: boolean; source: string;
  onSource: (key: string | null) => void; /** 공통에 새 명령. */ onNew: () => void; onNode: (n: string) => void; onMetric: (key: string) => void; onNewMetric: (source: string) => void;
}) {
  const isNew = source === NEW;
  const current = isNew ? null : defs.sources.find((s) => s.key === source) ?? defs.sources[0] ?? null;
  return (
    <div className={cn(LAYOUT, 'lg:grid-cols-[minmax(0,1fr)_520px]')}>
      <MacCard title="명령" titleExtra={(
        <span className="inline-flex items-center gap-2 text-xs text-muted-foreground"><span className="tabular-nums">{defs.sources.length}</span>
          <InfoHint text={'에이전트가 보고할 때마다 읽습니다. 노드에 셸을 두지 않아 정해진 읽기 명령만 됩니다.\n고치면 다음 보고부터 적용됩니다.'} /></span>
      )} rootClassName="flex min-h-0 min-w-0 flex-col" bodyPadding="p-0" className="min-h-0 flex-1 overflow-auto"
        actions={(
          <>
            <DefScopeTabs clusterId={clusterId} common={scope.common} onChange={scope.onChange} />
            <button type="button" className={BTN} onClick={onNew} disabled={!isAdmin} title={isAdmin ? '공통에 명령 추가 — 모든 클러스터' : ADMIN_HINT}><Plus className="h-4 w-4" aria-hidden />명령</button>
          </>
        )}>
        <table className={TABLE}>
          <thead><tr><th className={SHEET_TH}>이름</th><th className={SHEET_TH}>명령</th><th className={cn(SHEET_TH, 'text-right')}>메트릭</th></tr></thead>
          <tbody>
            {defs.sources.map((s) => (
              <tr key={s.key} className={cn(ROW, 'cursor-pointer', current?.key === s.key && 'bg-primary/5')} onClick={() => onSource(s.key)}>
                <td className={SHEET_TD}>
                  <button type="button" aria-pressed={current?.key === s.key} title={[s.key, s.description].filter(Boolean).join('\n')}
                    className="rounded text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{s.name}</button>
                  {s.scope ? <ScopeMark scope={s.scope} by={s.updatedBy} /> : !s.builtin ? <span className="ml-1.5 text-xs text-muted-foreground">추가</span>
                    : s.changed && <span className="ml-1.5 text-xs text-muted-foreground" title={s.updatedBy ?? undefined}>고침</span>}
                </td>
                <td className={SHEET_TD}><code className="block max-w-[560px] truncate font-mono text-xs" title={s.command}>{s.command}</code></td>
                <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{formatNumber(s.used)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <OffBar rows={scope.off?.sources} disabled={!isAdmin} hint={isAdmin ? undefined : ADMIN_HINT} onRestore={(r) => scope.onRestore('sources', r)} />
      </MacCard>
      <SourceEditor key={isNew ? NEW : `${String(scope.common)}:${current?.key}:${current?.updatedAt}`} clusterId={clusterId} common={scope.common} defs={defs} item={current} isAdmin={isAdmin} node={node} nodes={nodes}
        onNode={onNode} onMetric={onMetric} onNewMetric={onNewMetric} onSaved={onSource} onDeleted={() => onSource(null)} />
    </div>
  );
}

function SourceEditor({ clusterId, common, defs, item, isAdmin, node, nodes, onNode, onMetric, onNewMetric, onSaved, onDeleted }: {
  clusterId: string; common: boolean; defs: NodeMetricDefinitions; item: NodeMetricSource | null; isAdmin: boolean; node: string; nodes: string[];
  onNode: (n: string) => void; onMetric: (key: string) => void; onNewMetric: (source: string) => void; onSaved: (key: string) => void; onDeleted: () => void;
}) {
  const toast = useToast();
  const saveM = useSaveNodeMetric();
  const [key, setKey] = useState('');
  const [d, setD] = useState<NodeMetricSourceInput>({ name: item?.name ?? '', command: item?.command ?? '', description: item?.description ?? '' });
  const rawQ = useNodeMetricRaw(clusterId, node, item?.key ?? '');
  const metrics = defs.metrics.filter((m) => m.sourceKey === item?.key);
  const save = () => {
    const k = item?.key ?? key;
    saveM.mutate({ kind: 'sources', key: k, body: d, create: !item, clusterId: common ? undefined : clusterId }, {
      onSuccess: () => { toast.success(`${d.name} 저장`, '다음 보고부터 읽습니다'); onSaved(k); },
      onError: (e) => toast.error('명령 저장 실패', formatApiError(e)),
    });
  };
  return (
    <MacCard title={item?.name ?? '새 명령'} titleExtra={item && <span className="font-mono text-xs text-muted-foreground">{item.key}</span>}
      rootClassName="flex min-h-0 min-w-0 flex-col" bodyPadding="p-0" className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3">
        <fieldset disabled={!isAdmin} className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <label className={cn('space-y-1', item && 'col-span-2')}><span className={LABEL}>이름</span>
              <input className={INPUT} value={d.name} maxLength={100} onChange={(e) => setD({ ...d, name: e.target.value })} /></label>
            {!item && (
              <label className="space-y-1"><span className={LABEL}>키 <InfoHint text="영문 소문자로 시작, 소문자·숫자·밑줄. 만든 뒤에는 바꿀 수 없습니다." /></span>
                <input className={cn(INPUT, 'font-mono text-xs')} value={key} maxLength={64} aria-invalid={!!key && !KEY_RE.test(key)} onChange={(e) => setKey(e.target.value)} /></label>
            )}
          </div>
          <label className="block space-y-1"><span className={LABEL}>명령</span>
            <textarea className={MONO} rows={2} value={d.command} spellCheck={false} onChange={(e) => setD({ ...d, command: e.target.value.replace(/\n/g, ' ') })} /></label>
          {isAdmin && (
            <details>
              <summary className="cursor-pointer text-xs text-muted-foreground">쓸 수 있는 명령</summary>
              <ul className="mt-1.5 space-y-1">
                {defs.commands.map((c) => (
                  <li key={c.command} className="text-xs"><button type="button" className="text-left font-mono text-primary hover:underline" onClick={() => setD({ ...d, command: c.command })}>{c.command}</button>
                    <span className="ml-2 text-muted-foreground">{c.label}</span></li>
                ))}
              </ul>
            </details>
          )}
          <label className="block space-y-1"><span className={LABEL}>설명</span>
            <textarea className={cn(INPUT, 'h-auto py-1.5')} rows={2} value={d.description} maxLength={1000} onChange={(e) => setD({ ...d, description: e.target.value })} /></label>
        </fieldset>
        {item && (
          <>
            <section className="space-y-1.5" aria-label="원문">
              <span className="flex items-center justify-between">
                <span className={LABEL}>원문 <InfoHint text="고른 노드가 마지막으로 보낸 그대로입니다." /></span>
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  {rawQ.data && !rawQ.data.waiting && formatRelativeTime(rawQ.data.receivedAt)}
                  {nodes.length > 0 && <select className="h-7 rounded-xl border border-border bg-background px-2 text-xs" aria-label="노드" value={node} onChange={(e) => onNode(e.target.value)}>{nodes.map((n) => <option key={n}>{n}</option>)}</select>}
                </span>
              </span>
              {!node ? <p className="text-sm text-muted-foreground">메트릭을 보고한 노드가 없습니다</p>
                : rawQ.isError ? <p className="text-sm text-status-warning">{formatApiError(rawQ.error)}</p>
                  : rawQ.data?.waiting ? <p className="text-sm text-muted-foreground">{rawQ.data.waiting}</p>
                    : rawQ.data && <RawText items={rawQ.data.items} fields={[]} />}
            </section>
            <section className="space-y-1.5" aria-label="쓰는 메트릭">
              <span className="flex items-center justify-between"><span className={LABEL}>메트릭</span>
                <button type="button" className={BTN} onClick={() => onNewMetric(item.key)} disabled={!isAdmin} title={isAdmin ? '이 명령으로 새 메트릭 만들기' : ADMIN_HINT}><Plus className="h-4 w-4" aria-hidden />메트릭</button></span>
              <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
                {metrics.map((m) => <button key={m.key} type="button" className="text-primary hover:underline" onClick={() => onMetric(m.key)}>{m.name}</button>)}
              </p>
            </section>
          </>
        )}
      </div>
      <EditorBar kind="sources" clusterId={common ? undefined : clusterId} item={item} isAdmin={isAdmin} valid={!!d.name.trim() && !!d.command.trim() && (!!item || KEY_RE.test(key))} saving={saveM.isPending}
        deleteBlocked={metrics.length ? `쓰는 메트릭 ${metrics.length}개` : undefined} onSave={save} onDeleted={onDeleted} />
    </MacCard>
  );
}
