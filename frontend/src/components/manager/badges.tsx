import { Sparkles, Wrench } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ManagerLevel } from '@/types';
import { LEVEL_LABEL } from './shared';

/** 레벨마다 다른 윤곽(색 없이 모양만으로도 구분) + 안쪽 기호. 24 격자 좌표. */
const LEVEL_SHAPE: Record<ManagerLevel, { outline: string; glyph: string; glyphClass: string }> = {
  ok: { outline: 'M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0z', glyph: 'M8 12.5l2.7 2.7L16 9.8', glyphClass: 'text-muted-foreground status-ok' },
  unknown: { outline: 'M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0z', glyph: 'M8.5 12h7', glyphClass: 'text-muted-foreground' },
  warning: { outline: 'M12 3.5L21.5 20h-19z', glyph: 'M12 10v4.5M12 17.2v.1', glyphClass: 'text-status-warning' },
  critical: { outline: 'M8.3 3h7.4L21 8.3v7.4L15.7 21H8.3L3 15.7V8.3z', glyph: 'M9.2 9.2l5.6 5.6M14.8 9.2l-5.6 5.6', glyphClass: 'text-status-critical' },
};

/**
 * 상태 아이콘 — hairline 선 규칙(@lucasmarkes/hairline): 1.2px 선, 윤곽은 중립색, 안쪽 기호만 상태색.
 * 정상은 중립(Manager 클래식 테마에서만 `.status-ok` 로 기호가 녹색). 선 굵기는 아이콘 크기와 상관없이 1.2px
 * (`vector-effect: non-scaling-stroke`) — `className` 으로 크기를 바꿔도 같은 굵기로 보인다.
 */
export function LevelIcon({ level, className }: { level: ManagerLevel; className?: string }) {
  const shape = LEVEL_SHAPE[level];
  return (
    <svg viewBox="0 0 24 24" fill="none" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={LEVEL_LABEL[level]}
      className={cn('h-4 w-4 shrink-0', className)}>
      <path d={shape.outline} stroke="currentColor" strokeWidth={1.2} vectorEffect="non-scaling-stroke" className="text-muted-foreground" />
      <path d={shape.glyph} stroke="currentColor" strokeWidth={1.2} vectorEffect="non-scaling-stroke" className={shape.glyphClass} />
    </svg>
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
