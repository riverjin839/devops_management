// 클러스터 목록 — 클러스터마다 한 줄(상태·이름·버전·노드·알람·구성 문제), 문제 있는 클러스터가 위로.
// 펼치면 맨 위에 열린 알람(이름·귀속·대상, 상위 3건 + 「그 밖 N건」), 이어서 같은 단계에 K8S · 앱 서비스(네임스페이스 단위) · 노드 OS 세 묶음. K8S·앱은 문제 있는 것만 보이고 정상은
// 「정상 N개」 한 줄로 접는다. 노드 OS 는 서비스 한 줄(OS·커널 요약) — 누르면 노드 OS 상세.
import { CLUSTER_BASE } from '@/lib/clusterHref';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, ListChecks, Monitor, Package, Plus, Server, ShipWheel } from 'lucide-react';
import { useCanOperate } from '@/hooks/useCanOperate';
import { cn } from '@/lib/utils';
import { EmptyState } from '@/components/common/EmptyState';
import { levelColor, levelLabel, levelSectionClasses, levelSectionStyle, useOperationLevels } from '@/hooks/useOperationLevels';
import type { ManagerAppRow, ManagerCluster, ManagerServiceRow } from '@/types';
import { AiBadge, AlarmBadge, ConfigBadge, LevelIcon } from './badges';
import { useLlmOpsOverview } from '@/hooks/useLlmOps';
import { ManagerAppDialog } from './ManagerAppDialog';
import { ManagerAlarmList } from './ManagerAlarmList';
import { SERVICE_NAME, alarmHref, appHref, osHref, serviceHref, sortClusters } from './shared';

/** 펼친 클러스터 안에서 보이는 알람 건수 — 나머지는 「그 밖 N건」. */
const BODY_ALARM_LIMIT = 3;


export function ServiceLine({ clusterId, row }: { clusterId: string; row: ManagerServiceRow }) {
  const title = row.reasons.length ? row.reasons.join('\n') : row.key;
  return (
    <div className="grid grid-cols-[18px_minmax(0,1fr)_auto] items-center gap-2 py-1 pl-1.5 pr-2 text-sm hover:bg-secondary/60">
      <LevelIcon level={row.level} />
      <Link to={serviceHref(clusterId, row.key)} title={title}
        className="truncate text-foreground hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {SERVICE_NAME[row.key] ?? row.key}
      </Link>
      <span className="flex items-center gap-1">
        {/* 배지 색 = 알람 심각도(서비스 상태가 다른 이유로 위험이어도 경고 알람은 경고색) */}
        <AlarmBadge critical={row.alertCounts?.critical ?? 0} warning={row.alertCounts?.warning ?? (row.alertCounts ? 0 : row.alerts)} />
        <ConfigBadge n={row.driftNodes} />
      </span>
    </div>
  );
}

export function AppLine({ clusterId, row }: { clusterId: string; row: ManagerAppRow }) {
  const title = row.reasons.length ? row.reasons.join('\n') : `${row.name} (${row.namespace})`;
  return (
    <div className="grid grid-cols-[18px_minmax(0,1fr)_auto] items-center gap-2 py-1 pl-1.5 pr-2 text-sm hover:bg-secondary/60">
      <LevelIcon level={row.level} />
      <Link to={appHref(row.id)} title={title}
        className="flex min-w-0 items-center gap-1.5 text-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="truncate hover:underline">{row.name}</span>
        <span className="shrink-0 rounded-md border border-border px-1 text-xs text-muted-foreground">{row.namespace}</span>
      </Link>
      {row.alerts.critical + row.alerts.warning > 0 ? (
        <Link to={alarmHref(clusterId, row.namespace)} title={`${row.namespace} 알람 인박스`} aria-label={`${row.name} 알람 인박스`}
          className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <AlarmBadge critical={row.alerts.critical} warning={row.alerts.warning} />
        </Link>
      ) : <span />}
    </div>
  );
}

function GroupHead({ icon: Icon, label, count, level, action }: {
  icon: typeof Server; label: string; count?: number; level: ManagerCluster['level']; action?: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-2 py-1 pl-1.5 pr-2 text-xs text-muted-foreground">
      <LevelIcon level={level} className="h-3.5 w-3.5" />
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      <span className="font-semibold text-foreground">{label}</span>
      {count != null && <span className="tabular-nums">{count}</span>}
      {action && <span className="ml-auto">{action}</span>}
    </div>
  );
}

export function OkFold({ n, label, icon: Icon, showLabel, onOpen }: { n: number; label: string; icon: typeof Server; showLabel: boolean; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} aria-expanded={false}
      className="flex w-full items-center gap-2 py-1.5 pl-1.5 text-left text-sm hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <LevelIcon level="ok" />
      {showLabel && <span className="inline-flex items-center gap-1.5 text-foreground"><Icon className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />{label}</span>}
      <span className="text-xs text-muted-foreground">정상 {n}개</span>
    </button>
  );
}

function ClusterBody({ c, onRegister }: { c: ManagerCluster; onRegister: (clusterId: string) => void }) {
  const [showAll, setShowAll] = useState(false);
  const [showApps, setShowApps] = useState(false);
  const { canOperate, withHint } = useCanOperate(c.id);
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
  const apps = c.apps.items;
  const badApps = apps.filter((a) => a.level !== 'ok');
  const checkN = c.checks.critical + c.checks.warning;
  const regLabel = `${c.name} 앱 서비스 등록`;
  const addBtn = (
    <button type="button" onClick={() => onRegister(c.id)} disabled={!canOperate} title={withHint(regLabel)} aria-label={regLabel}
      className="grid h-6 w-6 place-items-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40">
      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  );
  return (
    <div className="ml-7 border-t border-dashed border-border">
      {/* 열린 알람 — 맨 위 고정(알람은 서비스 하나가 아니라 클러스터 전체 신호) */}
      {c.alarms.critical + c.alarms.warning > 0 && (
        <div className="border-b border-border">
          <ManagerAlarmList c={c} limit={BODY_ALARM_LIMIT} rowClassName="py-1 pl-1.5 pr-2" />
        </div>
      )}
      {/* K8S */}
      {bad.length > 0 || showAll ? (
        <>
          <GroupHead icon={ShipWheel} label="K8S" count={c.k8s.services.length} level={c.k8s.level} />
          {(showAll ? c.k8s.services : bad).map((s) => <ServiceLine key={s.key} clusterId={c.id} row={s} />)}
        </>
      ) : null}
      {!showAll && okN > 0 && <OkFold n={okN} label="K8S" icon={ShipWheel} showLabel={bad.length === 0} onOpen={() => setShowAll(true)} />}

      {/* 앱 서비스 — K8S 와 같은 단계 */}
      <div className="border-t border-border">
        <GroupHead icon={Package} label="앱 서비스" count={apps.length} level={c.apps.level} action={addBtn} />
        {apps.length === 0 ? (
          <div className="py-1 pl-7 pr-2 text-xs text-muted-foreground">등록된 앱 서비스 없음</div>
        ) : (
          <>
            {(showApps ? apps : badApps).map((a) => <AppLine key={a.id} clusterId={c.id} row={a} />)}
            {!showApps && apps.length > badApps.length && (
              <OkFold n={apps.length - badApps.length} label="앱" icon={Package} showLabel={false} onOpen={() => setShowApps(true)} />
            )}
          </>
        )}
      </div>

      {checkN > 0 && (
        <>
          <GroupHead icon={ListChecks} label="점검" count={checkN} level={c.checks.level} />
          {c.checks.problems.slice(0, 5).map((p) => (
            <div key={p.name} className="grid grid-cols-[18px_minmax(0,1fr)] items-center gap-2 py-1 pl-1.5 pr-2 text-sm hover:bg-secondary/60">
              <LevelIcon level={p.status === 'critical' ? 'critical' : 'warning'} />
              <Link to={`${CLUSTER_BASE}/${c.id}/checks`} title={p.message ?? p.name} className="truncate text-foreground hover:text-primary hover:underline">{p.name}</Link>
            </div>
          ))}
        </>
      )}

      {/* 노드 OS — 하나의 서비스 */}
      <div className="grid grid-cols-[18px_minmax(0,1fr)_auto] items-center gap-2 border-t border-border py-1.5 pl-1.5 pr-2 text-sm hover:bg-secondary/60">
        <LevelIcon level={c.os.level} />
        <Link to={osHref(c.id)} title={c.os.reasons.join('\n') || c.os.osLabel || '노드 OS'}
          className="flex min-w-0 items-center gap-1.5 text-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Monitor className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="shrink-0 hover:underline">노드 OS</span>
          {c.os.osLabel && <span className="truncate text-xs text-muted-foreground">{c.os.osLabel}</span>}
        </Link>
        <ConfigBadge n={c.os.services.reduce((a, s) => a + s.driftNodes, 0)} />
      </div>
    </div>
  );
}

function ClusterRow({ c, open, onToggle, onRegister, highlighted, onHighlight }: {
  c: ManagerCluster; open: boolean; onToggle: () => void; onRegister: (id: string) => void;
  highlighted?: boolean; onHighlight?: (id: string | null) => void;
}) {
  // AI 진단 열린 이슈 — 개요 조회 하나를 모든 행이 함께 쓴다(TanStack 캐시).
  const ai = useLlmOpsOverview().data?.clusters.find((x) => x.clusterId === c.id);
  const label = `${c.name} ${open ? '접기' : '펼치기'}`;
  return (
    <div className="border-b border-border last:border-b-0" onPointerEnter={() => onHighlight?.(c.id)}>
      {/* 문제 있는 클러스터는 머리 줄에 상태색을 옅게 깐다 — 목록을 훑을 때 어디가 타는지 먼저 보이게(정상은 중립). */}
      <div className={cn('grid grid-cols-[22px_18px_minmax(0,1fr)_auto_auto_auto_auto] items-center gap-2 py-1.5 pl-1.5 pr-2 text-sm',
        c.level === 'critical' ? 'bg-status-critical/[0.07] hover:bg-status-critical/[0.12]'
          : c.level === 'warning' ? 'bg-status-warning/[0.08] hover:bg-status-warning/[0.14]' : 'hover:bg-secondary/60',
        highlighted && (c.level === 'critical' || c.level === 'warning' ? 'ring-1 ring-inset ring-foreground/15' : 'bg-secondary/60'))}>
        <button type="button" onClick={onToggle} aria-expanded={open} aria-label={label} title={label}
          className="grid h-[22px] w-[22px] place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <ChevronRight className={cn('h-3.5 w-3.5 transition-transform', open && 'rotate-90')} aria-hidden="true" />
        </button>
        <LevelIcon level={c.level} />
        <Link to={`${CLUSTER_BASE}/${c.id}/status`} className="truncate font-semibold text-primary hover:underline">{c.name}</Link>
        <span className="hidden text-xs tabular-nums text-muted-foreground sm:inline">{c.k8sVersion ?? ''}</span>
        <span className="inline-flex items-center gap-0.5 text-xs tabular-nums text-muted-foreground" title={`앱 서비스 ${c.apps.items.length}`}>
          <Package className="h-3 w-3" aria-hidden="true" />{c.apps.items.length}
        </span>
        <span className="inline-flex items-center gap-0.5 text-xs tabular-nums text-muted-foreground" title={`노드 ${c.nodeCount ?? '—'}`}>
          <Server className="h-3 w-3" aria-hidden="true" />{c.nodeCount ?? '—'}
        </span>
        <span className="flex items-center justify-end gap-1">
          {!c.hasKubeconfig
            ? <span className="whitespace-nowrap rounded-md border border-border px-1.5 text-xs text-muted-foreground">미등록</span>
            : <><AlarmBadge critical={c.alarms.critical} warning={c.alarms.warning} /><ConfigBadge n={c.configIssues} />{ai && <AiBadge critical={ai.critical} open={ai.open} />}</>}
        </span>
      </div>
      {open && <ClusterBody c={c} onRegister={onRegister} />}
    </div>
  );
}

/** ``highlight``·``onHighlight`` — 상태 그리드와 함께 쓰는 hover 강조(그리드 열 ↔ 목록 행). */
export function ManagerClusterList({ clusters, highlight, onHighlight }: {
  clusters: ManagerCluster[]; highlight?: string | null; onHighlight?: (id: string | null) => void;
}) {
  const { data: levels } = useOperationLevels();
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [regFor, setRegFor] = useState<string | null>(null);

  const groups = useMemo(() => {
    const list = sortClusters(clusters);
    const order = (levels ?? []).map((l) => l.value);
    const map = new Map<string, ManagerCluster[]>();
    for (const c of list) {
      const k = c.operationLevel ?? '';
      map.set(k, [...(map.get(k) ?? []), c]);
    }
    const rank = (k: string) => (k === '' ? 999 : order.indexOf(k) === -1 ? 500 : order.indexOf(k));
    return [...map.entries()].sort((a, b) => rank(a[0]) - rank(b[0]));
  }, [clusters, levels]);

  const isOpen = (c: ManagerCluster) => toggled[c.id] ?? c.level !== 'ok';

  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-hidden rounded-md border border-border bg-card" onPointerLeave={() => onHighlight?.(null)}>
        {groups.length === 0 ? (
          <EmptyState compact title="클러스터 없음" />
        ) : groups.map(([lv, list]) => {
          // 운영 레벨 색 — 관리자가 고른 색(클러스터 flyout 과 같은 chart-N 매핑·customHex).
          const sec = levelSectionClasses(lv ? levelColor(levels, lv) : 'muted');
          const custom = lv ? levelSectionStyle(levels, lv) : undefined;
          return (
          <div key={lv || '-'}>
            <div className={cn('flex items-center justify-between border-b px-3 py-1.5 text-xs font-semibold', sec.header)} style={custom?.header}>
              <span className="inline-flex items-center gap-1.5">
                <span className={cn('h-2 w-2 rounded-sm', sec.dot)} aria-hidden="true" />
                {lv ? levelLabel(levels, lv).replace(/\s*\(.*\)\s*$/, '') : '운영 레벨 미지정'}
              </span>
              <span className="font-normal tabular-nums">{list.length}</span>
            </div>
            {list.map((c) => <ClusterRow key={c.id} c={c} open={isOpen(c)} onRegister={setRegFor}
              highlighted={highlight === c.id} onHighlight={onHighlight}
              onToggle={() => setToggled((t) => ({ ...t, [c.id]: !isOpen(c) }))} />)}
          </div>
          );
        })}
      </div>
      {regFor && <ManagerAppDialog open clusters={clusters} clusterId={regFor} onClose={() => setRegFor(null)} />}
    </div>
  );
}
