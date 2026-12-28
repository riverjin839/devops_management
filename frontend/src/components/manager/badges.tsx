import { Wrench } from 'lucide-react';
import { cn, formatNumber } from '@/lib/utils';
import type { ManagerLevel } from '@/types';
import { LEVEL_LABEL } from './shared';

/** 색 글자 뒤에 붙이는 레벨 이름(스크린리더 전용, 정상은 생략) — 색을 못 읽는 사용자용. */
export function LevelSr({ level }: { level: ManagerLevel }) {
  return level === 'ok' ? null : <span className="sr-only"> ({LEVEL_LABEL[level]})</span>;
}

/** 개수 배지(탭·시트 칸) — 0 이면 그리지 않는다. 글자 칩이라 `rounded`(알약형 금지). */
export function CountBadge({ n, level, title }: { n: number; level: 'critical' | 'warning'; title?: string }) {
  if (!n) return null;
  return (
    <span title={title} aria-label={title}
      className={cn('inline-grid h-[18px] min-w-[18px] place-items-center rounded px-1.5 text-xs font-semibold tabular-nums leading-none',
        level === 'critical' ? 'bg-status-critical/15 text-status-critical' : 'bg-status-warning/15 text-status-warning')}>{formatNumber(n)}</span>
  );
}

/** 구성 문제(기준과 다른 노드 수) 배지. */
export function ConfigBadge({ n }: { n: number }) {
  if (!n) return null;
  const title = `구성 문제 — 기준과 다른 노드 ${formatNumber(n)}`;
  return (
    <span title={title} aria-label={title} className="inline-flex h-[18px] items-center gap-0.5 rounded-xl bg-status-warning/15 px-1 text-xs font-semibold tabular-nums text-status-warning">
      <Wrench className="h-3 w-3" aria-hidden="true" />{formatNumber(n)}
    </span>
  );
}
