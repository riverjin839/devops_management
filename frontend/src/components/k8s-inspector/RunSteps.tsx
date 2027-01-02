// 인스펙터 실행 로그 — 실행 조건과 결과 사이의 세로 스테퍼. 도는 단계만 펼치고, 끝나면 한 줄 요약으로 접는다.
// 사용자가 직접 펼친 단계는 다음 단계로 넘어가도 접지 않는다. Bash 는 노드마다 명령을 묶어 동시에 돌므로 노드별로 보인다.
import { useEffect, useState } from 'react';
import { MacCard } from '@/components/ui/MacCard';
import { StepRail, type StepRailItem } from '@/components/common';
import { LEVEL_TEXT } from '@/components/manager/shared';
import { useAuthStore } from '@/stores/authStore';
import { cn, formatNumber } from '@/lib/utils';
import type { InspectorItem, InspectorNodeHit, InspectorResult, InspectorStatus, InspectorStep } from '@/types';
import { STATUS_LABEL, STATUS_LEVEL } from './inspectorMeta';

export interface RunNode { status: 'running' | 'done' | 'failed'; commands: number }
export interface RunState {
  startedAt: number; finishedAt: number | null; seq: number | null; stopped: boolean; error: string | null;
  order: string[]; phase: Record<string, 'wait' | 'run' | 'done'>; steps: InspectorStep[];
  results: Record<string, InspectorResult>;
  readings: Record<string, Pick<InspectorNodeHit, 'name' | 'value'>[]>;
  nodes: Record<string, RunNode>; nodeTotal: number;
}

const BAD: (InspectorStatus | 'pending')[] = ['fail', 'error', 'warn'];
const MUTED = 'text-xs text-muted-foreground';
const LAST_LINES = 4;

function Elapsed({ from, to }: { from: number; to: number | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (to !== null) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [to]);
  const sec = Math.max(0, Math.floor(((to ?? now) - from) / 1000));
  return <span className={cn(MUTED, 'tabular-nums')}>{String(Math.floor(sec / 60)).padStart(2, '0')}:{String(sec % 60).padStart(2, '0')}</span>;
}

/** 노드별로 읽은 값 + 값을 못 읽은 노드(수집 실패). 문제 노드만 상태색. */
function NodeValues({ state, item, limit }: { state: RunState; item: InspectorItem; limit?: number }) {
  const result = state.results[item.key];
  const read = state.readings[item.key] ?? [];
  const readNames = new Set(read.map((v) => v.name));
  const badNames = new Set(BAD.includes(result.status) ? result.nodes.map((n) => n.name) : []);
  const lines = [...read, ...result.nodes.filter((n) => !readNames.has(n.name))];
  const shown = limit ? lines.slice(0, limit) : lines;
  return (
    <>
      {shown.map((v, i) => (
        <p key={`${v.name}-${i}`} className={cn('flex gap-4 font-mono text-xs', badNames.has(v.name) ? LEVEL_TEXT[STATUS_LEVEL[result.status]] : 'text-muted-foreground')}>
          <span className="shrink-0">{v.name}</span><span className="min-w-0 break-all">{v.value || '(빈 값)'}</span>
        </p>
      ))}
      {lines.length > shown.length && <p className={MUTED}>외 {formatNumber(lines.length - shown.length)}</p>}
    </>
  );
}

const Command = ({ item }: { item: InspectorItem }) => {
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  return isAdmin && item.command ? <p className="whitespace-pre-wrap break-all font-mono text-xs text-foreground">$ {item.command}</p> : null;
};

/** 끝난 항목 한 줄 — 누르면 명령·읽은 값·통과 조건·조치가 펼쳐진다. */
function ItemRow({ state, item }: { state: RunState; item: InspectorItem }) {
  const [open, setOpen] = useState(false);
  const { status, value } = state.results[item.key];
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className="flex min-h-6 w-full items-baseline gap-2 rounded-xl text-left text-sm hover:bg-secondary/60">
        <span className={cn('w-14 shrink-0 text-xs', LEVEL_TEXT[STATUS_LEVEL[status]] || 'text-muted-foreground')}>{STATUS_LABEL[status]}</span>
        <span className="max-w-[60%] shrink-0 truncate" title={item.title}>{item.title}</span>
        <span className={cn('ml-auto truncate', MUTED)} title={value}>{value}</span>
      </button>
      {open && (
        <div className="mi-expand"><div className="space-y-0.5 pb-2 pl-16">
          <Command item={item} />
          <NodeValues state={state} item={item} />
          <p className={MUTED}>통과 조건 {item.condition}</p>
          {item.remediation && (status === 'fail' || status === 'warn') && <p className="text-xs text-foreground">조치 {item.remediation}</p>}
        </div></div>
      )}
    </div>
  );
}

function NodeProgress({ nodes, total }: { nodes: Record<string, RunNode>; total: number }) {
  const names = (st: RunNode['status']) => Object.keys(nodes).filter((n) => nodes[n].status === st);
  const done = names('done');
  const waiting = total - Object.keys(nodes).length;
  return (
    <>
      {done.length > 0 && <p className={cn('truncate', MUTED)} title={done.join(', ')}>수집 {formatNumber(done.length)} — {done.join(' · ')}</p>}
      {names('failed').map((n) => <p key={n} className="flex gap-2 text-sm"><span className="font-mono">{n}</span><span className={cn('ml-auto', MUTED)}>수집 실패</span></p>)}
      {names('running').map((n) => (
        <p key={n} className="flex items-baseline gap-2 text-sm">
          <span aria-hidden className="h-1.5 w-1.5 animate-pulse self-center rounded-full bg-primary motion-reduce:animate-none" />
          <span className="font-mono">{n}</span><span className={cn('ml-auto', MUTED)}>명령 {formatNumber(nodes[n].commands)}개</span>
        </p>
      ))}
      {waiting > 0 && <p className={MUTED}>대기 {formatNumber(waiting)}</p>}
    </>
  );
}

function Summary({ step, bad, pass, state }: { step: InspectorStep; bad: InspectorItem[]; pass: number; state: RunState }) {
  return (
    <p className={MUTED}>
      {step.ms !== undefined && `${(step.ms / 1000).toFixed(1)}s · `}통과 {formatNumber(pass)}
      {BAD.map((st) => {
        const n = bad.filter((it) => state.results[it.key].status === st).length;
        return n > 0 && <span key={st}> · <span className={LEVEL_TEXT[STATUS_LEVEL[st]]}>{STATUS_LABEL[st]} {formatNumber(n)}</span></span>;
      })}
      {bad.length > 0 && ` — ${bad[0].title}${bad.length > 1 ? ` 외 ${formatNumber(bad.length - 1)}` : ''}`}
    </p>
  );
}

export function RunSteps({ state, items, opened, onToggle }: {
  state: RunState; items: InspectorItem[];
  /** 사용자가 직접 펼치거나 접은 단계 — 없으면 도는 단계만 펼친다. */ opened: Record<string, boolean>; onToggle: (step: string, open: boolean) => void;
}) {
  const byKey = new Map(items.map((it) => [it.key, it]));
  const isOpen = (s: InspectorStep) => opened[s.name] ?? s.status === 'running';

  const steps: StepRailItem[] = state.steps.map((s) => {
    const list = state.order.map((k) => byKey.get(k)).filter((it): it is InspectorItem => it?.executor === s.name);
    const done = list.filter((it) => state.phase[it.key] === 'done');
    const bad = BAD.flatMap((st) => done.filter((it) => state.results[it.key].status === st));
    const pass = done.filter((it) => !bad.includes(it));
    const running = s.status === 'running';
    const byNode = running && s.name === 'bash' && state.nodeTotal > 0 && done.length === 0;
    const current = byNode ? undefined : list.find((it) => state.phase[it.key] === 'run');
    const last = done.filter((it) => state.readings[it.key]?.length).pop();
    const waiting = list.filter((it) => state.phase[it.key] === 'wait').length;
    const open = isOpen(s);

    let body: StepRailItem['body'];
    if (s.status === 'pending') body = undefined;
    else if (!open) body = running ? undefined : <Summary step={s} bad={bad} pass={pass.length} state={state} />;
    else if (!running) body = [...bad, ...pass].map((it) => <ItemRow key={it.key} state={state} item={it} />);
    else if (byNode) body = <NodeProgress nodes={state.nodes} total={state.nodeTotal} />;
    else body = (
      <>
        {pass.length > 0 && <p className={MUTED}>통과 {formatNumber(pass.length)}</p>}
        {bad.map((it) => <ItemRow key={it.key} state={state} item={it} />)}
        {current && (
          <div className="my-1.5 rounded-lg bg-primary/5 px-3 py-2">
            <p className="text-sm">{current.title}</p>
            <Command item={current} />
            <p className="text-xs text-primary">수집 중</p>
          </div>
        )}
        {last && (
          <div className="my-1.5 px-3">
            <p className="text-sm">{last.title}</p>
            <NodeValues state={state} item={last} limit={LAST_LINES} />
          </div>
        )}
        {waiting > 0 && <p className={MUTED}>대기 {formatNumber(waiting)}</p>}
      </>
    );
    const finishedNodes = Object.values(state.nodes).filter((n) => n.status !== 'running').length;
    return {
      id: s.name, label: s.label, status: s.status, body, expanded: open,
      trailing: byNode ? `노드 ${formatNumber(finishedNodes)}/${formatNumber(state.nodeTotal)}` : `${formatNumber(s.done)}/${formatNumber(s.total)}`,
    };
  });
  const broken = state.error !== null || Object.values(state.results).some((r) => r.status === 'fail' || r.status === 'error');
  steps.push({
    id: 'result', label: '결과', readOnly: true,
    status: state.finishedAt === null || state.stopped ? 'pending' : broken ? 'failed' : 'done',
  });

  return (
    <MacCard title="진행" titleExtra={<Elapsed from={state.startedAt} to={state.finishedAt} />}
      rootClassName="mi-step-prev flex min-w-0 flex-col lg:min-h-0" className="min-h-0 flex-1 overflow-auto">
      <StepRail steps={steps} marker="dot" onSelect={(id) => { const s = state.steps.find((x) => x.name === id); if (s) onToggle(id, !isOpen(s)); }} />
    </MacCard>
  );
}
