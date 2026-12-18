// 메인 레일의 DevOps 서비스 6종(홈 바로 아래) — 접힌 레일은 아이콘 + hover 이름, 펼친 레일은 아이콘 + 이름 + 하위 항목
// (K8S 아래 등록 클러스터 이름, CICD 아래 Jenkins·ArgoCD — 기본 접힘, 이름 옆 ▸ 로 펼침 — 2026-12-17 목업 Page 2).
// 정의는 DevOps 홈과 함께 쓴다(`devopsServices.ts`). 공지사항은 레일에 두지 않는다 — DevOps 홈 롤링 공지에서 들어간다.
import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { clusterHref } from '@/lib/clusterHref';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useManagerOverview } from '@/hooks/useManager';
import { LEVEL_LABEL, sortClusters } from '@/components/manager/shared';
import { useClusterSwitchGuardStore } from '@/stores/clusterSwitchGuardStore';
import { DEVOPS_SERVICES } from './devopsServices';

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

const SUB_LINKS: Partial<Record<string, () => ReactNode>> = { k8s: ClusterLinks, cicd: CicdLinks };

export function ServiceRail({ expanded }: { expanded: boolean }) {
  const { pathname, search } = useLocation();
  // 하위 항목은 기본 접힘 — 그 서비스 화면 안에 있으면 펼친다. 사용자가 누르면 그 선택을 따른다.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  return (
    <div className={cn('flex flex-col gap-1', expanded ? 'items-stretch px-2' : 'items-center')}>
      {DEVOPS_SERVICES.map((s) => {
        const active = s.match(pathname, search);
        const Sub = SUB_LINKS[s.key];
        const subOpen = toggled[s.key] ?? active;
        const subLabel = `${s.title} 하위 ${subOpen ? '접기' : '펼치기'}`;
        const Chevron = subOpen ? ChevronDown : ChevronRight;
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
                {Sub && (
                  <button type="button" onClick={() => setToggled((t) => ({ ...t, [s.key]: !subOpen }))} aria-expanded={subOpen}
                    title={subLabel} aria-label={subLabel}
                    className="flex h-10 w-8 flex-none items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <Chevron className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
              {Sub && subOpen && <Sub />}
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
