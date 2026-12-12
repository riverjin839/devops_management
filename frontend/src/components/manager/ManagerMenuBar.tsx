// DevOps Manager 상단 메뉴 — 타이틀 옆 클러스터 · 노드 · 진단 · 감사 · 차트 · 관리.
// 노드·진단·차트 항목은 클러스터 화면의 뷰(`/manager/clusters/:id/:view`)다 — 클러스터 화면 안에서는 지금 보는 클러스터,
// 첫 화면에서는 문제 먼저 정렬한 첫 클러스터로 간다(메뉴 머리에 어느 클러스터인지 보인다). 클러스터 메뉴는 상태 순 목록 + 클러스터 관리.
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ChevronDown } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { clusterHref } from '@/lib/clusterHref';
import type { ManagerCluster } from '@/types';
import { LevelIcon } from './badges';
import { sortClusters } from './shared';

/** `view` = 클러스터 화면 뷰 id(클러스터가 필요), `to` = 클러스터와 무관한 화면 경로. */
type Item = { label: string; view?: string; to?: string };
const MENUS: [string, Item[] | string][] = [
  ['노드', [{ label: '전체 노드', view: 'nodes' }, { label: '노드 검사', view: 'inspector?scope=node' },
    { label: 'OS 파라미터 감시', view: 'os-param-watch' }, { label: '노드 라벨', view: 'node-labels' }, { label: '서버 사양', to: '/node-specs' }]],
  ['진단', [{ label: '파드 병목 진단', view: 'bottleneck' }, { label: 'Cilium BPF 추적', view: 'cilium' },
    { label: 'Cilium 데이터패스', view: 'cilium-datapath' }, { label: '패킷 흐름 분석', view: 'packet-flow' }, { label: 'AI 장애 분석', view: 'incident' }]],
  ['감사', '/settings?tab=audit-log'],
  ['차트', [{ label: '클러스터 추이', view: 'trends' }, { label: '관측 지표', view: 'metrics' }, { label: '실시간 이벤트', view: 'events' }]],
  ['관리', [{ label: '클러스터 관리', to: '/cluster-manage' }, { label: '알람', to: '/alerts' }, { label: '알람 등록 요청', to: '/alarm-requests' },
    { label: '공통 서비스', to: '/common-services' }, { label: '서비스 구성', view: 'services' }, { label: '설정', to: '/settings' }]],
];

const TRIGGER = 'inline-flex h-8 items-center gap-1 rounded-xl px-2.5 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-secondary data-[state=open]:text-foreground';
const CONTENT = 'z-50 min-w-[200px] max-h-[70vh] overflow-y-auto rounded-md border border-border bg-card p-1 text-sm shadow-md';
const ITEM = 'flex cursor-pointer select-none items-center gap-2 rounded-lg px-2.5 py-1.5 text-foreground outline-none data-[highlighted]:bg-secondary data-[disabled]:cursor-default data-[disabled]:text-muted-foreground';

function Menu({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger className={TRIGGER}>
        {label}<ChevronDown className="h-3 w-3" aria-hidden="true" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={4} className={CONTENT}>{children}</DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function ManagerMenuBar({ clusters, currentClusterId }: { clusters: ManagerCluster[]; currentClusterId?: string }) {
  const navigate = useNavigate();
  const sorted = sortClusters(clusters);
  const target = (currentClusterId && clusters.find((c) => c.id === currentClusterId)) || sorted[0];
  const targetId = currentClusterId ?? target?.id;
  return (
    <nav aria-label="DevOps Manager 메뉴" className="flex flex-wrap items-center gap-0.5">
      <Menu label="클러스터">
        {sorted.map((c) => (
          <DropdownMenu.Item key={c.id} className={ITEM} onSelect={() => navigate(clusterHref(c.id, 'status'))}>
            <LevelIcon level={c.level} className="h-3.5 w-3.5" />
            <span className={cn('truncate', c.id === currentClusterId && 'font-semibold')}>{c.name}</span>
            <span className="ml-auto pl-3 text-xs tabular-nums text-muted-foreground">{c.k8sVersion ?? ''}</span>
          </DropdownMenu.Item>
        ))}
        {clusters.length > 0 && <DropdownMenu.Separator className="my-1 h-px bg-border" />}
        <DropdownMenu.Item className={ITEM} onSelect={() => navigate('/')}>전체 클러스터</DropdownMenu.Item>
        <DropdownMenu.Item className={ITEM} onSelect={() => navigate('/cluster-manage')}>클러스터 관리</DropdownMenu.Item>
      </Menu>
      {MENUS.map(([label, items]) => (typeof items === 'string' ? (
        <Link key={label} to={items} className={TRIGGER}>{label}</Link>
      ) : (
        <Menu key={label} label={label}>
          {items.some((i) => i.view) && (
            <DropdownMenu.Label className="px-2.5 pb-1 pt-1 text-xs text-muted-foreground">
              {target ? `${target.name} 기준` : '등록된 클러스터 없음'}
            </DropdownMenu.Label>
          )}
          {items.map((i) => {
            const to = i.view ? (targetId ? clusterHref(targetId, i.view) : null) : i.to ?? null;
            return (
              <DropdownMenu.Item key={i.label} className={ITEM} disabled={!to} onSelect={() => { if (to) navigate(to); }}>
                {i.label}
              </DropdownMenu.Item>
            );
          })}
        </Menu>
      )))}
    </nav>
  );
}
