// K8S 클러스터 셀렉트 — 전역 상단바(AppTopBar) 왼쪽, Manager 화면(`/manager`·`/manager/...`)에서만 「K8S | <클러스터> ▾」.
// 2026-12-17 목업(K8sMain): 메인 레일의 등록 클러스터 배지와 상단 메뉴(클러스터·노드·진단·감사·차트·관리)를 이 셀렉트 하나로 합쳤다.
// 클러스터 화면의 뷰는 그 화면의 탭(HubTabs)으로 가고, 감사·설정은 사용자 메뉴, 서버 사양·공통 서비스는 ⌘K 화면 검색으로 간다.
// 목록은 이름만(상태·버전·노드 수는 hover) — 글자 폭에 맞춘 반투명 상자, 모서리는 모서리 설정과 무관하게 둥글게(rounded-home).
import { useMemo } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ChevronDown } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { clusterHref } from '@/lib/clusterHref';
import { useManagerOverview } from '@/hooks/useManager';
import { levelLabel, useOperationLevels } from '@/hooks/useOperationLevels';
import { useClusterSwitchGuardStore } from '@/stores/clusterSwitchGuardStore';
import { LEVEL_LABEL, sortClusters } from './shared';
import type { ManagerCluster } from '@/types';

const ITEM = 'flex cursor-pointer select-none items-center gap-2 rounded-lg py-1.5 pl-2.5 pr-5 text-foreground outline-none data-[highlighted]:bg-secondary';
const GROUP = 'px-2.5 pb-1 pt-2 text-xs text-muted-foreground';

export function ManagerClusterSelect() {
  const navigate = useNavigate();
  const location = useLocation();
  const switchGuard = useClusterSwitchGuardStore((s) => s.guard);
  const { data: levels } = useOperationLevels();
  const clusters = useManagerOverview().data?.clusters;
  const [, currentId, view] = /^\/manager\/clusters\/([^/]+)(?:\/([^/?#]+))?/.exec(location.pathname) ?? [];
  const current = clusters?.find((c) => c.id === currentId);

  const groups = useMemo(() => {
    const order = (levels ?? []).map((l) => l.value);
    const map = new Map<string, ManagerCluster[]>();
    for (const c of sortClusters(clusters ?? [])) map.set(c.operationLevel ?? '', [...(map.get(c.operationLevel ?? '') ?? []), c]);
    const rank = (k: string) => (k === '' ? 999 : order.indexOf(k) === -1 ? 500 : order.indexOf(k));
    return [...map.entries()].sort((a, b) => rank(a[0]) - rank(b[0]));
  }, [clusters, levels]);

  const go = (id: string) => {
    const to = clusterHref(id, id === currentId || !view ? 'status' : view);
    if (id !== currentId && switchGuard?.({ clusterId: id, path: to })) return;
    navigate(to);
  };

  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger aria-label={`K8S 클러스터 선택 — ${current?.name ?? '전체'}`}
        className="inline-flex h-8 min-w-0 shrink-0 items-center gap-2 rounded-xl border border-transparent px-2 text-base text-foreground hover:border-border hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:border-border data-[state=open]:bg-secondary">
        K8S
        <span className="truncate border-l border-border pl-2 text-sm text-muted-foreground">{current?.name ?? '전체'}</span>
        <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={4}
          className="z-50 max-h-[70vh] w-max min-w-32 overflow-y-auto rounded-home border border-border/80 bg-card/70 p-1 text-sm shadow-xl ring-1 ring-inset ring-card/60 backdrop-blur-md">
          {groups.map(([lv, list]) => (
            <DropdownMenu.Group key={lv}>
              <DropdownMenu.Label className={GROUP}>{lv ? levelLabel(levels, lv) : '운영 레벨 미지정'}</DropdownMenu.Label>
              {list.map((c) => (
                <DropdownMenu.Item key={c.id} className={cn(ITEM, c.id === currentId && 'bg-primary/10')} onSelect={() => go(c.id)}
                  title={[c.name, LEVEL_LABEL[c.level], c.k8sVersion, c.nodeCount != null && `노드 ${c.nodeCount}`].filter(Boolean).join(' · ')}>
                  <span className="truncate">{c.name}</span>
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Group>
          ))}
          <DropdownMenu.Separator className="my-1 h-px bg-border" />
          <DropdownMenu.Item className={cn(ITEM, !currentId && location.pathname === '/manager' && 'bg-primary/10')} onSelect={() => navigate('/manager')}>전체 클러스터</DropdownMenu.Item>
          <DropdownMenu.Item className={ITEM} onSelect={() => navigate('/cluster-manage')}>클러스터 관리</DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
