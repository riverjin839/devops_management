import { useEffect, useId, useState } from 'react';
import { PageHeader } from '@/components/common/PageHeader';
import { Activity, Database, RefreshCw, Terminal, Waves } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useClusters } from '@/hooks/useCluster';
import { useK8sHub } from '@/lib/k8sHub';
import { useTerminalEnvSync } from '@/hooks/useTerminalEnvSync';
import { useClusterStore } from '@/stores/clusterStore';
import { ClusterSidebar, ErrorState, SelectClusterEmptyState, PageShell } from '@/components/common';
import { useRunLog } from '@/hooks/useRunLog';
import { ciliumApi, type LogProps, type AgentsState, StatusStrip, CiliumDbgTab, MonitorTab, HubbleTab } from '@/components/cilium-trace';

// ── Page ────────────────────────────────────────────────────────────────────

type TabId = 'bpf' | 'exec' | 'monitor' | 'hubble';
/** 탭 → 패널. BPF 맵 조회와 직접 명령은 같은 에이전트 선택을 공유하므로 한 패널(한 컴포넌트)에서 모드만 바꾼다. */
type PanelId = 'dbg' | 'monitor' | 'hubble';
const panelOf = (t: TabId): PanelId => (t === 'bpf' || t === 'exec' ? 'dbg' : t);

const TABS: { id: TabId; label: string; icon: typeof Database }[] = [
  { id: 'bpf',     label: 'BPF 맵 조회',  icon: Database },
  { id: 'exec',    label: '직접 명령',    icon: Terminal },
  { id: 'monitor', label: 'Cilium 모니터', icon: Activity },
  { id: 'hubble',  label: 'Hubble 흐름',  icon: Waves },
];

export function CiliumTracePage() {
  const clustersQ = useClusters();
  const { clusters } = useClusterStore();
  const [localClusterId, setSelectedClusterId] = useState<string | null>(null);
  // K8s 클러스터 허브(D-240 3단계) 안에서는 허브가 고른 클러스터가 우선. 단독·아일랜드에선 로컬 선택.
  const hub = useK8sHub();
  const selectedClusterId = hub ? hub.clusterId : localClusterId;
  useEffect(() => {
    if (hub || localClusterId || clusters.length === 0) return;
    setSelectedClusterId(clusters[0].id);
  }, [hub, clusters, localClusterId]);
  // 선택 클러스터 운영등급 → 터미널 Appearance(개발/운영) 자동 적용.
  useTerminalEnvSync(clusters, selectedClusterId);
  const [tab, setTab] = useState<TabId>('bpf');
  // 한 번 연 패널은 탭을 옮겨도 마운트 상태로 둔다 — 모드별 결과·진행 중 스트림이 탭 전환으로 사라지지 않게(§12.6.1-3).
  const [visited, setVisited] = useState<Set<PanelId>>(() => new Set<PanelId>(['dbg']));
  const selectTab = (t: TabId) => {
    setTab(t);
    setVisited((prev) => (prev.has(panelOf(t)) ? prev : new Set(prev).add(panelOf(t))));
  };

  const cid = selectedClusterId ?? '';
  const pid = useId();
  const tabDomId = (t: TabId) => `${pid}-tab-${t}`;
  const panelDomId = (p: PanelId) => `${pid}-panel-${p}`;

  const statusQ = useQuery({
    queryKey: ['cilium', 'status', cid],
    queryFn: () => ciliumApi.status(cid),
    enabled: !!cid,
    staleTime: 30_000,
  });
  const { data: status, isLoading: statusLoading, refetch: refetchStatus } = statusQ;
  const agentsQ = useQuery({
    queryKey: ['cilium', 'agents', cid],
    queryFn: () => ciliumApi.agents(cid),
    enabled: !!cid,
    staleTime: 30_000,
  });

  const agents = agentsQ.data?.agents ?? [];
  // 에이전트 목록 실패(요청 실패 또는 서버가 돌려준 error)는 "agent 없음"이 아니라 사유로 보여준다(D-173).
  const agentsError: unknown = agentsQ.isError
    ? agentsQ.error
    : agentsQ.data?.error ? new Error(agentsQ.data.error) : null;
  const agentsState: AgentsState = {
    agents,
    error: agentsError,
    retry: () => { void agentsQ.refetch(); },
  };

  // 실행 수명주기 로그 — BPF 조회·직접 명령·프리셋 저장·내보내기·두 스트림이 함께 쓴다(동시 실행은 [제목] 으로 구분).
  const runLog = useRunLog();
  const logProps: LogProps = { runLog };

  const onTabKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const i = TABS.findIndex((t) => t.id === tab);
    const next = TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length].id;
    selectTab(next);
    document.getElementById(tabDomId(next))?.focus();
  };

  const activePanel = panelOf(tab);
  const hubbleStatusError = statusQ.isError ? statusQ.error : status?.error ? new Error(status.error) : null;

  return (
    <div className="app-min-h-screen bg-background flex">
      <ClusterSidebar
        clusters={clusters}
        selectedId={selectedClusterId}
        onSelect={setSelectedClusterId}
        allowAll={false}
        iconOnly
      />
      <PageShell density="console" className="space-y-3">
        {/* Header */}
        <PageHeader
          icon={Waves}
          title="Cilium BPF 추적"
          description="BPF 맵 조회 · 직접 명령 · Cilium 모니터 · Hubble 흐름"
          actions={
            <button
              type="button"
              onClick={() => refetchStatus()}
              disabled={statusLoading || !cid}
              className="h-8 px-3 text-sm font-semibold bg-secondary hover:bg-secondary/80 border border-border rounded-xl transition-colors flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${statusLoading ? 'animate-spin' : ''}`} aria-hidden />
              상태 새로고침
            </button>
          }
        />

        {/* Status strip */}
        {cid && (
          <StatusStrip
            status={status}
            loading={statusLoading}
            error={statusQ.isError ? statusQ.error : null}
            onRetry={() => { void refetchStatus(); }}
            agentCount={agents.length}
          />
        )}

        {/* Tabs */}
        <div role="tablist" aria-label="Cilium 추적 도구" className="flex items-center gap-0.5 bg-secondary rounded-xl p-0.5 w-fit max-w-full overflow-x-auto">
          {TABS.map((t) => {
            const Icon = t.icon;
            const selected = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                id={tabDomId(t.id)}
                aria-selected={selected}
                aria-controls={panelDomId(panelOf(t.id))}
                tabIndex={selected ? 0 : -1}
                onClick={() => selectTab(t.id)}
                onKeyDown={onTabKey}
                className={`px-3.5 py-1.5 text-sm font-medium rounded-xl flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  selected ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Tab body — 클러스터를 바꾸면 key 로 탭 상태를 새로 만든다: 이전 클러스터의 에이전트 파드·
            스트림·결과가 새 클러스터 경로로 이어지지 않게(스트림은 언마운트 정리에서 끊긴다). */}
        {clustersQ.isError && clusters.length === 0 ? (
          <ErrorState
            error={clustersQ.error}
            title="클러스터 목록을 불러오지 못했습니다"
            onRetry={() => { void clustersQ.refetch(); }}
          />
        ) : !cid ? (
          <SelectClusterEmptyState />
        ) : (
          <>
            <div role="tabpanel" id={panelDomId('dbg')} aria-labelledby={tabDomId(tab === 'exec' ? 'exec' : 'bpf')} hidden={activePanel !== 'dbg'}>
              <CiliumDbgTab key={cid} mode={tab === 'exec' ? 'exec' : 'bpf'} clusterId={cid} agentsState={agentsState} {...logProps} />
            </div>
            <div role="tabpanel" id={panelDomId('monitor')} aria-labelledby={tabDomId('monitor')} hidden={activePanel !== 'monitor'}>
              {visited.has('monitor') && <MonitorTab key={cid} clusterId={cid} agentsState={agentsState} {...logProps} />}
            </div>
            <div role="tabpanel" id={panelDomId('hubble')} aria-labelledby={tabDomId('hubble')} hidden={activePanel !== 'hubble'}>
              {visited.has('hubble') && (
                <HubbleTab
                  key={cid}
                  clusterId={cid}
                  statusLoading={statusLoading}
                  statusError={hubbleStatusError}
                  onRetryStatus={() => { void refetchStatus(); }}
                  hubbleInstalled={status?.hubbleRelayError ? undefined : status?.hubbleRelayInstalled}
                  {...logProps}
                />
              )}
            </div>
          </>
        )}
      </PageShell>
    </div>
  );
}
