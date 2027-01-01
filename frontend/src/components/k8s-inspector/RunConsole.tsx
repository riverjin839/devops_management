// 인스펙터 실행 콘솔 — 「로그」를 켜면 뜨는 SSH 터미널 모양 창(D-371·D-375). 단계(EXECUTOR)별 명령·값·판정을 보인다.
// 결과 표(문제가 위)를 덜 가리도록 우측 하단에 작게 뜬다.
// 색·글꼴은 터미널 Appearance 프로파일(개발/운영), 보호 운영레벨은 경고 띠·칩. 배경만 92% 이고 마우스·포커스가 오면 불투명.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Check, ChevronDown, ChevronRight, ExternalLink, Maximize2, Minimize2, X } from 'lucide-react';
import { PopoutWindow } from '@/components/common/PopoutWindow';
import { useXtermTheme } from '@/hooks/useTerminalAppearance';
import { isGuardedLevel, levelShortLabel, useOperationLevels } from '@/hooks/useOperationLevels';
import { useAuthStore } from '@/stores/authStore';
import { cn, formatNumber } from '@/lib/utils';
import type { InspectorItem, InspectorNodeHit, InspectorResult, InspectorStatus, InspectorStep } from '@/types';
import { targetLabel } from './inspectorMeta';

export interface RunConsoleState {
  startedAt: number; finishedAt: number | null; seq: number | null; stopped: boolean; error: string | null;
  order: string[]; phase: Record<string, 'wait' | 'run' | 'done'>; steps: InspectorStep[];
  results: Record<string, InspectorResult>;
  readings: Record<string, Pick<InspectorNodeHit, 'name' | 'value'>[]>;
  ms: Record<string, number>;
}

const WORD: Record<InspectorStatus, string> = { pass: 'PASS', warn: 'WARN', fail: 'FAIL', error: 'ERROR', na: 'N/A' };
const BAD: InspectorStatus[] = ['fail', 'warn', 'error'];
const RED = 'text-[color:color-mix(in_srgb,var(--term-red)_80%,var(--term-fg))]';
const GREEN = 'text-[color:var(--term-green)]';
const AMBER = 'text-[color:var(--term-amber)]';
const SKY = 'text-[color:var(--term-sky)]';
const MUTED = 'text-[color:color-mix(in_srgb,var(--term-fg)_60%,var(--term-bg))]';
const TONE: Record<InspectorStatus, string> = { pass: GREEN, warn: AMBER, fail: RED, error: RED, na: MUTED };
// 배경만 반투명 — 글자는 그대로. 창에 마우스·포커스가 오면 불투명.
const BAR = 'bg-zinc-800/[0.92] group-hover:bg-zinc-800 group-focus-within:bg-zinc-800';
const ICON_BTN = 'flex h-6 w-6 items-center justify-center rounded text-zinc-400 hover:bg-zinc-700 hover:text-zinc-100';

function StepMark({ status, n }: { status: InspectorStep['status']; n: number }) {
  if (status === 'done') return <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full bg-[var(--term-green)] text-[color:var(--term-bg)]"><Check className="h-3 w-3" aria-hidden /></span>;
  if (status === 'failed') return <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full bg-[var(--term-red)] text-[color:var(--term-bg)]"><X className="h-3 w-3" aria-hidden /></span>;
  return (
    <span className="relative flex h-[22px] w-[22px] items-center justify-center text-xs">
      <span className={cn('absolute inset-0 rounded-full border', status === 'running'
        ? 'animate-spin border-2 border-zinc-600 border-t-[var(--term-sky)] motion-reduce:animate-none' : 'border-zinc-600')} aria-hidden />{n}
    </span>
  );
}

export function RunConsole({ state, items, clusterName, operationLevel, onClose }: {
  state: RunConsoleState; items: InspectorItem[]; clusterName: string; operationLevel: string | null | undefined; onClose: () => void;
}) {
  const { data: levels } = useOperationLevels();
  const guarded = isGuardedLevel(levels, operationLevel);
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const { theme, fontFamily, fontSize } = useXtermTheme();
  const [large, setLarge] = useState(false);
  const [popped, setPopped] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const bodyRef = useRef<HTMLDivElement>(null);

  const running = state.finishedAt === null;
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [running]);

  const done = state.order.filter((k) => state.phase[k] === 'done');
  const statusOf = (k: string) => state.results[k]?.status as InspectorStatus;
  const count = (st: InspectorStatus) => done.filter((k) => statusOf(k) === st).length;

  // 실행 중·완료 직후에는 새 줄을 따라간다. 단계를 골라 볼 때는 위에서부터 읽는다.
  useEffect(() => {
    const el = bodyRef.current;
    if (el) el.scrollTop = selected ? 0 : el.scrollHeight;
  }, [state, selected, large, popped]);

  // 터미널 프로파일 색을 CSS 변수로 — LogViewer 와 같은 방식.
  const vars = {
    '--term-bg': theme.background, '--term-fg': theme.foreground, '--term-red': theme.red,
    '--term-green': theme.green, '--term-amber': theme.yellow, '--term-sky': theme.blue,
    fontFamily, fontSize,
  } as CSSProperties;
  const level = levelShortLabel(levels, operationLevel);
  const status = running ? '실행 중' : state.error ? '실패' : state.stopped ? '중지' : '완료';
  const sec = Math.max(0, Math.floor(((state.finishedAt ?? now) - state.startedAt) / 1000));
  const clock = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
  const chip = (
    <span className={cn('min-w-0 truncate rounded px-2 py-0.5 font-sans text-xs', guarded ? cn('bg-status-warning/20 font-semibold', AMBER) : 'bg-zinc-700 text-zinc-300')}>
      {level ? `${level} · ` : ''}{clusterName}
    </span>
  );
  const tally = (
    <>
      <span className={count('fail') ? RED : undefined}>실패 {formatNumber(count('fail'))}</span>
      <span className={count('warn') ? AMBER : undefined}>경고 {formatNumber(count('warn'))}</span>
      {count('error') > 0 && <span className={RED}>수집 실패 {formatNumber(count('error'))}</span>}
      <span>통과 {formatNumber(count('pass') + count('na'))}</span>
    </>
  );

  const stepItems = (name: string) => state.order.map((k) => items.find((it) => it.key === k)).filter((it): it is InspectorItem => !!it && it.executor === name);
  const isOpen = (s: InspectorStep) => (selected ? selected === s.name : s.status === 'running' || s.status === 'failed');

  const itemLines = (it: InspectorItem) => {
    const phase = state.phase[it.key];
    const r = phase === 'done' ? state.results[it.key] : undefined;
    if (!phase || phase === 'wait') return null;
    const badNames = new Set(r?.nodes.map((n) => n.name));
    const read = state.readings[it.key] ?? [];
    const readNames = new Set(read.map((v) => v.name));
    // 읽은 값 + 값을 못 읽은 대상(수집 실패)
    const lines = [...read, ...(r?.nodes ?? []).filter((n) => !readNames.has(n.name))];
    return (
      <div key={it.key}>
        <p className={MUTED}># {it.title} · {targetLabel(it)}</p>
        {isAdmin && it.command && (
          <p><span className={GREEN}>pep@{clusterName}</span><span className={MUTED}>:</span><span className={SKY}>~</span>$ {it.command}</p>
        )}
        {lines.map((v, i) => (
          <p key={`${v.name}-${i}`} className={cn('pl-4', badNames.has(v.name) && RED)}>{v.name}   {v.value || '(빈 값)'}</p>
        ))}
        {r ? (
          <p><span className={cn('font-semibold', TONE[statusOf(it.key)])}>[{WORD[statusOf(it.key)]}]</span> {r.value} <span className={MUTED}>기준 {it.condition}</span></p>
        ) : <p className={SKY}>{running ? '수집 중…' : '결과 없음'}</p>}
        {it.remediation && (r?.status === 'fail' || r?.status === 'warn') && <p className={cn('pl-4', AMBER)}>조치: {it.remediation}</p>}
      </div>
    );
  };

  const panel = (
    <section aria-label="인스펙터 실행 콘솔" style={vars}
      className={cn('group flex flex-col overflow-hidden rounded-lg border text-zinc-100', popped ? 'min-h-0 flex-1 border-zinc-700' : cn(
        'fixed bottom-4 right-4 z-40 max-w-[calc(100vw-2rem)] shadow-2xl backdrop-blur-md', large ? 'w-[600px]' : 'w-[440px]',
        guarded ? 'border-status-warning/60 border-t-[3px] border-t-status-warning' : 'border-zinc-700'))}>
      <header className={cn('flex items-center gap-2 border-b border-zinc-700 py-2 pl-3.5 pr-2.5', BAR)}>
        <span className={cn('font-semibold', GREEN)}>inspector</span>
        {chip}
        {state.seq && <span className="shrink-0 text-xs text-zinc-400" title="조회 전용">#{state.seq}</span>}
        <span className={cn('flex shrink-0 items-center gap-1 text-xs', running ? SKY : 'text-zinc-400')} role="status">
          <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />{status}
        </span>
        <span className="text-xs tabular-nums text-zinc-400">{clock}</span>
        <span className="ml-auto flex shrink-0">
          {!popped && (
            <>
              <button type="button" className={ICON_BTN} title={large ? '작게' : '크게'} aria-label={large ? '작게' : '크게'} onClick={() => setLarge(!large)}>
                {large ? <Minimize2 className="h-3.5 w-3.5" aria-hidden /> : <Maximize2 className="h-3.5 w-3.5" aria-hidden />}
              </button>
              <button type="button" className={ICON_BTN} title="새 창으로 빼기" aria-label="새 창으로 빼기" onClick={() => setPopped(true)}><ExternalLink className="h-3.5 w-3.5" aria-hidden /></button>
            </>
          )}
          <button type="button" className={ICON_BTN} title="닫기 — 「로그」로 다시 엽니다" aria-label="닫기" onClick={onClose}><X className="h-3.5 w-3.5" aria-hidden /></button>
        </span>
      </header>
      <ol aria-label="실행 단계" className="flex items-start border-b border-zinc-700 bg-zinc-900/[0.92] px-3 py-2 group-hover:bg-zinc-900 group-focus-within:bg-zinc-900">
        {state.steps.map((s, i) => (
          <li key={s.name} className="flex flex-1 items-start">
            <button type="button" aria-pressed={selected === s.name} onClick={() => setSelected(selected === s.name ? null : s.name)}
              className={cn('flex w-16 flex-col items-center gap-0.5 rounded py-0.5 text-xs', s.status === 'pending' ? 'text-zinc-500' : 'text-zinc-100', selected === s.name && 'bg-zinc-700')}>
              <StepMark status={s.status} n={i + 1} />
              <span>{s.label}</span>
              <span className="tabular-nums text-zinc-400">{formatNumber(s.done)}/{formatNumber(s.total)}</span>
            </button>
            <span aria-hidden className={cn('mx-1 mt-3 h-0.5 flex-1', s.status === 'done' ? 'bg-[var(--term-green)]' : s.status === 'failed' ? 'bg-[var(--term-red)]' : 'bg-zinc-700')} />
          </li>
        ))}
        <li className={cn('flex w-16 flex-col items-center gap-0.5 py-0.5 text-xs', running ? 'text-zinc-500' : 'text-zinc-100')}>
          <StepMark status={running || state.stopped ? 'pending' : state.error || count('fail') || count('error') ? 'failed' : 'done'} n={state.steps.length + 1} />
          <span>결과</span>
        </li>
      </ol>
      <div ref={bodyRef} className={cn('overflow-auto whitespace-pre-wrap break-all bg-[color-mix(in_srgb,var(--term-bg)_92%,transparent)] px-3 py-2 leading-relaxed text-[color:var(--term-fg)] group-hover:bg-[var(--term-bg)] group-focus-within:bg-[var(--term-bg)]',
        popped ? 'min-h-0 flex-1' : large ? 'h-[min(24rem,50vh)]' : 'h-[min(13rem,30vh)]')}>
        <p className={MUTED}>{state.seq ? `run #${state.seq} · ` : ''}{clusterName} · 항목 {formatNumber(state.order.length)}개</p>
        {state.steps.map((s, i) => {
          if (s.status === 'pending' && selected !== s.name) return null;
          const list = stepItems(s.name);
          const bad = list.filter((it) => state.phase[it.key] === 'done' && BAD.includes(statusOf(it.key)));
          const ms = list.map((it) => state.ms[it.key]).find((v) => v !== undefined);
          const tail = s.status === 'running' ? '실행 중' : s.status === 'pending' ? '대기'
            : `${ms !== undefined ? `${(ms / 1000).toFixed(1)}s · ` : ''}${bad.length ? bad.map((it) => `${WORD[statusOf(it.key)]} ${it.title}`).join(', ') : '모두 통과'}`;
          const open = isOpen(s);
          return (
            <div key={s.name}>
              <button type="button" aria-expanded={open} onClick={() => setSelected(selected === s.name ? null : s.name)}
                className={cn('flex min-h-6 w-full items-center gap-1.5 text-left font-semibold', s.status === 'failed' ? RED : s.status === 'running' ? SKY : s.status === 'done' ? GREEN : MUTED)}>
                {open ? <ChevronDown className="h-3 w-3 shrink-0" aria-hidden /> : <ChevronRight className="h-3 w-3 shrink-0" aria-hidden />}
                <span className="shrink-0">[{i + 1}/{state.steps.length}] {s.label}</span>
                <span className={cn('truncate font-normal', MUTED)}>{formatNumber(s.total)}개 · {tail}</span>
              </button>
              {open && list.map(itemLines)}
            </div>
          );
        })}
        {state.error && <p className={cn('font-semibold', RED)}>{state.error}</p>}
        {!running && !state.error && <p className={cn('font-semibold', count('fail') || count('error') ? RED : count('warn') ? AMBER : GREEN)}>
          {state.stopped ? '중지' : '완료'} · {formatNumber(done.length)}/{formatNumber(state.order.length)} · {clock}
        </p>}
      </div>
      <footer className={cn('flex flex-wrap gap-3 border-t border-zinc-700 px-3.5 py-1.5 text-xs text-zinc-400', BAR)}>
        <span className="tabular-nums">{formatNumber(done.length)}/{formatNumber(state.order.length)}</span>{tally}
      </footer>
    </section>
  );

  return popped
    ? <PopoutWindow name="inspector-run" title={`${clusterName} 인스펙터 실행`} onClose={() => setPopped(false)} onBlocked={() => setPopped(false)}>{panel}</PopoutWindow>
    : panel;
}
