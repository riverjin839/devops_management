// 노드 — K8s 클러스터 허브 ▸ 리소스 ▸ 노드(`/manager/clusters/:clusterId/nodes`, `/nodes` 는 허브로 redirect).
// 흩어진 노드 정보(K8S 상태 · 열린 알람 · 노드 에이전트 보고 · DC 위치 · 유지보수)를 노드 한 행/한 칸으로 모은다.
// 보기 2종: 표(조건으로 거르기) / 랙 지도(장애가 한 랙·홀에 몰렸는지). 유지보수 모드는 KM 패턴
// (`.claude/skills/km-patterns/modules/04-maintenance-mode.md`) — 판정은 계속, 알림·일괄 작업 대상만 바뀐다.
// 실행 버튼이 없는 조회·설정 화면이다(cordon·drain·SSH 는 기존 화면으로 연결).
import { useMemo, useState } from 'react';
import { RefreshCw, Server } from 'lucide-react';
import { useClusters } from '@/hooks/useCluster';
import { useK8sHub } from '@/lib/k8sHub';
import { pickParam, useUrlParams } from '@/hooks/useUrlParams';
import { useCanOperate } from '@/hooks/useCanOperate';
import {
  useEndMaintenance, useMaintenanceWindows, useNodeOverview, useRefreshNodeOverview,
} from '@/hooks/useNodeHub';
import {
  ClusterSidebar, ConfirmDialog, EmptyState, ErrorState, LoadingState, PageShell, SegTabs,
  SelectClusterEmptyState, useToast,
} from '@/components/common';
import { PageHeader } from '@/components/common/PageHeader';
import { MacCard } from '@/components/ui/MacCard';
import { Button } from '@/components/ui/button';
import {
  MaintenanceDialog, MaintenanceListCard, NodeDetailPanel, NodeRackMap, NodeRowMenu, NodeTable,
  matchesFlag, matchesQuery, roleOf, type FlagFilter, type RoleFilter,
} from '@/components/node-hub';
import { formatApiError, formatNumber } from '@/lib/utils';

const VIEWS = ['table', 'rack'] as const;
const ROLES = ['all', 'control-plane', 'worker', 'gpu'] as const;
const FLAGS: readonly FlagFilter[] = ['problem', 'maintenance', 'cordoned', 'agent'];

export function NodesPage() {
  const { data: clusters = [], isLoading: clustersLoading } = useClusters();
  const hub = useK8sHub();
  const [selectedCluster, setSelectedCluster] = useState('');
  const clusterId = hub ? hub.clusterId : (selectedCluster || clusters[0]?.id || '');
  const clusterName = clusters.find((c) => c.id === clusterId)?.name ?? '';
  const toast = useToast();
  const { canOperate, withHint } = useCanOperate(clusterId);

  const [params, setParams] = useUrlParams({ view: 'table', role: 'all', q: '', flags: '', node: '' });
  const view = pickParam(params.view, VIEWS, 'table');
  const role: RoleFilter = pickParam(params.role, ROLES, 'all');
  const flags = params.flags.split(',').filter((f): f is FlagFilter => (FLAGS as readonly string[]).includes(f));
  const toggleFlag = (f: FlagFilter) => {
    const next = flags.includes(f) ? flags.filter((x) => x !== f) : [...flags, f];
    setParams({ flags: next.join(',') });
  };

  const overviewQ = useNodeOverview(clusterId);
  const refresh = useRefreshNodeOverview(clusterId);
  const maintQ = useMaintenanceWindows(clusterId);
  const endM = useEndMaintenance(clusterId);

  const [dialogTarget, setDialogTarget] = useState<string | null>(null);
  const [endingId, setEndingId] = useState<string | null>(null);

  const data = overviewQ.data;
  const all = useMemo(() => data?.items ?? [], [data]);
  const rows = useMemo(() => all.filter((n) =>
    (role === 'all' || roleOf(n) === role) && matchesQuery(n, params.q) && flags.every((f) => matchesFlag(n, f)),
  ), [all, role, params.q, flags]);
  const roleCount = (r: RoleFilter) => (r === 'all' ? all.length : all.filter((n) => roleOf(n) === r).length);
  const selected = all.find((n) => n.name === params.node) ?? null;
  const maxHours = maintQ.data?.settings.maxHours ?? 72;
  const ending = maintQ.data?.items.find((w) => w.id === endingId) ?? null;
  const s = data?.summary;

  const onConfirmEnd = async () => {
    if (!endingId) return;
    try {
      await endM.mutateAsync(endingId);
      toast.success('유지보수를 끝냈습니다', '다음 알람부터 평소대로 알린다.');
      setEndingId(null);
    } catch (e) {
      toast.error('유지보수 종료 실패', formatApiError(e));
    }
  };

  const onRefresh = async () => {
    try {
      await refresh.mutateAsync();
    } catch (e) {
      toast.error('노드를 다시 읽지 못했습니다', formatApiError(e));
    }
  };

  const chip = (f: FlagFilter, label: string, count: number) => (
    <button key={f} type="button" aria-pressed={flags.includes(f)} onClick={() => toggleFlag(f)}
      className={`h-8 rounded-full border px-3 text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${flags.includes(f) ? 'border-primary bg-primary/10 text-primary-text font-medium' : 'border-border bg-card text-foreground hover:bg-secondary'}`}>
      {label} {formatNumber(count)}
    </button>
  );

  return (
    <div className="app-min-h-screen bg-background">
      <PageShell density="console" className="flex gap-3">
        <ClusterSidebar clusters={clusters} selectedId={clusterId || null} onSelect={(id) => setSelectedCluster(id ?? '')} iconOnly />
        <div className="flex-1 min-w-0 space-y-4">
          <PageHeader
            icon={Server}
            title="노드"
            hint="K8S 상태 · 열린 알람 · 노드 에이전트 보고 · DC 위치 · 유지보수를 노드 단위로 모아 본다."
            titleExtra={clusterName ? (
              <span className="text-sm text-muted-foreground">— <span className="font-medium text-foreground">{clusterName}</span></span>
            ) : undefined}
            actions={clusterId ? (
              <Button size="sm" variant="outline" className="rounded-xl" onClick={() => { void onRefresh(); }} disabled={refresh.isPending}
                title="K8S 목록 캐시를 건너뛰고 지금 다시 읽는다">
                <RefreshCw className={`mr-1 h-3.5 w-3.5 ${refresh.isPending ? 'animate-spin' : ''}`} aria-hidden="true" />다시 읽기
              </Button>
            ) : undefined}
          />

          {clustersLoading ? (
            <LoadingState />
          ) : !clusterId ? (
            <SelectClusterEmptyState />
          ) : overviewQ.isLoading ? (
            <LoadingState label="노드를 모으는 중…" />
          ) : overviewQ.isError || !data || !s ? (
            <ErrorState error={overviewQ.error} title="노드 정보를 불러오지 못했습니다" onRetry={() => { void overviewQ.refetch(); }} />
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                노드 {formatNumber(s.total)}개
                {s.critical > 0 && <> · 비정상 <strong className="text-status-critical">{formatNumber(s.critical)}</strong></>}
                {s.warning > 0 && <> · 경고 <strong className="text-status-warning">{formatNumber(s.warning)}</strong></>}
                {s.unknown > 0 && <> · 알 수 없음 {formatNumber(s.unknown)}</>}
                {' '}· 유지보수 중 {formatNumber(s.inMaintenance)} · cordon {formatNumber(s.cordoned)} · 에이전트 무응답 {formatNumber(s.agentOffline)}
                {data.cacheAgeSeconds !== null && data.cacheAgeSeconds !== undefined && <> · K8S 목록 {data.cacheAgeSeconds}초 전</>}
              </p>
              {/* 허브 안에서는 헤더의 클러스터 문제 배지(⚠)가 같은 내용을 보여 준다 — 화면 가운데 띠를 두지 않는다. */}
              {data.k8sError && !hub && (
                <div role="status" className="rounded-xl border border-status-warning/40 bg-status-warning/10 px-3 py-2 text-sm text-status-warning">
                  {data.k8sError} — DB 가 아는 노드(에이전트 · DC 장비)만 상태 &ldquo;알 수 없음&rdquo; 으로 보여준다.
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <label className="flex h-9 min-w-[220px] max-w-[320px] flex-1 items-center rounded-xl border border-border bg-card px-3">
                  <span className="sr-only">노드 검색</span>
                  <input type="search" value={params.q} onChange={(e) => setParams({ q: e.target.value })}
                    placeholder="노드명 · IP · 역할 (glob: lake-gpu-*)" className="w-full bg-transparent text-sm text-foreground outline-none" />
                </label>
                <SegTabs label="역할" value={role} onChange={(r) => setParams({ role: r })} options={[
                  ['all', `전체 ${roleCount('all')}`],
                  ['control-plane', `컨트롤 플레인 ${roleCount('control-plane')}`],
                  ['worker', `워커 ${roleCount('worker')}`],
                  ['gpu', `GPU ${roleCount('gpu')}`],
                ]} />
                {chip('problem', '비정상 · 경고', s.critical + s.warning + s.unknown)}
                {chip('maintenance', '유지보수 중', s.inMaintenance)}
                {chip('cordoned', 'cordon', s.cordoned)}
                {chip('agent', '에이전트 무응답 · 없음', s.agentOffline + s.agentMissing)}
                <span className="flex-1" />
                <SegTabs label="보기 방식" value={view} onChange={(v) => setParams({ view: v })} options={[
                  ['table', '표'],
                  ['rack', `랙 지도 (${formatNumber(s.located)}/${formatNumber(s.total)})`],
                ]} />
              </div>

              <div className="flex flex-wrap items-start gap-4">
                <div className="min-w-0 flex-[999_1_560px]">
                  <MacCard title={view === 'table' ? '노드 목록' : '랙 지도'} description={`${rows.length} / ${all.length}개 표시 · 정렬 = 상태 심각도 → 이름`}
                    bodyPadding={view === 'table' ? 'p-0' : 'p-4'}>
                    {all.length === 0 ? (
                      <EmptyState compact title="노드가 없습니다" description="K8S 에서 노드를 읽지 못했고, 이 클러스터로 보고한 에이전트나 연결된 DC 장비도 없다." />
                    ) : rows.length === 0 ? (
                      <EmptyState compact title="조건에 맞는 노드가 없습니다" description="검색어나 필터를 바꿔 보세요." />
                    ) : view === 'table' ? (
                      <NodeTable rows={rows} metricColumns={data?.metricColumns ?? []} selected={params.node} onSelect={(n) => setParams({ node: n })}
                        rowActions={(r) => (
                          <NodeRowMenu clusterId={clusterId} row={r} canOperate={canOperate} operateHint={withHint}
                            onStartMaintenance={(t) => setDialogTarget(t)} />
                        )} />
                    ) : (
                      <NodeRackMap rows={rows} selected={params.node} onSelect={(n) => setParams({ node: n })} />
                    )}
                  </MacCard>
                </div>
                <div className="min-w-0 flex-[1_1_320px] lg:max-w-[380px]">
                  <NodeDetailPanel clusterId={clusterId} node={selected} canOperate={canOperate} operateHint={withHint}
                    onStartMaintenance={(t) => setDialogTarget(t)} onEndMaintenance={(id) => setEndingId(id)} ending={endM.isPending} />
                </div>
              </div>

              <MaintenanceListCard items={maintQ.data?.items ?? []} canOperate={canOperate} operateHint={withHint}
                onEnd={(id) => setEndingId(id)} ending={endM.isPending} onStart={() => setDialogTarget('')} />
            </>
          )}
        </div>
      </PageShell>

      <MaintenanceDialog open={dialogTarget !== null} onClose={() => setDialogTarget(null)} clusterId={clusterId}
        clusterName={clusterName} nodes={all} initialTarget={dialogTarget ?? ''} maxHours={maxHours} />
      <ConfirmDialog
        open={endingId !== null}
        title="유지보수를 끝낼까요?"
        description={ending ? `${ending.scope === 'cluster' ? '클러스터 전체' : ending.target} — ${ending.reason}. 끝내면 다음 알람부터 평소대로 알린다.` : undefined}
        confirmLabel="종료"
        busy={endM.isPending}
        onConfirm={() => { void onConfirmEnd(); }}
        onCancel={() => setEndingId(null)}
      />
    </div>
  );
}
