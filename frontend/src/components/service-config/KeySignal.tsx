// 행 배지 — 이 키에 열린 노드 파라미터 알람(심각도별 수)과 최근 24시간 변경(노드·전→후·언제).
// 정상이면 아무것도 그리지 않는다(중립 원칙).
import { StatusBadge } from '@/components/common';
import { formatRelativeTime } from '@/lib/utils';
import type { ServiceConfigKeySignal } from '@/types';

interface Props {
  paramKey: string;
  signal?: ServiceConfigKeySignal;
}

export function KeySignal({ paramKey, signal }: Props) {
  if (!signal) return null;
  const { critical, warning } = signal.alerts;
  const ch = signal.lastChange;
  if (!critical && !warning && !ch) return null;
  const text = ch ? `${ch.detectedAt ? formatRelativeTime(ch.detectedAt) : ''} 변경 · ${ch.node} ${ch.oldValue ?? '없음'} → ${ch.newValue ?? '없음'}` : '';
  return (
    <div className="mt-1 space-y-1">
      {(critical > 0 || warning > 0) && (
        <div className="flex flex-wrap gap-1">
          {critical > 0 && <StatusBadge variant="critical" label={`알람 ${critical}`} title={`${paramKey} critical 알람 ${critical}건`} />}
          {warning > 0 && <StatusBadge variant="warning" label={`알람 ${warning}`} title={`${paramKey} warning 알람 ${warning}건`} />}
        </div>
      )}
      {ch && <span className="block text-xs text-muted-foreground break-all">{text}</span>}
    </div>
  );
}
