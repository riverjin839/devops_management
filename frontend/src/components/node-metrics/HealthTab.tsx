// 노드 메트릭 ▸ 상태 — 좌: 노드별 판정(문제·시간대·정상 비율) / 우: 문제가 생기고 풀린 기록(노드를 고르면 그 노드만).
import { Bell } from 'lucide-react';
import type { NodeHealthEvent, NodeHealthNode, NodeHealthOverview, NodeHealthState } from '@/types';
import { useNodeAlertSettings, useNodeHealth, useNodeHealthEvents } from '@/hooks/useNodeMetrics';
import { cn, formatApiError, formatRelativeTime, parseUTC, formatNumber } from '@/lib/utils';
import { InfoHint, LoadingState, SegTabs } from '@/components/common';
import { EmptyState, ErrorState } from '@/components/common/EmptyState';
import { MacCard } from '@/components/ui/MacCard';
import { BTN, SHEET_TD, SHEET_TD_TOP, SHEET_TH } from '@/components/manager/shared';
import { LevelSr } from '@/components/manager/badges';
import { LAYOUT, ROW, TABLE } from '@/components/k8s-inspector/inspectorMeta';
import { levelText } from './metricFormat';

const STATE_LABEL: Record<NodeHealthState, string> = { good: '정상', concerning: '경고', bad: '위험', unknown: '미확인', disabled: '유지보수' };
const STATE_BAR: Record<NodeHealthState, string> = {
  good: 'bg-muted-foreground/25', concerning: 'z-10 bg-status-warning', bad: 'z-10 bg-status-critical', unknown: 'border-y border-dashed border-muted-foreground/60', disabled: 'bg-primary/40',
};
const RANGES = [['24', '24시간'], ['168', '7일'], ['720', '30일']] as const;
const STALLED_MS = 180_000; // 판정은 30초마다 — 여러 번 놓치면 멈춘 것이다

const stamp = (iso: string) => parseUTC(iso).toLocaleString('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const problemName = (p: { name: string; instance: string }) => `${p.name}${p.instance && ` ${p.instance}`}`;

export function HealthTab({ clusterId, node, hours, onNode, onHours, onMetric, onAlerts }: {
  clusterId: string; node: string; hours: string; onNode: (n: string | null) => void; onHours: (h: string) => void;
  onMetric: (node: string, metric: string) => void; onAlerts: () => void;
}) {
  const range = RANGES.find(([h]) => h === hours)?.[0] ?? '24';
  const q = useNodeHealth(clusterId, Number(range));
  const alertsOff = useNodeAlertSettings().data?.alertsEnabled === false;
  if (q.isLoading) return <LoadingState />;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const { nodes, k8sError, checkedAt, unreadConfigs } = q.data;
  if (!nodes.length) return <EmptyState title="판정한 노드 없음" description="노드 에이전트가 보고하면 30초 안에 판정을 시작합니다." />;
  const current = nodes.find((n) => n.node === node);
  const count = (s: NodeHealthState) => nodes.filter((n) => n.state === s).length;
  const stalled = !checkedAt || Date.now() - parseUTC(checkedAt).getTime() > STALLED_MS;
  return (
    <div className={cn(LAYOUT, 'lg:grid-cols-[minmax(0,1fr)_480px]')}>
      <MacCard title="노드" titleExtra={(
        <span className="flex gap-2 text-xs tabular-nums text-muted-foreground">
          <span>{formatNumber(nodes.length)}</span>
          {(['bad', 'concerning', 'unknown', 'disabled'] as const).filter(count).map((s) => (
            <span key={s} className={s === 'bad' ? 'text-status-critical' : s === 'concerning' ? 'text-status-warning' : ''}>{STATE_LABEL[s]} {formatNumber(count(s))}</span>
          ))}
        </span>
      )} actions={(
        <span className="flex items-center gap-2">
          {alertsOff && <button type="button" className={BTN} onClick={onAlerts} title="기록만 하고 보내지 않습니다 — 알림에서 켭니다">알림 꺼짐</button>}
          <SegTabs label="기간" value={range} onChange={onHours} options={RANGES} />
        </span>
      )} rootClassName="flex min-h-0 min-w-0 flex-col" bodyPadding="p-0" className="min-h-0 flex-1 overflow-auto">
        {stalled && <p role="alert" className="px-3 py-1.5 text-sm text-status-warning">판정이 멈췄습니다 — Celery beat·worker 를 확인하세요{checkedAt && ` (마지막 ${stamp(checkedAt)})`}</p>}
        {k8sError && <p role="alert" className="px-3 py-1.5 text-sm text-status-warning">{k8sError}</p>}
        {unreadConfigs.length > 0 && (
          <p role="alert" className="px-3 py-1.5 text-sm text-status-warning" title={unreadConfigs.map((u) => `${u.node} ${u.detail}`).join('\n')}>
            설정 변경을 볼 수 없는 노드 {unreadConfigs.length}대 — {unreadConfigs[0].node} {unreadConfigs[0].detail}
          </p>
        )}
        <table className={TABLE}>
          <thead><tr>
            <th className={SHEET_TH}>노드</th><th className={SHEET_TH}>문제</th><th className={SHEET_TH}>시작</th>
            <th className={cn(SHEET_TH, 'w-1/3 min-w-40')}>기록<InfoHint text="회색 정상 · 노랑 경고 · 빨강 위험 · 파랑 유지보수 · 점선 미확인(보고를 못 받았거나 PEP 판정이 멈춤)" /></th>
            <th className={cn(SHEET_TH, 'text-right')}>정상<InfoHint text="이 기간에 정상이었던 시간 비율" /></th>
            <th className={cn(SHEET_TH, 'text-right')}>알림</th>
          </tr></thead>
          <tbody>{nodes.map((n) => <NodeRow key={n.node} n={n} range={q.data} selected={n === current} onSelect={() => onNode(n === current ? null : n.node)} />)}</tbody>
        </table>
      </MacCard>
      <EventPanel key={current?.node ?? ''} clusterId={clusterId} node={current} onAll={() => onNode(null)} onMetric={onMetric} />
    </div>
  );
}

function NodeRow({ n, range, selected, onSelect }: { n: NodeHealthNode; range: NodeHealthOverview; selected: boolean; onSelect: () => void }) {
  return (
    <tr className={cn(ROW, 'cursor-pointer', selected && 'bg-primary/5')} onClick={onSelect}>
      <td className={SHEET_TD}>
        <button type="button" aria-pressed={selected} className="rounded text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{n.node}</button>
      </td>
      <td className={SHEET_TD}>
        {(n.state === 'unknown' || n.state === 'disabled') && <span className="mr-2 text-muted-foreground">{STATE_LABEL[n.state]}</span>}
        {n.problems.slice(0, 2).map((p) => (
          <span key={problemName(p)} className={cn('mr-2', levelText(p.level))} title={p.detail}>{problemName(p)}<LevelSr level={p.level} /></span>
        ))}
        {n.problems.length > 2 && <span className="text-xs text-muted-foreground" title={n.problems.slice(2).map((p) => `${problemName(p)} ${p.detail}`).join('\n')}>+{n.problems.length - 2}</span>}
      </td>
      <td className={cn(SHEET_TD, 'text-xs text-muted-foreground')} title={stamp(n.since)}>{formatRelativeTime(n.since)}</td>
      <td className={SHEET_TD}><Timeline n={n} range={range} /></td>
      <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{n.goodPercent == null ? '—' : `${n.goodPercent.toFixed(1)}%`}</td>
      <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{n.alerts || ''}</td>
    </tr>
  );
}

function Timeline({ n, range }: { n: NodeHealthNode; range: NodeHealthOverview }) {
  const start = parseUTC(range.start).getTime();
  const total = parseUTC(range.end).getTime() - start;
  return (
    <div role="img" aria-label={`정상 ${n.goodPercent?.toFixed(1) ?? 0}%`} className="relative isolate h-3 overflow-hidden">
      {n.spans.map((s) => {
        const from = parseUTC(s.start).getTime();
        return (
          <span key={s.start} className={cn('absolute inset-y-0 min-w-px', STATE_BAR[s.state])} title={`${STATE_LABEL[s.state]} ${stamp(s.start)} – ${stamp(s.end)}`}
            style={{ left: `${(100 * (from - start)) / total}%`, width: `${(100 * (parseUTC(s.end).getTime() - from)) / total}%` }} />
        );
      })}
    </div>
  );
}

const KIND_LABEL: Record<NodeHealthEvent['kind'], string> = { opened: '발생', raised: '악화', eased: '완화', closed: '복구', removed: '노드 제거', changed: '변경' };

function EventPanel({ clusterId, node, onAll, onMetric }: {
  clusterId: string; node: NodeHealthNode | undefined; onAll: () => void; onMetric: (node: string, metric: string) => void;
}) {
  const q = useNodeHealthEvents(clusterId, node?.node ?? '');
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <MacCard title={node?.node ?? '전체 기록'} actions={node && <button type="button" className={BTN} onClick={onAll}>전체</button>}
      rootClassName="flex min-h-0 min-w-0 flex-col" bodyPadding="p-0" className="min-h-0 flex-1 overflow-auto">
      {node && node.problems.length > 0 && (
        <table className="w-full text-sm">
          <thead><tr><th className={SHEET_TH}>문제</th><th className={SHEET_TH}>판정<InfoHint text="기준을 넘었다고 판정한 때의 값" /></th><th className={SHEET_TH}>시작</th></tr></thead>
          <tbody>
            {node.problems.map((p) => (
              <tr key={problemName(p)}>
                <td className={cn(SHEET_TD_TOP, levelText(p.level))}>
                  {p.metric ? <button type="button" className="text-left hover:underline" title="값과 과정 보기" onClick={() => onMetric(node.node, p.metric ?? '')}>{problemName(p)}</button> : problemName(p)}
                  <LevelSr level={p.level} />
                </td>
                <td className={SHEET_TD_TOP}>{p.detail}</td>
                <td className={cn(SHEET_TD_TOP, 'whitespace-nowrap text-xs text-muted-foreground')}>{stamp(p.since)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {q.isLoading ? <LoadingState /> : q.isError ? <p className="px-3 py-2 text-sm text-status-warning">{formatApiError(q.error)}</p>
        : items.length === 0 ? <EmptyState compact title="기록 없음" /> : (
          <table className="w-full text-sm">
            <thead><tr>
              <th className={SHEET_TH}>시각</th>{!node && <th className={SHEET_TH}>노드</th>}<th className={SHEET_TH}>구분</th><th className={SHEET_TH}>내용</th>
              <th className={SHEET_TH}><span className="sr-only">알림</span></th>
            </tr></thead>
            <tbody>
              {items.map((e) => (
                <tr key={e.id}>
                  <td className={cn(SHEET_TD_TOP, 'whitespace-nowrap text-xs tabular-nums text-muted-foreground')}>{stamp(e.at)}</td>
                  {!node && <td className={cn(SHEET_TD_TOP, 'whitespace-nowrap')}>{e.node}</td>}
                  <td className={cn(SHEET_TD_TOP, 'whitespace-nowrap', e.level !== 'info' && levelText(e.level))}>{KIND_LABEL[e.kind]}{e.level !== 'info' && <LevelSr level={e.level} />}</td>
                  <td className={SHEET_TD_TOP}>{problemName(e)}{e.kind !== 'closed' && e.kind !== 'removed' && <div className="text-xs text-muted-foreground">{e.detail}</div>}</td>
                  <td className={cn(SHEET_TD_TOP, 'text-right')}>
                    {e.alertedAt && <Bell className="inline h-3.5 w-3.5 text-muted-foreground" role="img" aria-label={`알림 보냄 ${stamp(e.alertedAt)}`}><title>{`알림 보냄 ${stamp(e.alertedAt)}`}</title></Bell>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      {q.hasNextPage && <div className="p-2 text-center"><button type="button" className={BTN} onClick={() => void q.fetchNextPage()} disabled={q.isFetchingNextPage}>더 보기</button></div>}
    </MacCard>
  );
}
