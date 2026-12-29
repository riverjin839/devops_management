// 캡처 화면 — 위 한 줄(단계·판정·보기)과 묶음 줄(명령·종료·새 창), 나머지는 창 격자가 채운다.
import { useCallback, useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { ConfirmDialog, EmptyState, InfoHint, PopoutWindow, SegTabs, StepRail, useToast } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { useTcpdumpSession } from '@/hooks/useTcpdumpSession';
import { judgeCommand } from '@/lib/dangerCommand';
import type { TcpdumpPlanCommand, TcpdumpPoint } from '@/types';
import { CallsSheet } from './CallsSheet';
import { CaptureGrid } from './CaptureGrid';
import { CommandsSheet } from './CommandsSheet';
import { formatNumber } from '@/lib/utils';

/** 한 화면에 편하게 보이는 창 수 — 넘으면 「새 창으로」가 나온다. */
const PER_SCREEN = 4;
type View = 'panes' | 'verdict' | 'commands';

interface Props {
  session: ReturnType<typeof useTcpdumpSession>;
  points: TcpdumpPoint[];
  senderName: string;
  canOperate: boolean;
  /** 유실로 판정된 호출의 출발 포트로 드롭 추적을 시작한다. 추적할 수 없는 호출(UDP)이면 없다. */
  onTrace?: (sports: number[]) => void;
}

export function CaptureConsole({ session, points, senderName, canOperate, onTrace }: Props) {
  const toast = useToast();
  const { panes, steps, result, open, stop, exec } = session;
  const [view, setView] = useState<View>('panes');
  const [group, setGroup] = useState<ReadonlySet<string>>(() => new Set(points.map((p) => p.name)));
  const [command, setCommand] = useState('');
  const [confirming, setConfirming] = useState(false);
  // 별도 브라우저 창 하나 = 창 이름 묶음 하나
  const [windows, setWindows] = useState<{ id: string; names: string[] }[]>([]);

  const outside = useMemo(() => new Set(windows.flatMap((w) => w.names)), [windows]);
  const inside = points.filter((p) => !outside.has(p.name));
  const picked = points.map((p) => p.name).filter((n) => group.has(n));
  const live = (n: string) => panes[n]?.state === 'running' || panes[n]?.state === 'connecting' || panes[n]?.running > 0;
  const liveNames = points.map((p) => p.name).filter(live);
  const problems = result?.calls.filter((c) => c.verdict.level !== 'ok') ?? [];
  const lost = problems.filter((c) => c.verdict.level === 'error').map((c) => c.sport);
  const running = steps.some((s) => s.status === 'running');

  const toggleGroup = useCallback((name: string) => setGroup((g) => {
    const next = new Set(g);
    if (!next.delete(name)) next.add(name);
    return next;
  }), []);
  const popOut = useCallback((names: string[]) =>
    setWindows((ws) => [...ws, { id: `tcpdump-${Date.now()}`, names }]), []);
  const bringBack = useCallback((id: string) => setWindows((ws) => ws.filter((w) => w.id !== id)), []);
  const bringBackOne = (name: string) => setWindows((ws) => ws
    .map((w) => ({ ...w, names: w.names.filter((n) => n !== name) })).filter((w) => w.names.length > 0));

  const verdict = judgeCommand(command, 'shell');
  const sendCommand = () => {
    exec(picked, command.trim());
    setConfirming(false);
    setCommand('');
    setView('panes');
  };

  // 전부 별도 창으로 나가 있으면 화면이 비므로 마지막 하나는 남긴다.
  const canPopOne = inside.length > 1;
  const gridProps = { panes, group, onToggleGroup: toggleGroup };
  const stopOne = (name: string) => stop([name]);

  const commands: TcpdumpPlanCommand[] = [
    ...points.map((p) => ({ point: p.name, host: p.host, kind: 'capture' as const, command: panes[p.name]?.command ?? '', note: '' })),
    ...(result ? [{ point: senderName, host: '', kind: 'test' as const, command: result.testCommand, note: '' }] : []),
  ];

  return (
    <div className="flex flex-col gap-2 lg:h-[calc(100vh-var(--topbar-h)-7.5rem)] lg:min-h-[480px]">
      <div className="flex flex-wrap items-center gap-2">
        <SegTabs label="보기" mode="tabs" value={view} onChange={setView}
          options={[['panes', `창 ${points.length}`], ['verdict', '판정'], ['commands', '명령']]} />
        {running || !result ? <StepRail steps={steps} orientation="horizontal" /> : (
          <button type="button" title="판정 보기" onClick={() => setView('verdict')} aria-live="polite"
            className="min-h-7 rounded-xl px-1.5 text-left text-xs tabular-nums text-muted-foreground hover:bg-secondary">
            호출 {formatNumber(result.calls.length)} · {problems.length
              ? <span className="text-status-critical">문제 {problems.length} — {problems[0].verdict.text}</span> : '전부 정상'}
          </button>
        )}
        <div className="ml-auto flex items-center gap-2">
          {onTrace && lost.length > 0 && (
            <Button type="button" size="sm" disabled={!canOperate} title="유실된 호출을 다시 보내 어느 노드의 어느 계층이 버리는지 찾는다"
              onClick={() => onTrace(lost)}>드롭 추적 <ArrowRight aria-hidden /></Button>
          )}
          {inside.length > PER_SCREEN && (
            <Button type="button" variant="outline" size="sm" title={`${PER_SCREEN}개만 남기고 나머지를 별도 브라우저 창에 모아 띄운다`}
              onClick={() => { popOut(inside.slice(PER_SCREEN).map((p) => p.name)); setView('panes'); }}>
              새 창으로 {inside.length - PER_SCREEN}
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" disabled={!liveNames.length} title="모든 창의 캡처·명령과 테스트 호출을 멈춘다"
            onClick={() => stop()}>전체 종료</Button>
        </div>
      </div>

      <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => {
        e.preventDefault();
        if (!command.trim() || !picked.length || !open || !canOperate) return;
        if (verdict.readOnly) sendCommand(); else setConfirming(true);
      }}>
        <label className="flex min-h-8 cursor-pointer items-center gap-2 text-xs font-semibold">
          <input type="checkbox" className="h-4 w-4 accent-primary" checked={picked.length === points.length}
            ref={(el) => { if (el) el.indeterminate = picked.length > 0 && picked.length < points.length; }}
            onChange={() => setGroup(new Set(picked.length === points.length ? [] : points.map((p) => p.name)))} />
          <span>묶음 <span className="tabular-nums">{picked.length}/{points.length}</span>
            <InfoHint text="체크한 창에 같은 명령을 한 번에 보내거나 함께 종료한다 — 창 머리의 체크로 고른다" /></span>
        </label>
        <Input aria-label="묶음 명령" spellCheck={false} value={command} placeholder="ss -tnp | head" disabled={!open || !canOperate}
          onChange={(e) => setCommand(e.target.value)} className="h-8 min-w-48 flex-1 font-mono text-sm" />
        {command.trim() && !verdict.readOnly && (
          <span className="text-xs text-status-critical" aria-live="polite" title={verdict.reason ?? undefined}>변경 명령</span>
        )}
        <Button type="submit" size="sm" disabled={!open || !canOperate || !picked.length || !command.trim()}
          title={!open ? '세션이 끝났습니다 — 다시 실행하세요' : '체크한 창의 노드에서 실행'}>보내기</Button>
        <Button type="button" variant="outline" size="sm" disabled={!picked.some(live)} title="체크한 창만 종료"
          onClick={() => stop(picked)}>묶음 종료</Button>
      </form>

      {view === 'panes' && (
        <CaptureGrid points={inside} {...gridProps} onStop={stopOne}
          onPop={(n) => { if (canPopOne) popOut([n]); else toast.error('새 창으로 뺄 수 없음', '화면에 창이 하나는 남아야 합니다.'); }} />
      )}
      {view === 'verdict' && (
        <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-border bg-card">
          {result ? <CallsSheet result={result} /> : <EmptyState compact title="아직 판정이 없습니다." />}
        </div>
      )}
      {view === 'commands' && (
        <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-border bg-card"><CommandsSheet commands={commands} /></div>
      )}

      {windows.map((w) => (
        <PopoutWindow key={w.id} name={w.id} title={`TCPDUMP — ${w.names.join(', ')}`} onClose={() => bringBack(w.id)}
          width={w.names.length > 1 ? 1200 : undefined} height={w.names.length > 1 ? 800 : undefined}
          onBlocked={() => { bringBack(w.id); toast.error('팝업이 차단되었습니다', '브라우저에서 이 사이트의 팝업을 허용한 뒤 다시 시도하세요.'); }}>
          <CaptureGrid points={points.filter((p) => w.names.includes(p.name))} {...gridProps} popped onStop={stopOne} onPop={bringBackOne} />
        </PopoutWindow>
      ))}

      <ConfirmDialog open={confirming} danger title={`창 ${picked.length}개에서 실행`} description={verdict.reason ?? undefined}
        confirmLabel="실행" onConfirm={sendCommand} onCancel={() => setConfirming(false)}>
        <p className="break-all font-mono text-sm">{command}</p>
        <p className="text-xs text-muted-foreground">{picked.join(' · ')}</p>
      </ConfirmDialog>
    </div>
  );
}
