// K8S(`/manager`, DevOps 홈 `/` 의 첫 바로가기) — 여러 클러스터를 한 화면에서. 클러스터 시트
// (운영 레벨별·문제 먼저·정상 접기, 열 = K8S·노드 OS·앱·점검), 그 아래 「추이」 차트(실시간 갱신·접기). 탭: 상태 / 모든 문제 / 구성 / NIC(클러스터별 NIC 인벤토리).
// AI 운영(K8S LLM OPS)과 DevOps 서비스 목록은 K8S 화면이 아니라 탭에서 뺐다(2026-12-17 목업) — 알림·설정 링크가 쓰는
// 숨김 주소 `?tab=ai`·`?tab=devops` 로만 열린다.
import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { PageShell } from '@/components/common/PageShell';
import { EmptyState } from '@/components/common/EmptyState';
import { useAuthStore } from '@/stores/authStore';
import { useManagerDevops, useManagerOverview } from '@/hooks/useManager';
import { CountBadge, ManagerAiTab, ManagerCharts, ManagerClusterSheet, ManagerConfig, ManagerDevopsList, ManagerIssues, ManagerNicTab } from '@/components/manager';
import { BTN, allIssues } from '@/components/manager/shared';

type Tab = 'status' | 'issues' | 'config' | 'nic' | 'ai' | 'devops';
const TAB_IDS: readonly Tab[] = ['status', 'issues', 'config', 'nic', 'ai', 'devops'];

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
    if (t !== 'nic') next.delete('cluster');
    setParams(next, { replace: true });
  };
  const dv = useManagerDevops();
  const issues = allIssues(clusters, dv.data?.items ?? []);
  const configN = clusters.reduce((a, c) => a + c.k8s.services.concat(c.os.services).filter((s) => s.driftNodes > 0).length, 0);

  const TABS: [Tab, string, number, boolean][] = [
    ['status', '상태', 0, false],
    ['issues', '모든 문제', issues.length, issues.some((i) => i.level === 'critical')],
    ['config', '구성', configN, false],
    ['nic', 'NIC', 0, false],
  ];

  return (
    <PageShell density="hub" className="flex flex-col gap-4">
      {/* 클러스터 셀렉트는 전역 상단바(ManagerClusterSelect)에 있다(2026-12-17) — 여기 제목은 화면 읽기용. 다시 읽기는 탭 행 오른쪽. */}
      <h1 className="sr-only">K8S</h1>

      <div className="flex items-end gap-2 border-b border-border">
        <div role="tablist" aria-label="K8S 보기" className="flex min-w-0 flex-1 flex-wrap gap-1">
          {TABS.map(([id, label, n, danger]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
              className={cn('hub-tab relative flex h-10 items-center gap-1.5 whitespace-nowrap rounded-t-xl px-3 text-sm transition-colors',
                'hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                'after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full',
                tab === id ? 'font-semibold text-primary after:bg-primary' : 'text-muted-foreground after:bg-transparent')}>
              {label}<CountBadge n={n} level={danger ? 'critical' : 'warning'} />
            </button>
          ))}
        </div>
        <button type="button" className={cn(BTN, 'mb-1 shrink-0')} title="다시 읽기" aria-label="다시 읽기" disabled={q.isFetching}
          onClick={() => void qc.invalidateQueries({ queryKey: ['manager'] })}>
          <RefreshCw className={cn('h-4 w-4', q.isFetching && 'animate-spin')} aria-hidden="true" />
        </button>
      </div>

      {q.isError ? (
        <EmptyState title="클러스터 상태를 읽지 못했습니다" action={{ label: '다시 시도', onClick: () => void q.refetch() }} />
      ) : q.isLoading ? (
        <div className="h-64 animate-pulse rounded-md bg-secondary" />
      ) : clusters.length === 0 ? (
        <EmptyState title="등록된 클러스터 없음" action={{ label: '클러스터 등록', onClick: () => navigate('/cluster-manage') }} />
      ) : tab === 'ai' ? (
        <ManagerAiTab />
      ) : tab === 'devops' ? (
        <ManagerDevopsList data={dv.data} clusters={clusters} isAdmin={isAdmin} />
      ) : tab === 'issues' ? (
        <ManagerIssues clusters={clusters} devops={dv.data?.items ?? []} />
      ) : tab === 'config' ? (
        <ManagerConfig clusters={clusters} />
      ) : tab === 'nic' ? (
        <ManagerNicTab clusters={clusters} />
      ) : (
        <div className="flex flex-col gap-4">
          <ManagerClusterSheet clusters={clusters} />
          <ManagerCharts isAdmin={isAdmin} clusters={clusters} />
        </div>
      )}
    </PageShell>
  );
}
