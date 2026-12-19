// 행 배지 — 이 키의 최근 24시간 변경(노드·전→후·언제). 정상이면 아무것도 그리지 않는다(중립 원칙).
import { formatRelativeTime } from '@/lib/utils';
import type { ServiceConfigKeySignal } from '@/types';

interface Props {
  signal?: ServiceConfigKeySignal;
}

export function KeySignal({ signal }: Props) {
  const ch = signal?.lastChange;
  if (!ch) return null;
  const text = `${ch.detectedAt ? formatRelativeTime(ch.detectedAt) : ''} 변경 · ${ch.node} ${ch.oldValue ?? '없음'} → ${ch.newValue ?? '없음'}`;
  return <span className="mt-1 block text-xs text-muted-foreground break-all">{text}</span>;
}
