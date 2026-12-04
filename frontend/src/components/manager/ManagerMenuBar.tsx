// DevOps Manager 상단 메뉴 — 타이틀 옆 클러스터 · 노드 · 진단 · 감사 · 차트 · 관리. 메뉴는 이미 있는 화면으로 바로 간다
// (클러스터를 고르는 화면은 그 화면의 클러스터 사이드바에서 고른다). 클러스터 메뉴는 상태 순 목록 + 클러스터 관리.
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ChevronDown } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { cn } from '@/lib/utils';
import type { ManagerCluster } from '@/types';
import { LevelIcon } from './badges';
import { sortClusters } from './shared';

type Item = [label: string, to: string];
const MENUS: [string, Item[] | string][] = [
  ['노드', [['전체 노드', '/nodes'], ['노드 인스펙터', '/node-inspector'], ['OS 파라미터 감시', '/os-param-watch'],
    ['노드 라벨', '/node-labels'], ['서버 사양', '/node-specs']]],
  ['진단', [['파드 병목 진단', '/pod-bottleneck'], ['Cilium BPF 추적', '/cilium-trace'], ['Cilium 데이터패스', '/cilium-datapath'],
    ['패킷 흐름 분석', '/packet-flow'], ['AI 장애 분석', '/incident-analysis']]],
  ['감사', '/settings?tab=audit-log'],
  ['차트', [['클러스터 추이', '/cluster-trends'], ['관측 지표', '/observability'], ['실시간 이벤트', '/k8s-events']]],
  ['관리', [['클러스터 관리', '/cluster-manage'], ['알람', '/alerts'], ['알람 등록 요청', '/alarm-requests'],
    ['공통 서비스', '/common-services'], ['버전', '/versions'], ['설정', '/settings']]],
];

const TRIGGER = 'inline-flex h-8 items-center gap-1 rounded-xl px-2.5 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-secondary data-[state=open]:text-foreground';
const CONTENT = 'z-50 min-w-[200px] max-h-[70vh] overflow-y-auto rounded-md border border-border bg-card p-1 text-sm shadow-md';
const ITEM = 'flex cursor-pointer select-none items-center gap-2 rounded-lg px-2.5 py-1.5 text-foreground outline-none data-[highlighted]:bg-secondary';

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

export function ManagerMenuBar({ clusters }: { clusters: ManagerCluster[] }) {
  const navigate = useNavigate();
  return (
    <nav aria-label="DevOps Manager 메뉴" className="flex flex-wrap items-center gap-0.5">
      <Menu label="클러스터">
        {sortClusters(clusters).map((c) => (
          <DropdownMenu.Item key={c.id} className={ITEM} onSelect={() => navigate(`/k8s/${c.id}/nodes`)}>
            <LevelIcon level={c.level} className="h-3.5 w-3.5" />
            <span className="truncate">{c.name}</span>
            <span className="ml-auto pl-3 text-xs tabular-nums text-muted-foreground">{c.k8sVersion ?? ''}</span>
          </DropdownMenu.Item>
        ))}
        {clusters.length > 0 && <DropdownMenu.Separator className="my-1 h-px bg-border" />}
        <DropdownMenu.Item className={ITEM} onSelect={() => navigate('/cluster-manage')}>클러스터 관리</DropdownMenu.Item>
      </Menu>
      {MENUS.map(([label, items]) => (typeof items === 'string' ? (
        <Link key={label} to={items} className={cn(TRIGGER)}>{label}</Link>
      ) : (
        <Menu key={label} label={label}>
          {items.map(([l, to]) => (
            <DropdownMenu.Item key={to} className={ITEM} onSelect={() => navigate(to)}>{l}</DropdownMenu.Item>
          ))}
        </Menu>
      )))}
    </nav>
  );
}
