import { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { useManagerOverview } from '@/hooks/useManager';
import { useClusters } from '@/hooks/useCluster';
import { resolveClusterIcon } from '@/lib/clusterIcons';
import { CLUSTER_BASE } from '@/lib/clusterHref';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { LevelIcon } from '@/components/manager/badges';
import { LEVEL_LABEL, sortClusters } from '@/components/manager/shared';
import { useClusterSwitchGuardStore } from '@/stores/clusterSwitchGuardStore';
import type { ManagerCluster } from '@/types';

/** `/manager/clusters/:id/:view` 에서 지금 클러스터·뷰. 클러스터 화면 밖이면 둘 다 undefined. */
function parseHubPath(pathname: string): { clusterId?: string; view?: string } {
  const m = /^\/manager\/clusters\/([^/]+)(?:\/([^/?#]+))?/.exec(pathname);
  return m ? { clusterId: m[1], view: m[2] } : {};
}

/** 이름 앞 두 글자(영숫자) — 클러스터 아이콘이 없을 때. `prod-a` → `PA`, `dev01` → `DE`. */
function initials(name: string): string {
  const parts = name.split(/[^A-Za-z0-9가-힣]+/).filter(Boolean);
  const raw = parts.length >= 2 ? parts[0][0] + parts[1][0] : (parts[0] ?? name).slice(0, 2);
  return raw.toUpperCase();
}

function Glyph({ name, icon, active }: { name: string; icon?: string | null; active: boolean }) {
  const resolved = resolveClusterIcon(icon);
  return (
    <span className={cn(
      'relative flex h-7 w-7 flex-none items-center justify-center rounded border text-xs font-semibold',
      active ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-card text-foreground',
    )}>
      {resolved?.kind === 'lucide' ? <resolved.Component className="h-4 w-4" />
        : resolved?.kind === 'image' ? <img src={resolved.value} alt="" className="h-5 w-5 object-contain" />
          : resolved?.kind === 'text' ? <span className="text-sm leading-none">{resolved.value}</span>
            : initials(name)}
    </span>
  );
}

function StatusDot({ level }: { level: ManagerCluster['level'] }) {
  return (
    <span className="absolute -bottom-1 -right-1 flex rounded-full bg-background p-px">
      <LevelIcon level={level} className="h-3 w-3" />
    </span>
  );
}

/**
 * 메인 레일의 등록 클러스터 — 문제(위험·알 수 없음·경고) 먼저, 정상은 「정상 N」 아래로 접는다(지금 보는 클러스터는 늘 보인다).
 * 접힌 레일: 아이콘 + 상태 점, 이름·상태·버전은 hover. 펼친 레일: 아이콘 + 이름·버전.
 * 목록·상태는 DevOps Manager 집계(`useManagerOverview`, 서버가 접근 권한으로 거른 목록)가 원천이다.
 * 클러스터 화면 안에서 고르면 같은 뷰를 유지하고, 밖에서는 상태 뷰로 간다. 열린 터미널 세션의 전환 가드(D-244)를 지킨다.
 */
export function ClusterRail({ expanded }: { expanded: boolean }) {
  const location = useLocation();
  const { data } = useManagerOverview();
  const { data: registered = [] } = useClusters();
  const switchGuard = useClusterSwitchGuardStore((s) => s.guard);
  const [showOk, setShowOk] = useState(false);
  const { clusterId: currentId, view } = parseHubPath(location.pathname);

  const iconById = useMemo(() => new Map(registered.map((c) => [c.id, c.icon ?? null])), [registered]);
  const sorted = useMemo(() => sortClusters(data?.clusters ?? []), [data?.clusters]);
  const okCount = sorted.filter((c) => c.level === 'ok').length;
  const shown = sorted.filter((c) => c.level !== 'ok' || showOk || c.id === currentId);
  if (sorted.length === 0) return null;

  const okLabel = showOk ? `정상 ${okCount}개 접기` : `정상 ${okCount}개 펼치기`;
  const OkChevron = showOk ? ChevronUp : ChevronDown;

  return (
    <div className={cn('mt-3 flex flex-col gap-1', expanded ? 'items-stretch px-2' : 'items-center')}>
      {expanded
        ? <p className="px-1.5 pb-0.5 text-xs text-muted-foreground">클러스터 {sorted.length}</p>
        : <div aria-hidden className="mb-1 h-px w-7 bg-border" />}
      {shown.map((c) => {
        const active = c.id === currentId;
        const to = `${CLUSTER_BASE}/${c.id}/${active || !view ? 'status' : view}`;
        const label = `${c.name} · ${LEVEL_LABEL[c.level]}${c.k8sVersion ? ` · ${c.k8sVersion}` : ''}`;
        const onClick = (e: React.MouseEvent) => {
          if (!active && switchGuard?.({ clusterId: c.id, path: to })) e.preventDefault();
        };
        if (expanded) {
          return (
            <Link key={c.id} to={to} onClick={onClick} title={label} aria-label={label}
              aria-current={active ? 'page' : undefined} data-rail-item=""
              className={cn('flex h-10 items-center gap-2.5 rounded-md px-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                active ? 'bg-primary/10 text-primary' : 'text-foreground hover:bg-secondary')}>
              <span className="relative flex-none"><Glyph name={c.name} icon={iconById.get(c.id)} active={active} /><StatusDot level={c.level} /></span>
              <span className="flex min-w-0 flex-col leading-tight">
                <span className={cn('truncate text-sm', active && 'font-semibold')}>{c.name}</span>
                {c.k8sVersion && <span className="truncate text-xs text-muted-foreground tabular-nums">{c.k8sVersion}</span>}
              </span>
            </Link>
          );
        }
        return (
          <Tooltip key={c.id}>
            <TooltipTrigger
              render={<Link to={to} onClick={onClick} />}
              aria-label={label}
              aria-current={active ? 'page' : undefined}
              data-rail-item=""
              className={cn('flex h-10 w-10 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                active ? 'bg-primary/10' : 'hover:bg-secondary')}
            >
              <span className="relative"><Glyph name={c.name} icon={iconById.get(c.id)} active={active} /><StatusDot level={c.level} /></span>
            </TooltipTrigger>
            <TooltipContent side="right">{label}</TooltipContent>
          </Tooltip>
        );
      })}
      {okCount > 0 && (
        <button type="button" onClick={() => setShowOk((v) => !v)} aria-expanded={showOk} title={okLabel} aria-label={okLabel}
          className={cn('flex items-center rounded-md text-xs text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            expanded ? 'h-8 gap-1.5 px-1.5' : 'h-8 w-10 justify-center gap-0.5')}>
          {expanded ? <>정상 {okCount}개<OkChevron className="ml-auto h-3.5 w-3.5" aria-hidden="true" /></>
            : <><span className="tabular-nums">{okCount}</span><OkChevron className="h-3 w-3" aria-hidden="true" /></>}
        </button>
      )}
    </div>
  );
}
