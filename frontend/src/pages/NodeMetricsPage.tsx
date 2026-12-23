// 노드 메트릭 — 노드 에이전트가 보고한 CPU·메모리·파일시스템·시스템 값과, 그 값을 만드는 명령·계산 정의.
// K8s 클러스터 허브 ▸ 노드 ▸ 메트릭 (`/manager/clusters/:clusterId/node-metrics?scope=status|health|metrics|sources|alerts|settings`).
// 정의는 공통이고, 클러스터마다 다른 값만 따로 둔다(D-321). 조회는 누구나, 고치기는 관리자만.
import { useState } from 'react';
import { Activity } from 'lucide-react';
import { useClusters } from '@/hooks/useCluster';
import { useNodeMetricClusterDefs, useNodeMetricDefinitions, useNodeMetricOverview, useResetNodeMetric } from '@/hooks/useNodeMetrics';
import { useK8sHub } from '@/lib/k8sHub';
import { pickParam, useUrlParams } from '@/hooks/useUrlParams';
import { useAuthStore } from '@/stores/authStore';
import { formatApiError } from '@/lib/utils';
import { ClusterSidebar, InfoHint, LoadingState, PageShell, SegTabs, SelectClusterEmptyState, useToast } from '@/components/common';
import { ErrorState } from '@/components/common/EmptyState';
import { PageHeader } from '@/components/common/PageHeader';
import { StatusTab } from '@/components/node-metrics/StatusTab';
import { MetricsTab } from '@/components/node-metrics/MetricsTab';
import { SourcesTab } from '@/components/node-metrics/SourcesTab';
import { AlertsTab } from '@/components/node-metrics/AlertsTab';
import { HealthTab } from '@/components/node-metrics/HealthTab';
import { SettingsTab } from '@/components/node-metrics/SettingsTab';
import type { MetricScope } from '@/components/node-metrics/metricScope';
import { NEW } from '@/components/node-metrics/newKey';

const SCOPES = ['status', 'health', 'metrics', 'sources', 'alerts', 'settings'] as const;

export function NodeMetricsPage() {
  const { data: clusters = [], isLoading } = useClusters();
  const hub = useK8sHub();
  const [picked, setPicked] = useState('');
  const clusterId = hub ? hub.clusterId : (picked || clusters[0]?.id || '');
  const clusterName = clusters.find((c) => c.id === clusterId)?.name ?? '';
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const [params, setParams] = useUrlParams({ scope: 'status', node: '', metric: '', source: '', hours: '24', defs: '' });
  const scope = pickParam(params.scope, SCOPES, 'status');
  const defsQ = useNodeMetricDefinitions();
  const ownQ = useNodeMetricClusterDefs(clusterId);
  const resetM = useResetNodeMetric();
  const toast = useToast();
  const nodes = (useNodeMetricOverview(clusterId).data?.nodes ?? []).filter((n) => n.receivedAt).map((n) => n.node);
  const node = nodes.includes(params.node) ? params.node : nodes[0] ?? '';
  const onNode = (n: string) => setParams({ node: n });
  const common = !clusterId || params.defs === 'common';
  const openMetric = (metric: string | null) => setParams({ scope: 'metrics', metric, source: null });
  const openSource = (source: string | null) => setParams({ scope: 'sources', source, metric: null });
  const base = defsQ.data;
  // 현황·상태는 늘 이 클러스터의 값으로 보고, 정의를 고치는 두 탭만 공통으로 바꿔 볼 수 있다
  const editing = scope === 'metrics' || scope === 'sources';
  const defs = !base || (editing && common) || !clusterId ? base : ownQ.data && { ...base, metrics: ownQ.data.metrics, sources: ownQ.data.sources };
  const failed = defsQ.isError ? defsQ : ownQ.isError ? ownQ : null;
  const metricScope: MetricScope = {
    common, off: common ? undefined : ownQ.data?.off, onChange: (v) => setParams({ defs: v }),
    onRestore: (kind, r) => resetM.mutate({ kind, key: r.key, clusterId }, { onError: (e) => toast.error(`${r.name} 되돌리기 실패`, formatApiError(e)) }),
  };
  return (
    <div className="app-min-h-screen bg-background">
      <PageShell density="console" className="flex gap-3">
        <ClusterSidebar clusters={clusters} selectedId={clusterId || null} onSelect={(id) => setPicked(id ?? '')} iconOnly />
        <div className="min-w-0 flex-1">
          <PageHeader className="mb-3" icon={Activity} title="노드 메트릭"
            titleExtra={<InfoHint text={'노드 에이전트가 주기마다 읽어 보낸 값입니다. 메트릭을 누르면 명령·원문·계산 과정이 보입니다.\n정의는 공통이고 클러스터마다 다르게 둘 수 있습니다. 관리자가 고칩니다.'} />}
            actions={(
              <SegTabs mode="tabs" size="md" label="노드 메트릭 보기" value={scope}
                onChange={(s) => setParams({ scope: s, metric: null, source: null })}
                options={[['status', '현황', '노드별 값·추이·과정'], ['health', '상태', '노드별 판정 이력·문제 기록'], ['metrics', '메트릭', '계산식·기준 — 추가·수정'],
                  ['sources', '명령', '노드에서 읽는 명령 — 추가·수정'], ['alerts', '알림', '판정 규칙·받는 사람'], ['settings', '설정', '주기·보관·에이전트']] as const} />
            )} />
          {failed ? <ErrorState error={failed.error} onRetry={() => void failed.refetch()} />
            : !defs || (isLoading && !clusterId) ? <LoadingState />
              : scope === 'metrics' ? <MetricsTab clusterId={clusterId} scope={metricScope} defs={defs} node={node} nodes={nodes} isAdmin={isAdmin} metric={params.metric} source={params.source}
                onMetric={openMetric} onNew={() => setParams({ defs: 'common', metric: NEW, source: null })} onNode={onNode} onSource={openSource} />
                : scope === 'sources' ? <SourcesTab clusterId={clusterId} scope={metricScope} defs={defs} node={node} nodes={nodes} isAdmin={isAdmin} source={params.source}
                  onSource={openSource} onNew={() => setParams({ defs: 'common', source: NEW, metric: null })} onNode={onNode} onMetric={openMetric}
                  onNewMetric={(source) => setParams({ defs: 'common', scope: 'metrics', metric: NEW, source })} />
                  : scope === 'alerts' ? <AlertsTab isAdmin={isAdmin} onMetrics={() => openMetric(null)} />
                  : scope === 'settings' ? <SettingsTab clusterId={clusterId} clusterName={clusterName} settings={defs.settings} isAdmin={isAdmin} />
                    : !clusterId ? <SelectClusterEmptyState />
                      : scope === 'health' ? <HealthTab clusterId={clusterId} node={params.node} hours={params.hours} onNode={(n) => setParams({ node: n })} onHours={(hours) => setParams({ hours })}
                        onMetric={(n, metric) => setParams({ scope: 'status', node: n, metric })} onAlerts={() => setParams({ scope: 'alerts' })} />
                      : <StatusTab clusterId={clusterId} defs={defs} node={params.node} metric={params.metric} onNode={onNode}
                        onMetric={(metric) => setParams({ metric })} onEdit={openMetric} />}
        </div>
      </PageShell>
    </div>
  );
}
