import { useNavigate, Link } from 'react-router-dom';
import { cn, formatNumber } from '@/lib/utils';
import { ALL_ZONES, zoneHref } from '@/lib/zones';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';

export interface ZoneStat {
  /** 위험 클러스터 수 */
  bad: number;
  warn: number;
  /** 상태를 읽지 못한 클러스터 수 */
  unknown: number;
  /** 문제 클러스터 이름 */
  problems: string[];
  nodes: number;
}

const NUM = cn(SHEET_TD, 'text-right tabular-nums');
const TH_NUM = cn(SHEET_TH, 'text-right');

/** 지역 목록 — 문제 많은 지역 먼저, 맨 아래 전체. 행을 누르면 그 지역의 클러스터 목록. */
export function ZoneSheet<T>({ groups, stat }: { groups: [string, T[]][]; stat: (clusters: T[]) => ZoneStat }) {
  const navigate = useNavigate();
  const rows = groups.map(([zone, list]) => ({ key: zone, label: zone, count: list.length, ...stat(list) }))
    .sort((a, b) => b.bad - a.bad || b.warn - a.warn || b.problems.length - a.problems.length);
  const everything = groups.flatMap(([, list]) => list);
  const total = { key: ALL_ZONES, label: '전체', count: everything.length, ...stat(everything) };
  return (
    <MacCard title="지역" titleExtra={<span className="text-xs tabular-nums text-muted-foreground">{rows.length}</span>} bodyPadding="p-0">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] table-fixed text-sm">
          <colgroup><col className="w-[18%]" /><col className="w-24" /><col className="w-20" /><col className="w-20" /><col className="w-20" /><col className="w-24" /><col /></colgroup>
          <thead>
            <tr>
              <th scope="col" className={SHEET_TH}>지역</th>
              <th scope="col" className={TH_NUM}>클러스터</th>
              <th scope="col" className={TH_NUM}>노드</th>
              <th scope="col" className={TH_NUM}>위험</th>
              <th scope="col" className={TH_NUM}>경고</th>
              <th scope="col" className={TH_NUM} title="kubeconfig 미등록이나 조회 실패로 상태를 읽지 못한 클러스터">알 수 없음</th>
              <th scope="col" className={SHEET_TH}>문제 클러스터</th>
            </tr>
          </thead>
          <tbody>
            {[...rows, total].map((r) => {
              const to = zoneHref('ops', r.key);
              const problems = r === total ? '' : r.problems.join(' · ');
              return (
                <tr key={r.key} className="cursor-pointer hover:bg-row-hover" onClick={() => navigate(to)}>
                  <td className={cn(SHEET_TD, 'truncate')}>
                    <Link to={to} className="font-semibold text-primary hover:underline" onClick={(e) => e.stopPropagation()}>{r.label}</Link>
                  </td>
                  <td className={NUM}>{r.count}</td>
                  <td className={NUM}>{formatNumber(r.nodes)}</td>
                  <td className={cn(NUM, r.bad ? 'text-status-critical' : 'text-muted-foreground')}>{r.bad}</td>
                  <td className={cn(NUM, r.warn ? 'text-status-warning' : 'text-muted-foreground')}>{r.warn}</td>
                  <td className={cn(NUM, !r.unknown && 'text-muted-foreground')}>{r.unknown}</td>
                  <td className={cn(SHEET_TD, 'truncate text-muted-foreground')} title={problems || undefined}>{r === total ? '' : problems || '정상'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </MacCard>
  );
}
