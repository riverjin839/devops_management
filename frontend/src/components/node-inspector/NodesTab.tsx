// 노드별 — 노드 × (실패·경고·수집 실패 수, 걸린 검사, 사실 출처). 문제 있는 노드가 먼저(서버 정렬).
import { cn, formatNumber } from '@/lib/utils';
import { SHEET_TH } from '@/components/ui/sheet';
import { EmptyState } from '@/components/common';
import type { InspectNodeRow } from '@/types';

function Count({ n, tone }: { n: number | null; tone: string }) {
  if (n === null) return <span className="text-muted-foreground">—</span>;
  return <span className={n > 0 ? tone : 'text-muted-foreground'}>{formatNumber(n)}</span>;
}

export function NodesTab({ rows }: { rows: InspectNodeRow[] }) {
  if (rows.length === 0) return <EmptyState compact title="노드 정보 없음"
    description="이 실행에 대상 노드가 없었습니다. 대상 노드 패턴과 유지보수 제외 여부를 확인하고 다시 실행하세요." />;
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <table className="w-full text-left text-sm">
        <thead className="sticky top-0 bg-card">
          <tr>
            <th className={SHEET_TH}>노드</th>
            <th className={cn(SHEET_TH, 'pl-0 pr-3')}>비교 묶음</th>
            <th className={cn(SHEET_TH, 'pl-0 pr-3 text-right')}>실패</th>
            <th className={cn(SHEET_TH, 'pl-0 pr-3 text-right')}>경고</th>
            <th className={cn(SHEET_TH, 'pl-0 pr-3 text-right')}>수집 실패</th>
            <th className={cn(SHEET_TH, 'pl-0 pr-3')}>걸린 검사</th>
            <th className={cn(SHEET_TH, 'pl-0 pr-3')}>사실 출처</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.node} className="border-t border-border">
              <td className="py-1.5 pl-3 pr-3 font-mono">{r.node}</td>
              <td className="py-1.5 pr-3 text-muted-foreground">{r.group ?? '—'}</td>
              <td className="py-1.5 pr-3 text-right tabular-nums"><Count n={r.fail} tone="text-status-critical font-medium" /></td>
              <td className="py-1.5 pr-3 text-right tabular-nums"><Count n={r.warn} tone="text-status-warning font-medium" /></td>
              <td className="py-1.5 pr-3 text-right tabular-nums"><Count n={r.error} tone="text-status-info font-medium" /></td>
              <td className="py-1.5 pr-3 font-mono text-xs">
                {r.skipped ? <span className="font-sans text-muted-foreground">제외 — {r.skipped}</span> : r.checks.join(', ') || <span className="text-muted-foreground">—</span>}
              </td>
              <td className="py-1.5 pr-3 text-xs text-muted-foreground">{r.sources.join(' · ') || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
