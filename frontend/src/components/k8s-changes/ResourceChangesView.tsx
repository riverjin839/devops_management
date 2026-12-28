import { Fragment, useState } from 'react';
import { EmptyState, ErrorState, LoadingState } from '@/components/common';
import { SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { formatRelativeTime } from '@/lib/utils';
import type { K8sChange } from '@/types';
import { ChangeDiff } from './ChangeDiff';
import { ACTION_LABEL, shortTime } from './shared';

/** 상세 서랍 「변경」 — 이 리소스의 변경 이력. 행을 누르면 diff 를 펼친다(첫 행은 펼친 채). */
export function ResourceChangesView({ items, watched, loading, error, onRetry }: {
  items: K8sChange[] | undefined;
  watched: boolean;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  if (loading) return <LoadingState compact />;
  if (error) return <ErrorState error={error} onRetry={onRetry} />;
  if (!items?.length) {
    return <EmptyState compact title={watched ? '변경 없음' : '감시 안 하는 종류'}
      description={watched ? undefined : '「변경」 탭 설정에서 감시 종류에 넣으면 기록됩니다.'} />;
  }
  const current = open ?? items[0].id;
  return (
    <div className="max-h-[80vh] overflow-auto">
      <table className="w-full border-collapse text-sm">
        <thead className="sticky top-0">
          <tr><th className={SHEET_TH}>시각</th><th className={SHEET_TH}>변경</th><th className={SHEET_TH}>주체</th></tr>
        </thead>
        <tbody>
          {items.map((c) => (
            <Fragment key={c.id}>
              <tr tabIndex={0} aria-expanded={current === c.id} onClick={() => setOpen(current === c.id ? '' : c.id)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(current === c.id ? '' : c.id); } }}
                className="cursor-pointer hover:bg-secondary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                <td className={`${SHEET_TD} whitespace-nowrap tabular-nums`} title={formatRelativeTime(c.detectedAt)}>{shortTime(c.detectedAt)}</td>
                <td className={SHEET_TD}>{c.action === 'updated' ? c.summary : ACTION_LABEL[c.action]}</td>
                <td className={`${SHEET_TD} whitespace-nowrap text-muted-foreground`}>{c.manager ?? ''}</td>
              </tr>
              {current === c.id && c.diff.length > 0 && (
                <tr><td colSpan={3} className="border-b border-border p-2"><ChangeDiff diff={c.diff} /></td></tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
