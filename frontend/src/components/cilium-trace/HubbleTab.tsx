import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Info } from 'lucide-react';
import { EmptyState, ErrorState, LoadingState } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import { useAnalyzeNamespaces, useAnalyzePods } from '@/hooks/useIncidentAnalysis';
import { CIRCLE_ICON } from '@/components/common/StatusBadge';
import type { LogProps } from './types';
import { CONSOLE_GRID, INPUT, LABEL } from './constants';
import { ControlCard, RightColumn } from './ConsoleParts';
import { useBufferedSseStream, useStreamRunLog } from './useCiliumStream';
import { StreamIndicator, StreamRunBar } from './StreamParts';

// ── Tab 3: Hubble flow stream ───────────────────────────────────────────────

interface HubbleFlowEvent {
  ts: number;
  raw: string;
  parsed?: Record<string, unknown>;
  /** 스트림 안내 줄(서버 종료 등) — flow 가 아니다. */
  note?: string;
}

// Hubble flow 필터 자동완성용 정적 enum.
const HUBBLE_PROTOCOLS = ['tcp', 'udp', 'http', 'dns', 'icmp', 'sctp', 'kafka', 'grpc'] as const;
const HUBBLE_VERDICTS = ['FORWARDED', 'DROPPED', 'AUDIT', 'ERROR', 'REDIRECTED', 'TRACED'] as const;

interface HubbleTabProps {
  clusterId: string;
  statusLoading: boolean;
  /** 상태 조회 실패(요청 실패 또는 서버 error) — 미설치로 오인하지 않도록 따로 받는다(D-173). */
  statusError: unknown;
  onRetryStatus: () => void;
  /** 상태 조회 성공 시에만 boolean. */
  hubbleInstalled?: boolean;
}

export function HubbleTab({ clusterId, statusLoading, statusError, onRetryStatus, hubbleInstalled, runLog }: HubbleTabProps & LogProps) {
  const [filters, setFilters] = useState({
    fromPod: '',
    toPod: '',
    fromNamespace: '',
    toNamespace: '',
    protocol: '',
    verdict: '',
  });
  const fid = useId();
  const stream = useBufferedSseStream<HubbleFlowEvent>(1500, (text) => ({ ts: Date.now(), raw: text, note: text }));
  const { events, running, paused, ended } = stream;
  const slog = useStreamRunLog(runLog);

  // 클러스터 namespace 목록 — datalist 소스.
  const { data: nsData } = useAnalyzeNamespaces(clusterId);
  // 입력된 from/to namespace 의 pod 목록 — datalist 소스.
  const { data: fromPodsData } = useAnalyzePods(clusterId, filters.fromNamespace);
  const { data: toPodsData } = useAnalyzePods(clusterId, filters.toNamespace);

  // 실시간 flow 이벤트에서 관측된 namespace/pod 누적 — autocomplete 보조.
  const [seenNs, setSeenNs] = useState<Set<string>>(new Set());
  const [seenPods, setSeenPods] = useState<Set<string>>(new Set());

  // 들어오는 events 마다 flow.source/destination 의 namespace, pod_name 추출.
  useEffect(() => {
    if (events.length === 0) return;
    const ns = new Set(seenNs);
    const pods = new Set(seenPods);
    let nsChanged = false;
    let podsChanged = false;
    for (const ev of events) {
      const flow = (ev.parsed as Record<string, unknown> | undefined)?.flow as Record<string, unknown> | undefined;
      const candidates: Array<Record<string, unknown> | undefined> = [
        flow?.source as Record<string, unknown> | undefined,
        flow?.destination as Record<string, unknown> | undefined,
      ];
      for (const ep of candidates) {
        if (!ep) continue;
        const epNs = typeof ep.namespace === 'string' ? ep.namespace : undefined;
        const epPod = typeof ep.pod_name === 'string' ? ep.pod_name : undefined;
        if (epNs && !ns.has(epNs)) { ns.add(epNs); nsChanged = true; }
        if (epNs && epPod) {
          const key = `${epNs}/${epPod}`;
          if (!pods.has(key)) { pods.add(key); podsChanged = true; }
        }
      }
    }
    if (nsChanged) setSeenNs(ns);
    if (podsChanged) setSeenPods(pods);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events]);

  // ── datalist 데이터 합치기 ───────────────────────────────────────────────
  const namespaceOptions = useMemo(() => {
    const set = new Set<string>(seenNs);
    for (const n of nsData?.namespaces ?? []) set.add(n.name);
    return Array.from(set).sort();
  }, [nsData, seenNs]);

  const fromPodOptions = useMemo(() => {
    const set = new Set<string>();
    for (const p of fromPodsData?.pods ?? []) set.add(`${p.namespace}/${p.name}`);
    for (const k of seenPods) {
      if (!filters.fromNamespace || k.startsWith(`${filters.fromNamespace}/`)) set.add(k);
    }
    return Array.from(set).sort();
  }, [fromPodsData, seenPods, filters.fromNamespace]);

  const toPodOptions = useMemo(() => {
    const set = new Set<string>();
    for (const p of toPodsData?.pods ?? []) set.add(`${p.namespace}/${p.name}`);
    for (const k of seenPods) {
      if (!filters.toNamespace || k.startsWith(`${filters.toNamespace}/`)) set.add(k);
    }
    return Array.from(set).sort();
  }, [toPodsData, seenPods, filters.toNamespace]);

  const filterSummary = useMemo(() => {
    const parts: string[] = [];
    if (filters.fromNamespace) parts.push(`from-namespace=${filters.fromNamespace}`);
    if (filters.fromPod)       parts.push(`from-pod=${filters.fromPod}`);
    if (filters.toNamespace)   parts.push(`to-namespace=${filters.toNamespace}`);
    if (filters.toPod)         parts.push(`to-pod=${filters.toPod}`);
    if (filters.protocol)      parts.push(`protocol=${filters.protocol}`);
    if (filters.verdict)       parts.push(`verdict=${filters.verdict}`);
    return parts.length > 0 ? parts.join(' ') : '필터 없음(전체 흐름)';
  }, [filters]);

  const start = () => {
    const params = new URLSearchParams();
    if (filters.fromPod)       params.set('from_pod', filters.fromPod);
    if (filters.toPod)         params.set('to_pod', filters.toPod);
    if (filters.fromNamespace) params.set('from_namespace', filters.fromNamespace);
    if (filters.toNamespace)   params.set('to_namespace', filters.toNamespace);
    if (filters.protocol)      params.set('protocol', filters.protocol);
    if (filters.verdict)       params.set('verdict', filters.verdict);

    const life = slog.begin('Hubble 흐름 스트림', `hubble-relay 에 흐름 관찰(follow) 스트림 시작 요청 — ${filterSummary}`);
    stream.start(`/api/v1/cilium/${clusterId}/hubble/stream?${params.toString()}`, (line) => {
      let parsed: Record<string, unknown> | undefined;
      try { parsed = JSON.parse(line); } catch { /* raw */ }
      return { ts: Date.now(), raw: line, parsed };
    }, life);
  };

  const verdictCounts = useMemo(() => {
    const c = { FORWARDED: 0, DROPPED: 0, AUDIT: 0, OTHER: 0 };
    for (const e of events) {
      if (e.note) continue;
      const v = (e.parsed as Record<string, unknown> | undefined)?.flow as Record<string, unknown> | undefined;
      const verdict = String((v ?? e.parsed ?? {})?.verdict ?? '');
      if (verdict in c) c[verdict as keyof typeof c]++;
      else if (verdict) c.OTHER++;
    }
    return c;
  }, [events]);
  const flowCount = events.filter((e) => !e.note).length;

  // 분기 순서: 상태 로딩 → 상태 조회 실패(ErrorState) → 조회 성공 + 미설치일 때만 설치 안내(D-173).
  if (statusLoading) {
    return <LoadingState label="Hubble Relay 상태 확인 중…" />;
  }
  if (statusError) {
    return (
      <ErrorState
        error={statusError}
        title="Hubble Relay 상태를 확인하지 못했습니다"
        onRetry={onRetryStatus}
      />
    );
  }
  if (hubbleInstalled === false) {
    return (
      <EmptyState
        icon={Info}
        title="Hubble Relay 가 설치되어 있지 않습니다."
        description="상태 조회 결과 hubble-relay 서비스가 없습니다. 아래 명령 또는 helm 으로 hubble-relay 를 배포하면 흐름을 볼 수 있습니다."
      >
        <code className="mt-3 px-1.5 py-0.5 rounded-md bg-secondary text-sm">cilium hubble enable --ui</code>
      </EmptyState>
    );
  }

  const filterInputs: { key: keyof typeof filters; placeholder: string; label: string; list: string }[] = [
    { key: 'fromNamespace', placeholder: 'from-namespace', label: '출발 네임스페이스', list: `${fid}-ns` },
    { key: 'fromPod', placeholder: 'ns/이름', label: '출발 파드', list: `${fid}-from-pod` },
    { key: 'toNamespace', placeholder: 'to-namespace', label: '목적 네임스페이스', list: `${fid}-ns` },
    { key: 'toPod', placeholder: 'ns/이름', label: '목적 파드', list: `${fid}-to-pod` },
    { key: 'protocol', placeholder: 'tcp/udp/http/dns', label: '프로토콜', list: `${fid}-protocol` },
    { key: 'verdict', placeholder: 'FORWARDED/DROPPED', label: '판정 (verdict)', list: `${fid}-verdict` },
  ];

  return (
    <div className={CONSOLE_GRID}>
      <ControlCard
        titleExtra={<StreamIndicator running={running} paused={paused} ended={ended} count={flowCount} />}
        runBar={
          <StreamRunBar
            running={running}
            paused={paused}
            canClear={events.length > 0}
            startLabel="스트림 시작"
            onStart={start}
            onStop={() => { stream.stop(); slog.stopped(); }}
            onTogglePause={() => { slog.note('info', paused ? '화면 반영 재개' : '화면 반영 일시정지 — 수신은 계속됩니다'); stream.togglePause(); }}
            onClear={stream.clear}
            error={stream.err}
          />
        }
      >
        <div className="px-4 py-3 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            {filterInputs.map((fi) => (
              <div key={fi.key} className="min-w-0">
                <label htmlFor={`${fid}-${fi.key}`} className={LABEL}>{fi.label}</label>
                <input
                  id={`${fid}-${fi.key}`}
                  value={filters[fi.key]}
                  onChange={(e) => setFilters((s) => ({ ...s, [fi.key]: e.target.value }))}
                  disabled={running}
                  placeholder={fi.placeholder}
                  list={fi.list}
                  className={`${INPUT} px-2.5`}
                />
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">빈 칸은 조건에서 빠집니다. 실행 중에는 바꿀 수 없습니다 — 중지 후 고쳐 다시 시작하세요.</p>

          {/* 자동완성 데이터 — namespace / pod 는 API + 관측, protocol / verdict 는 정적 enum */}
          <datalist id={`${fid}-ns`}>
            {namespaceOptions.map((n) => <option key={n} value={n} aria-label={n} />)}
          </datalist>
          <datalist id={`${fid}-from-pod`}>
            {fromPodOptions.map((p) => <option key={p} value={p} aria-label={p} />)}
          </datalist>
          <datalist id={`${fid}-to-pod`}>
            {toPodOptions.map((p) => <option key={p} value={p} aria-label={p} />)}
          </datalist>
          <datalist id={`${fid}-protocol`}>
            {HUBBLE_PROTOCOLS.map((p) => <option key={p} value={p} aria-label={p} />)}
          </datalist>
          <datalist id={`${fid}-verdict`}>
            {HUBBLE_VERDICTS.map((v) => <option key={v} value={v} aria-label={v} />)}
          </datalist>
        </div>
      </ControlCard>

      <RightColumn>
        <MacCard
          title="Hubble 흐름"
          titleExtra={
            <span className="flex items-center gap-3 text-xs text-muted-foreground tabular-nums">
              <span className="inline-flex items-center gap-1" title="FORWARDED">
                <CIRCLE_ICON.healthy className="w-3 h-3" /> <span className="sr-only">FORWARDED</span>{verdictCounts.FORWARDED}
              </span>
              <span className={`inline-flex items-center gap-1 ${verdictCounts.DROPPED > 0 ? 'text-status-critical' : ''}`} title="DROPPED">
                <CIRCLE_ICON.critical className="w-3 h-3" /> <span className="sr-only">DROPPED</span>{verdictCounts.DROPPED}
              </span>
            </span>
          }
          rootClassName="min-w-0 flex flex-col flex-1 min-h-0"
          bodyPadding="p-0"
          className="flex flex-col flex-1 min-h-0"
        >
          <FlowList events={events} />
        </MacCard>
      </RightColumn>
    </div>
  );
}

function FlowList({ events }: { events: HubbleFlowEvent[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [events.length]);
  if (events.length === 0) {
    return (
      <EmptyState compact title="흐름이 아직 없습니다." description="스트림 시작을 눌러 Hubble 흐름 관찰(follow)을 시작하세요." />
    );
  }
  // 스크롤은 결과 카드 안 이 목록 한 겹 — 바깥에 max-h 를 또 걸지 않는다(§12.6.1).
  return (
    <div ref={ref} className="flex-1 min-h-0 overflow-auto divide-y divide-border/40">
      {events.map((e, i) => {
        if (e.note) {
          return (
            <div key={i} className="px-3 py-1.5 text-xs text-muted-foreground flex items-center gap-2">
              <span className="font-mono tabular-nums">{new Date(e.ts).toLocaleTimeString()}</span>
              <Info className="w-3 h-3" aria-hidden />
              <span>{e.note}</span>
            </div>
          );
        }
        const flow = ((e.parsed?.flow as Record<string, unknown>) ?? e.parsed ?? {}) as Record<string, unknown>;
        const verdict = String(flow.verdict ?? '');
        const verdictClr =
          verdict === 'DROPPED' ? 'text-status-critical'
          : verdict === 'AUDIT' ? 'text-status-warning' : 'text-muted-foreground';
        const summary = String(flow.Summary ?? flow.summary ?? '');
        const src = flow.source as Record<string, unknown> | undefined;
        const dst = flow.destination as Record<string, unknown> | undefined;
        const srcLabel = `${(src?.namespace as string) ?? '?'}/${(src?.pod_name as string) ?? '?'}`;
        const dstLabel = `${(dst?.namespace as string) ?? '?'}/${(dst?.pod_name as string) ?? '?'}`;
        const dropReason = flow.drop_reason_desc ?? flow.drop_reason;
        return (
          <div key={i} className="px-3 py-1.5 hover:bg-secondary/30 text-xs font-mono">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-muted-foreground tabular-nums">{new Date(e.ts).toLocaleTimeString()}</span>
              <span className={`font-semibold ${verdictClr}`}>{verdict || '?'}</span>
              {dropReason ? (
                <span className="text-status-critical">[{String(dropReason)}]</span>
              ) : null}
              <span className="text-foreground">{srcLabel}</span>
              <span className="text-muted-foreground" aria-hidden>→</span>
              <span className="text-foreground">{dstLabel}</span>
            </div>
            {summary && <div className="text-muted-foreground truncate pl-1">{summary}</div>}
          </div>
        );
      })}
    </div>
  );
}
