import { Link } from 'react-router-dom';
import { KIND_LABEL } from '@/components/documents';
import type { AssistantStep } from '@/types';
import { cn } from '@/lib/utils';
import { SHEET_TD, SHEET_TH } from './shared';

/** 답 아래 「인용 문서」 시트 — docs_search 걸음이 찾은 문서. # 은 답의 근거 번호 [n] 과 같다. */
export function DocCitations({ steps }: { steps: AssistantStep[] | undefined }) {
  const rows = (steps ?? []).flatMap((s) => (s.status === 'ok' ? (s.docs ?? []).map((d) => ({ i: s.i, d })) : []));
  if (rows.length === 0) return null;
  return (
    <div className="text-xs">
      <p className="text-muted-foreground">인용 문서</p>
      <table className="mt-1 w-full border-collapse">
        <thead>
          <tr>
            <th className={cn(SHEET_TH, 'w-8 text-right')}>#</th>
            <th className={SHEET_TH}>제목</th>
            <th className={SHEET_TH}>종류</th>
            <th className={SHEET_TH}>위치</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ i, d }) => (
            <tr key={`${i}-${d.kind}-${d.id}-${d.heading ?? ''}`}>
              <td className={cn(SHEET_TD, 'text-right tabular-nums text-muted-foreground')}>{i}</td>
              <td className={SHEET_TD}>
                <Link to={`/documents/${d.kind}/${d.id}`} title={d.snippet}
                  className="rounded text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {d.title}
                </Link>
              </td>
              <td className={cn(SHEET_TD, 'text-muted-foreground')}>{KIND_LABEL[d.kind] ?? d.kind}</td>
              <td className={cn(SHEET_TD, 'text-muted-foreground')}>
                {[d.heading, d.lineRange && `L${d.lineRange[0]}–${d.lineRange[1]}`].filter(Boolean).join(' · ') || '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
