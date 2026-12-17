// K8S MANAGER 클러스터 셀렉트 — 전역 상단바(AppTopBar) 왼쪽, Manager 화면(`/manager`·`/manager/...`)에서만 「K8S | <클러스터> ▾」.
// 2026-12-17 목업(K8sMain): 메인 레일의 등록 클러스터 배지와 상단 메뉴(클러스터·노드·진단·감사·차트·관리)를 이 셀렉트 하나로 합쳤다.
// 클러스터 화면의 뷰는 그 화면의 탭(HubTabs)으로 가고, 감사·설정은 사용자 메뉴, 서버 사양·공통 서비스는 ⌘K 화면 검색으로 간다.
import { useMemo } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ChevronDown } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { clusterHref } from '@/lib/clusterHref';
import { useManagerOverview } from '@/hooks/useManager';
import { levelLabel, useOperationLevels } from '@/hooks/useOperationLevels';
import { useClusterSwitchGuardStore } from '@/stores/clusterSwitchGuardStore';
import { LevelIcon } from './badges';
import { LEVEL_LABEL, sortClusters } from './shared';
import type { ManagerCluster } from '@/types';

const ITEM = 'flex cursor-pointer select-none items-center gap-2 rounded-lg px-2.5 py-1.5 text-foreground outline-none data-[highlighted]:bg-secondary';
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

  const all = clusters ?? [];
  const summary = [`전체 ${all.length}`, ...(['critical', 'warning'] as const)
    .map((lv) => [lv, all.filter((c) => c.level === lv).length] as const)
    .filter(([, n]) => n > 0)
    .map(([lv, n]) => `${LEVEL_LABEL[lv]} ${n}`)].join(' · ');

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
          className="z-50 w-72 max-h-[70vh] overflow-y-auto rounded-md border border-border bg-card p-1 text-sm shadow-md">
          <DropdownMenu.Label className={GROUP}>{summary}</DropdownMenu.Label>
          {groups.map(([lv, list]) => (
            <DropdownMenu.Group key={lv}>
              <DropdownMenu.Label className={GROUP}>{lv ? levelLabel(levels, lv) : '운영 레벨 미지정'}</DropdownMenu.Label>
              {list.map((c) => (
                <DropdownMenu.Item key={c.id} className={cn(ITEM, c.id === currentId && 'bg-primary/10')} onSelect={() => go(c.id)}
                  title={`${c.name} · ${LEVEL_LABEL[c.level]}`}>
                  <LevelIcon level={c.level} className="h-3.5 w-3.5" />
                  <span className="min-w-0 flex-1 truncate">{c.name}</span>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {[c.k8sVersion, c.nodeCount].filter((v) => v != null).join(' · ')}
                  </span>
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
