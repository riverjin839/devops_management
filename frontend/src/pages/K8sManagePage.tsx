import { CLUSTER_BASE } from '@/lib/clusterHref';
import { useMemo, useRef, useState } from 'react';
import { PageHeader } from '@/components/common/PageHeader';
import { useNavigate } from 'react-router-dom';
import { useClusterRouteParam } from '@/hooks/useClusterRouteParam';
import {
  ArrowLeft, Boxes, Server, Settings as SettingsIcon, Network, Database, Layers,
  ScrollText, Package, ShieldCheck, Puzzle, Trash2, RotateCw, Scaling, Terminal,
  FileCode, Pencil, Save, X, Search, RefreshCw, Ban, CheckCircle2, AlertTriangle,
  ChevronRight, ArrowDownWideNarrow,
} from 'lucide-react';
import { Virtuoso } from 'react-virtuoso';
import * as Tabs from '@radix-ui/react-tabs';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AxiosError } from 'axios';
import { MacCard } from '@/components/ui/MacCard';
import { ClusterSidebar } from '@/components/common/ClusterSidebar';
import { LogViewer } from '@/components/common/LogViewer';
import {
  ConfirmDialog,
  useModalA11y,
  Skeleton,
  SkeletonCard,
  EmptyState,
  LoadingState,
  StatTile,
  StatTileRow,
  PageShell,
} from '@/components/common';
import { MiddleTruncate } from '@/components/common/MiddleTruncate';
import { useRunLog, runLogged } from '@/hooks/useRunLog';
import { RoleGate } from '@/components/auth/RoleGate';
import { useClusters } from '@/hooks/useCluster';
import { k8sResourcesApi, k8sHelmApi } from '@/services/api';
import { CompareView, PathView, PodLogsView, RelationsView, ResourceChangesView } from '@/components/k8s-changes';
import { HelmReleaseDrawer } from '@/components/k8s-helm';
import { useK8sCompare, useK8sRelations, useK8sResourceChanges } from '@/hooks/useK8sChanges';
import { useK8sServicePath } from '@/hooks/useK8sAudit';
import { PodTerminal } from '@/components/k8s/PodTerminal';
import { EventsStream } from '@/components/k8s/EventsStream';
import { NamespaceMultiSelect } from '@/components/k8s/NamespaceMultiSelect';
import { useNsSelection } from '@/hooks/useNsPrefs';
import { ColumnToggle } from '@/components/k8s/ColumnToggle';
import { NamespaceDashboardPanel } from '@/components/k8s-manage/NamespaceDashboardPanel';
import { NsQuotaCell } from '@/components/k8s-manage/NsQuotaCell';
import { useColumnPrefs } from '@/hooks/useColumnPrefs';
import type {
  K8sResourceRow, K8sResourceCapability, K8sCrdInfo, HelmRelease,
  K8sNodeRichRow, ResourceDetailSection, ResourceDetailKVItem,
  K8sPodRichRow, K8sCellColor, K8sRelatedEvent, K8sNamespaceQuotaRow, K8sRelationItem,
} from '@/types';
import { fieldClass } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { CIRCLE_ICON } from '@/components/common/StatusBadge';

// 셀 색상 → Tailwind 클래스 (정상(green)은 무채색 — §12.12 #3, StatusDot 과 동일)
const CELL_BG: Record<K8sCellColor, string> = {
  green: 'bg-muted-foreground/40', amber: 'bg-status-warning', red: 'bg-status-critical', gray: 'bg-status-unknown',
};
// 파드 phase 글자색 — 상태 신호는 앞의 점 하나로 충분하므로 글자는 무채색(정상은 보조색)
const STATUS_TEXT: Record<K8sCellColor, string> = {
  green: 'text-muted-foreground', amber: 'text-foreground', red: 'text-foreground', gray: 'text-foreground',
};
// 컨테이너 색칸 접근성 라벨 (D-024)
const CELL_LABEL: Record<K8sCellColor, string> = {
  green: '실행/정상', amber: '대기/준비안됨', red: '오류', gray: '종료/대기',
};

// ── Lens 식 카테고리 내비 모델 ────────────────────────────────────────────────
type LeafMode = 'kind' | 'overview' | 'events' | 'helm' | 'crd' | 'nsdash';
interface NavLeaf { id: string; label: string; mode: LeafMode; kind?: string }
interface NavCat { id: string; label: string; icon: React.ComponentType<{ className?: string }>; leaves: NavLeaf[] }

const NAV: NavCat[] = [
  { id: 'cluster', label: 'Cluster', icon: Layers, leaves: [{ id: 'overview', label: '개요', mode: 'overview' }] },
  { id: 'nodes', label: 'Nodes', icon: Server, leaves: [{ id: 'nodes', label: 'Nodes', mode: 'kind', kind: 'nodes' }] },
  {
    id: 'namespaces', label: 'Namespaces', icon: Layers, leaves: [
      { id: 'namespaces', label: '목록', mode: 'kind', kind: 'namespaces' },
      { id: 'ns-dashboard', label: '대시보드', mode: 'nsdash' },
    ],
  },
  {
    id: 'workloads', label: 'Workloads', icon: Boxes, leaves: [
      { id: 'pods', label: 'Pods', mode: 'kind', kind: 'pods' },
      { id: 'deployments', label: 'Deployments', mode: 'kind', kind: 'deployments' },
      { id: 'daemonsets', label: 'DaemonSets', mode: 'kind', kind: 'daemonsets' },
      { id: 'statefulsets', label: 'StatefulSets', mode: 'kind', kind: 'statefulsets' },
      { id: 'replicasets', label: 'ReplicaSets', mode: 'kind', kind: 'replicasets' },
      { id: 'replicationcontrollers', label: 'Replication Controllers', mode: 'kind', kind: 'replicationcontrollers' },
      { id: 'jobs', label: 'Jobs', mode: 'kind', kind: 'jobs' },
      { id: 'cronjobs', label: 'CronJobs', mode: 'kind', kind: 'cronjobs' },
    ],
  },
  {
    id: 'config', label: 'Config', icon: SettingsIcon, leaves: [
      { id: 'configmaps', label: 'ConfigMaps', mode: 'kind', kind: 'configmaps' },
      { id: 'secrets', label: 'Secrets', mode: 'kind', kind: 'secrets' },
      { id: 'resourcequotas', label: 'Resource Quotas', mode: 'kind', kind: 'resourcequotas' },
      { id: 'limitranges', label: 'Limit Ranges', mode: 'kind', kind: 'limitranges' },
      { id: 'horizontalpodautoscalers', label: 'HPA', mode: 'kind', kind: 'horizontalpodautoscalers' },
      { id: 'poddisruptionbudgets', label: 'Pod Disruption Budgets', mode: 'kind', kind: 'poddisruptionbudgets' },
      { id: 'priorityclasses', label: 'Priority Classes', mode: 'kind', kind: 'priorityclasses' },
      { id: 'runtimeclasses', label: 'Runtime Classes', mode: 'kind', kind: 'runtimeclasses' },
      { id: 'leases', label: 'Leases', mode: 'kind', kind: 'leases' },
      { id: 'mutatingwebhookconfigurations', label: 'Mutating Webhooks', mode: 'kind', kind: 'mutatingwebhookconfigurations' },
      { id: 'validatingwebhookconfigurations', label: 'Validating Webhooks', mode: 'kind', kind: 'validatingwebhookconfigurations' },
      { id: 'validatingadmissionpolicies', label: 'Validating Admission Policies', mode: 'kind', kind: 'validatingadmissionpolicies' },
      { id: 'validatingadmissionpolicybindings', label: 'VAP Bindings', mode: 'kind', kind: 'validatingadmissionpolicybindings' },
    ],
  },
  {
    id: 'network', label: 'Network', icon: Network, leaves: [
      { id: 'services', label: 'Services', mode: 'kind', kind: 'services' },
      { id: 'endpoints', label: 'Endpoints', mode: 'kind', kind: 'endpoints' },
      { id: 'endpointslices', label: 'Endpoint Slices', mode: 'kind', kind: 'endpointslices' },
      { id: 'ingresses', label: 'Ingresses', mode: 'kind', kind: 'ingresses' },
      { id: 'ingressclasses', label: 'Ingress Classes', mode: 'kind', kind: 'ingressclasses' },
      { id: 'networkpolicies', label: 'Network Policies', mode: 'kind', kind: 'networkpolicies' },
    ],
  },
  {
    id: 'storage', label: 'Storage', icon: Database, leaves: [
      { id: 'pvc', label: 'Persistent Volume Claims', mode: 'kind', kind: 'persistentvolumeclaims' },
      { id: 'persistentvolumes', label: 'Persistent Volumes', mode: 'kind', kind: 'persistentvolumes' },
      { id: 'storageclasses', label: 'Storage Classes', mode: 'kind', kind: 'storageclasses' },
    ],
  },
  { id: 'events', label: 'Events', icon: ScrollText, leaves: [{ id: 'events', label: 'Events', mode: 'events' }] },
  { id: 'helm', label: 'Helm', icon: Package, leaves: [{ id: 'helm', label: 'Releases', mode: 'helm' }] },
  {
    id: 'accesscontrol', label: 'Access Control', icon: ShieldCheck, leaves: [
      { id: 'serviceaccounts', label: 'ServiceAccounts', mode: 'kind', kind: 'serviceaccounts' },
      { id: 'roles', label: 'Roles', mode: 'kind', kind: 'roles' },
      { id: 'rolebindings', label: 'RoleBindings', mode: 'kind', kind: 'rolebindings' },
      { id: 'clusterroles', label: 'ClusterRoles', mode: 'kind', kind: 'clusterroles' },
      { id: 'clusterrolebindings', label: 'ClusterRoleBindings', mode: 'kind', kind: 'clusterrolebindings' },
    ],
  },
  { id: 'customresources', label: 'Custom Resources', icon: Puzzle, leaves: [{ id: 'crd', label: 'CRDs', mode: 'crd' }] },
];

const ALL_LEAVES = NAV.flatMap((c) => c.leaves);

function age(sec?: number | null): string {
  if (sec == null) return '-';
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h`;
  return `${Math.floor(sec / 86400)}d`;
}

function errMsg(e: unknown): string {
  const ax = e as AxiosError<{ detail?: string }>;
  return ax?.response?.data?.detail || (e as Error)?.message || '알 수 없는 오류';
}

/** 테이블 패널 로딩 자리표시 — 헤더 그리드 아래 행 skeleton (px-4 정렬 일치, 레이아웃 시프트 최소화). */
function RowsSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="불러오는 중">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="px-4 py-1.5 border-b border-border/40">
          <Skeleton height={12} width={`${55 + ((i * 13) % 35)}%`} />
        </div>
      ))}
    </div>
  );
}

interface DetailTarget {
  kind: 'k8s' | 'crd' | 'helm';
  resourceKind?: string;
  group?: string; version?: string; plural?: string;
  namespace: string;
  name: string;
  editable?: boolean;
}

// 확인 다이얼로그를 통과해야 하는 위험 동작 (D-022)
type PendingAction =
  | { type: 'scale'; kind: string; ns: string; name: string }
  | { type: 'restart'; kind: string; ns: string; name: string }
  | { type: 'delete'; kind: string; ns: string; name: string }
  | { type: 'drain'; name: string };

export function K8sManagePage() {
  const queryClient = useQueryClient();
  const { data: clusters = [] } = useClusters();
  // 클러스터 선택은 URL(`/k8s-manage/:clusterId`)에 담기지만, 아일랜드 패널로 임베드되면
  // URL 이동이 앱 전체를 아일랜드 밖으로 끌고 나가므로 로컬 state 로 대체된다.
  const { clusterId, selectCluster } = useClusterRouteParam('/k8s-manage', clusters);


  const cluster = clusters.find((c) => c.id === clusterId);

  const [activeLeaf, setActiveLeaf] = useState('pods');
  // 좌측 내비 대분류 접기 — 마지막 저장 상태를 localStorage 에 유지(useColumnPrefs 와 동일 패턴).
  const NAV_COLLAPSE_KEY = 'pep:k8s:navCollapsed';
  const [collapsedCats, setCollapsedCats] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(NAV_COLLAPSE_KEY);
      if (raw) return new Set(JSON.parse(raw) as string[]);
    } catch { /* 손상된 값 → 기본 전체 펼침 */ }
    return new Set();
  });
  const toggleCatCollapse = (catId: string) => {
    setCollapsedCats((prev) => {
      const next = new Set(prev);
      if (next.has(catId)) next.delete(catId); else next.add(catId);
      try { localStorage.setItem(NAV_COLLAPSE_KEY, JSON.stringify([...next])); } catch { /* quota 등 → 세션 내 상태만 유지 */ }
      return next;
    });
  };
  // 비어있으면 전체. 계정·클러스터별로 서버에 기억되고 허브 탭·내부 탭이 같은 선택을 공유한다(useNsSelection).
  const nsSel = useNsSelection(clusterId);
  const selectedNs = useMemo(() => new Set(nsSel.selected), [nsSel.selected]);
  const setSelectedNs = nsSel.setSelectedSet;
  const [search, setSearch] = useState('');
  const [detail, setDetail] = useState<DetailTarget | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [actionMsg, setActionMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  // 실행 로그(D-089/D-135) — scale/restart/drain 실행의 요청·대기·결과(drain 은 파드별 줄). 펼침 여부는 사용자가 정한다.
  const runLog = useRunLog();
  // 위험 동작(scale/restart/delete/drain)은 native prompt/confirm 대신 테마·포커스 확보된
  // ConfirmDialog 로 확인받는다 (D-022). scale 은 정수 입력을 다이얼로그 안에서 받는다.
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [scaleInput, setScaleInput] = useState('1');
  const [terminalPod, setTerminalPod] = useState<{ namespace: string; name: string } | null>(null);
  const [selectedCrd, setSelectedCrd] = useState<K8sCrdInfo | null>(null);

  const leaf = ALL_LEAVES.find((l) => l.id === activeLeaf) ?? ALL_LEAVES[0];

  // capabilities — kind 별 가능한 쓰기 동작
  const { data: capsData } = useQuery({
    queryKey: ['k8s-caps', clusterId],
    queryFn: async () => (await k8sResourcesApi.capabilities(clusterId)).data,
    enabled: !!clusterId,
    staleTime: 5 * 60_000,
  });
  const caps: Record<string, K8sResourceCapability> = capsData?.capabilities ?? {};

  // 종류 가용성 — 클러스터에 실제 존재하는 종류만 nav 노출 (없으면 전체 노출 폴백)
  const { data: availData } = useQuery({
    queryKey: ['k8s-avail', clusterId],
    queryFn: async () => (await k8sResourcesApi.kindAvailability(clusterId)).data,
    enabled: !!clusterId,
    staleTime: 60_000,
    retry: false,
  });
  const avail = availData?.kinds;
  const isLeafVisible = (lf: NavLeaf): boolean => {
    if (lf.mode !== 'kind' || !lf.kind) return true;       // overview/events/helm/crd 항상 노출
    if (!avail) return true;                                // 미로딩/에러 → 전체 노출 폴백
    return avail[lf.kind]?.present ?? false;                // 존재하는 종류만
  };
  const visibleCats = NAV
    .map((cat) => ({ ...cat, leaves: cat.leaves.filter(isLeafVisible) }))
    .filter((cat) => cat.leaves.length > 0);

  const flash = (kind: 'ok' | 'err', text: string) => {
    setActionMsg({ kind, text });
    window.setTimeout(() => setActionMsg(null), 4000);
  };

  const reloadList = () => {
    queryClient.invalidateQueries({ queryKey: ['k8s-mng-list', clusterId] });
  };

  // ── 쓰기 액션 핸들러 — 실행 대신 확인 다이얼로그를 연다 ──────────────────────
  const doScale = (kind: string, ns: string, name: string) => { setScaleInput('1'); setPending({ type: 'scale', kind, ns, name }); };
  const doRestart = (kind: string, ns: string, name: string) => setPending({ type: 'restart', kind, ns, name });
  const doDelete = (kind: string, ns: string, name: string) => setPending({ type: 'delete', kind, ns, name });
  const doDrain = (name: string) => setPending({ type: 'drain', name });
  // cordon/uncordon 은 되돌릴 수 있는 토글이라 즉시 실행(확인 불필요)
  const doCordon = async (name: string, unschedulable: boolean) => {
    const action = unschedulable ? 'cordon' : 'uncordon';
    const r = await runLogged(runLog, {
      title: unschedulable ? 'Node Cordon' : 'Node Uncordon',
      fn: () => k8sResourcesApi.cordon(clusterId, name, unschedulable)
    });
    if (r.ok) { flash('ok', `${name} ${action} 완료`); reloadList(); } else if (!r.aborted) flash('err', errMsg(r.error));
  };
  // 확인 후 실제 실행
  const executePending = async () => {
    const p = pending;
    if (!p) return;
    if (p.type === 'scale') {
      const n = Number(scaleInput);
      if (!Number.isInteger(n) || n < 0) { flash('err', 'replicas 는 0 이상의 정수여야 합니다.'); return; } // 다이얼로그 유지
    }
    setPending(null);
    if (p.type === 'scale') {
      const replicas = Number(scaleInput);
      const r = await runLogged(runLog, {
        title: 'Replicas 조정',
        fn: () => k8sResourcesApi.scale(clusterId, p.kind, p.ns, p.name, replicas)
      });
      if (r.ok) { flash('ok', `${p.name} → replicas ${replicas}`); reloadList(); } else if (!r.aborted) flash('err', errMsg(r.error));
      return;
    }
    if (p.type === 'restart') {
      const r = await runLogged(runLog, {
        title: 'Rollout Restart',
        fn: () => k8sResourcesApi.restart(clusterId, p.kind, p.ns, p.name)
      });
      if (r.ok) { flash('ok', `${p.name} 재시작 트리거됨`); reloadList(); } else if (!r.aborted) flash('err', errMsg(r.error));
      return;
    }
    if (p.type === 'drain') {
      const r = await runLogged(runLog, {
        title: 'Node Drain',
        fn: async () => (await k8sResourcesApi.drain(clusterId, p.name)).data
      });
      if (r.ok) {
        flash(r.data.ok ? 'ok' : 'err',
          `drain: evicted ${r.data.evicted.length} · skipped ${r.data.skipped.length} · errors ${r.data.errors.length}`);
        reloadList();
      } else if (!r.aborted) flash('err', errMsg(r.error));
      return;
    }
    if (p.type === 'delete') {
      const r = await runLogged(runLog, {
        title: '리소스 삭제',
        fn: () => k8sResourcesApi.remove(clusterId, p.kind, p.ns, p.name)
      });
      if (r.ok) { flash('ok', `${p.name} 삭제됨`); reloadList(); } else if (!r.aborted) flash('err', errMsg(r.error));
    }
  };
  const doApply = async () => {
    if (!detail || detail.kind !== 'k8s' || !detail.resourceKind) return;
    const r = await runLogged(runLog, {
      title: 'YAML 적용',
      fn: () => k8sResourcesApi.apply(clusterId, detail.resourceKind!, detail.namespace, detail.name, draft)
    });
    if (r.ok) {
      flash('ok', `${detail.name} 적용됨`);
      setEditing(false);
      reloadList();
      queryClient.invalidateQueries({ queryKey: ['k8s-mng-yaml'] });
    } else if (!r.aborted) flash('err', errMsg(r.error));
  };

  const closeDetail = () => { setDetail(null); setEditing(false); setDraft(''); };

  return (
    <div className="app-min-h-screen bg-background">
      <PageShell density="console" as="div" className="flex gap-3">
        {/* 클러스터 선택 레일 */}
        <div className="sticky top-4 self-start">
          <ClusterSidebar
            clusters={clusters}
            selectedId={clusterId || null}
            onSelect={selectCluster}
            iconOnly
          />
        </div>

        {/* Lens 식 카테고리 내비 */}
        <div className="sticky top-4 self-start w-52 flex-shrink-0">
          <MacCard title="K8S 상세 관리" bodyPadding="p-2">
            <nav className="space-y-1">
              {visibleCats.map((cat) => {
                const Icon = cat.icon;
                const single = cat.leaves.length === 1;
                if (single) {
                  const lf = cat.leaves[0];
                  const active = activeLeaf === lf.id;
                  return (
                    <button
                      key={cat.id}
                      onClick={() => { setActiveLeaf(lf.id); setSelectedCrd(null); }}
                      className={`w-full flex items-center gap-2 px-2 py-1 rounded-lg text-sm font-medium ${active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-secondary/60'}`}
                    >
                      <Icon className="w-3.5 h-3.5 flex-shrink-0" />
                      <span className="truncate">{cat.label}</span>
                    </button>
                  );
                }
                const isActiveInCat = cat.leaves.some((lf) => lf.id === activeLeaf);
                const isCollapsed = collapsedCats.has(cat.id) && !isActiveInCat;
                return (
                  <div key={cat.id}>
                    <button
                      type="button"
                      onClick={() => toggleCatCollapse(cat.id)}
                      aria-expanded={!isCollapsed}
                      className="w-full flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-secondary/40"
                    >
                      <Icon className="w-3 h-3 flex-shrink-0" />
                      <span className="flex-1 text-left truncate">{cat.label}</span>
                      <ChevronRight className={`w-3 h-3 flex-shrink-0 transition-transform ${isCollapsed ? '' : 'rotate-90'}`} />
                    </button>
                    {!isCollapsed && (
                      <div>
                        {cat.leaves.map((lf) => {
                          const active = activeLeaf === lf.id;
                          const cnt = lf.kind ? avail?.[lf.kind]?.count : undefined;
                          const more = lf.kind ? avail?.[lf.kind]?.truncated : false;
                          return (
                            <button
                              key={lf.id}
                              onClick={() => { setActiveLeaf(lf.id); setSelectedCrd(null); }}
                              className={`w-full flex items-center gap-1 pl-7 pr-2 py-0.5 rounded-lg text-sm ${active ? 'bg-primary/15 text-primary font-semibold' : 'text-muted-foreground hover:bg-secondary/60'}`}
                            >
                              <span className="flex-1 text-left truncate">{lf.label}</span>
                              {cnt != null && (
                                <span className="text-xs tabular-nums rounded bg-secondary px-1.5 py-0.5 text-muted-foreground">{cnt}{more ? '+' : ''}</span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </nav>
          </MacCard>
        </div>

        {/* 본문 */}
        <div className="flex-1 min-w-0 space-y-3">
          <PageHeader
            back={{ to: clusterId ? `${CLUSTER_BASE}/${clusterId}` : '/', label: 'DevOps Manager' }}
            icon={Boxes}
            title={<>{cluster ? cluster.name : '클러스터'} — {leaf.label}</>}
            titleExtra={
              <RoleGate allow={['admin', 'operator']} fallback={
                <span className="text-xs rounded px-1.5 py-0.5 bg-muted text-muted-foreground">읽기 전용 (viewer)</span>
              }>
                <span className="text-xs rounded px-1.5 py-0.5 bg-secondary text-muted-foreground">쓰기 가능 (operator)</span>
              </RoleGate>
            }
          />

          {actionMsg && (
            <div className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm ${actionMsg.kind === 'ok' ? 'bg-status-healthy/10 text-status-healthy' : 'bg-status-critical/10 text-status-critical'}`}>
              {actionMsg.kind === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
              {actionMsg.text}
            </div>
          )}



          {leaf.mode === 'kind' && leaf.kind === 'nodes' && (
            <NodesPanel
              clusterId={clusterId}
              onOpenDetail={(name) => { setDetail({ kind: 'k8s', resourceKind: 'nodes', namespace: '-', name, editable: false }); setEditing(false); }}
              onCordon={doCordon}
              onDrain={doDrain}
            />
          )}
          {nsSel.ready && leaf.mode === 'kind' && leaf.kind === 'pods' && (
            <PodsPanel
              clusterId={clusterId}
              caps={caps.pods}
              selectedNs={selectedNs}
              setSelectedNs={setSelectedNs}
              search={search}
              setSearch={setSearch}
              onOpenDetail={(row) => { setDetail({ kind: 'k8s', resourceKind: 'pods', namespace: row.namespace || '-', name: row.name, editable: !!caps.pods?.editable }); setEditing(false); }}
              onDelete={doDelete}
              onTerminal={(ns, name) => setTerminalPod({ namespace: ns, name })}
            />
          )}
          {nsSel.ready && leaf.mode === 'kind' && leaf.kind && leaf.kind !== 'nodes' && leaf.kind !== 'pods' && (
            <ResourceTablePanel
              clusterId={clusterId}
              kind={leaf.kind}
              caps={caps[leaf.kind]}
              selectedNs={selectedNs}
              setSelectedNs={setSelectedNs}
              search={search}
              setSearch={setSearch}
              onOpenDetail={(row, editable) => {
                setDetail({ kind: 'k8s', resourceKind: leaf.kind!, namespace: row.namespace || '-', name: row.name, editable });
                setEditing(false);
              }}
              onScale={doScale}
              onRestart={doRestart}
              onDelete={doDelete}
              onCordon={doCordon}
              onDrain={doDrain}
              onTerminal={(ns, name) => setTerminalPod({ namespace: ns, name })}
            />
          )}

          {nsSel.ready && leaf.mode === 'nsdash' && (
            <NamespaceDashboardPanel
              clusterId={clusterId}
              caps={caps}
              avail={avail}
              onOpenDetail={(kind, row, editable) => {
                setDetail({ kind: 'k8s', resourceKind: kind, namespace: row.namespace || '-', name: row.name, editable });
                setEditing(false);
              }}
              onScale={doScale}
              onRestart={doRestart}
              onDelete={doDelete}
              onTerminal={(ns, name) => setTerminalPod({ namespace: ns, name })}
              onOpenHelm={(r) => setDetail({ kind: 'helm', namespace: r.namespace, name: r.name })}
              onOpenCrdObject={(crd, row) => setDetail({
                kind: 'crd', group: crd.group, version: crd.version, plural: crd.plural,
                namespace: row.namespace || '-', name: row.name,
              })}
            />
          )}

          {leaf.mode === 'overview' && <OverviewPanel clusterId={clusterId} />}
          {leaf.mode === 'events' && (
            <EventsStream clusterId={clusterId} selectedNs={selectedNs} onSelectedNsChange={setSelectedNs} />
          )}
          {leaf.mode === 'helm' && (
            <HelmPanel clusterId={clusterId} onOpen={(r) => setDetail({ kind: 'helm', namespace: r.namespace, name: r.name })} />
          )}
          {leaf.mode === 'crd' && (
            <CrdPanel
              clusterId={clusterId}
              selectedCrd={selectedCrd}
              setSelectedCrd={setSelectedCrd}
              onOpenObject={(crd, row) => setDetail({
                kind: 'crd', group: crd.group, version: crd.version, plural: crd.plural,
                namespace: row.namespace || '-', name: row.name,
              })}
            />
          )}
        </div>
      </PageShell>

      {/* 상세 / YAML 드로어 */}
      {detail?.kind === 'helm' && (
        <HelmReleaseDrawer clusterId={clusterId} namespace={detail.namespace} name={detail.name} onClose={closeDetail} />
      )}
      {detail && detail.kind !== 'helm' && (
        <DetailDrawer
          clusterId={clusterId}
          detail={detail}
          editing={editing}
          draft={draft}
          setDraft={setDraft}
          onStartEdit={(yamlText) => { setEditing(true); setDraft(yamlText); }}
          onCancelEdit={() => setEditing(false)}
          onApply={doApply}
          onClose={closeDetail}
          onOpenRelated={(it) => {
            setDetail({ kind: 'k8s', resourceKind: it.kind, namespace: it.namespace || '-', name: it.name, editable: !!caps[it.kind]?.editable });
            setEditing(false);
          }}
        />
      )}

      {/* 파드 터미널 */}
      {terminalPod && (
        <PodTerminal
          clusterId={clusterId}
          namespace={terminalPod.namespace}
          pod={terminalPod.name}
          onClose={() => setTerminalPod(null)}
        />
      )}

      {/* 위험 동작 확인 (scale/restart/delete/drain) */}
      {pending && (
        <ConfirmDialog
          open
          danger
          title={
            pending.type === 'scale' ? 'Replicas 조정'
              : pending.type === 'restart' ? 'Rollout Restart'
                : pending.type === 'delete' ? '리소스 삭제'
                  : '노드 Drain'
          }
          description={
            pending.type === 'scale' ? `${pending.name} 의 replicas 수를 변경합니다 — 실 클러스터에 즉시 반영됩니다.`
              : pending.type === 'restart' ? `${pending.name} 을(를) rollout restart 합니다 — 파드가 순차 재생성됩니다.`
                : pending.type === 'delete' ? '이 동작은 kubeconfig 신원으로 실행되며 되돌릴 수 없습니다.'
                  : `${pending.name} 을(를) drain 합니다 — cordon 후 DaemonSet/mirror 를 제외한 파드를 eviction 합니다.`
          }
          confirmLabel={
            pending.type === 'scale' ? '적용'
              : pending.type === 'restart' ? '재시작'
                : pending.type === 'delete' ? '삭제'
                  : 'Drain'
          }
          onCancel={() => setPending(null)}
          onConfirm={executePending}
        >
          <div className="mt-1 rounded-md border border-border bg-secondary/30 px-3 py-2 text-sm font-mono break-all">
            {pending.type === 'drain' ? pending.name : `${pending.kind}/${pending.ns}/${pending.name}`}
          </div>
          {pending.type === 'scale' && (
            <label className="mt-3 flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">replicas</span>
              <input
                type="number"
                min={0}
                step={1}
                value={scaleInput}
                onChange={(e) => setScaleInput(e.target.value)}
                autoFocus
                className={cn(fieldClass, 'w-24 h-7 px-2 text-sm')}
              />
            </label>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}

// ── 리소스 테이블 패널 ────────────────────────────────────────────────────────
export interface ResourceTablePanelProps {
  clusterId: string;
  kind: string;
  caps?: K8sResourceCapability;
  selectedNs: Set<string>;
  setSelectedNs: (s: Set<string>) => void;
  search: string;
  setSearch: (v: string) => void;
  onOpenDetail: (row: K8sResourceRow, editable: boolean) => void;
  onScale: (kind: string, ns: string, name: string) => void;
  onRestart: (kind: string, ns: string, name: string) => void;
  onDelete: (kind: string, ns: string, name: string) => void;
  onCordon: (name: string, unschedulable: boolean) => void;
  onDrain: (name: string) => void;
  onTerminal: (ns: string, name: string) => void;
  /** NS 대시보드처럼 네임스페이스가 이미 상위에서 고정된 곳에 임베드할 때 내장 선택기를 숨긴다. */
  hideNsSelector?: boolean;
  /** 카드 제목 — 기본은 kind 그대로. NS 대시보드가 한국어 종류명을 넘긴다. */
  title?: string;
}

export function ResourceTablePanel(p: ResourceTablePanelProps) {
  const { clusterId, kind, caps, selectedNs, setSelectedNs, search, setSearch } = p;
  const isNamespaced = caps?.namespaced ?? true;
  // 단일 선택이면 서버에서 정확히 필터, 다중/전체면 전체 조회 후 클라이언트 필터
  const nsArr = useMemo(() => [...selectedNs], [selectedNs]);
  const serverNs = isNamespaced && nsArr.length === 1 ? nsArr[0] : undefined;

  // 수동 새로고침만 서버 목록 캐시를 건너뛴다(자동 재조회·탭 전환은 캐시 사용).
  const forceRef = useRef(false);
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['k8s-mng-list', clusterId, kind, serverNs ?? (nsArr.length > 1 ? 'multi' : 'all')],
    queryFn: async () => {
      const refresh = forceRef.current;
      forceRef.current = false;
      return (await k8sResourcesApi.list(clusterId, kind, serverNs, refresh)).data;
    },
    enabled: !!clusterId,
  });
  // Namespaces 목록 전용 — NS 별 ResourceQuota 사용/한도(전 NS quota 1회 조회). 실패해도 목록은 그대로 보인다.
  const isNsList = kind === 'namespaces';
  const quotaForceRef = useRef(false);
  const quotaQ = useQuery({
    queryKey: ['k8s-mng-ns-quotas', clusterId],
    queryFn: async () => {
      const refresh = quotaForceRef.current;
      quotaForceRef.current = false;
      return (await k8sResourcesApi.namespaceQuotas(clusterId, refresh)).data;
    },
    enabled: !!clusterId && isNsList,
  });
  const quotaByNs = useMemo(() => {
    const m = new Map<string, K8sNamespaceQuotaRow>();
    for (const r of quotaQ.data?.items ?? []) m.set(r.namespace, r);
    return m;
  }, [quotaQ.data]);
  const [sortByQuota, setSortByQuota] = useState(false);

  const forceRefetch = () => {
    forceRef.current = true;
    void refetch();
    if (isNsList) {
      quotaForceRef.current = true;
      void quotaQ.refetch();
    }
  };

  const filtered = useMemo(() => {
    let list = data?.items ?? [];
    if (isNamespaced && selectedNs.size > 1) list = list.filter((r) => r.namespace && selectedNs.has(r.namespace));
    const q = search.trim().toLowerCase();
    if (q) list = list.filter((r) => `${r.name} ${r.namespace ?? ''} ${r.summary} ${Object.values(r.cols ?? {}).join(' ')}`.toLowerCase().includes(q));
    if (isNsList && sortByQuota) {
      list = [...list].sort((a, b) => (quotaByNs.get(b.name)?.maxRatio ?? -1) - (quotaByNs.get(a.name)?.maxRatio ?? -1));
    }
    return list;
  }, [data, search, selectedNs, isNamespaced, isNsList, sortByQuota, quotaByNs]);

  // Quota 열은 `quota:<자원>` 키로 일반 열 뒤에 붙인다 — 같은 ColumnToggle 로 숨길 수 있다.
  const quotaColumns = useMemo(
    () => (isNsList ? (quotaQ.data?.resources ?? []).map((c) => ({ key: `quota:${c.key}`, label: c.label, res: c.key })) : []),
    [isNsList, quotaQ.data],
  );
  const allColumns = useMemo(
    () => [...(data?.columns ?? []), ...quotaColumns.map(({ key, label }) => ({ key, label }))],
    [data, quotaColumns],
  );
  const { hidden, toggle } = useColumnPrefs(kind);
  const columns = allColumns.filter((c) => !hidden.has(c.key) && !c.key.startsWith('quota:'));
  const visibleQuotaCols = quotaColumns.filter((c) => !hidden.has(c.key));
  const useSummary = (data?.columns ?? []).length === 0;
  const gridTemplate = [
    'minmax(160px,1.6fr)',
    isNamespaced ? '130px' : '',
    ...(useSummary ? ['minmax(120px,1.5fr)'] : columns.map(() => 'minmax(70px,1fr)')),
    ...visibleQuotaCols.map(() => 'minmax(118px,1fr)'),
    '60px',
    '170px',
  ].filter(Boolean).join(' ');

  return (
    <MacCard
      title={p.title ?? kind}
      bodyPadding="p-0"
      actions={<>
        {isNamespaced && !p.hideNsSelector && (
          <NamespaceMultiSelect clusterId={clusterId} selected={selectedNs} onChange={setSelectedNs} />
        )}
        <div className="relative">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="이름/요약 검색"
            className={cn(fieldClass, 'h-7 pl-7 pr-2 text-sm w-48')}
          />
        </div>
        {isNsList && (
          <button
            onClick={() => setSortByQuota((v) => !v)}
            title={sortByQuota ? 'Quota 사용률 정렬 해제(이름순)' : 'Quota 사용률 높은 순으로 정렬'}
            aria-label="Quota 사용률 높은 순으로 정렬"
            aria-pressed={sortByQuota}
            className={`p-1.5 rounded-lg hover:bg-secondary ${sortByQuota ? 'text-primary bg-secondary' : 'text-muted-foreground'}`}
          >
            <ArrowDownWideNarrow className="w-3.5 h-3.5" />
          </button>
        )}
        <ColumnToggle columns={allColumns} hidden={hidden} onToggle={toggle} />
        <button onClick={forceRefetch} title="새로고침" aria-label="새로고침" className="p-1.5 rounded-lg hover:bg-secondary text-muted-foreground">
          <RefreshCw className={`w-3.5 h-3.5 ${isFetching || quotaQ.isFetching ? 'animate-spin' : ''}`} />
        </button>
      </>}
    >

      <div className="overflow-x-auto">
      <div className="min-w-[760px]">
      <div className="grid gap-2 px-4 py-1.5 text-xs font-semibold text-muted-foreground border-b border-border bg-secondary/30" style={{ gridTemplateColumns: gridTemplate }}>
        <span>이름</span>
        {isNamespaced && <span>네임스페이스</span>}
        {useSummary ? <span>요약</span> : columns.map((c) => <span key={c.key} className="truncate">{c.label}</span>)}
        {visibleQuotaCols.map((c) => <span key={c.key} className="truncate" title={`ResourceQuota ${c.label} — 사용 / 한도`}>{c.label}</span>)}
        <span className="text-right">Age</span>
        <span className="text-right pr-2">동작</span>
      </div>

      {isLoading ? (
        <RowsSkeleton rows={8} />
      ) : isError ? (
        <div className="p-6 text-sm text-status-critical">조회 실패: {errMsg(error)}</div>
      ) : filtered.length === 0 ? (
        <EmptyState compact title="표시할 리소스가 없습니다." description="네임스페이스 필터나 검색어를 바꿔 보세요." />
      ) : (
        <Virtuoso
          style={{ height: '64vh' }}
          data={filtered}
          itemContent={(_i, r) => {
            const ns = r.namespace || '-';
            return (
              <div className="grid gap-2 px-4 py-1.5 text-sm border-b border-border/40 hover:bg-secondary/30 items-center" style={{ gridTemplateColumns: gridTemplate }}>
                <button onClick={() => p.onOpenDetail(r, !!caps?.editable)} className="min-w-0 font-medium text-left hover:text-primary"><MiddleTruncate text={r.name} /></button>
                {isNamespaced && <span className="truncate text-muted-foreground">{r.namespace ?? '—'}</span>}
                {useSummary ? (
                  <span className="truncate text-muted-foreground">{r.summary}</span>
                ) : (
                  columns.map((c) => (
                    <span key={c.key} className="truncate text-muted-foreground" title={r.cols?.[c.key] ?? ''}>{r.cols?.[c.key] ?? '—'}</span>
                  ))
                )}
                {visibleQuotaCols.map((c) => (
                  <NsQuotaCell key={c.key} label={c.label} cell={quotaByNs.get(r.name)?.cells[c.res]} />
                ))}
                <span className="text-right text-muted-foreground tabular-nums">{age(r.ageSeconds)}</span>
                <div className="flex items-center justify-end gap-1">
                  <RoleGate allow={['admin', 'operator']}>
                    {caps?.scalable && (
                      <IconBtn title="scale" onClick={() => p.onScale(kind, ns, r.name)}><Scaling className="w-3.5 h-3.5" /></IconBtn>
                    )}
                    {caps?.restartable && (
                      <IconBtn title="restart" onClick={() => p.onRestart(kind, ns, r.name)}><RotateCw className="w-3.5 h-3.5" /></IconBtn>
                    )}
                    {caps?.editable && (
                      <IconBtn title="YAML 편집" onClick={() => p.onOpenDetail(r, true)}><Pencil className="w-3.5 h-3.5" /></IconBtn>
                    )}
                    {caps?.deletable && (
                      <IconBtn title="삭제" danger onClick={() => p.onDelete(kind, ns, r.name)}><Trash2 className="w-3.5 h-3.5" /></IconBtn>
                    )}
                  </RoleGate>
                </div>
              </div>
            );
          }}
        />
      )}
      </div>
      </div>
      <div className="px-4 py-1.5 text-xs text-muted-foreground border-t border-border">
        {filtered.length}개 표시{data?.truncated ? ' · 1000개 초과(잘림) — 네임스페이스 필터 권장' : ''} · 이름 클릭 시 상세/YAML
        {isNsList && (
          quotaQ.isError ? <span className="text-status-warning"> · Quota 조회 실패: {errMsg(quotaQ.error)}</span>
          : quotaQ.data ? <> · Quota 있는 NS {quotaQ.data.items.length}개 (사용 / 한도, 80% 이상 경고 · 100% 이상 위험){quotaQ.data.truncated ? ' · quota 목록 잘림' : ''}</>
          : quotaQ.isLoading ? ' · Quota 불러오는 중…' : null
        )}
      </div>
    </MacCard>
  );
}

function IconBtn({ title, onClick, danger, children }: { title: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button
      title={title}
      aria-label={title}
      onClick={onClick}
      className={`p-1 rounded-md ${danger ? 'text-destructive hover:bg-destructive/10' : 'text-muted-foreground hover:bg-secondary'}`}
    >
      {children}
    </button>
  );
}

// ── 개요 패널 ─────────────────────────────────────────────────────────────────
function OverviewPanel({ clusterId }: { clusterId: string }) {
  const nodes = useQuery({
    queryKey: ['k8s-mng-list', clusterId, 'nodes', ''],
    queryFn: async () => (await k8sResourcesApi.list(clusterId, 'nodes')).data,
    enabled: !!clusterId,
  });
  const namespaces = useQuery({
    queryKey: ['k8s-mng-list', clusterId, 'namespaces', ''],
    queryFn: async () => (await k8sResourcesApi.list(clusterId, 'namespaces')).data,
    enabled: !!clusterId,
  });
  const nodeItems = nodes.data?.items ?? [];
  const readyNodes = nodeItems.filter((n) => (n.summary || '').startsWith('Ready')).length;

  // 조회 실패 시 — "노드 0·상태 점검" 위장 대신 명시적 에러 배너
  if (nodes.isError || namespaces.isError) {
    return (
      <MacCard title="클러스터 리소스 개요">
        <div className="flex items-center gap-2 p-4 text-sm text-status-critical">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" />
          조회 실패: {errMsg(nodes.error ?? namespaces.error)}
        </div>
      </MacCard>
    );
  }
  // 로딩 중 — 실제 3-스탯 그리드 구조를 흉내낸 skeleton (레이아웃 시프트 최소화)
  if (nodes.isLoading || namespaces.isLoading) {
    return (
      <StatTileRow>
        {[...Array(3)].map((_, i) => <SkeletonCard key={i} className="rounded-md" />)}
      </StatTileRow>
    );
  }

  const healthy = readyNodes === nodeItems.length && nodeItems.length > 0;
  return (
    <StatTileRow>
      <StatTile label="노드" value={nodeItems.length} hint={`Ready ${readyNodes} / ${nodeItems.length}`} />
      <StatTile label="네임스페이스" value={namespaces.data?.items.length ?? '—'} />
      <StatTile label="상태" value={healthy ? '정상' : '점검 필요'} tone={healthy ? undefined : 'warning'} />
    </StatTileRow>
  );
}

// ── Helm 패널 ─────────────────────────────────────────────────────────────────
/** Helm 릴리스 목록. `namespace` 를 주면 그 NS 의 릴리스만(NS 대시보드 임베드). */
export function HelmPanel({ clusterId, namespace, onOpen }: { clusterId: string; namespace?: string; onOpen: (r: HelmRelease) => void }) {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['k8s-mng-helm', clusterId, namespace ?? 'all'],
    queryFn: async () => (await k8sHelmApi.releases(clusterId, namespace)).data,
    enabled: !!clusterId,
    retry: false,
  });
  return (
    <MacCard title="Helm 릴리스" bodyPadding="p-0">
      <div className="grid grid-cols-[1fr_140px_70px_1fr_90px] gap-2 px-4 py-1.5 text-xs font-semibold text-muted-foreground border-b border-border bg-secondary/30">
        <span>이름</span><span>네임스페이스</span><span>rev</span><span>차트</span><span />
      </div>
      {isLoading ? (
        <RowsSkeleton />
      ) : isError ? (
        <div className="p-6 text-sm text-status-critical">조회 실패: {errMsg(error)}</div>
      ) : (data?.items.length ?? 0) === 0 ? (
        <EmptyState compact title="Helm 릴리스가 없습니다." description={namespace ? '이 네임스페이스에 helm 으로 설치된 릴리스가 없습니다.' : '이 클러스터에 helm 으로 설치된 릴리스가 없습니다.'} />
      ) : (
        data!.items.map((r) => (
          <div key={`${r.namespace}/${r.name}`} className="grid grid-cols-[1fr_140px_70px_1fr_90px] gap-2 px-4 py-1.5 text-sm border-b border-border/40 items-center">
            <MiddleTruncate text={r.name} className="font-medium" />
            <span className="truncate text-muted-foreground">{r.namespace}</span>
            <span className="text-muted-foreground">{r.revision}</span>
            <span className="truncate text-muted-foreground">{r.chart} {r.status ? `· ${r.status}` : ''}</span>
            <div className="text-right">
              <button onClick={() => onOpen(r)} className="text-primary hover:underline">보기</button>
            </div>
          </div>
        ))
      )}
    </MacCard>
  );
}

// ── CRD 패널 ──────────────────────────────────────────────────────────────────
interface CrdPanelProps {
  clusterId: string;
  selectedCrd: K8sCrdInfo | null;
  setSelectedCrd: (c: K8sCrdInfo | null) => void;
  onOpenObject: (crd: K8sCrdInfo, row: K8sResourceRow) => void;
}
function CrdPanel({ clusterId, selectedCrd, setSelectedCrd, onOpenObject }: CrdPanelProps) {
  const crds = useQuery({
    queryKey: ['k8s-mng-crds', clusterId],
    queryFn: async () => (await k8sResourcesApi.crds(clusterId)).data,
    enabled: !!clusterId,
  });
  const objects = useQuery({
    queryKey: ['k8s-mng-crd-objs', clusterId, selectedCrd?.name],
    queryFn: async () => (await k8sResourcesApi.crdObjects(clusterId, selectedCrd!.group, selectedCrd!.version, selectedCrd!.plural)).data,
    enabled: !!clusterId && !!selectedCrd,
    retry: false,
  });

  if (selectedCrd) {
    // additionalPrinterColumns 기반 동적 컬럼 (kubectl 파리티) — 없으면 summary 폴백
    const dynCols = objects.data?.columns ?? [];
    const namespaced = selectedCrd.scope === 'Namespaced';
    const grid = {
      gridTemplateColumns: [
        'minmax(160px,1.4fr)',
        ...(namespaced ? ['minmax(120px,160px)'] : []),
        ...(dynCols.length > 0 ? dynCols.map(() => 'minmax(80px,1fr)') : ['1fr']),
        '60px',
      ].join(' '),
    };
    return (
      <MacCard
        title={`${selectedCrd.kind} (${selectedCrd.group})`}
        bodyPadding="p-0"
        actions={
          <button onClick={() => setSelectedCrd(null)} className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline">
            <ArrowLeft className="w-3.5 h-3.5" /> CRD 목록
          </button>
        }
      >
        <div className="grid gap-2 px-4 py-1.5 text-xs font-semibold text-muted-foreground border-b border-border bg-secondary/30" style={grid}>
          <span>이름</span>
          {namespaced && <span>네임스페이스</span>}
          {dynCols.length > 0 ? dynCols.map((c) => <span key={c.key} className="truncate">{c.label}</span>) : <span>Summary</span>}
          <span className="text-right">Age</span>
        </div>
        {objects.isLoading ? (
          <RowsSkeleton />
        ) : objects.isError ? (
          <div className="p-6 text-sm text-status-critical">조회 실패: {errMsg(objects.error)}</div>
        ) : (objects.data?.items.length ?? 0) === 0 ? (
          <EmptyState compact title="오브젝트가 없습니다." description="이 CRD 로 만든 오브젝트가 아직 없습니다." />
        ) : (
          objects.data!.items.map((r) => (
            <button key={`${r.namespace}/${r.name}`} onClick={() => onOpenObject(selectedCrd, r)}
              className="w-full grid gap-2 px-4 py-1.5 text-sm text-left border-b border-border/40 hover:bg-secondary/30 items-center" style={grid}>
              <MiddleTruncate text={r.name} className="font-medium" />
              {namespaced && <span className="truncate text-muted-foreground">{r.namespace ?? '—'}</span>}
              {dynCols.length > 0
                ? dynCols.map((c) => (
                    <span key={c.key} className="truncate text-muted-foreground" title={r.cols?.[c.key] ?? ''}>{r.cols?.[c.key] ?? '—'}</span>
                  ))
                : <span className="truncate text-muted-foreground">{r.summary}</span>}
              <span className="text-right text-muted-foreground tabular-nums">{age(r.ageSeconds)}</span>
            </button>
          ))
        )}
      </MacCard>
    );
  }

  return (
    <MacCard title="CRD 목록" bodyPadding="p-0">
      <div className="grid grid-cols-[1fr_1fr_90px] gap-2 px-4 py-1.5 text-xs font-semibold text-muted-foreground border-b border-border bg-secondary/30">
        <span>Kind</span><span>Group</span><span>Scope</span>
      </div>
      {crds.isLoading ? (
        <RowsSkeleton />
      ) : crds.isError ? (
        <div className="p-6 text-sm text-status-critical">조회 실패: {errMsg(crds.error)}</div>
      ) : (crds.data?.items.length ?? 0) === 0 ? (
        <EmptyState compact title="CRD 가 없습니다." description="이 클러스터에 설치된 CustomResourceDefinition 이 없습니다." />
      ) : (
        crds.data!.items.map((c) => (
          <button key={c.name} onClick={() => setSelectedCrd(c)}
            className="w-full grid grid-cols-[1fr_1fr_90px] gap-2 px-4 py-1.5 text-sm text-left border-b border-border/40 hover:bg-secondary/30">
            <span className="truncate font-medium">{c.kind}</span>
            <span className="truncate text-muted-foreground">{c.group}</span>
            <span className="text-muted-foreground">{c.scope}</span>
          </button>
        ))
      )}
    </MacCard>
  );
}

// ── 상세 / YAML 드로어 ────────────────────────────────────────────────────────
interface DetailDrawerProps {
  clusterId: string;
  detail: DetailTarget;
  editing: boolean;
  draft: string;
  setDraft: (v: string) => void;
  onStartEdit: (yamlText: string) => void;
  onCancelEdit: () => void;
  onApply: () => void;
  onClose: () => void;
  onOpenRelated: (item: K8sRelationItem) => void;
}
type DrawerTab = 'summary' | 'yaml' | 'events' | 'relations' | 'path' | 'changes' | 'compare' | 'logs';
// 「로그」 탭을 보일 종류 — 파드는 자기 로그, 워크로드·Service 는 관계의 파드에서 고른다.
const LOG_KINDS = new Set(['pods', 'deployments', 'statefulsets', 'daemonsets', 'replicasets', 'jobs', 'services']);
// 「비교」 탭을 보일 종류 — 이름이 클러스터마다 같게 선언되는 것만(파드·ReplicaSet·Job 은 이름에 해시가 붙는다).
const PATH_KINDS = new Set(['services', 'ingresses']);
const COMPARE_KINDS = new Set(['deployments', 'statefulsets', 'daemonsets', 'cronjobs', 'services', 'ingresses', 'configmaps', 'secrets', 'persistentvolumeclaims', 'serviceaccounts']);
function DetailDrawer({ clusterId, detail, editing, draft, setDraft, onStartEdit, onCancelEdit, onApply, onClose, onOpenRelated }: DetailDrawerProps) {
  const yamlQuery = useQuery({
    queryKey: ['k8s-mng-yaml', clusterId, detail.kind, detail.resourceKind, detail.group, detail.plural, detail.namespace, detail.name],
    queryFn: async () => {
      if (detail.kind === 'crd') return (await k8sResourcesApi.crdObjectYaml(clusterId, detail.group!, detail.version!, detail.plural!, detail.namespace, detail.name)).data;
      return (await k8sResourcesApi.yaml(clusterId, detail.resourceKind!, detail.namespace, detail.name)).data;
    },
  });
  const yamlText = yamlQuery.data?.yaml ?? '';
  const sections = (yamlQuery.data as { sections?: ResourceDetailSection[] } | undefined)?.sections;
  const hasSections = !!(sections && sections.length);
  const [tab, setTab] = useState<DrawerTab>('summary');
  // Escape 닫기·포커스 트랩·초점 복원 (D-023)
  const drawerRef = useModalA11y(true, onClose);

  // 관련 이벤트 (k8s 리소스만) — 이벤트 탭이 열려 있고 브라우저 탭이 보일 때만 30s 갱신.
  // (events field selector 는 apiserver 가 인덱스 없이 걸러내는 조회라, 15s 폴링을 30s 로 완화하고
  //  서버 목록 캐시로 같은 오브젝트를 보는 사용자들의 조회를 1회로 합친다. 쓰기 직후엔 캐시가 무효화된다.)
  const hasEvents = detail.kind === 'k8s';
  const eventsQuery = useQuery({
    queryKey: ['k8s-mng-obj-events', clusterId, detail.resourceKind, detail.namespace, detail.name],
    queryFn: async () => (await k8sResourcesApi.resourceEvents(clusterId, detail.resourceKind!, detail.namespace, detail.name)).data,
    enabled: hasEvents && tab === 'events',
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });
  const isK8s = detail.kind === 'k8s';
  const rk = detail.resourceKind ?? '';
  const hasLogs = isK8s && LOG_KINDS.has(rk);
  // 관계는 「관계」 탭과 워크로드 「로그」 탭(파드 목록)이 함께 쓴다.
  const relQuery = useK8sRelations(clusterId, rk, detail.namespace, detail.name,
    isK8s && (tab === 'relations' || (tab === 'logs' && rk !== 'pods')));
  const chgQuery = useK8sResourceChanges(clusterId, rk, detail.namespace, detail.name, isK8s && tab === 'changes');
  const hasCompare = isK8s && COMPARE_KINDS.has(rk);
  const cmpQuery = useK8sCompare(clusterId, rk, detail.namespace, detail.name, hasCompare && tab === 'compare');
  const hasPath = isK8s && PATH_KINDS.has(rk);
  const pathQuery = useK8sServicePath(clusterId, rk, detail.namespace, detail.name, hasPath && tab === 'path');
  const logPods = rk === 'pods' ? [detail.name]
    : (relQuery.data?.groups.find((g) => g.key === 'pods')?.items ?? []).filter((p) => p.name !== '—').map((p) => p.name);

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex justify-end" onClick={onClose}>
      <div ref={drawerRef} role="dialog" aria-modal="true" aria-label="리소스 상세" className="bg-card w-full max-w-2xl h-full overflow-auto border-l border-border" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 bg-card flex items-center gap-2 px-5 py-3 border-b border-border z-10">
          <FileCode className="w-4 h-4 text-primary" />
          <span className="font-semibold text-sm truncate">
            {detail.resourceKind || detail.plural}/{detail.namespace !== '-' ? `${detail.namespace}/` : ''}{detail.name}
          </span>
          {detail.editable && detail.kind === 'k8s' && !editing && (
            <RoleGate allow={['admin', 'operator']}>
              <button onClick={() => onStartEdit(yamlText)} className="h-7 ml-auto inline-flex items-center gap-1 rounded-lg border border-border px-2 text-xs hover:bg-secondary">
                <Pencil className="w-3 h-3" /> 편집
              </button>
            </RoleGate>
          )}
          {editing && (
            <div className="ml-auto flex items-center gap-1.5">
              <button onClick={onApply} className="inline-flex h-7 items-center gap-1 rounded-lg bg-primary text-primary-foreground px-2.5 text-xs">
                <Save className="w-3 h-3" /> 적용
              </button>
              <button onClick={onCancelEdit} className="inline-flex items-center h-7 rounded-lg border border-border px-2 text-xs hover:bg-secondary">취소</button>
            </div>
          )}
          <button onClick={onClose} className={`${editing || (detail.editable && detail.kind === 'k8s') ? '' : 'ml-auto'} text-muted-foreground hover:text-foreground`} aria-label="닫기">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4">
          {yamlQuery.isLoading ? (
            <LoadingState compact />
          ) : yamlQuery.isError ? (
            <div className="text-sm text-status-critical">조회 실패: {errMsg(yamlQuery.error)}</div>
          ) : (
            <Tabs.Root value={editing || (!hasSections && tab === 'summary') ? 'yaml' : tab} onValueChange={(v) => setTab(v as DrawerTab)}>
              <Tabs.List className="flex gap-1 mb-3 border-b border-border">
                {hasSections && (
                  <Tabs.Trigger value="summary" disabled={editing}
                    className="px-3 py-1.5 text-sm font-medium border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:text-primary text-muted-foreground disabled:opacity-40">
                    요약
                  </Tabs.Trigger>
                )}
                <Tabs.Trigger value="yaml"
                  className="px-3 py-1.5 text-sm font-medium border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:text-primary text-muted-foreground">
                  YAML
                </Tabs.Trigger>
                {hasEvents && (
                  <Tabs.Trigger value="events" disabled={editing}
                    className="px-3 py-1.5 text-sm font-medium border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:text-primary text-muted-foreground disabled:opacity-40">
                    이벤트
                  </Tabs.Trigger>
                )}
                {isK8s && ([...(['relations'] as const), ...(hasPath ? ['path' as const] : []), ...(['changes'] as const), ...(hasCompare ? ['compare' as const] : []), ...(hasLogs ? ['logs' as const] : [])]).map((t) => (
                  <Tabs.Trigger key={t} value={t} disabled={editing}
                    className="px-3 py-1.5 text-sm font-medium border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:text-primary text-muted-foreground disabled:opacity-40">
                    {DRAWER_TAB_LABEL[t]}
                  </Tabs.Trigger>
                ))}
              </Tabs.List>
              {hasSections && (
                <Tabs.Content value="summary">
                  <SectionsView sections={sections!} />
                </Tabs.Content>
              )}
              {hasEvents && (
                <Tabs.Content value="events">
                  <RelatedEventsView
                    loading={eventsQuery.isLoading}
                    error={eventsQuery.isError ? errMsg(eventsQuery.error) : null}
                    items={eventsQuery.data?.items ?? []}
                  />
                </Tabs.Content>
              )}
              {isK8s && (
                <>
                  <Tabs.Content value="relations">
                    <RelationsView groups={relQuery.data?.groups} loading={relQuery.isLoading} error={relQuery.error}
                      onRetry={() => { void relQuery.refetch(); }} canOpen={(k) => k !== 'helm'} onOpen={onOpenRelated} />
                  </Tabs.Content>
                  <Tabs.Content value="changes">
                    <ResourceChangesView items={chgQuery.data?.items} watched={chgQuery.data?.watched ?? true}
                      loading={chgQuery.isLoading} error={chgQuery.error} onRetry={() => { void chgQuery.refetch(); }} />
                  </Tabs.Content>
                  {hasPath && (
                    <Tabs.Content value="path">
                      <PathView data={pathQuery.data} loading={pathQuery.isLoading} error={pathQuery.error}
                        onRetry={() => { void pathQuery.refetch(); }} />
                    </Tabs.Content>
                  )}
                  {hasCompare && (
                    <Tabs.Content value="compare">
                      <CompareView data={cmpQuery.data} loading={cmpQuery.isLoading} error={cmpQuery.error}
                        onRetry={() => { void cmpQuery.refetch(); }} />
                    </Tabs.Content>
                  )}
                </>
              )}
              {hasLogs && (
                <Tabs.Content value="logs">
                  {rk !== 'pods' && relQuery.isLoading ? <LoadingState compact />
                    : <PodLogsView clusterId={clusterId} namespace={detail.namespace} pods={logPods} />}
                </Tabs.Content>
              )}
              <Tabs.Content value="yaml">
                {editing ? (
                  <textarea
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    spellCheck={false}
                    className={cn(fieldClass, 'w-full h-[78vh] font-mono text-sm p-3')}
                  />
                ) : (
                  <LogViewer text={yamlText} maxHeight="max-h-[80vh]" />
                )}
              </Tabs.Content>
            </Tabs.Root>
          )}
        </div>
      </div>
    </div>
  );
}

const DRAWER_TAB_LABEL = { relations: '관계', path: '경로', changes: '변경', compare: '비교', logs: '로그' } as const;

// ── 관련 이벤트 탭 (Lens 상세 드로어 파리티) ──────────────────────────────────
function RelatedEventsView({ loading, error, items }: { loading: boolean; error: string | null; items: K8sRelatedEvent[] }) {
  const rel = (iso?: string | null) => {
    if (!iso) return '-';
    const sec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    return `${age(sec)} 전`;
  };
  if (loading) return <LoadingState compact />;
  if (error) return <div className="text-sm text-status-critical">이벤트 조회 실패: {error}</div>;
  if (items.length === 0) return <EmptyState compact title="관련 이벤트가 없습니다." description="이 리소스와 연결된 이벤트가 클러스터에 남아 있지 않습니다. 이벤트는 보존 기간이 지나면 사라집니다." />;
  return (
    <div className="space-y-2 max-h-[80vh] overflow-auto pr-1">
      {items.map((ev, i) => (
        <div
          key={i}
          className={`rounded-xl border p-3 text-sm ${ev.type === 'Warning' ? 'border-status-warning/50 bg-status-warning/5' : 'border-border'}`}
        >
          <div className="flex items-center gap-2 mb-1">
            {ev.type === 'Warning'
              ? <CIRCLE_ICON.warning className="w-3.5 h-3.5" />
              : <CIRCLE_ICON.healthy className="w-3.5 h-3.5" />}
            <span className="font-medium truncate">{ev.reason ?? '—'}</span>
            {(ev.count ?? 0) > 1 && <span className="text-xs text-muted-foreground">×{ev.count}</span>}
            <span className="ml-auto text-xs text-muted-foreground tabular-nums shrink-0" title={ev.lastTimestamp ?? ''}>
              {rel(ev.lastTimestamp)}
            </span>
          </div>
          <p className="text-muted-foreground break-all whitespace-pre-wrap m-0">{ev.message ?? ''}</p>
          {ev.source && <p className="mt-1 text-xs text-muted-foreground m-0">source: {ev.source}</p>}
        </div>
      ))}
    </div>
  );
}

// ── 구조화 상세(요약) 렌더 ────────────────────────────────────────────────────
function SectionsView({ sections }: { sections: ResourceDetailSection[] }) {
  return (
    <div className="space-y-4 max-h-[80vh] overflow-auto pr-1">
      {sections.map((s, i) => (
        <div key={i} className="rounded-xl border border-border overflow-hidden">
          <div className="px-3 py-1.5 text-xs font-medium text-muted-foreground bg-secondary/40 border-b border-border">
            {s.title}
          </div>
          <div className="p-3 text-sm">
            {s.type === 'text' && <span className="text-muted-foreground">{s.text}</span>}
            {s.type === 'list' && (
              <ul className="space-y-1">
                {(s.items as string[] | undefined)?.map((it, j) => (
                  <li key={j} className="font-mono break-all text-muted-foreground">• {it}</li>
                ))}
              </ul>
            )}
            {s.type === 'kv' && (
              <div className="space-y-1.5">
                {(s.items as ResourceDetailKVItem[] | undefined)?.map((it, j) => (
                  <div key={j} className="grid grid-cols-[160px_1fr] gap-2">
                    <span className="font-medium text-muted-foreground truncate" title={it.k}>{it.k}</span>
                    <pre className="font-mono whitespace-pre-wrap break-all text-foreground/90 m-0">{it.v}</pre>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

// ── Nodes 패널 (Lens 식 컬럼) ─────────────────────────────────────────────────
interface NodesPanelProps {
  clusterId: string;
  onOpenDetail: (name: string) => void;
  onCordon: (name: string, unschedulable: boolean) => void;
  onDrain: (name: string) => void;
}
function NodesPanel({ clusterId, onOpenDetail, onCordon, onDrain }: NodesPanelProps) {
  const forceRef = useRef(false);
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['k8s-mng-nodes', clusterId],
    queryFn: async () => {
      const refresh = forceRef.current;
      forceRef.current = false;
      return (await k8sResourcesApi.richNodes(clusterId, refresh)).data;
    },
    enabled: !!clusterId,
  });
  const forceRefetch = () => {
    forceRef.current = true;
    void refetch();
  };
  const rows: K8sNodeRichRow[] = data?.items ?? [];

  const NODES_TOGGLE_COLS: { key: string; label: string; width: string }[] = [
    { key: 'roles', label: 'Roles', width: 'minmax(80px,1fr)' },
    { key: 'version', label: 'Version', width: '90px' },
    { key: 'taints', label: 'Taints', width: '60px' },
    { key: 'cpu', label: 'CPU', width: 'minmax(80px,1fr)' },
    { key: 'memory', label: 'Memory', width: 'minmax(80px,1fr)' },
    { key: 'age', label: 'Age', width: '60px' },
  ];
  const { hidden, toggle, isHidden } = useColumnPrefs('nodes');
  const visibleCols = NODES_TOGGLE_COLS.filter((c) => !hidden.has(c.key));
  const gridStyle = {
    gridTemplateColumns: ['minmax(160px,1.4fr)', ...visibleCols.map((c) => c.width), '160px'].join(' '),
  };

  return (
    <MacCard
      title="노드"
      bodyPadding="p-0"
      titleExtra={<span className="text-xs text-muted-foreground tabular-nums">{rows.length}개</span>}
      description={data && !data.metricsAvailable ? 'metrics-server 없음(usage 생략)' : undefined}
      actions={<>
        <ColumnToggle columns={NODES_TOGGLE_COLS} hidden={hidden} onToggle={toggle} />
        <button onClick={forceRefetch} title="새로고침" aria-label="새로고침" className="p-1.5 rounded-lg hover:bg-secondary text-muted-foreground">
          <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
        </button>
      </>}
    >
      <div className="overflow-x-auto">
      <div className="min-w-[720px]">
      <div className="grid gap-2 px-4 py-1.5 text-xs font-semibold text-muted-foreground border-b border-border bg-secondary/30" style={gridStyle}>
        <span>이름</span>
        {visibleCols.map((c) => <span key={c.key} className={c.key === 'age' ? 'text-right' : ''}>{c.label}</span>)}
        <span className="text-right pr-2">동작</span>
      </div>
      {isLoading ? (
        <RowsSkeleton />
      ) : isError ? (
        <div className="p-6 text-sm text-status-critical">조회 실패: {errMsg(error)}</div>
      ) : rows.length === 0 ? (
        <EmptyState compact title="노드가 없습니다." description="클러스터 API 가 노드를 하나도 반환하지 않았습니다." />
      ) : (
        rows.map((n) => {
          const ready = n.conditions.includes('Ready');
          const warn = n.conditions.filter((c) => c !== 'Ready');
          return (
            <div key={n.name} className="grid gap-2 px-4 py-1.5 text-sm border-b border-border/40 hover:bg-secondary/30 items-center" style={gridStyle}>
              <button onClick={() => onOpenDetail(n.name)} className="truncate font-medium text-left hover:text-primary flex items-center gap-1.5">
                {ready
                  ? <span role="img" aria-label="Ready" title="Ready"><CIRCLE_ICON.healthy className="w-3.5 h-3.5" /></span>
                  : <span role="img" aria-label="NotReady" title="NotReady"><CIRCLE_ICON.critical className="w-3.5 h-3.5" /></span>}
                <span className="truncate">{n.name}</span>
                {n.unschedulable && <span className="text-xs rounded px-1 bg-status-warning/15 text-status-warning">cordoned</span>}
              </button>
              {!isHidden('roles') && <span className="truncate text-muted-foreground">{n.roles.join(', ')}</span>}
              {!isHidden('version') && <span className="truncate text-muted-foreground">{n.version ?? '—'}</span>}
              {!isHidden('taints') && <span className="text-muted-foreground tabular-nums">{n.taints}</span>}
              {!isHidden('cpu') && <span className="truncate text-muted-foreground">{n.cpuUsage ? `${n.cpuUsage} / ` : ''}{n.cpuCapacity ?? '—'}</span>}
              {!isHidden('memory') && <span className="truncate text-muted-foreground">{n.memUsage ? `${n.memUsage} / ` : ''}{n.memCapacity ?? '—'}</span>}
              {!isHidden('age') && <span className="text-right text-muted-foreground tabular-nums">{age(n.ageSeconds)}</span>}
              <div className="flex items-center justify-end gap-1">
                {warn.length > 0 && <span className="inline-flex items-center gap-0.5 text-xs text-status-warning mr-1" title={warn.join(',')}>{warn.length}<CIRCLE_ICON.warning className="w-3 h-3" /></span>}
                <RoleGate allow={['admin', 'operator']}>
                  <IconBtn title={n.unschedulable ? 'uncordon' : 'cordon'} onClick={() => onCordon(n.name, !n.unschedulable)}>
                    {n.unschedulable ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Ban className="w-3.5 h-3.5" />}
                  </IconBtn>
                  <IconBtn title="drain" onClick={() => onDrain(n.name)}><Scaling className="w-3.5 h-3.5" /></IconBtn>
                </RoleGate>
              </div>
            </div>
          );
        })
      )}
      </div>
      </div>
    </MacCard>
  );
}

// ── Pods 패널 (Lens 식 컬럼 + 색표현) ─────────────────────────────────────────
export interface PodsPanelProps {
  clusterId: string;
  caps?: K8sResourceCapability;
  selectedNs: Set<string>;
  setSelectedNs: (s: Set<string>) => void;
  search: string;
  setSearch: (v: string) => void;
  onOpenDetail: (row: K8sPodRichRow) => void;
  onDelete: (kind: string, ns: string, name: string) => void;
  onTerminal: (ns: string, name: string) => void;
  hideNsSelector?: boolean;
  /** 카드 제목 — 기본 "파드". */
  title?: string;
}
/** 파드 목록 페이지 크기 — 첫 화면을 빨리 띄우고 나머지는 스크롤 시 continue 토큰으로 이어 받는다. */
const POD_PAGE_SIZE = 200;

export function PodsPanel(p: PodsPanelProps) {
  const { clusterId, selectedNs, setSelectedNs, search, setSearch } = p;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const nsArr = useMemo(() => [...selectedNs], [selectedNs]);
  const serverNs = nsArr.length === 1 ? nsArr[0] : undefined;
  // 'paged' 구분자: 무한 스크롤 캐시(pages 배열)는 NamespaceDashboardPanel 의 일반 목록 캐시와
  // 모양이 달라 같은 키를 쓰면 안 된다. 'k8s-mng-list' 접두사는 유지해 쓰기 후 무효화(reloadList)는 그대로.
  const podsKey = useMemo(
    () => ['k8s-mng-list', clusterId, 'pods', 'paged', serverNs ?? (nsArr.length > 1 ? 'multi' : 'all')],
    [clusterId, serverNs, nsArr.length],
  );
  const forceRef = useRef(false);
  const {
    data, isLoading, isError, error, isFetching, fetchNextPage, hasNextPage, isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: podsKey,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => {
      // 수동 새로고침은 첫 페이지만 서버 캐시를 건너뛴다(이어지는 페이지는 새 토큰으로 조회).
      const refresh = !pageParam && forceRef.current;
      if (!pageParam) forceRef.current = false;
      return (await k8sResourcesApi.richPods(clusterId, serverNs, { refresh, limit: POD_PAGE_SIZE, cont: pageParam })).data;
    },
    getNextPageParam: (last) => last.continueToken ?? undefined,
    enabled: !!clusterId,
  });
  // 새로고침: 쌓인 페이지를 버리고 첫 페이지부터(옛 continue 토큰 재사용 방지 — 410 만료 복구도 이 경로)
  const forceRefetch = () => {
    forceRef.current = true;
    void queryClient.resetQueries({ queryKey: podsKey, exact: true });
  };
  const loadMore = () => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  };
  const pages = data?.pages;
  const allItems = useMemo(() => (pages ?? []).flatMap((pg) => pg.items), [pages]);
  const lastPage = pages?.[pages.length - 1];
  const metricsAvailable = pages?.[0]?.metricsAvailable;
  const estimatedTotal = lastPage?.remainingCount != null ? allItems.length + lastPage.remainingCount : null;
  const filtered = useMemo(() => {
    let list = allItems;
    if (selectedNs.size > 1) list = list.filter((r) => r.namespace && selectedNs.has(r.namespace));
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter((r) => `${r.name} ${r.namespace ?? ''} ${r.phase} ${r.node ?? ''} ${r.controlledBy ?? ''}`.toLowerCase().includes(q));
  }, [allItems, search, selectedNs]);

  // 토글 가능 컬럼 (이름/상태/동작은 항상 표시)
  const PODS_TOGGLE_COLS: { key: string; label: string; width: string }[] = [
    { key: 'namespace', label: '네임스페이스', width: '110px' },
    { key: 'containers', label: '컨테이너', width: '90px' },
    { key: 'restarts', label: '재시작', width: '56px' },
    { key: 'cpu', label: 'CPU', width: '64px' },
    { key: 'mem', label: 'MEM', width: '70px' },
    { key: 'controlledBy', label: 'Controlled By', width: 'minmax(80px,1fr)' },
    { key: 'node', label: '노드', width: '110px' },
    { key: 'qos', label: 'QoS', width: '72px' },
    { key: 'age', label: 'Age', width: '50px' },
  ];
  const { hidden, toggle, isHidden } = useColumnPrefs('pods');
  const visibleCols = PODS_TOGGLE_COLS.filter((c) => !hidden.has(c.key));
  const gridStyle = {
    gridTemplateColumns: ['minmax(160px,1.6fr)', ...visibleCols.map((c) => c.width), '110px', '110px'].join(' '),
  };

  return (
    <MacCard
      title={p.title ?? '파드'}
      bodyPadding="p-0"
      actions={<>
        {!p.hideNsSelector && (
          <NamespaceMultiSelect clusterId={clusterId} selected={selectedNs} onChange={setSelectedNs} />
        )}
        <div className="relative">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="이름/노드/소유자 검색"
            className={cn(fieldClass, 'h-7 pl-7 pr-2 text-sm w-52')} />
        </div>
        <ColumnToggle columns={PODS_TOGGLE_COLS} hidden={hidden} onToggle={toggle} />
        <button onClick={forceRefetch} title="새로고침" aria-label="새로고침" className="p-1.5 rounded-lg hover:bg-secondary text-muted-foreground">
          <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
        </button>
      </>}
    >
      <div className="overflow-x-auto">
      <div className="min-w-[900px]">
      <div className="grid gap-2 px-4 py-1.5 text-xs font-semibold text-muted-foreground border-b border-border bg-secondary/30" style={gridStyle}>
        <span>이름</span>
        {visibleCols.map((c) => <span key={c.key} className={c.key === 'age' ? 'text-right' : ''}>{c.label}</span>)}
        <span>상태</span><span className="text-right pr-2">동작</span>
      </div>
      {isLoading ? (
        <RowsSkeleton rows={8} />
      ) : isError ? (
        <div className="p-6 text-sm text-status-critical">조회 실패: {errMsg(error)}</div>
      ) : filtered.length === 0 ? (
        <EmptyState compact title="표시할 파드가 없습니다." description="네임스페이스 필터나 검색어를 바꿔 보세요." />
      ) : (
        <Virtuoso
          style={{ height: '64vh' }}
          data={filtered}
          endReached={loadMore}
          itemContent={(_i, r) => {
            const ns = r.namespace || '-';
            return (
              <div className="grid gap-2 px-4 py-1.5 text-sm border-b border-border/40 hover:bg-secondary/30 items-center" style={gridStyle}>
                <button onClick={() => p.onOpenDetail(r)} className="truncate font-medium text-left hover:text-primary">{r.name}</button>
                {!isHidden('namespace') && <span className="truncate text-muted-foreground">{r.namespace ?? '—'}</span>}
                {!isHidden('containers') && (
                  <span className="flex items-center gap-0.5" title={r.containers.map((c) => `${c.name}: ${c.state}${c.reason ? ` (${c.reason})` : ''}`).join('\n')}>
                    {r.containers.slice(0, 12).map((c, j) => (
                      <span
                        key={j}
                        role="img"
                        aria-label={`${c.name}: ${CELL_LABEL[c.color]}${c.reason ? ` (${c.reason})` : ''}`}
                        className={`w-2.5 h-2.5 rounded-sm ${CELL_BG[c.color]}`}
                      />
                    ))}
                    <span className="ml-1 text-xs text-muted-foreground tabular-nums">{r.ready}</span>
                  </span>
                )}
                {!isHidden('restarts') && <span className={`tabular-nums ${r.restarts > 0 ? 'text-status-warning font-medium' : 'text-muted-foreground'}`}>{r.restarts}</span>}
                {!isHidden('cpu') && <span className="truncate text-muted-foreground tabular-nums">{r.cpuUsage ?? '—'}</span>}
                {!isHidden('mem') && <span className="truncate text-muted-foreground tabular-nums">{r.memUsage ?? '—'}</span>}
                {!isHidden('controlledBy') && <span className="truncate text-muted-foreground" title={r.controlledBy ?? ''}>{r.controlledBy ?? '—'}</span>}
                {!isHidden('node') && <span className="truncate text-muted-foreground" title={r.node ?? ''}>{r.node ?? '—'}</span>}
                {!isHidden('qos') && <span className="truncate text-muted-foreground">{r.qos ?? '—'}</span>}
                {!isHidden('age') && <span className="text-right text-muted-foreground tabular-nums">{age(r.ageSeconds)}</span>}
                <span className={`truncate font-medium ${STATUS_TEXT[r.statusColor]}`} title={r.phase}>
                  <span className={`inline-block w-1.5 h-1.5 rounded-full mr-1 ${CELL_BG[r.statusColor]}`} />{r.phase}
                </span>
                <div className="flex items-center justify-end gap-1">
                  {(r.warningCount ?? 0) > 0 && (
                    <span title={`Warning 이벤트 ${r.warningCount}건${r.warningReason ? ` · 최신: ${r.warningReason}` : ''}`}>
                      <CIRCLE_ICON.warning className="w-3.5 h-3.5" />
                    </span>
                  )}
                  <IconBtn
                    title="로그"
                    onClick={() => navigate(`${CLUSTER_BASE}/${clusterId}/logs?namespace=${encodeURIComponent(ns)}&pod=${encodeURIComponent(r.name)}`)}
                  >
                    <ScrollText className="w-3.5 h-3.5" />
                  </IconBtn>
                  <RoleGate allow={['admin', 'operator']}>
                    <IconBtn title="터미널" onClick={() => p.onTerminal(ns, r.name)}><Terminal className="w-3.5 h-3.5" /></IconBtn>
                    {p.caps?.deletable && (
                      <IconBtn title="삭제" danger onClick={() => p.onDelete('pods', ns, r.name)}><Trash2 className="w-3.5 h-3.5" /></IconBtn>
                    )}
                  </RoleGate>
                </div>
              </div>
            );
          }}
        />
      )}
      </div>
      </div>
      <div className="px-4 py-1.5 text-xs text-muted-foreground border-t border-border">
        {filtered.length}개 표시 · 불러온 파드 {allItems.length}개{estimatedTotal != null ? ` / 전체 약 ${estimatedTotal}개` : ''}
        {hasNextPage && (
          <>
            {' · '}
            <button
              onClick={loadMore}
              disabled={isFetchingNextPage}
              className="text-primary hover:underline disabled:opacity-60 disabled:no-underline"
            >
              {isFetchingNextPage ? '불러오는 중…' : `다음 ${POD_PAGE_SIZE}개 불러오기`}
            </button>
            {' (스크롤 끝에서 자동으로 이어짐 · 검색은 불러온 파드 기준)'}
          </>
        )}
        {metricsAvailable === false ? ' · metrics-server 없음(CPU/MEM 생략)' : ''} · 컨테이너 색칸: 초록=실행/정상, 노랑=대기/준비안됨, 빨강=오류, 회색=종료/대기
      </div>
    </MacCard>
  );
}
