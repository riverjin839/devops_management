// 캡처 창 격자 — 창 수에 맞춰 줄·칸을 정하고 남는 칸은 마지막 창이 채운다. 일부 창은 별도 브라우저 창으로 뺀다.
import { memo, useMemo } from 'react';
import { ExternalLink, Loader2, Square, Undo2 } from 'lucide-react';
import { LogViewer } from '@/components/common';
import type { CapturePaneState } from '@/hooks/useTcpdumpSession';
import { cn, formatNumber } from '@/lib/utils';
import type { TcpdumpPoint } from '@/types';
import { ROLE_LABEL } from './setup';

const COLS = ['', 'md:grid-cols-1', 'md:grid-cols-2', 'md:grid-cols-3', 'md:grid-cols-4'];
const ROWS = ['', 'md:grid-rows-1', 'md:grid-rows-2', 'md:grid-rows-3'];
const SPAN = ['', '', 'md:col-span-2', 'md:col-span-3'];

function layout(n: number) {
  const cols = n <= 1 ? 1 : n <= 4 ? 2 : n <= 6 || n === 9 ? 3 : 4;
  const rows = Math.max(1, Math.ceil(n / cols));
  return { grid: `${COLS[cols]} ${ROWS[rows]}`, last: SPAN[1 + rows * cols - n] };
}

const ICON_BTN = 'inline-flex h-7 w-7 items-center justify-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-40';

interface PaneProps {
  point: TcpdumpPoint;
  pane: CapturePaneState;
  grouped: boolean;
  popped: boolean;
  className?: string;
  onToggleGroup: (name: string) => void;
  onStop: (name: string) => void;
  onPop: (name: string) => void;
}

const CapturePane = memo(function CapturePane({ point, pane, grouped, popped, className, onToggleGroup, onStop, onPop }: PaneProps) {
  const { name } = point;
  const text = useMemo(() => pane.lines.join('\n'), [pane.lines]);
  const live = pane.state === 'running' || pane.state === 'connecting' || pane.running > 0;
  const idle = pane.state === 'connecting' ? '접속 중' : pane.state === 'running' ? '패킷 대기' : '패킷 없음';
  return (
    <section aria-label={`${name} 캡처`} className={cn('flex min-h-56 min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-card md:min-h-0', className)}>
      <header className="flex items-center gap-2 border-b border-border px-2 py-0.5">
        <label className="flex min-h-7 min-w-0 flex-1 cursor-pointer items-center gap-2" title={`${ROLE_LABEL[point.role]} · SSH ${point.host}\n${pane.command}`}>
          <input type="checkbox" checked={grouped} onChange={() => onToggleGroup(name)} aria-label={`${name} 묶음에 넣기`} className="h-4 w-4 shrink-0 accent-primary" />
          <span className="truncate text-sm font-semibold">{name}</span>
          <span className="shrink-0 text-xs text-muted-foreground">{ROLE_LABEL[point.role]}</span>
        </label>
        <span className="flex shrink-0 items-center gap-1 text-xs tabular-nums text-muted-foreground">
          {live && <Loader2 className="h-3 w-3 animate-spin motion-reduce:animate-none" aria-hidden />}
          {pane.state === 'failed' ? <span className="text-status-critical">실패</span>
            : pane.state === 'connecting' ? '접속 중' : `${formatNumber(pane.packets)}${live ? '' : ' · 종료'}`}
        </span>
        <button type="button" className={ICON_BTN} onClick={() => onPop(name)} title={popped ? '화면으로' : '새 창'} aria-label={`${name} ${popped ? '화면으로' : '새 창'}`}>
          {popped ? <Undo2 className="h-3.5 w-3.5" aria-hidden /> : <ExternalLink className="h-3.5 w-3.5" aria-hidden />}
        </button>
        <button type="button" className={ICON_BTN} disabled={!live} onClick={() => onStop(name)} title="종료" aria-label={`${name} 종료`}>
          <Square className="h-3.5 w-3.5" aria-hidden />
        </button>
      </header>
      {pane.error && <p role="alert" className="px-2 py-1 text-xs text-status-critical">{pane.error}</p>}
      <LogViewer text={text || idle} follow hideToolbar allowPopout={false} maxHeight="min-h-0 flex-1"
        className="flex min-h-0 flex-1 flex-col border-0" />
    </section>
  );
});

interface GridProps extends Pick<PaneProps, 'onToggleGroup' | 'onStop' | 'onPop'> {
  points: TcpdumpPoint[];
  panes: Record<string, CapturePaneState>;
  group: ReadonlySet<string>;
  popped?: boolean;
}

export function CaptureGrid({ points, panes, group, popped = false, ...handlers }: GridProps) {
  const { grid, last } = layout(points.length);
  return (
    <div className={cn('grid min-h-0 flex-1 grid-cols-1 gap-2', grid)}>
      {points.map((p, i) => (
        <CapturePane key={p.name} point={p} pane={panes[p.name]} grouped={group.has(p.name)} popped={popped}
          className={i === points.length - 1 ? last : undefined} {...handlers} />
      ))}
    </div>
  );
}
