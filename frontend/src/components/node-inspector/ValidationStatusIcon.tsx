// 검사 결과 상태 아이콘(SVG 5종) — 통과는 중립색, 상태색은 비정상에만(DESIGN_SYSTEM.md §12.12).
import { AlertCircle, AlertTriangle, Check, CircleDashed, XCircle } from 'lucide-react';
import type { InspectStatus } from '@/types';

const INSPECT_STATUS_LABEL: Record<InspectStatus, string> = {
  fail: '실패', error: '수집 실패', warn: '경고', pass: '통과', skip: '해당 없음',
};

export function ValidationStatusIcon({ status, className = 'h-4 w-4' }: { status: InspectStatus; className?: string }) {
  const label = INSPECT_STATUS_LABEL[status];
  const props = { className: `${className} shrink-0`, 'aria-label': label, role: 'img' as const };
  switch (status) {
    case 'fail': return <XCircle {...props} className={`${props.className} text-status-critical`} />;
    case 'warn': return <AlertTriangle {...props} className={`${props.className} text-status-warning`} />;
    case 'error': return <AlertCircle {...props} className={`${props.className} text-status-info`} />;
    case 'skip': return <CircleDashed {...props} className={`${props.className} text-muted-foreground`} />;
    default: return <Check {...props} className={`${props.className} text-muted-foreground`} />;
  }
}
