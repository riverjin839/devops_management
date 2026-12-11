// 「모든 문제」·「구성」 탭 — 클러스터 집계를 한 표로 편다. 열기 버튼은 그 문제를 다루는 화면으로.
import { Link } from 'react-router-dom';
import { EmptyState } from '@/components/common/EmptyState';
import type { ManagerCluster, ManagerDevopsRow } from '@/types';
import { LevelIcon } from './badges';
import { SERVICE_NAME, allIssues, serviceHref } from './shared';

const TH = 'whitespace-nowrap border-b border-border bg-secondary/60 px-3 py-2 text-left text-xs font-medium text-muted-foreground';
const TD = 'border-b border-border px-3 py-2 align-middle';
const GO = 'inline-flex h-7 items-center whitespace-nowrap rounded-xl border border-border bg-card px-3 text-xs hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function ManagerIssues({ clusters, devops = [] }: { clusters: ManagerCluster[]; devops?: ManagerDevopsRow[] }) {
  const rows = allIssues(clusters, devops);
  if (!rows.length) return <EmptyState title="문제 없음" />;
  return (
    <div className="overflow-x-auto rounded-md border border-border bg-card">
      <table className="w-full border-collapse text-sm">
        <thead><tr><th className={TH} aria-label="상태" /><th className={TH}>위치</th><th className={TH}>대상</th><th className={TH}>문제</th><th className={TH} aria-label="열기" /></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="hover:bg-secondary/40">
              <td className={`${TD} w-8`}><LevelIcon level={r.level} /></td>
              <td className={`${TD} whitespace-nowrap`}>{r.cluster}</td>
              <td className={`${TD} whitespace-nowrap`}>{r.target}</td>
              <td className={TD}>{r.text}</td>
              <td className={`${TD} w-16 text-right`}><Link to={r.to} className={GO}>열기</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ManagerConfig({ clusters }: { clusters: ManagerCluster[] }) {
  const rows = clusters.flatMap((c) => [...c.k8s.services, ...c.os.services]
    .filter((s) => s.driftNodes > 0)
    .map((s) => ({ c, s })));
  if (!rows.length) return <EmptyState title="기준과 다른 구성 없음" />;
  return (
    <div className="overflow-x-auto rounded-md border border-border bg-card">
      <table className="w-full border-collapse text-sm">
        <thead><tr><th className={TH}>클러스터</th><th className={TH}>서비스</th><th className={TH}>기준과 다른 노드</th><th className={TH}>사유</th><th className={TH} aria-label="열기" /></tr></thead>
        <tbody>
          {rows.map(({ c, s }) => (
            <tr key={`${c.id}-${s.key}`} className="hover:bg-secondary/40">
              <td className={`${TD} whitespace-nowrap`}>{c.name}</td>
              <td className={`${TD} whitespace-nowrap`}>{SERVICE_NAME[s.key] ?? s.key}</td>
              <td className={`${TD} tabular-nums text-status-warning`}>{s.driftNodes}</td>
              <td className={TD}>{s.reasons.join(' · ')}</td>
              <td className={`${TD} w-24 text-right`}><Link to={serviceHref(c.id, s.key)} className={GO}>서비스 구성</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
