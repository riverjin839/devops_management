import { Fragment, useState } from 'react';
import { EmptyState, ErrorState, InfoHint, LoadingState } from '@/components/common';
import { LevelIcon } from '@/components/manager/badges';
import { SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import type { K8sCompareItem, K8sCompareResponse } from '@/types';
import { ChangeDiff } from './ChangeDiff';

/** 결과 — 같으면 중립, 다름·없음·오류만 상태색. 문제 있는 클러스터가 먼저. */
const RESULT: Record<K8sCompareItem['state'], { label: (it: K8sCompareItem) => string; level: 'warning' | 'critical' | null; rank: number }> = {
  error: { label: (it) => it.error ?? '조회 실패', level: 'critical', rank: 0 },
  missing: { label: () => '없음', level: 'warning', rank: 1 },
  different: { label: (it) => `다름 ${it.diff.length}`, level: 'warning', rank: 2 },
  same: { label: () => '같음', level: null, rank: 3 },
};

/** 상세 서랍 「비교」 — 다른 클러스터의 같은 리소스와 맞댄다(이 클러스터 = 기준, diff 의 −). */
export function CompareView({ data, loading, error, onRetry }: {
  data: K8sCompareResponse | undefined; loading: boolean; error: unknown; onRetry: () => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  if (loading) return <LoadingState compact />;
  if (error) return <ErrorState error={error} onRetry={onRetry} />;
  if (!data?.supported) return <EmptyState compact title="비교하지 않는 종류" />;
  if (!data.items.length) return <EmptyState compact title="비교할 클러스터 없음" description="볼 수 있고 kubeconfig 가 있는 다른 클러스터가 없습니다." />;
  const items = [...data.items].sort((a, b) => RESULT[a.state].rank - RESULT[b.state].rank || a.clusterName.localeCompare(b.clusterName));
  return (
    <div className="max-h-[80vh] overflow-auto">
      <table className="w-full border-collapse text-sm">
        <thead className="sticky top-0">
          <tr>
            <th className={SHEET_TH}>클러스터</th>
            <th className={SHEET_TH}>
              <span className="inline-flex items-center gap-1">결과 <InfoHint text={`이 클러스터 기준. 클러스터가 정하는 값은 뺀다: ${data.ignored}${data.truncated ? ' · 앞 20개 클러스터만' : ''}`} /></span>
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((it) => {
            const r = RESULT[it.state];
            const expandable = it.diff.length > 0;
            const toggle = () => { if (expandable) setOpen(open === it.clusterId ? null : it.clusterId); };
            return (
              <Fragment key={it.clusterId}>
                <tr tabIndex={expandable ? 0 : undefined} aria-expanded={expandable ? open === it.clusterId : undefined} onClick={toggle}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } }}
                  className={expandable ? 'cursor-pointer hover:bg-secondary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring' : undefined}>
                  <td className={SHEET_TD}>{it.clusterName}</td>
                  <td className={SHEET_TD}>
                    <span className="inline-flex items-center gap-1.5">{r.level && <LevelIcon level={r.level} />}<span className="truncate">{r.label(it)}</span></span>
                  </td>
                </tr>
                {open === it.clusterId && (
                  <tr><td colSpan={2} className="border-b border-border p-2"><ChangeDiff diff={it.diff} /></td></tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
