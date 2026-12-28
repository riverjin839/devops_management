import type { GitlabDiffLine } from '@/types';
import { cn } from '@/lib/utils';

/** 줄 단위 비교 — 빨간 줄이 지금, 초록 줄이 바뀔 값. */
export function DiffLines({ lines }: { lines: GitlabDiffLine[] }) {
  return (
    <div className="overflow-x-auto py-1 font-mono text-xs leading-relaxed">
      <div className="min-w-max">
        {lines.map(([sign, text, before, after], i) => (sign === '…' ? <div key={i} className="px-3 text-muted-foreground" aria-label="건너뛴 줄">⋯</div> : (
          <div key={i} className={cn('flex whitespace-pre', sign === '-' && 'bg-status-critical/10', sign === '+' && 'bg-status-healthy/10')}>
            <span className="w-9 shrink-0 select-none pr-2 text-right tabular-nums text-muted-foreground">{before ?? ''}</span>
            <span className="w-9 shrink-0 select-none pr-2 text-right tabular-nums text-muted-foreground">{after ?? ''}</span>
            <span className={cn('pr-3', sign === ' ' && 'text-muted-foreground')}>{sign} {text}</span>
          </div>
        )))}
      </div>
    </div>
  );
}
