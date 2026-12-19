import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Filter } from 'lucide-react';
import { EmptyState } from '@/components/common';
import { cn } from '@/lib/utils';
import { MacCard } from '@/components/ui/MacCard';
import { fieldClass } from '@/components/ui/input';
import { agentLabel } from './api';
import type { LogProps, AgentsState } from './types';
import { CONSOLE_GRID, INPUT, LABEL } from './constants';
import { ControlCard, RightColumn, AgentSection } from './ConsoleParts';
import { useBufferedSseStream, useStreamRunLog } from './useCiliumStream';
import { StreamIndicator, StreamRunBar } from './StreamParts';

// ── Tab 2: Cilium Monitor stream ─────────────────────────────────────────────

const MONITOR_TYPES = ['drop', 'trace', 'capture', 'debug', 'recorder', 'agent', 'l7'] as const;
type MonitorType = typeof MONITOR_TYPES[number];

interface MonitorEvent {
  ts: number;
  raw: string;
  kind?: string;
  parsed?: Record<string, unknown>;
}

export function MonitorTab({ clusterId, agentsState, runLog }: LogProps & { clusterId: string; agentsState: AgentsState }) {
  const agents = agentsState.agents;
  const readyAgents = agents.filter((a) => a.ready);
  const fid = useId();
  const [podName, setPodName] = useState<string>('');
  const [types, setTypes] = useState<Set<MonitorType>>(new Set(['drop', 'trace']));
  const [relatedTo, setRelatedTo] = useState<string>('');
  const [startErr, setStartErr] = useState<string | null>(null);
  const [filterText, setFilterText] = useState('');
  const stream = useBufferedSseStream<MonitorEvent>(1000, (text) => ({ ts: Date.now(), raw: text, kind: 'meta' }));
  const { events, running, paused, ended } = stream;
  const slog = useStreamRunLog(runLog);

  useEffect(() => {
    if (!podName && readyAgents.length > 0) setPodName(readyAgents[0].podName);
  }, [readyAgents, podName]);

  const start = () => {
    if (!podName) { setStartErr('에이전트 파드를 선택하세요.'); return; }
    setStartErr(null);
    const params = new URLSearchParams({
      pod_name: podName,
      ...(types.size > 0 ? { types: Array.from(types).join(',') } : {}),
      ...(relatedTo ? { related_to: relatedTo } : {}),
    });
    const a = agents.find((x) => x.podName === podName);
    const life = slog.begin(
      'Cilium 모니터 스트림',
      `${a ? agentLabel(a) : podName} 에서 모니터 스트림 시작 요청 — 유형 ${types.size > 0 ? Array.from(types).join(',') : '전체'}${relatedTo ? ` · related-to ${relatedTo}` : ''}`,
    );
    stream.start(`/api/v1/cilium/${clusterId}/monitor/stream?${params.toString()}`, (line) => {
      let parsed: Record<string, unknown> | undefined;
      try { parsed = JSON.parse(line); } catch { /* keep raw */ }
      const kind = (parsed && typeof parsed.kind === 'string') ? (parsed.kind as string) : undefined;
      return { ts: Date.now(), raw: line, kind, parsed };
    }, life);
  };

  const filtered = useMemo(() => {
    if (!filterText.trim()) return events;
    const q = filterText.toLowerCase();
    return events.filter((e) => e.raw.toLowerCase().includes(q));
  }, [events, filterText]);

  const typeSummary = types.size === 0 ? '모든 유형' : Array.from(types).join(', ');

  return (
    <div className={CONSOLE_GRID}>
      <ControlCard
        titleExtra={<StreamIndicator running={running} paused={paused} ended={ended} count={events.length} />}
        runBar={
          <StreamRunBar
            running={running}
            paused={paused}
            canClear={events.length > 0}
            startLabel="모니터 시작"
            onStart={start}
            onStop={() => { stream.stop(); slog.stopped(); }}
            onTogglePause={() => { slog.note('info', paused ? '화면 반영 재개' : '화면 반영 일시정지 — 수신은 계속됩니다'); stream.togglePause(); }}
            onClear={stream.clear}
            error={startErr ?? stream.err}
          />
        }
      >
        <AgentSection podName={podName} setPodName={setPodName} agentsState={agentsState} disabled={running} />
        <div className="px-4 py-3 space-y-3">
          <div>
            <p className={LABEL}>이벤트 유형</p>
            <TypeFilter types={types} setTypes={setTypes} disabled={running} />
            <p className="mt-1 text-xs text-muted-foreground">선택: {typeSummary}</p>
          </div>
          <div>
            <label htmlFor={`${fid}-related`} className={LABEL}>related-to (endpoint ID)</label>
            <input
              id={`${fid}-related`}
              value={relatedTo}
              onChange={(e) => setRelatedTo(e.target.value)}
              disabled={running}
              placeholder="예: 1234"
              className={`${INPUT} font-mono`}
            />
            <p className="mt-1 text-xs text-muted-foreground">비우면 모든 endpoint 의 이벤트를 받습니다. 실행 중에는 바꿀 수 없습니다.</p>
          </div>
        </div>
      </ControlCard>

      <RightColumn>
        <MacCard
          title="실시간 이벤트"
          actions={
            <div className="flex items-center gap-2">
              <Filter className="w-3.5 h-3.5 text-muted-foreground" aria-hidden />
              <input
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="텍스트로 필터링…"
                aria-label="이벤트 텍스트 필터"
                className={cn(fieldClass, 'w-48 h-8 text-sm px-2.5')}
              />
            </div>
          }
          rootClassName="min-w-0 flex flex-col flex-1 min-h-0"
          bodyPadding="p-0"
          className="flex flex-col flex-1 min-h-0"
        >
          <EventList events={filtered} />
        </MacCard>
      </RightColumn>
    </div>
  );
}

function TypeFilter({ types, setTypes, disabled }: { types: Set<MonitorType>; setTypes: (s: Set<MonitorType>) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);
  const label = types.size === 0 ? '모든 유형' : Array.from(types).join(', ');
  const popId = useId();

  // 드롭다운 열릴 때 버튼 위치 측정 — 부모 MacCard 의 overflow:hidden 회피용 portal.
  useEffect(() => {
    if (!open) { setPos(null); return; }
    const update = () => {
      const el = buttonRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      setPos({ top: rect.bottom + 4, left: rect.left });
    };
    update();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [open]);

  // 외부 클릭·Esc 로 닫기 — Esc 는 버튼으로 포커스를 돌려 키보드 사용자가 길을 잃지 않게 한다(D-178).
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (buttonRef.current?.contains(t)) return;
      if (popRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
      buttonRef.current?.focus();
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        disabled={disabled}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={open ? popId : undefined}
        aria-label={`이벤트 유형 필터 — ${label}`}
        className={cn(fieldClass, 'px-2.5 py-1.5 flex items-center gap-1.5 w-full')}
      >
        <Filter className="w-3.5 h-3.5 text-muted-foreground" aria-hidden />
        <span className="truncate">{label}</span>
        <ChevronDown className="w-3 h-3 text-muted-foreground" aria-hidden />
      </button>
      {open && pos && createPortal(
        <div
          ref={popRef}
          id={popId}
          role="group"
          aria-label="이벤트 유형"
          style={{ top: pos.top, left: pos.left }}
          className="fixed z-50 w-56 bg-card border border-border rounded-md shadow-card p-2 space-y-1"
        >
          {MONITOR_TYPES.map((t) => (
            <label key={t} className="flex items-center gap-2 text-sm px-2 py-1 rounded-md hover:bg-secondary cursor-pointer">
              <input
                type="checkbox"
                className="accent-primary"
                checked={types.has(t)}
                onChange={(e) => {
                  const next = new Set(types);
                  if (e.target.checked) next.add(t); else next.delete(t);
                  setTypes(next);
                }}
              />
              {t}
            </label>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}

function EventList({ events }: { events: MonitorEvent[] }) {
  const ref = useRef<HTMLDivElement>(null);
  // 자동 스크롤
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [events.length]);

  if (events.length === 0) {
    return (
      <EmptyState compact title="이벤트가 없습니다." description="모니터 시작을 누르거나 잠시 기다려 주세요." />
    );
  }
  // 스크롤은 결과 카드 안 이 목록 한 겹 — 바깥에 max-h 를 또 걸지 않는다(§12.6.1).
  return (
    <div ref={ref} className="flex-1 min-h-0 overflow-auto font-mono text-xs leading-snug bg-background">
      {events.map((e, i) => (
        <div
          key={i}
          className={`px-3 py-1.5 border-b border-border/30 hover:bg-secondary/30 ${
            e.kind === 'error' ? 'text-status-critical' : e.kind === 'meta' ? 'text-muted-foreground' : ''
          }`}
        >
          <span className="text-muted-foreground mr-2">{new Date(e.ts).toLocaleTimeString()}</span>
          <span className="break-all">{prettyEvent(e)}</span>
        </div>
      ))}
    </div>
  );
}

function prettyEvent(e: MonitorEvent): string {
  if (!e.parsed) return e.raw;
  const p = e.parsed as Record<string, unknown>;
  if (e.kind === 'meta') return `[meta] ${String(p.executed ?? e.raw)}`;
  if (e.kind === 'error') return `[error] ${String(p.data ?? e.raw)}`;
  // cilium monitor json 의 흔한 필드 요약
  const verdict = p.Verdict ?? p.verdict;
  const reason = p.reason ?? p.Reason ?? p.dropReason;
  const src = p.source ?? p.Source;
  const dst = p.destination ?? p.Destination;
  const summary = p.summary ?? p.Summary;
  const parts: string[] = [];
  if (verdict) parts.push(String(verdict));
  if (reason) parts.push(`reason=${String(reason)}`);
  if (src) parts.push(`src=${shortDesc(src)}`);
  if (dst) parts.push(`dst=${shortDesc(dst)}`);
  if (summary) parts.push(String(summary));
  return parts.length > 0 ? parts.join(' · ') : e.raw;
}

function shortDesc(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return String(o.podName ?? o.pod_name ?? o.namespace ?? o.identity ?? JSON.stringify(o));
  }
  return String(v);
}
