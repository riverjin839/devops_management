// 버전 표 — 컴포넌트 × 버전 → 노드. 한 컴포넌트에 버전이 여럿이면 다수가 아닌 값만 경고색(정상은 중립색).
import { cn, formatNumber } from '@/lib/utils';
import { SHEET_TH } from '@/components/ui/sheet';
import { EmptyState } from '@/components/common';

const COMPONENTS: ReadonlyArray<readonly [string, string]> = [
  ['kubelet', 'kubelet'],
  ['containerd', '컨테이너 런타임'],
  ['kernel', '커널'],
  ['osImage', 'OS'],
  ['pepAgent', 'PEP 에이전트'],
];

export function VersionMatrixTab({ matrix }: { matrix: Record<string, Record<string, string[]>> }) {
  const present = COMPONENTS.filter(([k]) => matrix[k] && Object.keys(matrix[k]).length > 0);
  if (present.length === 0) return <EmptyState compact title="버전 정보 없음" />;
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <table className="w-full text-left text-sm">
        <thead className="sticky top-0 bg-card">
          <tr>
            <th className={SHEET_TH}>구성 요소</th>
            <th className={cn(SHEET_TH, 'pl-0 pr-3')}>버전</th>
            <th className={cn(SHEET_TH, 'pl-0 pr-3 text-right')}>노드 수</th>
            <th className={cn(SHEET_TH, 'pl-0 pr-3')}>노드</th>
          </tr>
        </thead>
        <tbody>
          {present.map(([key, label]) => {
            const entries = Object.entries(matrix[key]).sort((a, b) => b[1].length - a[1].length);
            const mixed = entries.length > 1;
            return entries.map(([ver, nodes], i) => {
              const minority = mixed && i > 0;
              return (
                <tr key={`${key}-${ver}`} className={i === 0 ? 'border-t border-border' : ''}>
                  <td className="py-1.5 pl-3 pr-3 text-muted-foreground">{i === 0 ? label : ''}</td>
                  <td className={`py-1.5 pr-3 font-mono ${minority ? 'text-status-warning' : 'text-foreground'}`}>{ver}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{formatNumber(nodes.length)}</td>
                  <td className="py-1.5 pr-3 font-mono text-xs text-muted-foreground">
                    {mixed ? nodes.join(', ') : '전체'}
                  </td>
                </tr>
              );
            });
          })}
        </tbody>
      </table>
    </div>
  );
}
