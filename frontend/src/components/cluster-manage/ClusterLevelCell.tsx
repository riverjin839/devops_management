// 상태 칸 — DevOps Manager 클러스터 목록과 같은 판정·같은 표시(레벨 글자 — 이상만 색, D-266 · 구성 문제, kubeconfig 없으면 「미등록」).
import { Link } from 'react-router-dom';
import { CLUSTER_BASE } from '@/lib/clusterHref';
import { cn } from '@/lib/utils';
import { ConfigBadge } from '@/components/manager/badges';
import { LEVEL_LABEL, LEVEL_TEXT } from '@/components/manager/shared';
import type { ManagerCluster, ManagerLevel } from '@/types';

export function ClusterLevelCell({ clusterId, mc, className }: { clusterId: string; mc: ManagerCluster | undefined; className?: string }) {
  const level: ManagerLevel = mc?.level ?? 'unknown';
  const reasons = mc?.problems.length ? mc.problems.join('\n') : LEVEL_LABEL[level];
  return (
    <span className={cn('inline-flex items-center gap-1', className)}>
      <Link to={`${CLUSTER_BASE}/${clusterId}/status`} title={reasons}
        className={cn('whitespace-nowrap rounded-xl px-1 text-xs hover:bg-secondary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', LEVEL_TEXT[level] || 'text-muted-foreground')}>
        {LEVEL_LABEL[level]}
      </Link>
      {mc && !mc.hasKubeconfig ? (
        <span className="whitespace-nowrap rounded-xl border border-border px-1.5 text-xs text-muted-foreground">미등록</span>
      ) : mc && <ConfigBadge n={mc.configIssues} />}
    </span>
  );
}
