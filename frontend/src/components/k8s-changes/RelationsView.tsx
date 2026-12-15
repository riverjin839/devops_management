import { Fragment } from 'react';
import { EmptyState, ErrorState, LoadingState } from '@/components/common';
import { LevelIcon } from '@/components/manager/badges';
import { SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import type { K8sRelationGroup, K8sRelationItem } from '@/types';
import { kindLabel, RELATION_LEVEL } from './shared';

/** 상세 서랍 「관계」 — 그룹(소유·파드·노출·설정…) 별 시트. 열 수 있는 종류는 이름을 누르면 그 리소스 서랍으로. */
export function RelationsView({ groups, loading, error, onRetry, canOpen, onOpen }: {
  groups: K8sRelationGroup[] | undefined;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  canOpen: (kind: string) => boolean;
  onOpen: (item: K8sRelationItem) => void;
}) {
  if (loading) return <LoadingState compact />;
  if (error) return <ErrorState error={error} onRetry={onRetry} />;
  if (!groups?.length) return <EmptyState compact title="관계 없음" />;
  return (
    <div className="max-h-[80vh] overflow-auto">
      <table className="w-full border-collapse text-sm">
        <thead className="sticky top-0">
          <tr>
            <th className={SHEET_TH}>관계</th>
            <th className={SHEET_TH} aria-label="상태" />
            <th className={SHEET_TH}>대상</th>
            <th className={SHEET_TH}>상태</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <Fragment key={g.key}>
              {g.items.map((it, i) => (
                <tr key={`${it.kind}/${it.name}/${i}`} className="hover:bg-secondary/40">
                  <td className={`${SHEET_TD} whitespace-nowrap text-muted-foreground`}>{i === 0 ? g.label : ''}</td>
                  <td className={`${SHEET_TD} w-6`}><LevelIcon level={RELATION_LEVEL[it.level]} className="h-2.5 w-2.5" /></td>
                  <td className={SHEET_TD}>
                    <span className="mr-1.5 text-xs text-muted-foreground">{kindLabel(it.kind)}</span>
                    {canOpen(it.kind) && it.name !== '—' ? (
                      <button type="button" onClick={() => onOpen(it)}
                        className="text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        {it.name}
                      </button>
                    ) : <span>{it.name}</span>}
                  </td>
                  <td className={`${SHEET_TD} whitespace-nowrap`} title={it.note || undefined}>
                    <span className={it.level === 'ok' ? 'text-muted-foreground' : 'text-foreground'}>{it.status}</span>
                    {it.note && <span className="ml-2 text-xs text-muted-foreground">{it.note}</span>}
                  </td>
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
