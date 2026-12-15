import { Sparkles, Wrench } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ManagerLevel } from '@/types';
import { LEVEL_LABEL } from './shared';
import { StatusCircle, type StatusVariant } from '@/components/common/StatusBadge';

/** Manager 레벨 → 공용 상태 원 색(`StatusCircle`) — 알 수 없음은 같은 회색을 옅게, 정상과 명도로 갈린다. */
const LEVEL_VARIANT: Record<ManagerLevel, StatusVariant> = { ok: 'healthy', unknown: 'neutral', warning: 'warning', critical: 'critical' };

/**
 * 상태 아이콘 — 모든 레벨이 같은 채운 원, 레벨은 색으로만 구분한다(2026-12-11 결정, 목업 「원형 + 색상만」 A안).
 * 색을 못 읽는 사용자를 위해 레벨 이름을 접근성 이름과 마우스 툴팁으로 함께 준다. 크기는 `className`.
 */
export function LevelIcon({ level, className }: { level: ManagerLevel; className?: string }) {
  const label = LEVEL_LABEL[level];
  return (
    <span role="img" aria-label={label} title={label} className="inline-flex shrink-0">
      <StatusCircle variant={LEVEL_VARIANT[level]} className={className} />
    </span>
  );
}

/** 알람 개수 배지 — 위험이 하나라도 있으면 빨강. */
export function AlarmBadge({ critical, warning }: { critical: number; warning: number }) {
  const n = critical + warning;
  if (!n) return null;
  const title = [critical ? `위험 알람 ${critical}` : '', warning ? `경고 알람 ${warning}` : ''].filter(Boolean).join(' · ');
  return (
    <span title={title} aria-label={title}
      className={cn('inline-grid h-[18px] min-w-[18px] place-items-center rounded-full px-1.5 text-xs font-semibold tabular-nums leading-none',
        critical ? 'bg-status-critical text-primary-foreground' : 'bg-status-warning/15 text-status-warning')}>
      {n}
    </span>
  );
}

/** 구성 문제(기준과 다른 노드 수) 배지. */
export function ConfigBadge({ n }: { n: number }) {
  if (!n) return null;
  const title = `구성 문제 — 기준과 다른 노드 ${n}`;
  return (
    <span title={title} aria-label={title} className="inline-flex h-[18px] items-center gap-0.5 rounded-md bg-status-warning/15 px-1 text-xs font-semibold tabular-nums text-status-warning">
      <Wrench className="h-3 w-3" aria-hidden="true" />{n}
    </span>
  );
}


/** AI 진단 열린 이슈 배지 — 누르면 허브 ▸ 점검 ▸ AI 진단. */
export function AiBadge({ critical, open }: { critical: number; open: number }) {
  if (!open) return null;
  const title = `AI 이슈 ${open}${critical ? ` (심각 ${critical})` : ''}`;
  return (
    <span title={title} aria-label={title}
      className={cn('inline-flex h-[18px] items-center gap-0.5 rounded-md px-1 text-xs font-semibold tabular-nums',
        critical ? 'bg-status-critical/15 text-status-critical' : 'bg-status-warning/15 text-status-warning')}>
      <Sparkles className="h-3 w-3" aria-hidden="true" />{open}
    </span>
  );
}
