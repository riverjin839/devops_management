// 메인 레일의 DevOps 서비스(홈 바로 아래). 정의는 DevOps 홈과 함께 쓴다(`devopsServices.ts`).
// 펼친 레일: 아이콘 + 이름 + 하위 항목(운영·점검은 지역, 구축은 등록한 클러스터, CICD 는 Jenkins·ArgoCD).
// 접힌 레일: hover 는 이름 상자, 하위가 있는 아이콘은 누르면 옆에 목록이 열린다(지역 → 클러스터).
import { useState, type ReactNode } from 'react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { ChevronRight } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { BUILD_HOME, MODE_DEFAULT_VIEW, MODE_HOME, MODE_LIST, buildHref, clusterHref, parseClusterPath, type ClusterMode } from '@/lib/clusterHref';
import { zoneHref, zoneOf } from '@/lib/zones';
import { useBuildClusters } from '@/hooks/useClusterBuild';
import { useManagerOverview } from '@/hooks/useManager';
import { useZones } from '@/hooks/useZones';
import { useGuardedNavigate } from '@/hooks/useGuardedNavigate';
import { LEVEL_LABEL, LEVEL_TEXT, sortClusters } from '@/components/manager/shared';
import { MorphChevron } from '@/components/common';
import type { ManagerCluster } from '@/types';
import { RailTooltip } from './RailTooltip';
import { DEVOPS_SERVICES } from './devopsServices';

const SUB = 'flex h-8 items-center rounded-xl pl-10 pr-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const subCls = (active: boolean) => cn(SUB, active ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-secondary hover:text-foreground');
const BOX = 'z-50 max-h-[70vh] min-w-44 overflow-y-auto rounded-home border border-border bg-card p-1.5 text-sm shadow-xl';
const ITEM = 'flex h-8 cursor-pointer select-none items-center gap-2 rounded-lg px-2.5 text-foreground outline-none data-[highlighted]:bg-secondary data-[state=open]:bg-secondary';
const HERE = 'bg-primary/10 text-primary';
const COUNT = 'ml-auto pl-3 text-xs tabular-nums text-muted-foreground';

const CICD_SUB = [['jenkins', 'Jenkins'], ['argocd', 'ArgoCD']] as const;
const cicdHref = (service: string) => `/common-services?service=${service}`;
const NO_CLUSTERS: ManagerCluster[] = [];

/** 레일 하위 항목이 함께 쓰는 값 — 지역 묶음과 지금 보는 지역·클러스터(다른 쪽 화면이면 비움). */
function useRailZones(mode: ClusterMode) {
  const { pathname } = useLocation();
  const clusters = useManagerOverview().data?.clusters ?? NO_CLUSTERS;
  const { groups, multi, zone: picked } = useZones(clusters);
  const here = pathname.startsWith(MODE_HOME[mode]);
  const { clusterId, view } = parseClusterPath(pathname);
  const current = clusters.find((c) => c.id === clusterId);
  return {
    clusters, groups, multi,
    zone: here ? (current ? zoneOf(current) : picked) : null,
    currentId: here ? clusterId : undefined,
    // 같은 쪽의 다른 클러스터로 옮기면 보던 뷰를 유지한다.
    hrefOf: (id: string) => clusterHref(id, here && view && id !== clusterId ? view : MODE_DEFAULT_VIEW[mode]),
  };
}

function SubLink({ to, label, title, active }: { to: string; label: string; title?: string; active: boolean }) {
  const { onLinkClick } = useGuardedNavigate();
  return (
    <Link to={to} title={title} aria-current={active ? 'page' : undefined} data-rail-item="" className={subCls(active)} onClick={onLinkClick(to)}>
      <span className="truncate">{label}</span>
    </Link>
  );
}

/** 지역이 하나뿐이면 지역 대신 클러스터 이름을 바로 보인다. */
function ZoneLinks({ mode }: { mode: ClusterMode }) {
  const { clusters, groups, multi, zone, currentId, hrefOf } = useRailZones(mode);
  if (multi) return groups.map(([z]) => <SubLink key={z} to={zoneHref(mode, z)} label={z} active={z === zone} />);
  return sortClusters(clusters).map((c) => (
    <SubLink key={c.id} to={hrefOf(c.id)} label={c.name} active={c.id === currentId}
      title={[c.name, LEVEL_LABEL[c.level], c.k8sVersion].filter(Boolean).join(' · ')} />
  ));
}

function CicdLinks() {
  const { pathname, search } = useLocation();
  const current = pathname === '/common-services' ? new URLSearchParams(search).get('service') : null;
  return CICD_SUB.map(([service, label]) => <SubLink key={service} to={cicdHref(service)} label={label} active={current === service} />);
}

interface MenuProps { go: (path: string) => void }

function ZoneMenu({ mode, go }: MenuProps & { mode: ClusterMode }) {
  const { clusters, groups, multi, zone, currentId, hrefOf } = useRailZones(mode);
  const items = (list: ManagerCluster[]) => sortClusters(list).map((c) => (
    <Menu.Item key={c.id} className={cn(ITEM, c.id === currentId && HERE)} onSelect={() => go(hrefOf(c.id))}>
      <span className="truncate">{c.name}</span>
      {c.level !== 'ok' && <span className={cn('ml-auto pl-3 text-xs', LEVEL_TEXT[c.level])}>{LEVEL_LABEL[c.level]}</span>}
    </Menu.Item>
  ));
  return (
    <>
      <Menu.Item className={ITEM} onSelect={() => go(MODE_LIST[mode])}>
        {multi ? '전체 지역' : '전체 클러스터'}<span className={COUNT}>{clusters.length}</span>
      </Menu.Item>
      <Menu.Separator className="my-1 h-px bg-border" />
      {!multi ? items(clusters) : groups.map(([z, list]) => (
        <Menu.Sub key={z}>
          {/* 누르면 그 지역의 클러스터 목록 화면, 올리거나 → 키면 옆에 클러스터 */}
          <Menu.SubTrigger className={cn(ITEM, z === zone && HERE)} onClick={(e) => { e.preventDefault(); go(zoneHref(mode, z)); }}>
            <span className="truncate">{z}</span><span className={COUNT}>{list.length}</span>
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          </Menu.SubTrigger>
          <Menu.Portal>
            <Menu.SubContent sideOffset={8} alignOffset={-6} className={BOX}>{items(list)}</Menu.SubContent>
          </Menu.Portal>
        </Menu.Sub>
      ))}
    </>
  );
}

function CicdMenu({ go }: MenuProps) {
  return CICD_SUB.map(([service, label]) => <Menu.Item key={service} className={ITEM} onSelect={() => go(cicdHref(service))}>{label}</Menu.Item>);
}

function BuildLinks() {
  const { pathname } = useLocation();
  return useBuildClusters().data?.items.map((c) => <SubLink key={c.clusterId} to={buildHref(c.clusterId)} label={c.name} active={pathname === buildHref(c.clusterId)} />);
}

function BuildMenu({ go }: MenuProps) {
  const { pathname } = useLocation();
  const items = useBuildClusters().data?.items ?? [];
  return (
    <>
      <Menu.Item className={ITEM} onSelect={() => go(BUILD_HOME)}>전체 클러스터<span className={COUNT}>{items.length}</span></Menu.Item>
      {items.length > 0 && <Menu.Separator className="my-1 h-px bg-border" />}
      {items.map((c) => <Menu.Item key={c.clusterId} className={cn(ITEM, pathname === buildHref(c.clusterId) && HERE)} onSelect={() => go(buildHref(c.clusterId))}><span className="truncate">{c.name}</span></Menu.Item>)}
    </>
  );
}

const CHILDREN: Partial<Record<string, { Links: () => ReactNode; Items: (p: MenuProps) => ReactNode }>> = {
  k8s: { Links: () => <ZoneLinks mode="ops" />, Items: (p) => <ZoneMenu mode="ops" {...p} /> },
  inspect: { Links: () => <ZoneLinks mode="check" />, Items: (p) => <ZoneMenu mode="check" {...p} /> },
  build: { Links: BuildLinks, Items: BuildMenu },
  cicd: { Links: CicdLinks, Items: CicdMenu },
};

function RailMenu({ title, active, className, icon, Items }: {
  title: string; active: boolean; className: string; icon: ReactNode; Items: (p: MenuProps) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const { go } = useGuardedNavigate();
  return (
    <Menu.Root modal={false} open={open} onOpenChange={setOpen}>
      <RailTooltip label={title} disabled={open}>
        <Menu.Trigger aria-label={title} aria-current={active ? 'page' : undefined} data-rail-item="" className={className}>{icon}</Menu.Trigger>
      </RailTooltip>
      <Menu.Portal>
        <Menu.Content side="right" align="start" sideOffset={10} className={BOX}>
          <Menu.Label className="px-2.5 pb-1 pt-0.5 text-xs font-semibold text-foreground">{title}</Menu.Label>
          <Items go={(path) => { setOpen(false); go(path); }} />
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function ServiceRail({ expanded }: { expanded: boolean }) {
  const { pathname, search } = useLocation();
  const { onLinkClick } = useGuardedNavigate();
  // 하위 항목은 기본 접힘 — 그 서비스 화면 안에 있으면 펼친다. 사용자가 누르면 그 선택을 따른다.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  return (
    <div className={cn('flex flex-col gap-1', expanded ? 'items-stretch px-2' : 'items-center')}>
      {DEVOPS_SERVICES.map((s) => {
        const active = s.match(pathname, search);
        const children = CHILDREN[s.key];
        const cls = cn('flex h-10 items-center rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          active ? 'bg-primary/10 text-primary' : 'text-foreground hover:bg-secondary');
        if (expanded) {
          const subOpen = toggled[s.key] ?? active;
          const subLabel = `${s.title} 하위 ${subOpen ? '접기' : '펼치기'}`;
          return (
            <div key={s.key} className="flex flex-col gap-0.5">
              <div className="flex items-center gap-0.5">
                <Link to={s.to} title={s.desc} aria-current={active ? 'page' : undefined} data-rail-item="" onClick={onLinkClick(s.to)}
                  className={cn(cls, 'min-w-0 flex-1 gap-2.5 px-2.5')}>
                  <s.Icon className="h-5 w-5 flex-none" aria-hidden="true" />
                  <span className={cn('truncate text-sm', active && 'font-semibold')}>{s.title}</span>
                </Link>
                {children && (
                  <button type="button" onClick={() => setToggled((t) => ({ ...t, [s.key]: !subOpen }))} aria-expanded={subOpen}
                    title={subLabel} aria-label={subLabel}
                    className="flex h-10 w-8 flex-none items-center justify-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <MorphChevron kind="chevron" on={subOpen} className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              {children && subOpen && <children.Links />}
            </div>
          );
        }
        const icon = <s.Icon className="h-5 w-5" aria-hidden="true" />;
        const iconCls = cn(cls, 'w-10 justify-center data-[state=open]:bg-primary/10 data-[state=open]:text-primary');
        if (children) return <RailMenu key={s.key} title={s.title} active={active} className={iconCls} icon={icon} Items={children.Items} />;
        return (
          <RailTooltip key={s.key} label={s.title}>
            <Link to={s.to} aria-label={s.title} aria-current={active ? 'page' : undefined} data-rail-item="" className={iconCls} onClick={onLinkClick(s.to)}>{icon}</Link>
          </RailTooltip>
        );
      })}
    </div>
  );
}
