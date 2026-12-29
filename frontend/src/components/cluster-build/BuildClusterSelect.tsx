// 상단바의 구축 클러스터 셀렉트 — 목록에는 구축에 등록한 클러스터만 나온다(설치 전 클러스터도 있어 운영·점검 셀렉트와 목록이 다르다).
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ChevronDown } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useBuildClusters } from '@/hooks/useClusterBuild';
import { useGuardedNavigate } from '@/hooks/useGuardedNavigate';
import { BUILD_HOME, buildHref } from '@/lib/clusterHref';
import { cn } from '@/lib/utils';
import { CLUSTER_SELECT_BOX, CLUSTER_SELECT_ITEM, CLUSTER_SELECT_TRIGGER } from '@/components/manager/clusterSelect';

export function BuildClusterSelect() {
  const { pathname } = useLocation();
  const { go } = useGuardedNavigate();
  const { items = [], unregistered = [] } = useBuildClusters().data ?? {};
  const current = items.find((c) => pathname === buildHref(c.clusterId));
  const name = current?.name ?? unregistered.find((c) => pathname === buildHref(c.id))?.name;
  const place = name ?? '전체';
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger aria-label={`K8S 구축 클러스터 선택 — ${place}`} className={CLUSTER_SELECT_TRIGGER}>
        {name ? 'K8S' : 'K8S 구축'}
        <span className="truncate border-l border-border pl-2 text-sm text-muted-foreground">{place}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={4} className={CLUSTER_SELECT_BOX}>
          {items.map((c) => (
            <DropdownMenu.Item key={c.clusterId} className={cn(CLUSTER_SELECT_ITEM, c === current && 'bg-primary/10')} onSelect={() => go(buildHref(c.clusterId))}><span className="truncate">{c.name}</span></DropdownMenu.Item>
          ))}
          {items.length > 0 && <DropdownMenu.Separator className="my-1 h-px bg-border" />}
          <DropdownMenu.Item className={cn(CLUSTER_SELECT_ITEM, !name && 'bg-primary/10')} onSelect={() => go(BUILD_HOME)}>전체 클러스터</DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
