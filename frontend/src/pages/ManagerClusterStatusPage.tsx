// 클러스터 화면 ▸ 상태 탭(`/manager/clusters/:clusterId/status`, 2026-12-09) — 클러스터 화면의 기본 탭.
// DevOps Manager 첫 화면에서 클러스터 행을 펼쳐야 보이던 것(지금 문제·K8S 서비스·앱 서비스·노드 OS·점검)을
// 이 클러스터 것만 한 화면에 모은다. 맨 위 = 지금 문제. 새 API 없이 첫 화면 집계(`useManagerOverview`)를 이 클러스터로 거르고,
// 차트는 같은 차트 정의를 이 클러스터 선만 읽는다. 옛 노드 OS 화면(`/manager/os/:id`)은 `ManagerOsCard`(#os)로 들어왔다.
// 조회만 한다 — 실행 버튼이 없어 로그 패널이 없다(앱 서비스 등록은 기존 대화상자).
import { clusterHref } from '@/lib/clusterHref';
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { ChevronRight, ListChecks, Package, Plus, ShipWheel } from 'lucide-react';
import { EmptyState, ErrorState } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import { ChartPanel, ManagerAppDialog } from '@/components/manager';
import { LevelSr } from '@/components/manager/badges';
import { cn, parseUTC, formatNumber } from '@/lib/utils';
import { AppLine, OkFold, ServiceLine } from '@/components/manager/ManagerLines';
import { ManagerOsCard } from '@/components/manager/ManagerOsCard';
import { collectIssues, LEVEL_TEXT } from '@/components/manager/shared';
import { useK8sHub } from '@/lib/k8sHub';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useManagerCharts, useManagerOverview } from '@/hooks/useManager';
import { useAuthStore } from '@/stores/authStore';
import type { ManagerCluster } from '@/types';

const COUNT = 'text-xs tabular-nums text-muted-foreground';
const ROW = 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b border-border px-3 py-1.5 text-sm last:border-b-0 hover:bg-row-hover';
const MORE = 'flex items-center gap-1 px-3 py-1.5 text-xs text-muted-foreground hover:bg-secondary/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** 지금 문제 — 클러스터 문제 판정(`collectIssues`)을 이 클러스터만. */
function IssuesCard({ c }: { c: ManagerCluster }) {
  const rows = collectIssues([c]);
  return (
    <MacCard title="지금 문제" titleExtra={rows.length ? <span className={COUNT}>{rows.length}</span> : undefined} bodyPadding="p-0">
      {rows.length === 0 ? (
        <div className="px-3 py-2.5 text-sm text-muted-foreground">
          {['문제 없음', `K8S 서비스 ${c.k8s.services.length}`, `앱 서비스 ${c.apps.items.length}`, c.nodeCount != null && `노드 ${formatNumber(c.nodeCount)}`].filter(Boolean).join(' · ')}
        </div>
      ) : rows.map((r, i) => (
        <div key={i} className={ROW}>
          <span className="min-w-0 truncate" title={r.text}>
            <span className="font-semibold">{r.target}</span> <span className={LEVEL_TEXT[r.level] || 'text-muted-foreground'}>{r.text}</span><LevelSr level={r.level} />
          </span>
          <Link to={r.to} className="whitespace-nowrap text-xs text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">열기</Link>
        </div>
      ))}
    </MacCard>
  );
}

function K8sCard({ c }: { c: ManagerCluster }) {
  const [all, setAll] = useState(false);
  const bad = c.k8s.services.filter((s) => s.level !== 'ok');
  const okN = c.k8s.services.length - bad.length;
  return (
    <MacCard title="K8S 서비스" titleExtra={<span className={COUNT}>{c.k8s.services.length}</span>} bodyPadding="p-1">
      {c.k8s.services.length === 0 && <EmptyState compact title="K8S 서비스 정보 없음" />}
      {bad.map((s) => <ServiceLine key={s.key} clusterId={c.id} row={s} />)}
      {okN > 0 && (all
        ? <div className="mi-expand"><div>{c.k8s.services.filter((s) => s.level === 'ok').map((s) => <ServiceLine key={s.key} clusterId={c.id} row={s} />)}</div></div>
        : <OkFold n={okN} label="K8S" icon={ShipWheel} showLabel={false} onOpen={() => setAll(true)} />)}
    </MacCard>
  );
}

function AppsCard({ c, clusters }: { c: ManagerCluster; clusters: ManagerCluster[] }) {
  const [all, setAll] = useState(false);
  const [reg, setReg] = useState(false);
  const { canOperate, withHint } = useCanOperate(c.id);
  const apps = c.apps.items;
  const bad = apps.filter((a) => a.level !== 'ok');
  const label = `${c.name} 앱 서비스 등록`;
  return (
    <MacCard title="앱 서비스" titleExtra={<span className={COUNT}>{apps.length}</span>} bodyPadding="p-1"
      actions={(
        <button type="button" onClick={() => setReg(true)} disabled={!canOperate} title={withHint(label)} aria-label={label}
          className="inline-flex h-7 items-center gap-1 rounded-xl px-2 text-xs text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40">
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />등록
        </button>
      )}>
      {apps.length === 0 && <div className="px-1.5 py-1 text-xs text-muted-foreground">등록된 앱 서비스 없음</div>}
      {bad.map((a) => <AppLine key={a.id} row={a} />)}
      {apps.length > bad.length && (all
        ? <div className="mi-expand"><div>{apps.filter((a) => a.level === 'ok').map((a) => <AppLine key={a.id} row={a} />)}</div></div>
        : <OkFold n={apps.length - bad.length} label="앱" icon={Package} showLabel={false} onOpen={() => setAll(true)} />)}
      {reg && <ManagerAppDialog open clusters={clusters} clusterId={c.id} onClose={() => setReg(false)} />}
    </MacCard>
  );
}

function ChecksCard({ c }: { c: ManagerCluster }) {
  const probs = c.checks.problems;
  return (
    <MacCard title="점검" titleExtra={c.checks.total ? <span className={COUNT}>{formatNumber(c.checks.total)}</span> : undefined} bodyPadding="p-0">
      {probs.length === 0 ? (
        <div className="px-3 py-2.5 text-sm text-muted-foreground">{c.checks.status === 'none' ? '점검 결과 없음' : '문제 없음'}</div>
      ) : probs.map((p) => (
        <div key={p.name} className={ROW}>
          <span className={cn('truncate', p.status === 'critical' ? 'text-status-critical' : 'text-status-warning')} title={p.message ?? p.name}>{p.name}</span>
          <span className={COUNT}>{p.checkedAt ? parseUTC(p.checkedAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}</span>
        </div>
      ))}
      <Link to={clusterHref(c.id, 'inspector')} className={MORE}><ListChecks className="h-3.5 w-3.5" aria-hidden="true" />점검 항목<ChevronRight className="h-3.5 w-3.5" aria-hidden="true" /></Link>
    </MacCard>
  );
}

export function ManagerClusterStatusPage() {
  // 클러스터 화면 안에서는 허브가 고른 클러스터, 단독으로 열리면 URL 의 클러스터.
  const hub = useK8sHub();
  const { clusterId: routeId } = useParams<{ clusterId: string }>();
  const clusterId = hub?.clusterId || routeId || '';
  const location = useLocation();
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const overview = useManagerOverview();
  const [range, setRange] = useState('1h');
  const charts = useManagerCharts(range, !!clusterId, clusterId);
  const clusters = useMemo(() => overview.data?.clusters ?? [], [overview.data]);
  const c = clusters.find((x) => x.id === clusterId);

  // 옛 `/manager/os/:id`·첫 화면의 「노드 OS」 링크(`…/status#os`) — 노드 OS 카드로 스크롤.
  useEffect(() => {
    if (!c || location.hash !== '#os') return;
    document.getElementById('os')?.scrollIntoView({ block: 'start' });
  }, [c, location.hash]);

  if (overview.isError && !c) return <ErrorState error={overview.error} onRetry={() => { void overview.refetch(); }} />;
  if (!c) return <div className="h-64 animate-pulse rounded-xl bg-secondary" />;

  return (
    <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(320px,440px)]">
      <div className="flex min-w-0 flex-col gap-3">
        <IssuesCard c={c} />
        {c.hasKubeconfig ? (
          <>
            <div className="grid items-start gap-3 md:grid-cols-2">
              <K8sCard c={c} />
              <AppsCard c={c} clusters={clusters} />
            </div>
            <div id="os" className="scroll-mt-4"><ManagerOsCard clusterId={c.id} /></div>
          </>
        ) : (
          <EmptyState title="K8S 를 조회할 수 없습니다" description="kubeconfig 가 없는 클러스터입니다. 클러스터 관리에서 등록하면 K8S 서비스·앱 서비스·노드 OS 가 보입니다." />
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        <ChartPanel data={charts.data} isLoading={charts.isLoading} isError={charts.isError} range={range} onRange={setRange}
          isAdmin={isAdmin} scope="cluster" narrow />
        <ChecksCard c={c} />
      </div>
    </div>
  );
}
