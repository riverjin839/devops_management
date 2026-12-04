// 클러스터 목록 — 클러스터마다 한 줄(상태·이름·버전·노드·알람·구성 문제), 문제 있는 클러스터가 위로.
// 펼치면 K8S 서비스는 문제 있는 것만, 정상은 「정상 N개」 한 줄로 접는다. 노드 OS 는 서비스 한 줄.
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BellRing, ChevronRight, ListChecks, Monitor, Search, Server, ShipWheel } from 'lucide-react';
import { cn } from '@/lib/utils';
import { EmptyState } from '@/components/common/EmptyState';
import { levelLabel, useOperationLevels } from '@/hooks/useOperationLevels';
import type { ManagerCluster, ManagerServiceRow } from '@/types';
import { AlarmBadge, ConfigBadge, LevelIcon } from './badges';
import { SERVICE_NAME, serviceHref, sortClusters } from './shared';

type Filter = 'all' | 'problem' | 'ok';

function ServiceLine({ clusterId, row }: { clusterId: string; row: ManagerServiceRow }) {
  const title = row.reasons.length ? row.reasons.join('\n') : row.key;
  return (
    <div className="grid grid-cols-[18px_minmax(0,1fr)_auto] items-center gap-2 py-1 pl-1.5 pr-2 text-sm hover:bg-secondary/60">
      <LevelIcon level={row.level} />
      <Link to={serviceHref(clusterId, row.key)} title={title}
        className="truncate text-foreground hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {SERVICE_NAME[row.key] ?? row.key}
      </Link>
      <span className="flex items-center gap-1">
        {row.alerts > 0 && <AlarmBadge critical={row.level === 'critical' ? row.alerts : 0} warning={row.level === 'critical' ? 0 : row.alerts} />}
        <ConfigBadge n={row.driftNodes} />
      </span>
    </div>
  );
}

function GroupHead({ icon: Icon, label, count, level }: { icon: typeof Server; label: string; count?: number; level: ManagerCluster['level'] }) {
  return (
    <div className="flex items-center gap-2 py-1 pl-1.5 text-xs text-muted-foreground">
      <LevelIcon level={level} className="h-3.5 w-3.5" />
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      <span className="font-semibold text-foreground">{label}</span>
      {count != null && <span className="tabular-nums">{count}</span>}
    </div>
  );
}

function ClusterBody({ c }: { c: ManagerCluster }) {
  const [showAll, setShowAll] = useState(false);
  if (!c.hasKubeconfig) {
    return (
      <div className="flex items-center justify-between gap-3 border-t border-dashed border-border py-2 pl-8 pr-2 text-xs text-muted-foreground">
        <span>{c.problems.join(' · ') || 'K8S 조회 불가'}</span>
        <Link to="/cluster-manage" className="inline-flex h-7 shrink-0 items-center rounded-xl border border-border bg-card px-3 text-xs text-foreground hover:bg-secondary">등록</Link>
      </div>
    );
  }
  const bad = c.k8s.services.filter((s) => s.level !== 'ok');
  const okN = c.k8s.services.length - bad.length;
  const checkN = c.checks.critical + c.checks.warning;
  return (
    <div className="ml-7 border-t border-dashed border-border">
      {bad.length > 0 || showAll ? (
        <>
          <GroupHead icon={ShipWheel} label="K8S" count={c.k8s.services.length} level={c.k8s.level} />
          {(showAll ? c.k8s.services : bad).map((s) => <ServiceLine key={s.key} clusterId={c.id} row={s} />)}
        </>
      ) : null}
      {!showAll && okN > 0 && (
        <button type="button" onClick={() => setShowAll(true)} aria-expanded={false}
          className="flex w-full items-center gap-2 py-1.5 pl-1.5 text-left text-sm hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <LevelIcon level="ok" />
          {bad.length === 0 && <span className="inline-flex items-center gap-1.5 text-foreground"><ShipWheel className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />K8S</span>}
          <span className="text-xs text-muted-foreground">정상 {okN}개</span>
        </button>
      )}
      {c.alarms.critical + c.alarms.warning > 0 && (
        <div className="grid grid-cols-[18px_minmax(0,1fr)_auto] items-center gap-2 border-t border-border py-1.5 pl-1.5 pr-2 text-sm hover:bg-secondary/60">
          <LevelIcon level={c.alarms.critical ? 'critical' : 'warning'} />
          <Link to={`/alerts?cluster=${c.id}`} className="inline-flex min-w-0 items-center gap-1.5 truncate text-foreground hover:text-primary hover:underline">
            <BellRing className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />열린 알람
          </Link>
          <AlarmBadge critical={c.alarms.critical} warning={c.alarms.warning} />
        </div>
      )}
      {checkN > 0 && (
        <>
          <GroupHead icon={ListChecks} label="점검" count={checkN} level={c.checks.level} />
          {c.checks.problems.slice(0, 5).map((p) => (
            <div key={p.name} className="grid grid-cols-[18px_minmax(0,1fr)] items-center gap-2 py-1 pl-1.5 pr-2 text-sm hover:bg-secondary/60">
              <LevelIcon level={p.status === 'critical' ? 'critical' : 'warning'} />
              <Link to={`/k8s/${c.id}/checks`} title={p.message ?? p.name} className="truncate text-foreground hover:text-primary hover:underline">{p.name}</Link>
            </div>
          ))}
        </>
      )}
      <div className="grid grid-cols-[18px_minmax(0,1fr)_auto] items-center gap-2 border-t border-border py-1.5 pl-1.5 pr-2 text-sm hover:bg-secondary/60">
        <LevelIcon level={c.os.level} />
        <Link to={`/k8s/${c.id}/node-inspector`} title={c.os.reasons.join('\n') || '노드 OS'}
          className="inline-flex min-w-0 items-center gap-1.5 truncate text-foreground hover:text-primary hover:underline">
          <Monitor className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />노드 OS
        </Link>
        <ConfigBadge n={c.os.services.reduce((a, s) => a + s.driftNodes, 0)} />
      </div>
    </div>
  );
}

function ClusterRow({ c, open, onToggle }: { c: ManagerCluster; open: boolean; onToggle: () => void }) {
  const label = `${c.name} ${open ? '접기' : '펼치기'}`;
  return (
    <div className="border-b border-border last:border-b-0">
      <div className="grid grid-cols-[22px_18px_minmax(0,1fr)_auto_auto_auto] items-center gap-2 py-1.5 pl-1.5 pr-2 text-sm hover:bg-secondary/60">
        <button type="button" onClick={onToggle} aria-expanded={open} aria-label={label} title={label}
          className="grid h-[22px] w-[22px] place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <ChevronRight className={cn('h-3.5 w-3.5 transition-transform', open && 'rotate-90')} aria-hidden="true" />
        </button>
        <LevelIcon level={c.level} />
        <Link to={`/k8s/${c.id}/nodes`} className="truncate font-semibold text-primary hover:underline">{c.name}</Link>
        <span className="hidden text-xs tabular-nums text-muted-foreground sm:inline">{c.k8sVersion ?? ''}</span>
        <span className="inline-flex items-center gap-0.5 text-xs tabular-nums text-muted-foreground" title={`노드 ${c.nodeCount ?? '—'}`}>
          <Server className="h-3 w-3" aria-hidden="true" />{c.nodeCount ?? '—'}
        </span>
        <span className="flex items-center justify-end gap-1">
          {!c.hasKubeconfig
            ? <span className="whitespace-nowrap rounded-md border border-border px-1.5 text-xs text-muted-foreground">미등록</span>
            : <><AlarmBadge critical={c.alarms.critical} warning={c.alarms.warning} /><ConfigBadge n={c.configIssues} /></>}
        </span>
      </div>
      {open && <ClusterBody c={c} />}
    </div>
  );
}

export function ManagerClusterList({ clusters }: { clusters: ManagerCluster[] }) {
  const { data: levels } = useOperationLevels();
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const problemN = clusters.filter((c) => c.level !== 'ok').length;

  const groups = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const list = sortClusters(clusters).filter((c) =>
      (filter === 'all' || (filter === 'problem' ? c.level !== 'ok' : c.level === 'ok')) && (!ql || c.name.toLowerCase().includes(ql)));
    const order = (levels ?? []).map((l) => l.value);
    const map = new Map<string, ManagerCluster[]>();
    for (const c of list) {
      const k = c.operationLevel ?? '';
      map.set(k, [...(map.get(k) ?? []), c]);
    }
    const rank = (k: string) => (k === '' ? 999 : order.indexOf(k) === -1 ? 500 : order.indexOf(k));
    return [...map.entries()].sort((a, b) => rank(a[0]) - rank(b[0]));
  }, [clusters, filter, q, levels]);

  const isOpen = (c: ManagerCluster) => toggled[c.id] ?? c.level !== 'ok';
  const FILTERS: [Filter, string, number][] = [['all', '전체', clusters.length], ['problem', '문제', problemN], ['ok', '정상', clusters.length - problemN]];

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="클러스터 걸러 보기" className="inline-flex rounded-xl border border-border bg-secondary p-0.5">
          {FILTERS.map(([id, label, n]) => (
            <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}
              className={cn('rounded-lg px-2.5 py-1 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                filter === id ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
              {label} <span className="font-semibold tabular-nums text-foreground">{n}</span>
            </button>
          ))}
        </div>
        <label className="flex h-8 min-w-[120px] flex-1 items-center gap-1.5 rounded-xl border border-border bg-card px-2.5 text-muted-foreground focus-within:ring-2 focus-within:ring-ring">
          <Search className="h-3.5 w-3.5" aria-hidden="true" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="클러스터" aria-label="클러스터 찾기"
            className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground" />
        </label>
      </div>
      <div className="overflow-hidden rounded-md border border-border bg-card">
        {groups.length === 0 ? (
          <EmptyState compact title="일치하는 클러스터 없음" />
        ) : groups.map(([lv, list]) => (
          <div key={lv || '-'}>
            <div className="flex justify-between border-b border-border bg-secondary/60 px-3 py-1.5 text-xs font-semibold text-muted-foreground">
              <span>{lv ? levelLabel(levels, lv).replace(/\s*\(.*\)\s*$/, '') : '운영 레벨 미지정'}</span>
              <span className="font-normal tabular-nums">{list.length}</span>
            </div>
            {list.map((c) => <ClusterRow key={c.id} c={c} open={isOpen(c)} onToggle={() => setToggled((t) => ({ ...t, [c.id]: !isOpen(c) }))} />)}
          </div>
        ))}
      </div>
    </div>
  );
}
