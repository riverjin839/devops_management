import { Wrench } from 'lucide-react';
import type { NodeSummary } from '@/services/api';
import { formatDateTime } from '@/lib/utils';

/** 노드 고르기 목록의 「유지보수」 표시 — 사유·종료 시각은 hover. */
export function MaintenanceTag({ maintenance }: { maintenance: NonNullable<NodeSummary['maintenance']> }) {
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-secondary px-1.5 py-0.5 text-xs text-foreground"
      title={`${maintenance.reason} · ${formatDateTime(maintenance.endsAt)} 까지 — 모두 선택에서 빠집니다`}
    >
      <Wrench className="h-3 w-3" aria-hidden="true" />유지보수
    </span>
  );
}
