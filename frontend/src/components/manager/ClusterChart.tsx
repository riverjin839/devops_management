// K8S 운영 첫 화면의 그래프(D-341) — 길이 = 노드 수, 상태색은 이상에만. 보기 `?view=`: 개별(기본) · level · zone.
import { Link, useSearchParams } from 'react-router-dom';
import { cn, formatNumber } from '@/lib/utils';
import { clusterHref } from '@/lib/clusterHref';
import { ALL_ZONES, zoneHref } from '@/lib/zones';
import { MacCard } from '@/components/ui/MacCard';
import { SegTabs } from '@/components/common/SegTabs';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { levelLabel, useOperationLevels } from '@/hooks/useOperationLevels';
import { useZones } from '@/hooks/useZones';
import type { ManagerCluster, ManagerLevel } from '@/types';
import { mainReason } from './checkCell';
import { LEVEL_LABEL, LEVEL_TEXT, groupClusters, sortClusters } from './shared';

type View = 'cluster' | 'level' | 'zone';
const VIEWS = [['cluster', 'K8S 개별'], ['level', '운영레벨'], ['zone', '지역']] as const;
const LEVELS: ManagerLevel[] = ['critical', 'warning', 'unknown', 'ok'];

const FILL: Record<ManagerLevel, string> = {
  critical: 'bg-gradient-to-r from-status-critical/70 to-status-critical',
  warning: 'bg-gradient-to-r from-status-warning/70 to-status-warning',
  unknown: 'border border-status-unknown bg-[repeating-linear-gradient(45deg,hsl(var(--status-unknown)/0.45)_0_3px,transparent_3px_7px)]',
  ok: 'bg-gradient-to-r from-chart-1/25 to-chart-1/45',
};
const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

const nodesOf = (list: ManagerCluster[]) => list.reduce((n, c) => n + (c.nodeCount ?? 0), 0);
const pct = (n: number, max: number) => `${max ? (n / max) * 100 : 0}%`;
const nodeText = (c: ManagerCluster) => (c.nodeCount == null ? '노드 수 모름' : `노드 ${formatNumber(c.nodeCount)}`);
const stateText = (c: ManagerCluster) => [LEVEL_LABEL[c.level], mainReason(c)].filter(Boolean).join(' · ');

/** 클러스터 한 줄 — 줄 전체가 링크. */
function ClusterBar({ c, max }: { c: ManagerCluster; max: number }) {
  return (
    <Link to={clusterHref(c.id, 'status')} title={`${c.name} · ${nodeText(c)} · ${stateText(c)}`}
      className={cn('grid h-9 grid-cols-[minmax(0,13rem)_minmax(0,1fr)_3.5rem_minmax(0,15rem)] items-center gap-4 rounded-lg px-2 hover:bg-row-hover', FOCUS)}>
      <span className="truncate text-sm font-semibold text-primary">{c.name}</span>
      <span className="h-3 overflow-hidden rounded-full bg-secondary">
        <span className={cn('block h-full min-w-3 rounded-full', FILL[c.level])} style={{ width: c.nodeCount == null ? '2.5rem' : pct(c.nodeCount, max) }} />
      </span>
      <span className="text-right text-sm tabular-nums">{formatNumber(c.nodeCount)}</span>
      <span className={cn('truncate text-xs', LEVEL_TEXT[c.level] || 'text-muted-foreground')}>{stateText(c)}</span>
    </Link>
  );
}

/** 묶음 한 줄 — 칸 하나가 클러스터. 문제 클러스터 이름과 사유는 막대 아래에 적는다. */
function GroupBar({ label, to, list, max }: { label: string; to?: string; list: ManagerCluster[]; max: number }) {
  const rows = sortClusters(list);
  const bad = rows.filter((c) => c.level !== 'ok');
  const total = nodesOf(rows);
  return (
    <div className="grid grid-cols-[8rem_minmax(0,1fr)] gap-4 px-2 py-2.5">
      <div className="min-w-0">
        {to ? <Link to={to} className={cn('block truncate rounded-lg text-sm font-semibold text-primary hover:underline', FOCUS)}>{label}</Link>
          : <div className="truncate text-sm font-semibold">{label}</div>}
        <div className="text-xs tabular-nums text-muted-foreground">{formatNumber(rows.length)}개 · 노드 {formatNumber(total)}</div>
      </div>
      <div className="min-w-0">
        <div className="flex h-8 gap-0.5" style={{ width: pct(total, max), minWidth: `${rows.length * 26}px` }}>
          {rows.map((c) => (
            <Tooltip key={c.id}>
              <TooltipTrigger render={<Link to={clusterHref(c.id, 'status')} aria-label={`${c.name} · ${nodeText(c)} · ${stateText(c)}`} />}
                className={cn('min-w-6 rounded-lg hover:brightness-95', FILL[c.level], FOCUS)} style={{ flex: `${c.nodeCount ?? 0} 1 0` }} />
              <TooltipContent>
                <div className="font-semibold">{c.name}</div>
                <div>{nodeText(c)} · {stateText(c)}</div>
              </TooltipContent>
            </Tooltip>
          ))}
        </div>
        {bad.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-xs">
            {bad.map((c) => (
              <Link key={c.id} to={clusterHref(c.id, 'status')} className={cn('max-w-full truncate rounded-lg hover:underline', FOCUS)}>
                <span className="font-semibold text-foreground">{c.name}</span> <span className={LEVEL_TEXT[c.level]}>{stateText(c)}</span>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function ClusterChart({ clusters }: { clusters: ManagerCluster[] }) {
  const { data: levels } = useOperationLevels();
  const { groups: zones } = useZones(clusters);
  const [params, setParams] = useSearchParams();
  const view = VIEWS.find(([v]) => v === params.get('view'))?.[0] ?? 'cluster';
  const setView = (v: View) => {
    const next = new URLSearchParams(params);
    if (v === 'cluster') next.delete('view'); else next.set('view', v);
    setParams(next, { replace: true });
  };
  const byLevel = groupClusters(clusters, levels).map(([lv, list]) => ({
    key: lv, label: lv ? levelLabel(levels, lv).replace(/\s*\(.*\)\s*$/, '') : '운영 레벨 미지정', list, to: undefined,
  }));
  const groups = view === 'zone' ? zones.map(([z, list]) => ({ key: z, label: z, list, to: zoneHref('ops', z) })) : byLevel;
  const max = view === 'cluster' ? Math.max(0, ...clusters.map((c) => c.nodeCount ?? 0)) : Math.max(0, ...groups.map((g) => nodesOf(g.list)));

  return (
    <MacCard title="클러스터" titleExtra={<span className="text-xs tabular-nums text-muted-foreground">{formatNumber(clusters.length)}</span>}
      actions={(
        <div className="flex items-center gap-3">
          <Link to={zoneHref('ops', ALL_ZONES)} className={cn('rounded-lg text-xs text-primary hover:underline', FOCUS)}>표로 보기</Link>
          <SegTabs<View> label="그래프 기준" mode="tabs" value={view} onChange={setView} options={VIEWS} idPrefix="cluster-chart" />
        </div>
      )}>
      <div role="tabpanel" id={`cluster-chart-panel-${view}`} aria-labelledby={`cluster-chart-tab-${view}`} className="overflow-x-auto">
        <div className="min-w-[640px]">
          {view === 'cluster' ? byLevel.map((g) => (
            <section key={g.key} aria-label={g.label} className="pb-2">
              <h3 className="px-2 pb-1 pt-2 text-xs font-semibold text-muted-foreground">{g.label} <span className="tabular-nums">{formatNumber(g.list.length)}</span></h3>
              {g.list.map((c) => <ClusterBar key={c.id} c={c} max={max} />)}
            </section>
          )) : groups.map((g) => <GroupBar key={g.key} label={g.label} to={g.to} list={g.list} max={max} />)}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-2 pt-2 text-xs text-muted-foreground">
          {LEVELS.map((l) => (
            <span key={l} className="inline-flex items-center gap-1.5">
              <i className={cn('inline-block h-2.5 w-2.5 rounded-full', FILL[l])} aria-hidden="true" />
              {LEVEL_LABEL[l]} <span className="tabular-nums">{formatNumber(clusters.filter((c) => c.level === l).length)}</span>
            </span>
          ))}
          <span className="ml-auto">길이 = 노드 수</span>
        </div>
      </div>
    </MacCard>
  );
}
