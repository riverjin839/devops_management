// 드롭 추적 결과 — 판정 한 줄 + 매트릭스 · 명령 · 이력.
import { useState } from 'react';
import { ArrowRight, Radar } from 'lucide-react';
import { EmptyState, SegTabs, StepRail } from '@/components/common';
import { Button } from '@/components/ui/button';
import type { useDropTrace } from '@/hooks/useDropTrace';
import { cn, formatNumber } from '@/lib/utils';
import type { DropTraceNode } from '@/types';
import { CommandsSheet } from '../CommandsSheet';
import { RpFilterDialog } from './RpFilterDialog';
import { TraceHistory } from './TraceHistory';
import { TraceMatrix } from './TraceMatrix';
import { VERDICT_TEXT } from './verdict';

type View = 'matrix' | 'commands' | 'history';

interface Props {
  clusterId: string;
  trace: ReturnType<typeof useDropTrace>;
  canOperate: boolean;
  /** 빈 화면의 「캡처 설정」 */
  onSetup: () => void;
}

export function TraceConsole({ clusterId, trace, canOperate, onSetup }: Props) {
  const { live, run, stop, open } = trace;
  const [view, setView] = useState<View>('matrix');
  const [fix, setFix] = useState<DropTraceNode | null>(null);
  const shown = live ?? run;
  const verdict = live ? null : run?.verdict ?? null;
  const nodes = shown?.result.nodes ?? [];
  const rpNode = verdict?.layer === 'rp_filter' ? nodes.find((n) => n.name === verdict.node) : undefined;

  if (!shown && view !== 'history') {
    return (
      <EmptyState icon={Radar} title="아직 추적이 없습니다." description="캡처에서 유실이 나오면 「드롭 추적」으로 이어집니다.">
        <div className="mt-4 flex gap-2">
          <Button type="button" variant="outline" onClick={() => setView('history')}>이력</Button>
          <Button type="button" disabled={!canOperate} onClick={onSetup}>캡처 설정</Button>
        </div>
      </EmptyState>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <SegTabs label="추적 보기" mode="tabs" value={view} onChange={setView}
          options={[['matrix', '판정'], ['commands', '명령'], ['history', '이력']]} />
        {view !== 'history' && live && <StepRail steps={live.steps} orientation="horizontal" />}
        {view !== 'history' && !live && run && (
          <span className="text-sm" aria-live="polite" title={verdict?.detail || undefined}>
            {verdict ? (
              <>
                <span className={cn('font-semibold', VERDICT_TEXT[verdict.level])}>{verdict.text}</span>{' '}
                <span className="tabular-nums text-muted-foreground">{formatNumber(verdict.dropped)}/{formatNumber(verdict.total)}</span>
              </>
            ) : run.status === 'cancelled' ? '중지됨' : <span className="text-status-critical">{run.error ?? '실패'}</span>}
          </span>
        )}
        {view !== 'history' && shown && (
          <div className="ml-auto flex items-center gap-2">
            {shown.target && <span className="font-mono text-xs text-muted-foreground">{shown.clientIp && `${shown.clientIp} → `}{shown.target}</span>}
            {live && (
              <Button type="button" size="sm" variant="outline" disabled={!live.id || live.stopping || !canOperate}
                title="지금까지 모은 것만 남기고 추적 파드를 지운다" onClick={() => void stop()}>{live.stopping ? '중지 중' : '중지'}</Button>
            )}
            {rpNode && (
              <Button type="button" size="sm" variant="outline" title={`${rpNode.name} 의 rp_filter 값과 고치는 명령을 본다`}
                onClick={() => setFix(rpNode)}>rp_filter 설정 <ArrowRight aria-hidden /></Button>
            )}
          </div>
        )}
      </div>
      <div className="overflow-auto rounded-lg border border-border bg-card">
        {view === 'history' ? (
          <TraceHistory clusterId={clusterId} onOpen={(id) => { void open(id).then((ok) => { if (ok) setView('matrix'); }); }} />
        ) : !shown ? null : view === 'commands' ? (
          <CommandsSheet commands={shown.result.commands ?? []} />
        ) : nodes.length ? (
          <TraceMatrix key={live ? 'live' : run?.id} nodes={nodes} verdict={verdict} running={!!live} />
        ) : (
          <EmptyState compact title={live ? '노드에 연결하는 중' : '모은 결과가 없습니다.'} />
        )}
      </div>
      {fix && <RpFilterDialog node={fix} onClose={() => setFix(null)} />}
    </div>
  );
}
