// 검사 결과 상태 아이콘 — 같은 원을 색으로만 구분(DESIGN_SYSTEM §12.12.3). 통과·해당 없음은 중립, 상태색은 비정상에만.
import { StatusCircle, type StatusVariant } from '@/components/common/StatusBadge';
import type { InspectStatus } from '@/types';

const INSPECT_STATUS_LABEL: Record<InspectStatus, string> = {
  fail: '실패', error: '수집 실패', warn: '경고', pass: '통과', skip: '해당 없음',
};
const INSPECT_STATUS_VARIANT: Record<InspectStatus, StatusVariant> = {
  fail: 'critical', error: 'info', warn: 'warning', pass: 'healthy', skip: 'neutral',
};

export function ValidationStatusIcon({ status, className = 'h-4 w-4' }: { status: InspectStatus; className?: string }) {
  const label = INSPECT_STATUS_LABEL[status];
  return (
    <span role="img" aria-label={label} title={label} className="inline-flex shrink-0">
      <StatusCircle variant={INSPECT_STATUS_VARIANT[status]} className={className} />
    </span>
  );
}
