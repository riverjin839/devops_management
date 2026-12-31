// 비어 있는 운영레벨 정하기 — 비면 관리자만 테스트할 수 있어, 막힌 자리에서 바로 정하게 한다.
import { useToast } from '@/components/common';
import { INPUT } from '@/components/cluster-build/Field';
import { useUpdateCluster } from '@/hooks/useCluster';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useRefreshBench } from '@/hooks/useLoadTest';
import { isGuardedLevel, useOperationLevels } from '@/hooks/useOperationLevels';
import { cn, formatApiError } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';

/** 보호 레벨(운영·DR)로 정하는 것은 관리자만 할 수 있다. */
export function LevelPicker({ clusterId }: { clusterId: string }) {
  const { data: levels = [] } = useOperationLevels();
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const { canOperate } = useCanOperate(clusterId);
  const save = useUpdateCluster();
  const refresh = useRefreshBench();
  const toast = useToast();
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-status-warning/40 bg-status-warning/10 px-3 py-2 text-sm">
      <label className="inline-flex items-center gap-2"><span className="font-semibold">운영레벨</span>
        <select className={cn(INPUT, 'w-auto min-w-40')} value="" disabled={!canOperate || save.isPending}
          onChange={(e) => save.mutate({ id: clusterId, data: { operationLevel: e.target.value } }, { onSuccess: () => void refresh(), onError: (err) => toast.error('운영레벨 저장 실패', formatApiError(err)) })}>
          <option value="">고르기</option>
          {levels.map((l) => <option key={l.value} value={l.value} disabled={!isAdmin && isGuardedLevel(levels, l.value)}>{l.label}</option>)}
        </select></label>
      <span>비어 있으면 운영으로 보아 관리자만 테스트할 수 있습니다</span>
    </div>
  );
}
