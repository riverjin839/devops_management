// 클러스터 화면 ▸ 변경 — 리소스 변경(diff)과 경고 이벤트를 한 시간축에. 좌 거르기 / 가운데 시트 / 우 diff.
// 변경은 Celery 주기 수집(services/k8s_changes)이 남긴 기록을 읽기만 한다 — 화면에서 클러스터를 바꾸지 않는다.
import { useMemo, useState } from 'react';
import { RefreshCw, Settings2 } from 'lucide-react';
import { EmptyState, ErrorState, InfoHint, LoadingState, SegTabs, SwitchToggle, useToast } from '@/components/common';
import { NamespaceMultiSelect } from '@/components/k8s/NamespaceMultiSelect';
import { ACTION_LABEL, ChangeDiff, ChangeSettingsPanel, kindLabel, shortTime } from '@/components/k8s-changes';
import { LevelIcon } from '@/components/manager/badges';
import { BTN, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { MacCard } from '@/components/ui/MacCard';
import { fieldClass } from '@/components/ui/input';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useCollectK8sChanges, useK8sChanges, useK8sChangeSettings } from '@/hooks/useK8sChanges';
import { useNsSelection } from '@/hooks/useNsPrefs';
import { pickParam, useUrlParams } from '@/hooks/useUrlParams';
import { useK8sHub } from '@/lib/k8sHub';
import { cn, formatApiError, formatRelativeTime } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import type { K8sChange, K8sWarningEvent } from '@/types';

const RANGES = [['1', '1시간'], ['24', '24시간'], ['168', '7일'], ['720', '30일']] as const;
type Range = typeof RANGES[number][0];

type Row =
  | { type: 'change'; key: string; at: string; c: K8sChange }
  | { type: 'event'; key: string; at: string; e: K8sWarningEvent };

export function K8sChangesPage() {
  const clusterId = useK8sHub()?.clusterId ?? '';
  const toast = useToast();
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const op = useCanOperate(clusterId);
  const [params, setParams] = useUrlParams({ h: '24', kind: '', q: '', ev: '1', sel: '' });
  const hours = pickParam(params.h, RANGES.map((r) => r[0]), '24' as Range);
  const kinds = params.kind ? params.kind.split(',') : [];
  const ns = useNsSelection(clusterId);
  const [showSettings, setShowSettings] = useState(false);

  const settings = useK8sChangeSettings();
  const q = useK8sChanges(clusterId, { hours: Number(hours), namespace: ns.selected, kind: kinds, q: params.q, events: params.ev === '1' });
  const collect = useCollectK8sChanges();

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = (q.data?.items ?? []).map((c) => ({ type: 'change', key: c.id, at: c.detectedAt, c }));
    const needle = params.q.toLowerCase();
    for (const e of q.data?.events ?? []) {
      if (needle && !e.name.toLowerCase().includes(needle)) continue;
      out.push({ type: 'event', key: `ev-${e.at}-${e.kind}-${e.namespace}-${e.name}-${e.reason}`, at: e.at, e });
    }
    return out.sort((a, b) => b.at.localeCompare(a.at));
  }, [q.data, params.q]);
  const selected = rows.find((r) => r.key === params.sel) ?? rows.find((r) => r.type === 'change') ?? rows[0];

  const runCollect = () => collect.mutate(clusterId, {
    onSuccess: () => toast.info('수집을 시작했습니다', '끝나면 목록이 1분 안에 갱신됩니다'),
    onError: (e) => toast.error('변경 수집 실패', formatApiError(e)),
  });
  const toggleKind = (k: string) => setParams({ kind: (kinds.includes(k) ? kinds.filter((x) => x !== k) : [...kinds, k]).join(',') });

  return (
    <div className="grid gap-3 lg:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="space-y-3 text-sm" aria-label="거르기">
        <div>
          <div className="mb-1 text-xs text-muted-foreground">기간</div>
          <SegTabs label="기간" value={hours} onChange={(v) => setParams({ h: v })} options={RANGES} />
        </div>
        <div>
          <div className="mb-1 text-xs text-muted-foreground">네임스페이스</div>
          <NamespaceMultiSelect clusterId={clusterId} selected={new Set(ns.selected)} onChange={ns.setSelectedSet} />
        </div>
        <div>
          <div className="mb-1 text-xs text-muted-foreground">종류</div>
          <div className="flex flex-wrap gap-1">
            {(settings.data?.kinds ?? []).map((k) => (
              <button key={k} type="button" aria-pressed={kinds.includes(k)} onClick={() => toggleKind(k)}
                className={cn('rounded border px-1.5 py-0.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  kinds.includes(k) ? 'border-primary text-primary' : 'border-border text-muted-foreground hover:bg-secondary')}>
                {kindLabel(k)}
              </button>
            ))}
          </div>
        </div>
        <label className="block">
          <span className="mb-1 block text-xs text-muted-foreground">이름</span>
          <input className={cn(fieldClass, 'h-8 w-full px-2 text-sm')} value={params.q} placeholder="검색"
            onChange={(e) => setParams({ q: e.target.value })} />
        </label>
        <SwitchToggle label="경고 이벤트" checked={params.ev === '1'} onChange={(v) => setParams({ ev: v ? '1' : '' })} />

        <div className="space-y-2 border-t border-border pt-3">
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <span>{q.data?.lastCollectedAt ? `수집 ${formatRelativeTime(q.data.lastCollectedAt)}` : '수집 기록 없음'}</span>
            <InfoHint text={`주기 ${settings.data?.intervalMin ?? '-'}분 · 보관 ${settings.data?.retentionDays ?? '-'}일. 두 수집 사이의 중간 상태는 기록되지 않는다.`} />
          </div>
          <div className="flex gap-2">
            <button type="button" className={BTN} onClick={runCollect} disabled={!op.canOperate || collect.isPending}
              title={op.withHint('지금 수집')} aria-label={op.ariaWithHint('지금 수집')}>
              <RefreshCw className="h-3.5 w-3.5" /> 수집
            </button>
            <button type="button" className={BTN} onClick={() => setShowSettings((v) => !v)} aria-expanded={showSettings}
              disabled={!isAdmin} title={isAdmin ? '변경 기록 설정' : '관리자만 바꿀 수 있습니다'}>
              <Settings2 className="h-3.5 w-3.5" /> 설정
            </button>
          </div>
          {showSettings && isAdmin && <ChangeSettingsPanel clusterId={clusterId} onClose={() => setShowSettings(false)} />}
        </div>
      </aside>

      <MacCard title="변경" titleExtra={q.data && <span className="text-xs text-muted-foreground tabular-nums">{rows.length}{q.data.truncated ? '+' : ''}</span>}>
        {q.isLoading ? <LoadingState />
          : q.isError ? <ErrorState error={q.error} onRetry={() => { void q.refetch(); }} />
          : !q.data?.watching && rows.length === 0 ? (
            <EmptyState title="변경 기록이 꺼져 있습니다"
              description={isAdmin ? '「설정」에서 기록을 켜거나 이 클러스터를 대상에 넣으세요.' : '관리자에게 변경 기록 설정을 요청하세요.'} />
          ) : rows.length === 0 ? (
            <EmptyState title="변경 없음" description={q.data?.lastCollectedAt ? undefined : '첫 수집은 기준점만 만듭니다. 다음 수집부터 변경이 쌓입니다.'} />
          ) : (
            <div className="grid min-h-[420px] gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <div className="max-h-[70vh] overflow-auto">
                {q.data?.eventsError && <p role="alert" className="mb-2 text-xs text-status-warning">{q.data.eventsError}</p>}
                <table className="w-full border-collapse text-sm">
                  <thead className="sticky top-0 z-[1]">
                    <tr>
                      <th className={SHEET_TH} aria-label="상태" />
                      <th className={SHEET_TH}>시각</th>
                      <th className={SHEET_TH}>대상</th>
                      <th className={SHEET_TH}>변경</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => {
                      const on = r.key === selected?.key;
                      const pick = () => setParams({ sel: r.key });
                      return (
                        <tr key={r.key} tabIndex={0} aria-selected={on} onClick={pick}
                          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } }}
                          className={cn('cursor-pointer hover:bg-secondary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                            on && 'bg-primary/10')}>
                          <td className={`${SHEET_TD} w-6`}>
                            {r.type === 'event' && <LevelIcon level="warning" className="h-2.5 w-2.5" />}
                          </td>
                          <td className={`${SHEET_TD} whitespace-nowrap tabular-nums`} title={formatRelativeTime(r.at)}>{shortTime(r.at)}</td>
                          {r.type === 'change' ? (
                            <>
                              <td className={SHEET_TD} title={r.c.namespace || undefined}>
                                <span className="mr-1.5 text-xs text-muted-foreground">{kindLabel(r.c.kind)}</span>{r.c.name}
                              </td>
                              <td className={SHEET_TD} title={r.c.manager ? `주체 ${r.c.manager}` : undefined}>
                                {r.c.action === 'updated' ? r.c.summary : ACTION_LABEL[r.c.action]}
                              </td>
                            </>
                          ) : (
                            <>
                              <td className={SHEET_TD} title={r.e.namespace || undefined}>
                                <span className="mr-1.5 text-xs text-muted-foreground">{r.e.kind}</span>{r.e.name}
                              </td>
                              <td className={SHEET_TD} title={r.e.message}>{r.e.reason}{r.e.count > 1 ? ` ×${r.e.count}` : ''}</td>
                            </>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="min-w-0 border-t border-border pt-3 xl:border-l xl:border-t-0 xl:pl-3 xl:pt-0">
                {selected && <Detail row={selected} />}
              </div>
            </div>
          )}
      </MacCard>
    </div>
  );
}

function Detail({ row }: { row: Row }) {
  const head = row.type === 'change'
    ? { kind: kindLabel(row.c.kind), ns: row.c.namespace, name: row.c.name }
    : { kind: row.e.kind, ns: row.e.namespace, name: row.e.name };
  return (
    <div className="space-y-2">
      <div>
        <div className="text-sm font-medium">
          <span className="mr-1.5 text-xs font-normal text-muted-foreground">{head.kind}</span>
          {head.ns ? `${head.ns}/` : ''}{head.name}
        </div>
        <div className="text-xs text-muted-foreground tabular-nums">
          {shortTime(row.at)}{row.type === 'change' && row.c.manager ? ` · ${row.c.manager}` : ''}
          {row.type === 'event' ? ` · ${row.e.reason}` : ''}
        </div>
      </div>
      {row.type === 'event' ? (
        <p className="m-0 whitespace-pre-wrap break-words text-sm">{row.e.message}</p>
      ) : row.c.diff.length ? (
        <ChangeDiff diff={row.c.diff} />
      ) : (
        <p className="m-0 text-sm text-muted-foreground">{ACTION_LABEL[row.c.action]}</p>
      )}
    </div>
  );
}
