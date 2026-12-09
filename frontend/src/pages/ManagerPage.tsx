// DevOps Manager 첫 화면(`/`, 옛 `/manager` 는 여기로 넘긴다) — 여러 클러스터를 한 화면에서. 로그인하면 여기로 온다. 왼쪽 클러스터 목록(운영 레벨별·문제 먼저),
// 왼쪽 아래 DevOps 관리 서비스(Jenkins·ArgoCD·Keycloak·Isilon NAS·Nexus), 오른쪽 차트(·서비스 매트릭스). 탭: 상태 / 모든 문제 / 구성 / AI 운영(K8S LLM OPS) / 라이프사이클(Day 0~3, 목업).
import { useState } from 'react';
import { Grid3x3, LayoutDashboard, RefreshCw } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { PageShell } from '@/components/common/PageShell';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState } from '@/components/common/EmptyState';
import { useAuthStore } from '@/stores/authStore';
import { useManagerDevops, useManagerOverview } from '@/hooks/useManager';
import { ManagerAiTab, ManagerCharts, ManagerClusterList, ManagerConfig, ManagerDevopsList, ManagerIssues, ManagerMatrix, ManagerMenuBar } from '@/components/manager';
import { useLlmOpsOverview } from '@/hooks/useLlmOps';
import { BTN, allIssues } from '@/components/manager/shared';
import { LifecycleTab } from '@/components/manager/lifecycle';

type Tab = 'status' | 'issues' | 'config' | 'ai' | 'lifecycle';
const TAB_IDS: readonly Tab[] = ['status', 'issues', 'config', 'ai', 'lifecycle'];

function CountBadge({ n, danger }: { n: number; danger?: boolean }) {
  if (!n) return null;
  return (
    <span className={cn('inline-grid h-[18px] min-w-[18px] place-items-center rounded-full px-1.5 text-xs font-semibold tabular-nums leading-none',
      danger ? 'bg-status-critical/15 text-status-critical' : 'bg-status-warning/15 text-status-warning')}>{n}</span>
  );
}

export function ManagerPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const q = useManagerOverview();
  const clusters = q.data?.clusters ?? [];
  const [params, setParams] = useSearchParams();
  const urlTab = params.get('tab') as Tab | null;
  const [tab, setTabState] = useState<Tab>(urlTab && TAB_IDS.includes(urlTab) ? urlTab : 'status');
  const setTab = (t: Tab) => {
    setTabState(t);
    const next = new URLSearchParams(params);
    if (t === 'status') next.delete('tab'); else next.set('tab', t);
    if (t !== 'ai') next.delete('report');
    setParams(next, { replace: true });
  };
  const ai = useLlmOpsOverview().data;
  const aiOpen = (ai?.clusters ?? []).reduce((a, c) => a + c.open, 0);
  const aiCritical = (ai?.clusters ?? []).some((c) => c.critical > 0);
  const [matrix, setMatrix] = useState(false);
  const dv = useManagerDevops();
  const issues = allIssues(clusters, dv.data?.items ?? []);
  const configN = clusters.reduce((a, c) => a + c.k8s.services.concat(c.os.services).filter((s) => s.driftNodes > 0).length, 0);

  const TABS: [Tab, string, number, boolean][] = [
    ['status', '상태', 0, false],
    ['issues', '모든 문제', issues.length, issues.some((i) => i.level === 'critical')],
    ['config', '구성', configN, false],
    ['ai', 'AI 운영', aiOpen, aiCritical],
    ['lifecycle', '라이프사이클', 0, false],
  ];

  return (
    <PageShell density="hub" className="flex flex-col gap-4">
      <PageHeader title="DevOps Manager" icon={LayoutDashboard}
        titleExtra={<ManagerMenuBar clusters={clusters} />}
        actions={(
          <>
            <button type="button" className={cn(BTN, matrix && 'border-primary/40 bg-primary/10 text-primary')} aria-pressed={matrix}
              onClick={() => { setMatrix((v) => !v); setTab('status'); }}>
              <Grid3x3 className="h-4 w-4" aria-hidden="true" />서비스 매트릭스
            </button>
            <button type="button" className={BTN} title="다시 읽기" aria-label="다시 읽기" disabled={q.isFetching}
              onClick={() => void qc.invalidateQueries({ queryKey: ['manager'] })}>
              <RefreshCw className={cn('h-4 w-4', q.isFetching && 'animate-spin')} aria-hidden="true" />
            </button>
          </>
        )} />

      <div role="tablist" aria-label="DevOps Manager 보기" className="flex gap-1 border-b border-border">
        {TABS.map(([id, label, n, danger]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={cn('hub-tab relative flex h-10 items-center gap-1.5 whitespace-nowrap rounded-t-xl px-3 text-sm transition-colors',
              'hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              'after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full',
              tab === id ? 'font-semibold text-primary after:bg-primary' : 'text-muted-foreground after:bg-transparent')}>
            {label}<CountBadge n={n} danger={danger} />
          </button>
        ))}
      </div>

      {tab === 'lifecycle' ? (
        <LifecycleTab />
      ) : q.isError ? (
        <EmptyState title="클러스터 상태를 읽지 못했습니다" action={{ label: '다시 시도', onClick: () => void q.refetch() }} />
      ) : q.isLoading ? (
        <div className="h-64 animate-pulse rounded-md bg-secondary" />
      ) : clusters.length === 0 ? (
        <EmptyState title="등록된 클러스터 없음" action={{ label: '클러스터 등록', onClick: () => navigate('/cluster-manage') }} />
      ) : tab === 'ai' ? (
        <ManagerAiTab />
      ) : tab === 'issues' ? (
        <ManagerIssues clusters={clusters} devops={dv.data?.items ?? []} />
      ) : tab === 'config' ? (
        <ManagerConfig clusters={clusters} />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(300px,400px)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-4">
            <ManagerClusterList clusters={clusters} />
            <ManagerDevopsList data={dv.data} clusters={clusters} isAdmin={isAdmin} />
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            {matrix && (
              <section aria-label="서비스 매트릭스" className="flex flex-col gap-2">
                <h2 className="text-sm font-semibold">서비스 매트릭스</h2>
                <ManagerMatrix clusters={clusters} />
              </section>
            )}
            <ManagerCharts isAdmin={isAdmin} />
          </div>
        </div>
      )}
    </PageShell>
  );
}
