// 상태 칸 — DevOps Manager 클러스터 목록과 같은 판정·같은 표시(상태 원 · 열린 알람 · 구성 문제, kubeconfig 없으면 「미등록」).
import { Link } from 'react-router-dom';
import { CLUSTER_BASE } from '@/lib/clusterHref';
import { cn } from '@/lib/utils';
import { AlarmBadge, ConfigBadge, LevelIcon } from '@/components/manager/badges';
import { LEVEL_LABEL, alarmHref } from '@/components/manager/shared';
import type { ManagerCluster, ManagerLevel } from '@/types';

export function ClusterLevelCell({ clusterId, mc, className }: { clusterId: string; mc: ManagerCluster | undefined; className?: string }) {
  const level: ManagerLevel = mc?.level ?? 'unknown';
  const reasons = mc?.problems.length ? mc.problems.join('\n') : LEVEL_LABEL[level];
  return (
    <span className={cn('inline-flex items-center gap-1', className)}>
      <Link to={`${CLUSTER_BASE}/${clusterId}/status`} title={reasons} aria-label={`상태 ${LEVEL_LABEL[level]}`}
        className="grid h-6 w-6 place-items-center rounded-md hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <LevelIcon level={level} />
      </Link>
      {mc && !mc.hasKubeconfig ? (
        <span className="whitespace-nowrap rounded-md border border-border px-1.5 text-xs text-muted-foreground">미등록</span>
      ) : mc && (
        <>
          {mc.alarms.critical + mc.alarms.warning > 0 && (
            <Link to={alarmHref(clusterId)} aria-label={`${mc.name} 알람 인박스`}
              className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <AlarmBadge critical={mc.alarms.critical} warning={mc.alarms.warning} />
            </Link>
          )}
          <ConfigBadge n={mc.configIssues} />
        </>
      )}
    </span>
  );
}
