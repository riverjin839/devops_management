/* eslint-disable react-refresh/only-export-components */
import type { LabelPair } from '@/types';
import { parseUTC } from '@/lib/utils';

export function formatTime(iso?: string | null): string {
  if (!iso) return '—';
  try {
    return parseUTC(iso).toLocaleString('ko-KR', {
      month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
  } catch {
    return iso;
  }
}

/** 확장 행에서 라벨을 2열 표로. */
export function LabelTable({ title, pairs }: { title: string; pairs: LabelPair[] }) {
  if (pairs.length === 0) return null;
  return (
    <div className="min-w-0">
      <div className="text-xs font-semibold text-muted-foreground mb-1">{title}</div>
      <table className="w-full text-xs">
        <tbody>
          {pairs.map((pair) => (
            <tr key={pair.k} className="align-top">
              <td className="pr-3 py-0.5 font-mono text-muted-foreground whitespace-nowrap">{pair.k}</td>
              <td className="py-0.5 font-mono break-all">{pair.v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const TH = 'text-left py-2 px-3 font-medium text-xs text-muted-foreground whitespace-nowrap';
export const TD = 'py-2 px-3 align-middle';
export const ROW = 'border-t border-border hover:bg-muted/20 transition-colors';
