import { AlertTriangle, CheckCircle2, MinusCircle, Sparkles, Wrench, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ManagerLevel } from '@/types';
import { LEVEL_LABEL } from './shared';

/** 상태 아이콘 — 정상은 중립(Manager 클래식 테마에서만 `.status-ok` 로 녹색), 비정상만 상태색. */
export function LevelIcon({ level, className }: { level: ManagerLevel; className?: string }) {
  const label = LEVEL_LABEL[level];
  const cls = cn('h-4 w-4 shrink-0', className);
  if (level === 'critical') return <XCircle className={cn(cls, 'text-status-critical')} aria-label={label} role="img" />;
  if (level === 'warning') return <AlertTriangle className={cn(cls, 'text-status-warning')} aria-label={label} role="img" />;
  if (level === 'unknown') return <MinusCircle className={cn(cls, 'text-muted-foreground')} aria-label={label} role="img" />;
  return <CheckCircle2 className={cn(cls, 'text-muted-foreground status-ok')} aria-label={label} role="img" />;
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
