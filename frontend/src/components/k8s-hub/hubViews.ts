import type { ComponentType } from 'react';
import {
  Boxes, Gauge, TrendingUp, Activity, Bell, ScrollText, Zap, ClipboardCheck,
  KeyRound, Tags, Dog, BookOpen, Package, Database, TerminalSquare, Waves, Route, ShieldCheck, Layers, ListChecks, Binary, Server, ScanSearch, Sparkles, HeartPulse, History, Radar,
} from 'lucide-react';
import { ManagerClusterStatusPage } from '@/pages/ManagerClusterStatusPage';
import { K8sManagePage } from '@/pages/K8sManagePage';
import { K8sChangesPage } from '@/pages/K8sChangesPage';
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
import { K8sInspectorPage } from '@/pages/K8sInspectorPage';
import { AiDiagnosePage } from '@/pages/AiDiagnosePage';
import { ServiceConfigPage } from '@/pages/ServiceConfigPage';
import { PodBottleneckPage } from '@/pages/PodBottleneckPage';
import { CiliumTracePage } from '@/pages/CiliumTracePage';
import { CiliumDatapathPage } from '@/pages/CiliumDatapathPage';
import { PacketFlowPage } from '@/pages/PacketFlowPage';
import { TcpdumpPage } from '@/pages/TcpdumpPage';
import { K9sPage } from '@/pages/K9sPage';
import { NodeSshPage } from '@/pages/NodeSshPage';
import { NodesPage } from '@/pages/NodesPage';
import { AnsibleConsolePage } from '@/pages/AnsibleConsolePage';

/**
 * 허브 상단 탭. 순서가 곧 탭 순서다. 뷰가 하나뿐인 탭(노드·상세 관리·자원)은 누르면 바로 그 화면,
 * 둘 이상인 탭(점검·구성·콘솔)은 마우스를 올리면 하위 메뉴가 열린다(`HubTabs`).
 * `observe`·`logs`·`diagnose` 는 탭에서 뺀 숨은 뷰의 묶음이다 — `HUB_CATEGORIES` 에 없어 탭·`[ ]` 이동에 나오지 않고,
 * 다른 화면의 링크(파드 로그 열기·Cilium 데이터패스 등)로만 열린다(2026-12-04).
 */
export type HubCategory = 'status' | 'nodes' | 'manage' | 'changes' | 'allocation' | 'checks' | 'config' | 'console' | 'observe' | 'logs' | 'diagnose';

export const HUB_CATEGORIES: ReadonlyArray<{ id: HubCategory; label: string }> = [
  { id: 'status', label: '상태' },
  { id: 'nodes', label: '노드' },
  { id: 'manage', label: '상세 관리' },
  { id: 'changes', label: '변경' },
  { id: 'allocation', label: '자원' },
  { id: 'checks', label: '점검' },
  { id: 'config', label: '구성' },
  { id: 'console', label: '콘솔' },
];

/** 탭에 나오는 카테고리인지 — 아니면 숨은 뷰(링크로만 연다). */
export function isTabCategory(c: HubCategory): boolean {
  return HUB_CATEGORIES.some((x) => x.id === c);
}

export interface HubView {
  /** URL 세그먼트 `/manager/clusters/:clusterId/<id>`. */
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
 * 점검 ▸ 점검 항목(`checks`, 옛 `/ops-checks`)으로 옮겼다(D-242). 2026-12-02 개요 탭(클러스터 상세) 자체를 지웠다 — 옛 `overview` URL 은 노드 뷰로.
 * 2026-12-04 리소스 탭을 풀어 노드·상세 관리를 상위 탭으로 올리고, 관측·로그·진단 탭을 뺐다(뷰는 링크로만 — `isTabCategory`). 새 뷰를 넣을 땐 이 목록에 항목을 더하고
 * App.tsx 의 옛 라우트를 `RedirectToHub` 로, `navConfig.ts` `HUB_ABSORBED_PATHS` 에 옛 경로를 더한다(메뉴에서 숨김).
 */
export const HUB_VIEWS: readonly HubView[] = [
  // 상태 — 첫 화면 클러스터 행(지금 문제·K8S·앱 서비스·노드 OS·알람·점검)을 이 클러스터만 모은 기본 탭(2026-12-09).
  // 옛 노드 OS 화면(`/manager/os/:id`)을 흡수했다. 화면 자체가 DevOps Manager(`/`)의 일부라 접근 제어 키도 `/`(끌 수 없음).
  { id: 'status', category: 'status', label: '상태', icon: HeartPulse, navKey: '/', component: ManagerClusterStatusPage },
  // 노드 — K8S 상태·알람·에이전트·DC 위치·유지보수를 노드 단위로 모은 화면(2026-12-02, KM 패턴 유지보수 모드).
  { id: 'nodes', category: 'nodes', label: '노드', icon: Server, navKey: '/nodes', component: NodesPage },
  { id: 'manage', category: 'manage', label: 'K8S 상세 관리', icon: Boxes, navKey: '/k8s-manage', component: K8sManagePage },
  // 리소스 변경 이력(diff)·경고 이벤트 시간축 — 상세 관리와 같은 접근 권한.
  { id: 'changes', category: 'changes', label: '변경', icon: History, navKey: '/k8s-manage', component: K8sChangesPage },
  { id: 'allocation', category: 'allocation', label: 'K8S 자원 관리', icon: Gauge, navKey: '/k8s-allocation', component: K8sAllocationPage },
  { id: 'trends', category: 'observe', label: '클러스터 추이', icon: TrendingUp, navKey: '/cluster-trends', component: ClusterTrendsPage },
  { id: 'metrics', category: 'observe', label: '관측 지표', icon: Activity, navKey: '/observability', component: ObservabilityPage },
  { id: 'events', category: 'observe', label: '실시간 이벤트', icon: Bell, navKey: '/k8s-events', component: K8sEventsPage },
  { id: 'logs', category: 'logs', label: '파드 로그', icon: ScrollText, navKey: '/k8s-logs', component: K8sLogsPage },
  { id: 'incident', category: 'logs', label: 'AI 장애 분석', icon: Zap, navKey: '/incident-analysis', component: IncidentAnalysisPage },
  { id: 'checks', category: 'checks', label: '점검 항목', icon: ListChecks, navKey: '/ops-checks', component: OpsCheckConsolePage },
  // K8S 인스펙터 — Day 0~3 생명주기 점검(2026-12-09) + 노드 검사(옛 노드 인스펙터 탭을 `?scope=node` 로 합침, 2026-12-12).
  // 접근 권한 키는 옛 노드 인스펙터의 `/node-inspector` 그대로.
  { id: 'inspector', category: 'checks', label: 'K8S 인스펙터', icon: ScanSearch, navKey: '/node-inspector', component: K8sInspectorPage },
  // AI 진단 — 점검 결과를 LLM 이 이슈로 묶고 조치 가이드를 추천(K8S LLM OPS, 2026-12-07). 하루 점검 AI 리뷰(`review`)를 탭에서 대신한다.
  { id: 'ai-diagnose', category: 'checks', label: 'AI 진단', icon: Sparkles, navKey: '/daily-check/review', component: AiDiagnosePage },
  // 옛 하루 점검 AI 리뷰 — 탭에서 빼고 링크로만(옛 `/daily-check/review` 리다이렉트가 여기로 온다).
  { id: 'review', category: 'diagnose', label: '점검 결과 리뷰', icon: ClipboardCheck, navKey: '/daily-check/review', component: DailyCheckReviewPage },
  { id: 'os-param-watch', category: 'checks', label: 'OS 파라미터 감시', icon: ShieldCheck, navKey: '/os-param-watch', component: NodeParamWatchPage },
  { id: 'bottleneck', category: 'diagnose', label: '파드 병목 진단', icon: Activity, navKey: '/pod-bottleneck', component: PodBottleneckPage },
  { id: 'cilium', category: 'diagnose', label: 'Cilium BPF 추적', icon: Waves, navKey: '/cilium-trace', component: CiliumTracePage },
  { id: 'cilium-datapath', category: 'diagnose', label: 'Cilium 데이터패스', icon: Binary, navKey: '/cilium-datapath', component: CiliumDatapathPage },
  { id: 'packet-flow', category: 'diagnose', label: '패킷 흐름 분석', icon: Route, navKey: '/packet-flow', component: PacketFlowPage },
  // TCPDUMP — 출발지·경유지·백엔드 파드 동시 캡처 + 테스트 호출로 유실 구간 판정(2026-12-19). 접근 권한은 패킷 흐름 분석 키.
  { id: 'tcpdump', category: 'diagnose', label: 'TCPDUMP', icon: Radar, navKey: '/packet-flow', component: TcpdumpPage },
  { id: 'services', category: 'config', label: '서비스 구성', icon: Layers, navKey: '/k8s-services', component: ServiceConfigPage },
  { id: 'rbac', category: 'config', label: '접근 권한', icon: KeyRound, navKey: '/k8s-rbac', component: K8sRbacPage },
  { id: 'node-labels', category: 'config', label: '노드 라벨', icon: Tags, navKey: '/node-labels', component: NodeLabelsPage },
  { id: 'node-images', category: 'config', label: '노드 이미지', icon: Package, navKey: '/node-images', component: NodeImagesPage },
  { id: 'etcdctl', category: 'console', label: 'etcdctl', icon: Database, navKey: '/etcdctl', component: EtcdCtlPage },
  { id: 'k9s', category: 'console', label: 'k9s', icon: Dog, navKey: '/k9s', component: K9sPage },
  { id: 'node-ssh', category: 'console', label: 'SSH', icon: TerminalSquare, navKey: '/node-ssh', component: NodeSshPage, keepAcrossClusters: true },
  // Ansible — 이 클러스터 플레이북을 limit·태그·점검 모드로 실행(2026-12-15). 등록·편집은 /playbooks 그대로, 접근 권한도 그 키.
  { id: 'ansible', category: 'console', label: 'Ansible', icon: BookOpen, navKey: '/playbooks', component: AnsibleConsolePage },
];

/** 기본 뷰 — 클러스터를 열면(뷰 없는 주소) 상태 탭부터(2026-12-09, 그 전은 노드). */
export const DEFAULT_HUB_VIEW = 'status';

/** 뷰의 접근 제어 판정 — 대표 경로 또는 추가 경로 중 하나라도 허용이면 보인다. */
export function hubViewAllowed(v: HubView, featureAllowed: (path: string) => boolean): boolean {
  return featureAllowed(v.navKey) || (v.extraNavKeys ?? []).some(featureAllowed);
}

/** 지운 뷰 id → 대체 뷰 id. 옛 링크(`/manager/clusters/:id/versions` 등)가 개요가 아니라 대체 화면으로 가게 한다. */
export const RETIRED_HUB_VIEWS: Readonly<Record<string, string>> = {
  terminals: 'k9s', // 옛 터미널 실행 카드 → k9s(D-243)
  versions: 'services', // 버전 / 설정 → 서비스 구성(2026-11-23)
  'kernel-params': 'services', // 커널 파라미터 → 서비스 구성 LINUX(OS)(2026-11-24)
  overview: 'status', // 개요 탭(클러스터 상세) 제거(2026-12-02) → 상태 탭(2026-12-09)
  'node-inspector': 'inspector?scope=node', // 노드 인스펙터 탭 → K8S 인스펙터 노드 보기(2026-12-12)
};

/** 대체 뷰 주소 — 값에 쿼리(`inspector?scope=node`)가 있으면 옛 주소의 쿼리와 합친다(옛 쿼리가 우선하지 않는다). */
export function retiredHubTarget(viewId: string, search: string): { view: string; search: string } | null {
  const target = RETIRED_HUB_VIEWS[viewId];
  if (!target) return null;
  const [view, extra = ''] = target.split('?');
  const qs = new URLSearchParams(search);
  new URLSearchParams(extra).forEach((v, k) => qs.set(k, v));
  const q = qs.toString();
  return { view, search: q ? `?${q}` : '' };
}

export function findHubView(id: string | undefined): HubView | undefined {
  return HUB_VIEWS.find((v) => v.id === id);
}

/** 옛 경로 → 허브 뷰 id (App.tsx 의 리다이렉트가 쓴다). */
export function hubViewForNavKey(navKey: string): HubView | undefined {
  return HUB_VIEWS.find((v) => v.navKey === navKey);
}
