// 클러스터별 정의(D-321) 공용 — 「이 클러스터 | 공통」 전환, 다른 값 표시, 이 클러스터에서 뺀 정의 되돌리기, GitLab 화면 링크.
import { formatNumber } from '@/lib/utils';
import { Link } from 'react-router-dom';
import { GitMerge, RotateCcw } from 'lucide-react';
import type { ClusterDefOff, ClusterDefScope } from '@/types';
import { useGitlabOverview } from '@/hooks/useGitlabSync';
import { clusterHref } from '@/lib/clusterHref';
import { SegTabs } from '@/components/common';
import { BTN } from '@/components/manager/shared';

export function DefScopeTabs({ clusterId, common, onChange }: { clusterId: string; common: boolean; onChange: (defs: 'common' | null) => void }) {
  const row = useGitlabOverview().data?.find((r) => r.clusterId === clusterId);
  const n = row ? row.out + row.in + row.both : 0;
  if (!clusterId) return null;
  return (
    <span className="flex items-center gap-1.5">
      <SegTabs label="정의 범위" value={common ? 'common' : 'cluster'} onChange={(v) => onChange(v === 'common' ? v : null)}
        options={[['cluster', '이 클러스터', '여기서 고치면 이 클러스터만 바뀝니다. 고치지 않은 값은 공통을 따라갑니다'], ['common', '공통', '모든 클러스터가 함께 쓰는 정의']] as const} />
      {row?.branch && !common && (
        <Link to={clusterHref(clusterId, 'gitlab')} className={BTN} title={`${row.branch}\n내보내기 ${row.out} · 가져오기 ${row.in} · 충돌 ${row.both}`} aria-label={`GitLab 변경 ${n}건`}>
          <GitMerge className="h-4 w-4" aria-hidden />{n > 0 && <span className="tabular-nums">{formatNumber(n)}</span>}
        </Link>
      )}
    </span>
  );
}

export function ScopeMark({ scope, by }: { scope: ClusterDefScope | undefined; by: string | null }) {
  if (!scope || scope === 'common') return null;
  const tip = scope === 'own' ? '이 클러스터에만 있는 정의' : '이 클러스터에서 공통과 다르게 고친 값이 있음';
  return <span className="ml-1.5 text-xs text-muted-foreground" title={by ? `${tip}\n${by}` : tip}>{scope === 'own' ? '전용' : '다름'}</span>;
}

export function OffBar({ rows, disabled, hint, onRestore }: { rows: ClusterDefOff[] | undefined; disabled: boolean; hint?: string; onRestore: (row: ClusterDefOff) => void }) {
  if (!rows?.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border px-3 py-1.5 text-sm">
      <span className="text-xs text-muted-foreground" title="공통에는 있지만 이 클러스터에서 뺀 정의">뺀 정의 {rows.length}</span>
      {rows.map((r) => (
        <button key={r.key} type="button" className="inline-flex h-6 items-center gap-1 rounded text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          disabled={disabled} title={hint ?? `${r.name} 공통값으로 되돌리기`} onClick={() => onRestore(r)}>
          <RotateCcw className="h-3.5 w-3.5" aria-hidden />{r.name}
        </button>
      ))}
    </div>
  );
}
