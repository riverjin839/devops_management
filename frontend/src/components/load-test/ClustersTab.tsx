// K8S 구축 ▸ 부하 테스트 — 클러스터마다 테스트 종류별 마지막 판정, 그리고 합격 기준(`?view=criteria`).
import { Link } from 'react-router-dom';
import { EmptyState, ErrorState, LoadingState, SegTabs } from '@/components/common';
import { BTN } from '@/components/manager/shared';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useBenchClusters } from '@/hooks/useLoadTest';
import { buildHref } from '@/lib/clusterHref';
import { cn, formatRelativeTime } from '@/lib/utils';
import type { BenchClusterRow } from '@/types';
import { CriteriaTab } from './CriteriaTab';
import { ADMIN_HINT, clusterBench, isBadBench, verdictText } from './benchMeta';

const at = (c: BenchClusterRow) => c.tests.map((t) => t.last?.finishedAt ?? t.last?.createdAt ?? '').sort().at(-1) || null;
const RANK = { bad: 0, live: 1, none: 2, ok: 3 };

function Sheet() {
  const q = useBenchClusters();
  const { canOperate, withHint } = useCanOperate();
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <LoadingState />;
  const { kinds, items } = q.data;
  if (items.length === 0) return <EmptyState compact title="테스트할 클러스터 없음" description="구축을 마친 클러스터가 여기에 나옵니다" />;
  const rows = [...items].sort((a, b) => RANK[clusterBench(a).state] - RANK[clusterBench(b).state] || a.name.localeCompare(b.name));
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[980px] text-sm">
        <thead><tr><th scope="col" className={SHEET_TH}>클러스터</th>{kinds.map((k) => <th key={k.kind} scope="col" className={SHEET_TH} title={k.what}>{k.title}</th>)}
          <th scope="col" className={cn(SHEET_TH, 'text-right')}>시각</th><th scope="col" className={SHEET_TH}><span className="sr-only">동작</span></th></tr></thead>
        <tbody>{rows.map((c) => {
          const none = clusterBench(c).state === 'none';
          const last = at(c);
          // 운영레벨이 비어 막힌 것이면 정할 수 있는 화면으로 보낸다
          const unset = canOperate && !c.canRun && !c.operationLevel;
          const off = !canOperate || (!c.canRun && !unset);
          return (
            <tr key={c.clusterId}>
              <td className={SHEET_TD}><Link className="font-semibold text-primary hover:underline" to={buildHref(c.clusterId, '?tab=bench')}>{c.name}</Link></td>
              {none ? <td className={SHEET_TD} colSpan={kinds.length}><span className="font-semibold">테스트 안 함</span>{c.builtAt && <span className="text-muted-foreground"> · 구축 {formatRelativeTime(c.builtAt)}</span>}</td>
                : c.tests.map(({ kind, last: r }) => (
                  <td key={kind} className={SHEET_TD}>{r ? <Link className={cn('hover:underline', isBadBench(r) && 'font-semibold text-status-critical')} title={r.error ?? undefined} to={buildHref(c.clusterId, `?tab=bench&bench=${r.id}`)}>{verdictText(r)}</Link> : <span className="text-muted-foreground">—</span>}</td>
                ))}
              <td className={cn(SHEET_TD, 'text-right tabular-nums text-muted-foreground')}>{last ? formatRelativeTime(last) : '—'}</td>
              <td className={cn(SHEET_TD, 'text-right')}>{off ? <button type="button" className={BTN} disabled title={canOperate ? ADMIN_HINT : withHint('')} aria-label={`${c.name} 테스트`}>테스트</button>
                : <Link className={BTN} aria-label={`${c.name} 테스트`} to={buildHref(c.clusterId, unset ? '?tab=bench' : '?tab=bench&ask=suite')} title={unset ? '운영레벨을 정하면 테스트할 수 있습니다' : undefined}>테스트</Link>}</td>
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  );
}

export function ClustersTab({ view, onView }: { view: 'status' | 'criteria'; onView: (v: 'status' | 'criteria') => void }) {
  const seg = <SegTabs label="부하 테스트 보기" mode="tabs" value={view} onChange={onView} options={[['status', '현황'], ['criteria', '합격 기준']] as const} />;
  return view === 'criteria' ? <CriteriaTab titleExtra={seg} /> : <MacCard title="부하 테스트" titleExtra={seg} bodyPadding="p-0"><Sheet /></MacCard>;
}
