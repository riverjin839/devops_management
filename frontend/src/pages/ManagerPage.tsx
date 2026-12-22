// K8S 운영(`/manager`, DevOps 홈 `/` 의 첫 바로가기) — 지역(ZONE) 목록 → 고른 지역(`?zone=`)의 클러스터. 지역이 하나면 바로 클러스터. 클러스터 시트
// (운영 레벨별·문제 먼저·정상 접기, 열 = K8S·노드 OS·앱·점검), 그 아래 「추이」 차트(실시간 갱신·접기). 탭: 상태 / 구성 / NIC(클러스터별 NIC 인벤토리).
// 「모든 문제」 탭은 뺐다(2026-12-19) — 문제는 상태 탭 클러스터 시트(문제 먼저)와 클러스터 화면 상태 탭에서 본다.
// AI 운영(K8S LLM OPS)과 DevOps 서비스 목록은 K8S 화면이 아니라 탭에서 뺐다(2026-12-17 목업) — 알림·설정 링크가 쓰는
// 숨김 주소 `?tab=ai`·`?tab=devops` 로만 열린다.
import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { PageShell } from '@/components/common/PageShell';
import { PageTabs } from '@/components/common/PageTabs';
import { EmptyState } from '@/components/common/EmptyState';
import { useAuthStore } from '@/stores/authStore';
import { useCheckMatrixGrid } from '@/hooks/useCheckMatrix';
import { useManagerDevops, useManagerOverview } from '@/hooks/useManager';
import { useZones } from '@/hooks/useZones';
import type { ManagerCluster } from '@/types';
import { CountBadge, ManagerAiTab, ManagerCharts, ManagerClusterSheet, ManagerConfig, ManagerDevopsList, ManagerNicTab, ZoneSheet, type ZoneStat } from '@/components/manager';
import { checkCell, worse } from '@/components/manager/checkCell';
import { BTN_ICON } from '@/components/manager/shared';

type Tab = 'status' | 'config' | 'nic' | 'ai' | 'devops';
const NO_CLUSTERS: ManagerCluster[] = [];
const TAB_IDS: readonly Tab[] = ['status', 'config', 'nic', 'ai', 'devops'];

export function ManagerPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const q = useManagerOverview();
  const clusters = q.data?.clusters ?? NO_CLUSTERS;
  const { groups, step, scoped } = useZones(clusters);
  const { data: grid } = useCheckMatrixGrid();
  const zoneStat = (list: ManagerCluster[]): ZoneStat => {
    const level = (c: ManagerCluster) => worse(c.level, checkCell(c, grid).level);
    return {
      bad: list.filter((c) => level(c) === 'critical').length,
      warn: list.filter((c) => level(c) === 'warning').length,
      problems: list.filter((c) => level(c) !== 'ok').map((c) => c.name),
      last: String(list.reduce((n, c) => n + (c.nodeCount ?? 0), 0)),
    };
  };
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
  const configN = scoped.reduce((a, c) => a + c.k8s.services.concat(c.os.services).filter((s) => s.driftNodes > 0).length, 0);

  return (
    <PageShell density="hub" className="flex flex-col gap-4">
      {/* 클러스터 셀렉트는 전역 상단바(ManagerClusterSelect)에 있다(2026-12-17) — 여기 제목은 화면 읽기용. 다시 읽기는 탭 행 오른쪽 — NIC 탭은 스스로 갱신해 두지 않는다. */}
      <h1 className="sr-only">K8S 운영</h1>

      <PageTabs<Tab> label="K8S 운영 보기" value={tab} onChange={setTab}
        tabs={[
          { id: 'status', label: '상태' },
          { id: 'config', label: <>구성<CountBadge n={configN} level="warning" /></> },
          { id: 'nic', label: 'NIC' },
        ]}
        actions={tab !== 'nic' && (
          <button type="button" className={cn(BTN_ICON, 'mb-1 shrink-0')} title="다시 읽기" aria-label="다시 읽기" disabled={q.isFetching}
            onClick={() => void qc.invalidateQueries({ queryKey: ['manager'] })}>
            <RefreshCw className={cn('h-4 w-4', q.isFetching && 'animate-spin')} aria-hidden="true" />
          </button>
        )} />

      {q.isError ? (
        <EmptyState title="클러스터 상태를 읽지 못했습니다" action={{ label: '다시 시도', onClick: () => void q.refetch() }} />
      ) : q.isLoading ? (
        <div className="h-64 animate-pulse rounded-xl bg-secondary" />
      ) : clusters.length === 0 ? (
        <EmptyState title="등록된 클러스터 없음" action={{ label: '클러스터 등록', onClick: () => navigate('/cluster-manage') }} />
      ) : tab === 'ai' ? (
        <ManagerAiTab />
      ) : tab === 'devops' ? (
        <ManagerDevopsList data={dv.data} clusters={clusters} isAdmin={isAdmin} />
      ) : tab === 'config' ? (
        <ManagerConfig clusters={scoped} />
      ) : tab === 'nic' ? (
        <ManagerNicTab clusters={scoped} />
      ) : step ? (
        <ZoneSheet mode="ops" groups={groups} stat={zoneStat} />
      ) : (
        <div className="flex flex-col gap-4">
          <ManagerClusterSheet clusters={scoped} />
          <ManagerCharts isAdmin={isAdmin} clusters={scoped} />
        </div>
      )}
    </PageShell>
  );
}
