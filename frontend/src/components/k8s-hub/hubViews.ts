import type { ComponentType } from 'react';
import {
  Boxes, Gauge, TrendingUp, Activity, Bell, ScrollText, Zap, ClipboardCheck,
  KeyRound, Tags, Dog, Package, Database, TerminalSquare, Waves, Route, ShieldCheck, Layers, ListChecks, Binary, Server, ScanSearch,
} from 'lucide-react';
import { K8sManagePage } from '@/pages/K8sManagePage';
import { K8sAllocationPage } from '@/pages/K8sAllocationPage';
import { ClusterTrendsPage } from '@/pages/ClusterTrendsPage';
import { ObservabilityPage } from '@/pages/ObservabilityPage';
import { K8sEventsPage } from '@/pages/K8sEventsPage';
import { K8sLogsPage } from '@/pages/K8sLogsPage';
import { IncidentAnalysisPage } from '@/pages/IncidentAnalysisPage';
import { DailyCheckReviewPage } from '@/pages/DailyCheckReview';
import { OpsCheckConsolePage } from '@/pages/OpsCheckConsolePage';
import { K8sRbacPage } from '@/pages/K8sRbacPage';
import { NodeLabelsPage } from '@/pages/NodeLabelsPage';
import { NodeImagesPage } from '@/pages/NodeImagesPage';
import { EtcdCtlPage } from '@/pages/EtcdCtlPage';
import { NodeParamWatchPage } from '@/pages/NodeParamWatchPage';
import { NodeInspectorPage } from '@/pages/NodeInspectorPage';
import { ServiceConfigPage } from '@/pages/ServiceConfigPage';
import { PodBottleneckPage } from '@/pages/PodBottleneckPage';
import { CiliumTracePage } from '@/pages/CiliumTracePage';
import { CiliumDatapathPage } from '@/pages/CiliumDatapathPage';
import { PacketFlowPage } from '@/pages/PacketFlowPage';
import { K9sPage } from '@/pages/K9sPage';
import { NodeSshPage } from '@/pages/NodeSshPage';
import { NodesPage } from '@/pages/NodesPage';

/** 허브 카테고리 탭(1행). 순서가 곧 탭 순서다. */
export type HubCategory = 'resources' | 'allocation' | 'observe' | 'logs' | 'checks' | 'diagnose' | 'config' | 'console';

export const HUB_CATEGORIES: ReadonlyArray<{ id: HubCategory; label: string }> = [
  { id: 'resources', label: '리소스' },
  { id: 'allocation', label: '자원' },
  { id: 'observe', label: '관측' },
  { id: 'logs', label: '로그' },
  { id: 'checks', label: '점검' },
  { id: 'diagnose', label: '진단' },
  { id: 'config', label: '구성' },
  { id: 'console', label: '콘솔' },
];

export interface HubView {
  /** URL 세그먼트 `/k8s/:clusterId/<id>`. */
  id: string;
  category: HubCategory;
  label: string;
  icon: ComponentType<{ className?: string }>;
  /**
   * 이 뷰가 흡수한 옛 화면의 NAV_MAP 경로. 접근 제어(Settings ▸ 접근 제어 `feature_access`)와
   * 관리자 라벨 오버라이드는 이 키로 계속 동작한다 — 허브 URL(`/k8s/...`)은 longest-prefix 게이트가
   * `/k8s` 만 매치하므로, 뷰 단위 게이팅은 허브가 이 키로 직접 한다(홈 배치잡 서브탭과 같은 방식).
   */
  navKey: string;
  /** 한 뷰가 여러 옛 화면을 대신할 때(콘솔 ▸ 터미널 = k9s + 노드 SSH) — 하나라도 허용이면 탭을 보인다. */
  extraNavKeys?: readonly string[];
  component: ComponentType;
  /** 허브 레일에서 클러스터를 바꿔도 다시 마운트하지 않는다 — 여러 클러스터에 걸친 SSH 세션을 끊지 않게. */
  keepAcrossClusters?: boolean;
}

/**
 * K8s 클러스터 허브 서브뷰 레지스트리 — 기존 per-cluster 화면을 **그대로** 마운트한다.
 * 화면 쪽은 `lib/k8sHub.ts` 컨텍스트로 레일·헤더·셸을 허브에 넘기고, 클러스터 선택은
 * `useClusterRouteParam` 분기로 허브 값을 받는다.
 *
 * 2단계(2026-10-23)로 구성(RBAC·노드 라벨·노드 이미지·버전)·콘솔(etcdctl·커널 파라미터·터미널 실행 카드)을 더했다.
 * 노드 라벨의 단독 화면(`/node-labels`)은 D-243 에서 허브 뷰로 redirect 됐다(전체 클러스터 모드는 뷰 안 토글).
 * (D-243, 2026-11-23) k9s·노드 SSH 도 허브 뷰로 넣었다 — 터미널은 화면 위에 뜨는 창(`SshTerminalWindow`)이라 탭 안에서도 동작한다.
 * 예전 "터미널" 실행 카드 뷰(`terminals`)는 `k9s` 로 대체됐다. 노드 라벨의 전체 클러스터 모드도 허브 뷰의 `?scope=all` 로 옮겼다.
 * 3단계(2026-10-23)로 진단(파드 병목·Cilium BPF 추적·패킷 흐름)을 더했다. 2026-11-23 개요에 있던 점검 카탈로그를
 * 점검 ▸ 점검 항목(`checks`, 옛 `/ops-checks`)으로 옮겼다(D-242). 2026-12-02 개요 탭(클러스터 상세) 자체를 지웠다 — 옛 `overview` URL 은 노드 뷰로. 새 뷰를 넣을 땐 이 목록에 항목을 더하고
 * App.tsx 의 옛 라우트를 `RedirectToHub` 로, `navConfig.ts` `HUB_ABSORBED_PATHS` 에 옛 경로를 더한다(메뉴에서 숨김).
 */
export const HUB_VIEWS: readonly HubView[] = [
  // 노드 — K8S 상태·알람·에이전트·DC 위치·유지보수를 노드 단위로 모은 화면(2026-12-02, KM 패턴 유지보수 모드).
  { id: 'nodes', category: 'resources', label: '노드', icon: Server, navKey: '/nodes', component: NodesPage },
  { id: 'manage', category: 'resources', label: 'K8s 상세 관리', icon: Boxes, navKey: '/k8s-manage', component: K8sManagePage },
  { id: 'allocation', category: 'allocation', label: 'K8s 자원 관리', icon: Gauge, navKey: '/k8s-allocation', component: K8sAllocationPage },
  { id: 'trends', category: 'observe', label: '클러스터 추이', icon: TrendingUp, navKey: '/cluster-trends', component: ClusterTrendsPage },
  { id: 'metrics', category: 'observe', label: '관측 지표', icon: Activity, navKey: '/observability', component: ObservabilityPage },
  { id: 'events', category: 'observe', label: '실시간 이벤트', icon: Bell, navKey: '/k8s-events', component: K8sEventsPage },
  { id: 'logs', category: 'logs', label: '파드 로그', icon: ScrollText, navKey: '/k8s-logs', component: K8sLogsPage },
  { id: 'incident', category: 'logs', label: 'AI 장애 분석', icon: Zap, navKey: '/incident-analysis', component: IncidentAnalysisPage },
  { id: 'checks', category: 'checks', label: '점검 항목', icon: ListChecks, navKey: '/ops-checks', component: OpsCheckConsolePage },
  // 노드 인스펙터 — 노드 OS 기준 준수·노드 간 일관성 검사(2026-12-03, 점검 항목 다음).
  { id: 'node-inspector', category: 'checks', label: '노드 인스펙터', icon: ScanSearch, navKey: '/node-inspector', component: NodeInspectorPage },
  { id: 'review', category: 'checks', label: '점검 결과 리뷰', icon: ClipboardCheck, navKey: '/daily-check/review', component: DailyCheckReviewPage },
  { id: 'os-param-watch', category: 'checks', label: 'OS 파라미터 감시', icon: ShieldCheck, navKey: '/os-param-watch', component: NodeParamWatchPage },
  { id: 'bottleneck', category: 'diagnose', label: '파드 병목 진단', icon: Activity, navKey: '/pod-bottleneck', component: PodBottleneckPage },
  { id: 'cilium', category: 'diagnose', label: 'Cilium BPF 추적', icon: Waves, navKey: '/cilium-trace', component: CiliumTracePage },
  { id: 'cilium-datapath', category: 'diagnose', label: 'Cilium 데이터패스', icon: Binary, navKey: '/cilium-datapath', component: CiliumDatapathPage },
  { id: 'packet-flow', category: 'diagnose', label: '패킷 흐름 분석', icon: Route, navKey: '/packet-flow', component: PacketFlowPage },
  { id: 'services', category: 'config', label: '서비스 구성', icon: Layers, navKey: '/k8s-services', component: ServiceConfigPage },
  { id: 'rbac', category: 'config', label: '접근 권한', icon: KeyRound, navKey: '/k8s-rbac', component: K8sRbacPage },
  { id: 'node-labels', category: 'config', label: '노드 라벨', icon: Tags, navKey: '/node-labels', component: NodeLabelsPage },
  { id: 'node-images', category: 'config', label: '노드 이미지', icon: Package, navKey: '/node-images', component: NodeImagesPage },
  { id: 'etcdctl', category: 'console', label: 'etcdctl', icon: Database, navKey: '/etcdctl', component: EtcdCtlPage },
  { id: 'k9s', category: 'console', label: 'k9s', icon: Dog, navKey: '/k9s', component: K9sPage },
  { id: 'node-ssh', category: 'console', label: 'SSH', icon: TerminalSquare, navKey: '/node-ssh', component: NodeSshPage, keepAcrossClusters: true },
];

/** 기본 뷰 — 개요 탭(클러스터 상세)을 지운 뒤(2026-12-02) 리소스 ▸ 노드가 첫 화면이다. */
export const DEFAULT_HUB_VIEW = 'nodes';

/** 뷰의 접근 제어 판정 — 대표 경로 또는 추가 경로 중 하나라도 허용이면 보인다. */
export function hubViewAllowed(v: HubView, featureAllowed: (path: string) => boolean): boolean {
  return featureAllowed(v.navKey) || (v.extraNavKeys ?? []).some(featureAllowed);
}

/** 지운 뷰 id → 대체 뷰 id. 옛 링크(`/k8s/:id/versions` 등)가 개요가 아니라 대체 화면으로 가게 한다. */
export const RETIRED_HUB_VIEWS: Readonly<Record<string, string>> = {
  terminals: 'k9s', // 옛 터미널 실행 카드 → k9s(D-243)
  versions: 'services', // 버전 / 설정 → 서비스 구성(2026-11-23)
  'kernel-params': 'services', // 커널 파라미터 → 서비스 구성 LINUX(OS)(2026-11-24)
  overview: 'nodes', // 개요 탭(클러스터 상세) 제거 → 리소스 ▸ 노드(2026-12-02)
};

export function findHubView(id: string | undefined): HubView | undefined {
  return HUB_VIEWS.find((v) => v.id === id);
}

/** 옛 경로 → 허브 뷰 id (App.tsx 의 리다이렉트가 쓴다). */
export function hubViewForNavKey(navKey: string): HubView | undefined {
  return HUB_VIEWS.find((v) => v.navKey === navKey);
}
