// 메인 레일의 DevOps 서비스 6종(홈 바로 아래) + 공지사항 — 접힌 레일은 아이콘 + hover 이름, 펼친 레일은 아이콘 + 이름 + 하위 항목
// (K8S 아래 등록 클러스터 이름, CICD 아래 Jenkins·ArgoCD — 2026-12-17 목업 「사이드바(공용)」). 정의는 DevOps 홈과 함께 쓴다(`devopsServices.ts`).
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronDown, ChevronRight, Megaphone } from 'lucide-react';
import { cn } from '@/lib/utils';
import { clusterHref } from '@/lib/clusterHref';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useManagerOverview } from '@/hooks/useManager';
import { LEVEL_LABEL, sortClusters } from '@/components/manager/shared';
import { useClusterSwitchGuardStore } from '@/stores/clusterSwitchGuardStore';
import { DEVOPS_SERVICES, type DevopsService } from './devopsServices';

type RailItem = Pick<DevopsService, 'key' | 'title' | 'to' | 'Icon' | 'match'> & { desc?: string };

/** 레일 이름은 짧게(`railTitle`) — 홈 카드 제목은 그대로. 공지사항은 레일에만. */
const RAIL_ITEMS: RailItem[] = [
  ...DEVOPS_SERVICES.map((s) => ({ ...s, title: s.railTitle ?? s.title })),
  { key: 'notices', title: '공지사항', to: '/notices', Icon: Megaphone, match: (p) => p === '/notices' },
];

const SUB = 'flex h-8 items-center rounded-md pl-10 pr-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const subCls = (active: boolean) => cn(SUB, active ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-secondary hover:text-foreground');

/** 펼친 레일의 K8S 하위 — 등록 클러스터 이름만(문제 먼저). 상태·버전은 hover. 클러스터 화면 안에서 고르면 같은 뷰, 전환 가드(D-244). */
function ClusterLinks() {
  const { pathname } = useLocation();
  const clusters = useManagerOverview().data?.clusters;
  const switchGuard = useClusterSwitchGuardStore((s) => s.guard);
  const [, currentId, view] = /^\/manager\/clusters\/([^/]+)(?:\/([^/?#]+))?/.exec(pathname) ?? [];
  return sortClusters(clusters ?? []).map((c) => {
    const active = c.id === currentId;
    const to = clusterHref(c.id, active || !view ? 'status' : view);
    return (
      <Link key={c.id} to={to} title={[c.name, LEVEL_LABEL[c.level], c.k8sVersion].filter(Boolean).join(' · ')}
        aria-current={active ? 'page' : undefined} data-rail-item="" className={subCls(active)}
        onClick={(e) => { if (!active && switchGuard?.({ clusterId: c.id, path: to })) e.preventDefault(); }}>
        <span className="truncate">{c.name}</span>
      </Link>
    );
  });
}

const CICD_SUB = [['jenkins', 'Jenkins'], ['argocd', 'ArgoCD']] as const;

function CicdLinks() {
  const { pathname, search } = useLocation();
  const current = pathname === '/common-services' ? new URLSearchParams(search).get('service') : null;
  return CICD_SUB.map(([service, label]) => (
    <Link key={service} to={`/common-services?service=${service}`} aria-current={current === service ? 'page' : undefined}
      data-rail-item="" className={subCls(current === service)}>
      <span className="truncate">{label}</span>
    </Link>
  ));
}

export function ServiceRail({ expanded }: { expanded: boolean }) {
  const { pathname, search } = useLocation();
  // CICD 하위(Jenkins·ArgoCD)는 기본 접힘 — CICD 화면 안에 있으면 펼친다.
  const [cicdToggle, setCicdToggle] = useState<boolean | null>(null);
  const cicdOpen = cicdToggle ?? RAIL_ITEMS.some((s) => s.key === 'cicd' && s.match(pathname, search));
  const cicdLabel = cicdOpen ? 'CICD 하위 접기' : 'CICD 하위 펼치기';
  const CicdChevron = cicdOpen ? ChevronDown : ChevronRight;
  return (
    <div className={cn('flex flex-col gap-1', expanded ? 'items-stretch px-2' : 'items-center')}>
      {RAIL_ITEMS.map((s) => {
        const active = s.match(pathname, search);
        const cls = cn('flex h-10 items-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          active ? 'bg-primary/10 text-primary' : 'text-foreground hover:bg-secondary');
        if (expanded) {
          return (
            <div key={s.key} className="flex flex-col gap-0.5">
              <div className="flex items-center gap-0.5">
                <Link to={s.to} title={s.desc} aria-current={active ? 'page' : undefined} data-rail-item=""
                  className={cn(cls, 'min-w-0 flex-1 gap-2.5 px-2.5')}>
                  <s.Icon className="h-5 w-5 flex-none" aria-hidden="true" />
                  <span className={cn('truncate text-sm', active && 'font-semibold')}>{s.title}</span>
                </Link>
                {s.key === 'cicd' && (
                  <button type="button" onClick={() => setCicdToggle(!cicdOpen)} aria-expanded={cicdOpen}
                    title={cicdLabel} aria-label={cicdLabel}
                    className="flex h-10 w-8 flex-none items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <CicdChevron className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
              {s.key === 'k8s' && <ClusterLinks />}
              {s.key === 'cicd' && cicdOpen && <CicdLinks />}
            </div>
          );
        }
        return (
          <Tooltip key={s.key}>
            <TooltipTrigger render={<Link to={s.to} />} aria-label={s.title} aria-current={active ? 'page' : undefined}
              data-rail-item="" className={cn(cls, 'w-10 justify-center')}>
              <s.Icon className="h-5 w-5" aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent side="right">{s.title}</TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}
