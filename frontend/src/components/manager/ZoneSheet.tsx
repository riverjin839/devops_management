import { useNavigate, Link } from 'react-router-dom';
import { cn } from '@/lib/utils';
import type { ClusterMode } from '@/lib/clusterHref';
import { ALL_ZONES, zoneHref } from '@/lib/zones';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';

export interface ZoneStat {
  /** 운영 = 위험 클러스터 수, 점검 = 실패 항목 수 */
  bad: number;
  warn: number;
  /** 문제 클러스터 이름 */
  problems: string[];
  /** 마지막 열 — 운영 = 노드 수, 점검 = 최근 점검 */
  last: string;
}

const HEAD: Record<ClusterMode, { bad: string; last: string }> = {
  ops: { bad: '위험', last: '노드' },
  check: { bad: '실패', last: '최근 점검' },
};
const NUM = cn(SHEET_TD, 'text-right tabular-nums');
const TH_NUM = cn(SHEET_TH, 'text-right');

/** 지역 목록 — 문제 많은 지역 먼저, 맨 아래 전체. 행을 누르면 그 지역의 클러스터 목록. */
export function ZoneSheet<T>({ mode, groups, stat }: { mode: ClusterMode; groups: [string, T[]][]; stat: (clusters: T[]) => ZoneStat }) {
  const navigate = useNavigate();
  const rows = groups.map(([zone, list]) => ({ key: zone, label: zone, count: list.length, ...stat(list) }))
    .sort((a, b) => b.bad - a.bad || b.warn - a.warn || b.problems.length - a.problems.length);
  const everything = groups.flatMap(([, list]) => list);
  const total = { key: ALL_ZONES, label: '전체', count: everything.length, ...stat(everything) };
  const head = HEAD[mode];
  return (
    <MacCard title="지역" titleExtra={<span className="text-xs tabular-nums text-muted-foreground">{rows.length}</span>} bodyPadding="p-0">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] table-fixed text-sm">
          <colgroup><col className="w-[18%]" /><col className="w-24" /><col className="w-20" /><col className="w-20" /><col /><col className="w-32" /></colgroup>
          <thead>
            <tr>
              <th scope="col" className={SHEET_TH}>지역</th>
              <th scope="col" className={TH_NUM}>클러스터</th>
              <th scope="col" className={TH_NUM}>{head.bad}</th>
              <th scope="col" className={TH_NUM}>경고</th>
              <th scope="col" className={SHEET_TH}>문제 클러스터</th>
              <th scope="col" className={TH_NUM}>{head.last}</th>
            </tr>
          </thead>
          <tbody>
            {[...rows, total].map((r) => {
              const to = zoneHref(mode, r.key);
              const problems = r === total ? '' : r.problems.join(' · ');
              return (
                <tr key={r.key} className="cursor-pointer hover:bg-secondary/60" onClick={() => navigate(to)}>
                  <td className={cn(SHEET_TD, 'truncate')}>
                    <Link to={to} className="font-semibold text-primary hover:underline" onClick={(e) => e.stopPropagation()}>{r.label}</Link>
                  </td>
                  <td className={NUM}>{r.count}</td>
                  <td className={cn(NUM, r.bad ? 'text-status-critical' : 'text-muted-foreground')}>{r.bad}</td>
                  <td className={cn(NUM, r.warn ? 'text-status-warning' : 'text-muted-foreground')}>{r.warn}</td>
                  <td className={cn(SHEET_TD, 'truncate text-muted-foreground')} title={problems || undefined}>{r === total ? '' : problems || '정상'}</td>
                  <td className={NUM}>{r.last}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </MacCard>
  );
}
