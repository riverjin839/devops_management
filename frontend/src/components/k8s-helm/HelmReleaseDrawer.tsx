// Helm 릴리스 서랍 — 리비전 / values / 비교. 롤백은 operator 이상, 확인 후 helm CLI 로(백엔드).
import { Fragment, useState } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { GitCompare, RotateCcw, X } from 'lucide-react';
import { ConfirmDialog, EmptyState, ErrorState, LoadingState, useModalA11y, useToast } from '@/components/common';
import { LogViewer } from '@/components/common/LogViewer';
import { ACTION_LABEL, ChangeDiff, shortTime } from '@/components/k8s-changes';
import { LevelSr } from '@/components/manager/badges';
import { BTN, LEVEL_TEXT, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { fieldClass } from '@/components/ui/input';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useHelmDiff, useHelmHistory, useHelmRollback, useHelmValues } from '@/hooks/useHelmRelease';
import { cn, formatApiError, formatRelativeTime, formatNumber } from '@/lib/utils';
import type { HelmRelease } from '@/types';
import { DiffText } from './DiffText';

type Tab = 'history' | 'values' | 'diff';
const TAB_LABEL: Record<Tab, string> = { history: '리비전', values: 'values', diff: '비교' };
const TAB_CLS = 'px-3 py-1.5 text-sm font-medium border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:text-primary text-muted-foreground';

/** deployed·superseded·uninstalled 는 정상 흐름 — 상태색은 실패·진행 중에만. */
function statusLevel(s: string) {
  if (s === 'failed') return 'critical' as const;
  if (s.startsWith('pending') || s === 'uninstalling') return 'warning' as const;
  return null;
}

export function HelmReleaseDrawer({ clusterId, namespace, name, onClose }: {
  clusterId: string; namespace: string; name: string; onClose: () => void;
}) {
  const toast = useToast();
  const op = useCanOperate(clusterId);
  const drawerRef = useModalA11y(true, onClose);
  const [tab, setTab] = useState<Tab>('history');
  const [valuesRev, setValuesRev] = useState<number | null>(null);
  const [pair, setPair] = useState<{ from: number; to: number } | null>(null);
  const [rollbackTo, setRollbackTo] = useState<number | null>(null);

  const history = useHelmHistory(clusterId, namespace, name);
  const revs = history.data?.items ?? [];
  const current = revs[0]?.revision ?? null;
  const diffPair = pair ?? (revs.length > 1 ? { from: revs[1].revision, to: revs[0].revision } : null);
  const values = useHelmValues(clusterId, namespace, name, valuesRev, tab === 'values');
  const diff = useHelmDiff(clusterId, namespace, name, tab === 'diff' ? diffPair?.from ?? null : null, diffPair?.to ?? null);
  const rollback = useHelmRollback(clusterId, namespace, name);

  const compareWithCurrent = (rev: number) => { setPair({ from: rev, to: current! }); setTab('diff'); };
  const doRollback = () => {
    const to = rollbackTo!;
    rollback.mutate(to, {
      onSuccess: (r) => { toast.success('롤백 완료', `리비전 ${r.from} → ${r.to}`); setRollbackTo(null); },
      onError: (e) => { toast.error('Helm 롤백 실패', formatApiError(e)); setRollbackTo(null); },
    });
  };

  const revSelect = (value: number | null, onChange: (v: number) => void, label: string) => (
    <select aria-label={label} className={cn(fieldClass, 'h-8 px-2 text-sm')} value={value ?? ''}
      onChange={(e) => onChange(Number(e.target.value))}>
      {revs.map((r) => <option key={r.revision} value={r.revision}>v{r.revision}{r.revision === current ? ' (현재)' : ''}</option>)}
    </select>
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex justify-end" onClick={onClose}>
      <div ref={drawerRef} role="dialog" aria-modal="true" aria-label="Helm 릴리스" className="bg-card w-full max-w-3xl h-full overflow-auto border-l border-border" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 bg-card flex items-center gap-2 px-5 py-3 border-b border-border z-10">
          <span className="font-semibold text-base truncate">helm/{namespace}/{name}</span>
          <button onClick={onClose} className="ml-auto text-muted-foreground hover:text-foreground" aria-label="닫기" title="닫기">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4">
          {history.isLoading ? <LoadingState compact />
            : history.isError ? <ErrorState error={history.error} onRetry={() => { void history.refetch(); }} />
              : (
                <Tabs.Root value={tab} onValueChange={(v) => setTab(v as Tab)}>
                  <Tabs.List className="flex gap-1 mb-3 border-b border-border">
                    {(Object.keys(TAB_LABEL) as Tab[]).map((t) => (
                      <Tabs.Trigger key={t} value={t} className={TAB_CLS}>{TAB_LABEL[t]}</Tabs.Trigger>
                    ))}
                  </Tabs.List>

                  <Tabs.Content value="history">
                    <table className="w-full border-collapse text-sm">
                      <thead>
                        <tr>
                          {['리비전', '상태', '차트', '앱', '시각', ''].map((h, i) => <th key={i} className={SHEET_TH}>{h}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {revs.map((r: HelmRelease) => {
                          const lv = statusLevel(r.status ?? '');
                          const isCurrent = r.revision === current;
                          return (
                            <tr key={r.revision}>
                              <td className={`${SHEET_TD} tabular-nums`}>v{r.revision}{isCurrent && <span className="ml-1 text-xs text-muted-foreground">현재</span>}</td>
                              <td className={SHEET_TD} title={r.description}>
                                <span className={lv ? LEVEL_TEXT[lv] : ''}>{r.status}{lv && <LevelSr level={lv} />}</span>
                              </td>
                              <td className={`${SHEET_TD} text-muted-foreground`}>{r.chart}</td>
                              <td className={`${SHEET_TD} text-muted-foreground`}>{r.appVersion}</td>
                              <td className={`${SHEET_TD} whitespace-nowrap tabular-nums text-muted-foreground`} title={r.updated ? formatRelativeTime(r.updated) : undefined}>
                                {r.updated ? shortTime(r.updated) : ''}
                              </td>
                              <td className={`${SHEET_TD} whitespace-nowrap text-right`}>
                                {!isCurrent && (
                                  <span className="inline-flex gap-1.5">
                                    <button type="button" className={cn(BTN, 'h-7 px-2')} onClick={() => compareWithCurrent(r.revision)}
                                      title={`v${r.revision} ↔ 현재 비교`} aria-label={`v${r.revision} 과 현재 리비전 비교`}>
                                      <GitCompare className="h-3.5 w-3.5" />
                                    </button>
                                    <button type="button" className={cn(BTN, 'h-7 px-2')} onClick={() => setRollbackTo(r.revision)}
                                      disabled={!op.canOperate || rollback.isPending}
                                      title={op.withHint(`v${r.revision} 로 롤백`)} aria-label={op.ariaWithHint(`v${r.revision} 로 롤백`)}>
                                      <RotateCcw className="h-3.5 w-3.5" />
                                    </button>
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </Tabs.Content>

                  <Tabs.Content value="values">
                    <div className="mb-2">{revSelect(valuesRev ?? current, setValuesRev, 'values 리비전')}</div>
                    {values.isLoading ? <LoadingState compact />
                      : values.isError ? <ErrorState error={values.error} onRetry={() => { void values.refetch(); }} />
                        : values.data?.yaml ? <LogViewer text={values.data.yaml} maxHeight="max-h-[75vh]" />
                          : <EmptyState compact title="사용자 values 없음" description="차트 기본값으로 설치된 리비전입니다." />}
                  </Tabs.Content>

                  <Tabs.Content value="diff">
                    {!diffPair ? <EmptyState compact title="리비전이 하나뿐입니다" /> : (
                      <>
                        <div className="mb-3 flex items-center gap-2 text-sm">
                          {revSelect(diffPair.from, (v) => setPair({ ...diffPair, from: v }), '이전 리비전')}
                          <span className="text-muted-foreground" aria-hidden="true">→</span>
                          {revSelect(diffPair.to, (v) => setPair({ ...diffPair, to: v }), '이후 리비전')}
                        </div>
                        {diffPair.from === diffPair.to ? <EmptyState compact title="같은 리비전" />
                          : diff.isLoading ? <LoadingState compact />
                            : diff.isError ? <ErrorState error={diff.error} onRetry={() => { void diff.refetch(); }} />
                              : diff.data && <RevisionDiff data={diff.data} />}
                      </>
                    )}
                  </Tabs.Content>
                </Tabs.Root>
              )}
        </div>
      </div>

      {rollbackTo !== null && (
        <ConfirmDialog open danger title="Helm 롤백" busy={rollback.isPending}
          description={`리비전 v${rollbackTo} 의 차트·values 로 새 리비전을 만듭니다. 클러스터에 바로 반영됩니다.`}
          confirmLabel="롤백" onCancel={() => setRollbackTo(null)} onConfirm={doRollback}>
          <div className="mt-1 rounded-xl border border-border bg-secondary/30 px-3 py-2 text-sm font-mono break-all">
            {namespace}/{name} v{current} → v{rollbackTo}
          </div>
        </ConfirmDialog>
      )}
    </div>
  );
}

function RevisionDiff({ data }: { data: import('@/types').HelmReleaseDiff }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!data.values.length && !data.manifests.length) return <EmptyState compact title="차이 없음" />;
  const chartChanged = data.from.chart !== data.to.chart;
  return (
    <div className="space-y-4">
      {chartChanged && <div className="text-sm">차트 <span className="font-mono">{data.from.chart} → {data.to.chart}</span></div>}
      {data.values.length > 0 && (
        <div>
          <div className="mb-1 text-xs text-muted-foreground">values</div>
          <ChangeDiff diff={data.values} />
        </div>
      )}
      {data.manifests.length > 0 && (
        <div>
          <div className="mb-1 text-xs text-muted-foreground">리소스 {formatNumber(data.manifests.length)}</div>
          <table className="w-full border-collapse text-sm">
            <tbody>
              {data.manifests.map((m) => (
                <Fragment key={m.key}>
                  <tr tabIndex={0} aria-expanded={open === m.key} onClick={() => setOpen(open === m.key ? null : m.key)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(open === m.key ? null : m.key); } }}
                    className="cursor-pointer hover:bg-secondary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                    <td className={`${SHEET_TD} font-mono`}>{m.key}</td>
                    <td className={`${SHEET_TD} w-16 text-muted-foreground`}>{ACTION_LABEL[m.action]}</td>
                  </tr>
                  {open === m.key && (
                    <tr><td colSpan={2} className="border-b border-border p-2">
                      <DiffText text={m.diff} truncated={m.truncated} />
                    </td></tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
