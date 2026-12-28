// K8S 클러스터 셀렉트 — 전역 상단바(AppTopBar) 왼쪽, K8S 운영·점검 화면에서만. 목록 화면은 「K8S 운영 | 전체 ▾」, 클러스터 화면은 옆에
// 「운영 | 점검」 전환이 있어 「K8S | <지역> / <클러스터> ▾」(D-333). 목록은 지역별 묶음(D-305).
// 2026-12-17 목업(K8sMain): 메인 레일의 등록 클러스터 배지와 상단 메뉴(클러스터·노드·진단·감사·차트·관리)를 이 셀렉트 하나로 합쳤다.
// 클러스터 화면의 뷰는 그 화면의 탭(HubTabs)으로 가고, 감사·설정은 사용자 메뉴, 서버 사양·공통 서비스는 ⌘K 화면 검색으로 간다.
// 목록은 이름만(상태·버전·노드 수는 hover) — 글자 폭에 맞춘 반투명 상자, 모서리는 모서리 설정과 무관하게 둥글게(rounded-home).
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ChevronDown } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { cn, formatNumber } from '@/lib/utils';
import { MODE_DEFAULT_VIEW, MODE_HOME, MODE_LABEL, clusterHref, parseClusterPath, pathMode } from '@/lib/clusterHref';
import { ALL_ZONES, zoneHref, zoneOf } from '@/lib/zones';
import { useGuardedNavigate } from '@/hooks/useGuardedNavigate';
import { useZones } from '@/hooks/useZones';
import { useManagerOverview } from '@/hooks/useManager';
import { levelLabel, useOperationLevels } from '@/hooks/useOperationLevels';
import { LEVEL_LABEL, groupClusters, sortClusters } from './shared';
import type { ManagerCluster } from '@/types';

const ITEM = 'flex cursor-pointer select-none items-center gap-2 rounded-lg py-1.5 pl-2.5 pr-5 text-foreground outline-none data-[highlighted]:bg-secondary';
const GROUP = 'px-2.5 pb-1 pt-2 text-xs text-muted-foreground';

const NO_CLUSTERS: ManagerCluster[] = [];

export function ManagerClusterSelect() {
  const { pathname } = useLocation();
  const { go } = useGuardedNavigate();
  const { data: levels } = useOperationLevels();
  const clusters = useManagerOverview().data?.clusters ?? NO_CLUSTERS;
  const { groups: zones, multi, zone, all } = useZones(clusters);
  const mode = pathMode(pathname);
  const { clusterId: currentId, view } = parseClusterPath(pathname);
  const current = clusters.find((c) => c.id === currentId);

  // 지역이 하나뿐이면 운영 레벨별 묶음.
  const groups: [string, ManagerCluster[]][] = multi
    ? zones.map(([z, list]) => [z, sortClusters(list)])
    : groupClusters(clusters, levels).map(([lv, list]) => [lv ? levelLabel(levels, lv) : '운영 레벨 미지정', list]);
  const place = !multi ? current?.name ?? '전체'
    : current ? `${zoneOf(current)} / ${current.name}`
      : zone ?? (all ? '전체' : '지역');
  const goCluster = (id: string) => go(clusterHref(id, id === currentId || !view ? MODE_DEFAULT_VIEW[mode] : view));

  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger aria-label={`${MODE_LABEL[mode]} 클러스터 선택 — ${place}`}
        className="inline-flex h-8 min-w-0 items-center whitespace-nowrap gap-2 rounded-xl border border-transparent px-2 text-base text-foreground hover:border-border hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:border-border data-[state=open]:bg-secondary">
        {currentId ? 'K8S' : MODE_LABEL[mode]}
        <span className="truncate border-l border-border pl-2 text-sm text-muted-foreground">{place}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={4}
          className="z-50 max-h-[70vh] w-max min-w-32 overflow-y-auto rounded-home border border-border/80 bg-card/70 p-1 text-sm shadow-xl ring-1 ring-inset ring-card/60 backdrop-blur-md">
          {groups.map(([lv, list]) => (
            <DropdownMenu.Group key={lv}>
              <DropdownMenu.Label className={GROUP}>{lv}</DropdownMenu.Label>
              {list.map((c) => (
                <DropdownMenu.Item key={c.id} className={cn(ITEM, c.id === currentId && 'bg-primary/10')} onSelect={() => goCluster(c.id)}
                  title={[c.name, LEVEL_LABEL[c.level], c.k8sVersion, c.nodeCount != null && `노드 ${formatNumber(c.nodeCount)}`].filter(Boolean).join(' · ')}>
                  <span className="truncate">{c.name}</span>
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Group>
          ))}
          <DropdownMenu.Separator className="my-1 h-px bg-border" />
          {multi && mode === 'ops' && <DropdownMenu.Item className={ITEM} onSelect={() => go(MODE_HOME[mode])}>지역 목록</DropdownMenu.Item>}
          {multi && current && <DropdownMenu.Item className={ITEM} onSelect={() => go(zoneHref(mode, zoneOf(current)))}>{zoneOf(current)} 클러스터</DropdownMenu.Item>}
          <DropdownMenu.Item className={cn(ITEM, !currentId && (all || !multi) && 'bg-primary/10')} onSelect={() => go(zoneHref(mode, ALL_ZONES))}>전체 클러스터</DropdownMenu.Item>
          <DropdownMenu.Item className={ITEM} onSelect={() => go('/cluster-manage')}>클러스터 관리</DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
