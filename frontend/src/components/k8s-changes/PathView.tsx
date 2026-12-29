import { Fragment } from 'react';
import { ChevronRight } from 'lucide-react';
import { EmptyState, ErrorState, InfoHint, LoadingState } from '@/components/common';
import { LevelSr } from '@/components/manager/badges';
import { LEVEL_TEXT, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { cn } from '@/lib/utils';
import type { K8sPathResponse, K8sPathResult } from '@/types';

/** 통과·참고는 중립, 실패·주의만 상태색. */
const RESULT: Record<K8sPathResult, { label: string; level: 'critical' | 'warning' | null }> = {
  fail: { label: '실패', level: 'critical' },
  warn: { label: '주의', level: 'warning' },
  info: { label: '참고', level: null },
  pass: { label: '통과', level: null },
};

/** 상세 서랍 「경로」 — Ingress·Service 에서 컨테이너 포트까지 구간별 판정(조회 전용). backend 마다 한 줄. */
export function PathView({ data, loading, error, onRetry }: {
  data: K8sPathResponse | undefined; loading: boolean; error: unknown; onRetry: () => void;
}) {
  if (loading) return <LoadingState compact />;
  if (error) return <ErrorState error={error} onRetry={onRetry} />;
  if (!data || data.error) return <EmptyState compact title={data?.error ?? '경로 없음'} />;
  return (
    <div className="max-h-[80vh] space-y-4 overflow-auto">
      {data.chains.map((c) => (
        <section key={`${c.route}/${c.service}/${c.port}`} aria-label={`${c.route || c.service} 경로`} className="space-y-2">
          <ol className="flex flex-wrap items-center gap-1.5 text-sm">
            {c.nodes.map((n, i) => {
              const lv = RESULT[n.result].level;
              return (
                <Fragment key={`${n.kind}-${i}`}>
                  {i > 0 && <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />}
                  <li className={cn('min-w-0 rounded-xl border px-2 py-1', n.result === 'fail' ? 'border-destructive' : 'border-border')}>
                    <span className="block text-xs text-muted-foreground">{n.kind}</span>
                    <span className={cn('font-mono text-xs', lv && LEVEL_TEXT[lv])}>{n.label}{lv && <LevelSr level={lv} />}</span>
                  </li>
                </Fragment>
              );
            })}
          </ol>
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                <th className={SHEET_TH}>구간</th>
                <th className={SHEET_TH}>
                  <span className="inline-flex items-center gap-1">결과 <InfoHint text="NetworkPolicy 는 허용 여부를 계산하지 않고 적용되는 정책만 알립니다." /></span>
                </th>
                <th className={SHEET_TH}>확인</th>
                <th className={SHEET_TH}>사유</th>
              </tr>
            </thead>
            <tbody>
              {c.hops.map((h) => {
                const r = RESULT[h.result];
                return (
                  <tr key={h.step}>
                    <td className={cn(SHEET_TD, 'whitespace-nowrap')}>{h.step}</td>
                    <td className={cn(SHEET_TD, 'whitespace-nowrap')}>
                      <span className={r.level ? LEVEL_TEXT[r.level] : 'text-muted-foreground'}>{r.label}</span>
                    </td>
                    <td className={cn(SHEET_TD, 'font-mono text-xs')}>{h.check}</td>
                    <td className={SHEET_TD}>{h.reason}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}
