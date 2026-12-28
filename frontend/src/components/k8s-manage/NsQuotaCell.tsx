// Namespaces 목록의 ResourceQuota 셀 — "사용 / 한도" + 사용률 막대.
// 정상은 중립색, 80% 이상 경고·100% 이상 위험(DESIGN_SYSTEM §12.12 #3).
import type { K8sQuotaUsageCell } from '@/types';

type Level = 'ok' | 'warn' | 'crit';

const LEVEL_STYLE: Record<Level, { bar: string; text: string; label: string }> = {
  ok: { bar: 'bg-muted-foreground/50', text: 'text-muted-foreground', label: '' },
  warn: { bar: 'bg-status-warning', text: 'text-status-warning font-medium', label: '임박' },
  crit: { bar: 'bg-status-critical', text: 'text-status-critical font-medium', label: '초과' },
};

function levelOf(ratio: number | null): Level {
  if (ratio == null || ratio < 0.8) return 'ok';
  return ratio >= 1 ? 'crit' : 'warn';
}

export function NsQuotaCell({ cell, label }: { cell?: K8sQuotaUsageCell; label: string }) {
  if (!cell) return <span className="text-faint">—</span>;
  const pct = cell.ratio == null ? 0 : Math.min(100, Math.max(0, cell.ratio * 100));
  const pctText = cell.ratio == null ? '—' : `${Math.round(cell.ratio * 100)}%`;
  const style = LEVEL_STYLE[levelOf(cell.ratio)];
  return (
    <div className="min-w-0" title={`${label} ${cell.used} / ${cell.hard} (${pctText}) · quota ${cell.quota}`}>
      <div className="flex items-baseline justify-between gap-1 text-xs tabular-nums">
        <span className="truncate text-foreground">
          {cell.used}<span className="text-muted-foreground"> / {cell.hard}</span>
        </span>
        <span className={`shrink-0 ${style.text}`}>{pctText}</span>
      </div>
      <div
        className="mt-0.5 h-1.5 w-full overflow-hidden rounded-full bg-secondary"
        role="meter"
        aria-label={`${label} 사용률`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
        aria-valuetext={`${cell.used} / ${cell.hard}${style.label ? ` · ${style.label}` : ''}`}
      >
        <div className={`h-full rounded-full ${style.bar}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
