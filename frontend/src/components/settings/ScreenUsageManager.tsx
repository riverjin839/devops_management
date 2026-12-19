/**
 * 사용 현황 — 화면별 방문 수·사용자 수(admin). 메뉴 화면은 방문이 없어도 0 으로 보여
 * 「아무도 안 여는 화면」을 바로 찾게 한다. v2 정리의 근거(docs/03-analysis/v2-reset-2026-12.md).
 */
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import { MacCard } from '@/components/ui/MacCard';
import { InfoHint } from '@/components/common/InfoHint';
import { NAV_MAP } from '@/components/layout/navConfig';
import { usageApi } from '@/services/api';
import { cn, formatApiError, formatRelativeTime } from '@/lib/utils';

const PERIODS = [7, 14, 30, 90] as const;

export function ScreenUsageManager() {
  const [days, setDays] = useState<number>(14);
  const { data, error, isLoading } = useQuery({
    queryKey: ['usage-screens', days],
    queryFn: async () => (await usageApi.screens(days)).data,
  });

  const rows = useMemo(() => {
    const byScreen = new Map((data ?? []).map((r) => [r.screen, r]));
    const screens = new Set([...Object.keys(NAV_MAP), ...byScreen.keys()]);
    return [...screens]
      .map((screen) => {
        const r = byScreen.get(screen);
        return { screen, label: NAV_MAP[screen]?.defaultLabel ?? screen, visits: r?.visits ?? 0, users: r?.users ?? 0, last: r?.lastVisitedAt };
      })
      .sort((a, b) => b.visits - a.visits || a.label.localeCompare(b.label, 'ko'));
  }, [data]);
  const unused = rows.filter((r) => r.visits === 0).length;

  return (
    <MacCard
      title="사용 현황"
      actions={(
        <div className="flex gap-1" role="group" aria-label="기간">
          {PERIODS.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDays(d)}
              aria-pressed={days === d}
              className={cn('h-7 px-2 rounded-xl text-sm', days === d ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:bg-secondary')}
            >
              {d}일
            </button>
          ))}
        </div>
      )}
    >
      {error ? (
        <p className="text-sm text-status-critical">{formatApiError(error)}</p>
      ) : (
        <>
          <p className="flex items-center gap-1 text-sm text-muted-foreground mb-2 tabular-nums">
            {isLoading ? '불러오는 중' : `${rows.length}개 화면 · 방문 0: ${unused}개`}
            <InfoHint text="화면을 열 때마다 1회 기록한다. 상세 화면은 목록 화면으로 묶인다." />
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-muted-foreground text-left">
                <tr className="border-b border-border">
                  <th className="py-1.5 pr-2">화면</th>
                  <th className="py-1.5 pr-2">경로</th>
                  <th className="py-1.5 pr-2 text-right">방문</th>
                  <th className="py-1.5 pr-2 text-right">사용자</th>
                  <th className="py-1.5 pl-4 pr-2">마지막</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.screen} className={cn('border-b border-border/60', r.visits === 0 && 'text-muted-foreground')}>
                    <td className="py-1.5 pr-2">{r.label}</td>
                    <td className="py-1.5 pr-2 font-mono text-xs">{r.screen}</td>
                    <td className="py-1.5 pr-2 text-right tabular-nums">{r.visits}</td>
                    <td className="py-1.5 pr-2 text-right tabular-nums">{r.users}</td>
                    <td className="py-1.5 pl-4 pr-2">{r.last ? formatRelativeTime(r.last) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </MacCard>
  );
}
