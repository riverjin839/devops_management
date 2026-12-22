// K8S 인스펙터 ▸ 실행 — 좌: 그룹(DAY0~3·사용자)·영역·실행기·SSH 접속 / 우: 진행(실행기 단계 바·진행 막대) + 결과 시트.
// 실행 중에는 SSE `step`·`item` 이벤트로 단계가 대기 → 진행(회전, 강조색) → 완료(채움)·실패(위험색)로 바뀌고,
// 행은 대기 → 진행 → 결과(레벨 글자, D-266)로 바뀐다. 오류는 toast 로만 띄운다(실행 로그 영역 없음 — CLAUDE.md).
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, ChevronDown, ChevronRight, Play, Search, Square, X } from 'lucide-react';
import { useCanOperate } from '@/hooks/useCanOperate';
import { streamLogged, useRunLog } from '@/hooks/useRunLog';
import { useUrlParams } from '@/hooks/useUrlParams';
import { useAdvanceInspector, useInspectorCluster, useInspectorItems, useInspectorRuns, useInvalidateInspector } from '@/hooks/useInspector';
import { inspectorApi } from '@/services/api';
import { cn, formatApiError } from '@/lib/utils';
import { InfoHint, LoadingState, SegTabs, useToast } from '@/components/common';
import { EmptyState, ErrorState } from '@/components/common/EmptyState';
import { MacCard } from '@/components/ui/MacCard';
import { BTN, BTN_PRIMARY, SHEET_TD, SHEET_TH, LEVEL_TEXT } from '@/components/manager/shared';
import type {
  InspectorArea, InspectorExecutor, InspectorItem, InspectorNodeHit, InspectorResult, InspectorRun, InspectorStatus, InspectorStep,
} from '@/types';
import { useSshLogin } from '@/hooks/useSshLogin';
import { SSH_KEEP_NOTE } from '@/lib/sshSession';
import {
  AREAS, AREA_LABEL, EXECUTORS, EX_LABEL, INPUT, LABEL, LAYOUT, ROW, STATUS_LABEL, STATUS_LEVEL, STATUS_RANK, TABLE, fmtTime, targetLabel,
} from './inspectorMeta';
import { GroupChips, PassCell } from './InspectorCells';

const ORDER: InspectorExecutor[] = ['k8s_api', 'python', 'bash', 'ansible'];
type RowPhase = 'wait' | 'run' | 'done';
interface Live { clusterId: string; seq: number | null; finished: boolean; order: string[]; phase: Record<string, RowPhase>; steps: InspectorStep[]; results: Record<string, InspectorResult> }

function StepDot({ st, n }: { st: InspectorStep['status']; n: number }) {
  if (st === 'done') return <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-foreground"><Check className="h-3.5 w-3.5" aria-hidden /></span>;
  if (st === 'failed') return <span className="flex h-6 w-6 items-center justify-center rounded-full bg-status-critical text-primary-foreground"><X className="h-3.5 w-3.5" aria-hidden /></span>;
  if (st === 'running') return (
    <span className="relative flex h-6 w-6 items-center justify-center text-xs font-semibold text-primary">
      <span className="absolute inset-0 animate-spin rounded-full border-2 border-primary/25 border-t-primary motion-reduce:animate-none" aria-hidden />{n}
    </span>
  );
  return <span className="flex h-6 w-6 items-center justify-center rounded-full border border-border text-xs text-muted-foreground">{n}</span>;
}

function RowState({ phase, status }: { phase: RowPhase | undefined; status: InspectorStatus | 'pending' }) {
  if (phase === 'wait') return <span className="block h-4 w-4 p-[3px]" title="대기"><span className="block h-full w-full rounded-full border border-border" /></span>;
  if (phase === 'run') return <span role="img" aria-label="진행 중" className="block h-4 w-4 animate-spin rounded-full border-2 border-primary/25 border-t-primary motion-reduce:animate-none" />;
  return <span className={cn('whitespace-nowrap text-xs', LEVEL_TEXT[STATUS_LEVEL[status]] || 'text-muted-foreground')}>{STATUS_LABEL[status] ?? status}</span>;
}

/** 실행기 단계 바 + 항목 진행 막대 — 실행 중·직후에만 보인다. */
function Progress({ live }: { live: Live }) {
  const total = live.order.length;
  const done = live.order.filter((k) => live.phase[k] === 'done').length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const tally = live.order.reduce((a, k) => {
    const st = live.results[k]?.status;
    return st ? { ...a, [st]: (a[st] ?? 0) + 1 } : a;
  }, {} as Partial<Record<string, number>>);
  const steps: (Omit<InspectorStep, 'name'> & { name: string })[] = [...live.steps, {
    name: 'result', label: '결과', status: live.finished ? 'done' : 'pending', done: 0, total: 0,
  }];
  return (
    <div className="space-y-2 border-b border-border px-4 py-3" aria-live="polite">
      <ol aria-label="실행 단계" className="flex items-start">
        {steps.map((s, i) => (
          <li key={s.name} aria-current={s.status === 'running' ? 'step' : undefined} className="flex flex-1 items-start last:flex-none">
            <span className="flex flex-col items-center gap-1">
              <StepDot st={s.status} n={i + 1} />
              <span className={cn('whitespace-nowrap text-xs', s.status === 'running' ? 'font-semibold text-foreground'
                : s.status === 'failed' ? 'text-status-critical' : s.status === 'done' ? 'text-foreground' : 'text-muted-foreground')}>{s.label}</span>
              <span className="h-4 whitespace-nowrap text-xs tabular-nums text-muted-foreground">{s.total ? `${s.done}/${s.total}` : ''}</span>
            </span>
            {i < steps.length - 1 && (
              <span aria-hidden className="mx-2 mt-3 h-0.5 flex-1 overflow-hidden rounded-full bg-border">
                <span className={cn('block h-full w-full origin-left transition-transform duration-300', s.status === 'failed' ? 'bg-status-critical' : 'bg-primary',
                  s.status === 'done' || s.status === 'failed' ? 'scale-x-100' : s.status === 'running' ? 'scale-x-50' : 'scale-x-0')} />
              </span>
            )}
          </li>
        ))}
      </ol>
      <div className="flex items-center gap-3">
        <span className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="항목 진행">
          <span className={cn('absolute inset-0 origin-left bg-primary transition-transform duration-300', SCALE_STEPS[Math.round(pct / 5)])} />
          {!live.finished && <span className="absolute inset-0 animate-pulse bg-primary/10 motion-reduce:animate-none" />}
        </span>
        <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
          {done}/{total}
          {tally.fail ? <span className="ml-2 font-semibold text-status-critical">실패 {tally.fail}</span> : null}
          {tally.warn ? <span className="ml-2 text-status-warning">경고 {tally.warn}</span> : null}
          {tally.error ? <span className="ml-2">수집 실패 {tally.error}</span> : null}
        </span>
      </div>
    </div>
  );
}
// 진행 막대 — 인라인 스타일 금지라 5% 단위 scaleX 클래스로(width 애니메이션 금지, DESIGN_SYSTEM §7).
const SCALE_STEPS = ['scale-x-0', 'scale-x-[0.05]', 'scale-x-[0.1]', 'scale-x-[0.15]', 'scale-x-[0.2]', 'scale-x-[0.25]', 'scale-x-[0.3]', 'scale-x-[0.35]', 'scale-x-[0.4]', 'scale-x-[0.45]',
  'scale-x-[0.5]', 'scale-x-[0.55]', 'scale-x-[0.6]', 'scale-x-[0.65]', 'scale-x-[0.7]', 'scale-x-[0.75]', 'scale-x-[0.8]', 'scale-x-[0.85]', 'scale-x-[0.9]', 'scale-x-[0.95]', 'scale-x-100'];

function NodeHits({ nodes }: { nodes: InspectorNodeHit[] }) {
  return (
    <ul className="flex flex-wrap gap-1" aria-label="해당 노드">
      {nodes.slice(0, 60).map((n) => (
        <li key={n.name} title={`${STATUS_LABEL[n.status] ?? n.status} — ${n.value}`} className="rounded border border-border px-1.5 text-xs text-foreground">
          {n.name} <span className="text-muted-foreground">{n.value}</span>
        </li>
      ))}
      {nodes.length > 60 && <li className="text-xs text-muted-foreground">외 {nodes.length - 60}</li>}
    </ul>
  );
}

function HistoryTable({ runs, names }: { runs: InspectorRun[]; names: Record<string, string> }) {
  return (
    <table className={TABLE}>
      <thead>
        <tr>
          <th className={cn(SHEET_TH, 'text-right')}>#</th><th className={SHEET_TH}>시각</th><th className={SHEET_TH}>그룹</th>
          <th className={cn(SHEET_TH, 'text-right')}>항목</th><th className={cn(SHEET_TH, 'text-right')}>통과</th>
          <th className={cn(SHEET_TH, 'text-right')}>경고</th><th className={cn(SHEET_TH, 'text-right')}>실패</th>
          <th className={cn(SHEET_TH, 'text-right')}>수집 실패</th><th className={SHEET_TH}>실행</th>
        </tr>
      </thead>
      <tbody>
        {runs.map((h) => (
          <tr key={h.id} className={ROW}>
            <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{h.seq}</td>
            <td className={cn(SHEET_TD, 'tabular-nums')}>{fmtTime(h.startedAt)}</td>
            <td className={SHEET_TD}>
              {h.groupKeys.length ? <GroupChips keys={h.groupKeys} names={names} /> : <span className="text-muted-foreground">선택 항목</span>}
              {h.status === 'failed' && <span className="ml-1 text-xs text-status-critical" title={h.error ?? ''}>실패</span>}
            </td>
            <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{h.itemCount}</td>
            <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{(h.summary.pass ?? 0) + (h.summary.na ?? 0)}</td>
            <td className={cn(SHEET_TD, 'text-right tabular-nums', h.summary.warn ? 'text-status-warning' : 'text-muted-foreground')}>{h.summary.warn ?? 0}</td>
            <td className={cn(SHEET_TD, 'text-right tabular-nums', h.summary.fail ? 'text-status-critical' : 'text-muted-foreground')}>{h.summary.fail ?? 0}</td>
            <td className={cn(SHEET_TD, 'text-right tabular-nums text-muted-foreground')}>{h.summary.error ?? 0}</td>
            <td className={SHEET_TD}>{h.requestedBy}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function RunTab({ clusterId, clusterName }: { clusterId: string; clusterName: string }) {
  const detailQ = useInspectorCluster(clusterId);
  const detail = detailQ.data && detailQ.data.cluster.id === clusterId ? detailQ.data : undefined;
  const itemsQ = useInspectorItems();
  const items = useMemo(() => (itemsQ.data?.items ?? []).filter((it) => it.enabled), [itemsQ.data]);
  const groupNames = useMemo(() => Object.fromEntries((itemsQ.data?.groups ?? []).map((g) => [g.key, g.name])), [itemsQ.data]);
  const [params, setParams] = useUrlParams({ view: 'results', groups: '' });
  const view = params.view === 'history' ? 'history' : 'results';
  const stage = detail?.state.stage ?? 'day2';
  const selGroups = params.groups ? params.groups.split(',').filter(Boolean) : [stage];
  const setGroups = (g: string[]) => setParams({ groups: g.join(',') || null });
  const [areaOff, setAreaOff] = useState<Set<InspectorArea>>(new Set());
  const [exOff, setExOff] = useState<Set<InspectorExecutor>>(new Set());
  const [ssh, setSsh] = useState({ port: 22, privateKey: '', keyMode: false, useSudo: true });
  const { username, setUsername, password, setPassword } = useSshLogin();
  const [q, setQ] = useState('');
  const [showOk, setShowOk] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [ack, setAck] = useState(false);
  const [live, setLive] = useState<Live | null>(null);
  const runLog = useRunLog();
  const toast = useToast();
  const { canOperate, withHint } = useCanOperate(clusterId || null);
  const invalidate = useInvalidateInspector();
  const advanceM = useAdvanceInspector(clusterId);
  const runsQ = useInspectorRuns(clusterId, view === 'history');
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => { setLive(null); setAck(false); setOpen(null); }, [clusterId]);

  const running = !!live && !live.finished;
  const saved = useMemo(() => Object.fromEntries((detail?.results ?? []).map((r) => [r.key, r])), [detail]);
  const liveRes = live && live.clusterId === clusterId ? live.results : {};
  const resultOf = (k: string): InspectorResult => liveRes[k] ?? saved[k] ?? { key: k, status: 'pending', value: '', nodes: [], checkedAt: null };
  const groupHit = (it: InspectorItem) => it.groups.some((g) => selGroups.includes(g));
  const pool = items.filter((it) => groupHit(it) && !areaOff.has(it.area) && !exOff.has(it.executor));
  const needsSsh = pool.some((it) => it.executor === 'bash' || it.executor === 'ansible');
  const stats = detail?.groups ?? [];
  const cur = stats.find((g) => g.key === stage);
  const next = detail?.nextStage ?? null;
  const blocked = !cur || cur.total === 0 || cur.blockers.length > 0;
  const needAck = !!cur && cur.warns.length > 0 && !ack;

  const toggleIn = <T,>(set: Set<T>, v: T) => { const n = new Set(set); if (n.has(v)) n.delete(v); else n.add(v); return n; };

  const execute = async () => {
    if (running) { abortRef.current?.abort(); return; }
    if (!pool.length) return;
    const order = [...pool].sort((a, b) => ORDER.indexOf(a.executor) - ORDER.indexOf(b.executor)).map((it) => it.key);
    const plan = ORDER.filter((ex) => pool.some((it) => it.executor === ex));
    setLive({
      clusterId, seq: null, finished: false, order, results: {},
      phase: Object.fromEntries(order.map((k) => [k, 'wait' as RowPhase])),
      steps: plan.map((ex) => ({ name: ex, label: EX_LABEL[ex], status: 'pending', done: 0, total: pool.filter((it) => it.executor === ex).length })),
    });
    setShowOk(false);
    const ac = new AbortController();
    abortRef.current = ac;
    const sshBody = needsSsh && (ssh.keyMode ? ssh.privateKey : password)
      ? { username, port: ssh.port, useSudo: ssh.useSudo, ...(ssh.keyMode ? { privateKey: ssh.privateKey } : { password }) }
      : null;
    const title = `${clusterName} 인스펙터 실행`;
    const res = await streamLogged<{ run: InspectorRun }>(runLog, {
      title, url: inspectorApi.runStreamUrl(clusterId), signal: ac.signal,
      body: { groupKeys: selGroups, itemKeys: pool.map((it) => it.key), ssh: sshBody },
      onEvent: (evt) => {
        if (evt.type === 'step') {
          const s = evt as unknown as InspectorStep;
          setLive((l) => (l ? { ...l, steps: l.steps.map((x) => (x.name === s.name ? { ...x, status: s.status, done: s.done, total: s.total } : x)) } : l));
        } else if (evt.type === 'item') {
          const key = String(evt.key ?? '');
          if (evt.status === 'running') {
            setLive((l) => (l ? { ...l, phase: { ...l.phase, [key]: 'run' } } : l));
            return;
          }
          const r: InspectorResult = {
            key, status: evt.status as InspectorStatus, value: String(evt.value ?? ''),
            nodes: Array.isArray(evt.nodes) ? (evt.nodes as InspectorNodeHit[]) : [], checkedAt: null,
          };
          setLive((l) => (l ? { ...l, phase: { ...l.phase, [key]: 'done' }, results: { ...l.results, [key]: r } } : l));
        }
      },
    });
    abortRef.current = null;
    if (!res.ok && !res.aborted) {
      toast.error(`${title} 실패`, res.error instanceof Error && !('response' in res.error) ? res.error.message : formatApiError(res.error));
    } else if (res.ok && res.data.run.status === 'failed') {
      toast.error(`${title} 실패`, `실행 #${res.data.run.seq} — ${res.data.run.error || '서버가 사유를 남기지 않았습니다'}`);
    }
    setLive((l) => (l ? {
      ...l, finished: true, seq: res.ok ? res.data.run.seq : l.seq,
      phase: Object.fromEntries(Object.entries(l.phase).map(([k, p]) => [k, p === 'done' ? p : 'done' as RowPhase])),
    } : l));
    await invalidate();
  };

  const advance = () => {
    if (!next) return;
    advanceM.mutate({ ackWarns: ack }, {
      onSuccess: (st) => { setAck(false); setGroups([st.stage]); toast.success(`${st.stage.toUpperCase()} 로 전환했습니다`); },
      onError: (e) => toast.error(`${next.toUpperCase()} 전환 실패`, formatApiError(e)),
    });
  };

  // 결과 시트 — 문제 먼저, 진행·대기 다음, 정상은 접기.
  const shown = live && live.clusterId === clusterId ? items.filter((it) => live.order.includes(it.key)) : pool;
  const needle = q.trim().toLowerCase();
  const matches = (it: InspectorItem) => !needle || it.title.toLowerCase().includes(needle) || it.key.includes(needle)
    || resultOf(it.key).nodes.some((n) => n.name.toLowerCase().includes(needle));
  const phaseOf = (k: string) => (live && live.clusterId === clusterId ? live.phase[k] : undefined);
  const rows = shown.filter(matches).sort((a, b) => {
    const pa = phaseOf(a.key); const pb = phaseOf(b.key);
    const ra = pa === 'run' ? -1 : pa === 'wait' ? 3.5 : STATUS_RANK[resultOf(a.key).status];
    const rb = pb === 'run' ? -1 : pb === 'wait' ? 3.5 : STATUS_RANK[resultOf(b.key).status];
    return ra - rb;
  });
  const isOk = (it: InspectorItem) => phaseOf(it.key) !== 'run' && phaseOf(it.key) !== 'wait'
    && (resultOf(it.key).status === 'pass' || resultOf(it.key).status === 'na');
  const bad = rows.filter((it) => !isOk(it));
  const ok = rows.filter(isOk);
  const counts = shown.reduce((a, it) => { const s = resultOf(it.key).status; return { ...a, [s]: (a[s] ?? 0) + 1 }; }, {} as Record<string, number>);

  const renderRow = (it: InspectorItem) => {
    const r = resultOf(it.key);
    const ph = phaseOf(it.key);
    const expanded = open === it.key;
    return (
      <Fragment key={it.key}>
        <tr className={cn(ROW, 'cursor-pointer transition-colors duration-700', ph === 'run' && 'bg-primary/5',
          ph !== 'run' && ph !== 'wait' && r.status === 'fail' && 'bg-status-critical/5')}
          onClick={() => setOpen(expanded ? null : it.key)} aria-expanded={expanded}>
          <td className={SHEET_TD}><RowState phase={ph} status={r.status} /></td>
          <td className={cn(SHEET_TD, ph === 'wait' ? 'text-muted-foreground' : 'text-foreground')} title={`${it.key}\n${it.hint}`}>{it.title}</td>
          <td className={cn(SHEET_TD, 'text-muted-foreground')}>{AREA_LABEL[it.area]}</td>
          <td className={SHEET_TD}>{EX_LABEL[it.executor]}</td>
          <td className={cn(SHEET_TD, 'text-muted-foreground')}>{targetLabel(it)}</td>
          <td className={cn(SHEET_TD, 'max-w-[360px]')}>
            {ph === 'run' ? <span className="text-primary">수집 중</span>
              : ph === 'wait' ? <span className="text-muted-foreground">대기</span>
              : <span className="block truncate" title={r.value}>{r.status === 'pending' ? <span className="text-muted-foreground">미실행</span> : r.value}</span>}
          </td>
          <PassCell item={it} />
          <td className={SHEET_TD}><GroupChips keys={it.groups} names={groupNames} /></td>
        </tr>
        {expanded && (
          <tr>
            <td className={SHEET_TD} aria-hidden />
            <td className={cn(SHEET_TD, 'whitespace-normal')} colSpan={7}>
              <div className="space-y-1.5 py-1 text-xs">
                <p className="text-muted-foreground">{STATUS_LABEL[r.status]}{r.checkedAt ? ` · ${fmtTime(r.checkedAt)}` : ''} · <span className="font-mono">{it.command}</span></p>
                {r.nodes.length > 0 && <NodeHits nodes={r.nodes} />}
                {it.remediation && (r.status === 'fail' || r.status === 'warn') && (
                  <p><span className="text-muted-foreground">조치 </span><code className="select-all rounded bg-secondary px-1 font-mono">{it.remediation}</code></p>
                )}
              </div>
            </td>
          </tr>
        )}
      </Fragment>
    );
  };

  if (!detail) {
    return detailQ.isError ? <ErrorState error={detailQ.error} onRetry={() => void detailQ.refetch()} /> : <LoadingState />;
  }

  return (
    <div className={cn(LAYOUT, 'lg:grid-cols-[320px_minmax(0,1fr)]')}>
      <MacCard title="실행 조건" rootClassName="flex min-w-0 flex-col lg:min-h-0" bodyPadding="p-0" className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3">
          <div>
            <p className={LABEL}>그룹 <InfoHint text="DAY0~3 은 기본 그룹 — 현재 DAY 그룹의 실패 심각도 항목이 모두 통과해야 다음 DAY 로 전환합니다. 여러 그룹을 고르면 합집합을 한 번에 실행합니다." /></p>
            <table className={cn(TABLE, 'mt-1')}>
              <tbody>
                {stats.map((g) => {
                  const on = selGroups.includes(g.key);
                  const fail = (g.counts.fail ?? 0) + (g.counts.error ?? 0);
                  return (
                    <tr key={g.key} className={cn(ROW, on && 'bg-primary/5')}>
                      <td className="w-6 border-b border-border py-1.5">
                        <input type="checkbox" checked={on} disabled={running} aria-label={`${g.name} 그룹`} className="h-4 w-4 accent-primary"
                          onChange={() => setGroups(on ? selGroups.filter((x) => x !== g.key) : [...selGroups, g.key])} />
                      </td>
                      <td className="border-b border-border py-1.5" title={g.hint}>
                        <span className="font-medium">{g.name}</span>
                        {g.key === stage && <span className="ml-1.5 text-xs text-primary">현재</span>}
                      </td>
                      <td className="border-b border-border py-1.5 text-right tabular-nums text-muted-foreground">
                        {fail > 0 && <span className="mr-1.5 font-semibold text-status-critical" title={`실패 ${fail}`}>{fail}</span>}
                        {g.passed}/{g.total}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div>
            <p className={LABEL}>영역</p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {AREAS.map((a) => (
                <label key={a} className="inline-flex items-center gap-1 rounded-xl border border-border px-2 py-0.5 text-sm">
                  <input type="checkbox" checked={!areaOff.has(a)} disabled={running} onChange={() => setAreaOff((s) => toggleIn(s, a))} className="accent-primary" />{AREA_LABEL[a]}
                </label>
              ))}
            </div>
          </div>
          <div>
            <p className={LABEL}>실행기 <InfoHint text="이번 실행에 쓸 실행기. 실행기 설정은 「실행기」 탭." /></p>
            <table className={cn(TABLE, 'mt-1')}>
              <tbody>
                {EXECUTORS.map((e) => {
                  const n = items.filter((it) => groupHit(it) && !areaOff.has(it.area) && it.executor === e).length;
                  return (
                    <tr key={e}>
                      <td className="w-6 border-b border-border py-1.5">
                        <input type="checkbox" checked={!exOff.has(e)} disabled={running} onChange={() => setExOff((s) => toggleIn(s, e))} className="h-4 w-4 accent-primary" aria-label={EX_LABEL[e]} />
                      </td>
                      <td className="border-b border-border py-1.5">{EX_LABEL[e]}</td>
                      <td className="border-b border-border py-1.5 text-right text-xs tabular-nums text-muted-foreground">{n}개</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {needsSsh && (
            <fieldset className="space-y-1.5" disabled={running}>
              <legend className={LABEL}>SSH 접속 <InfoHint text={`Bash·Ansible 실행기용. ${SSH_KEEP_NOTE}. 비우면 해당 항목은 「수집 실패」.`} /></legend>
              <div className="grid grid-cols-[1fr_72px] gap-1.5">
                <input className={INPUT} value={username} onChange={(e) => setUsername(e.target.value)} aria-label="SSH 계정" autoComplete="username" />
                <input className={INPUT} type="number" min={1} max={65535} value={ssh.port} onChange={(e) => setSsh({ ...ssh, port: Number(e.target.value) || 22 })} aria-label="SSH 포트" />
              </div>
              <SegTabs label="인증" value={ssh.keyMode ? 'key' : 'pw'} onChange={(v) => setSsh({ ...ssh, keyMode: v === 'key' })}
                options={[['pw', '비밀번호'], ['key', '개인 키']] as const} />
              {ssh.keyMode
                ? <textarea className="w-full rounded-xl border border-border bg-background p-2 font-mono text-xs" rows={3} value={ssh.privateKey} onChange={(e) => setSsh({ ...ssh, privateKey: e.target.value })} aria-label="개인 키" spellCheck={false} />
                : <input className={INPUT} type="password" value={password} onChange={(e) => setPassword(e.target.value)} aria-label="SSH 비밀번호" autoComplete="current-password" />}
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={ssh.useSudo} onChange={(e) => setSsh({ ...ssh, useSudo: e.target.checked })} className="accent-primary" />sudo</label>
            </fieldset>
          )}
          {next && cur && (cur.blockers.length > 0 || cur.warns.length > 0) && (
            <div className="space-y-1 text-sm">
              <p className={LABEL}>{stage.toUpperCase()} 전환 관문</p>
              {cur.blockers.slice(0, 8).map((b) => (
                <div key={b.key} className={cn('truncate', LEVEL_TEXT[STATUS_LEVEL[b.status as InspectorStatus] ?? 'unknown'])}>{b.title}</div>
              ))}
              {cur.warns.slice(0, 8).map((w) => (
                <div key={w.key} className="truncate text-status-warning">{w.title}</div>
              ))}
              {cur.blockers.length === 0 && cur.warns.length > 0 && (
                <label className="flex items-center gap-2"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="accent-primary" />경고 {cur.warns.length}건 확인</label>
              )}
            </div>
          )}
        </div>
        <div className="space-y-1.5 border-t border-border px-4 py-3">
          <button type="button" className={cn(BTN_PRIMARY, 'h-9 w-full justify-center')} onClick={() => void execute()}
            disabled={!running && (!pool.length || !canOperate)}
            title={!canOperate ? withHint('실행') : !pool.length ? '실행할 항목이 없습니다' : running ? '실행 중지' : '조회 전용 명령만 보냅니다'}>
            {running ? <><Square className="h-4 w-4" aria-hidden />중지</> : <><Play className="h-4 w-4" aria-hidden />실행 · {pool.length}개</>}
          </button>
          {next && (
            <button type="button" className={cn(BTN, 'h-9 w-full justify-center')} onClick={advance}
              disabled={!canOperate || blocked || needAck || running || advanceM.isPending}
              title={!canOperate ? withHint(`${next.toUpperCase()} 전환`) : !cur?.total ? `${stage.toUpperCase()} 그룹에 항목 없음`
                : cur.blockers.length ? `실패 ${cur.blockers.length}건` : needAck ? `경고 ${cur.warns.length}건 확인 필요` : `${stage.toUpperCase()} → ${next.toUpperCase()}`}>
              <ArrowRight className="h-4 w-4" aria-hidden />{next.toUpperCase()} 전환
            </button>
          )}
        </div>
      </MacCard>

      <MacCard
        title={selGroups.map((g) => groupNames[g] ?? g).join(' + ') || '선택 항목'}
        titleExtra={<span className="text-xs tabular-nums text-muted-foreground">
          {running ? '진행 중' : live?.seq ? `#${live.seq} 완료` : detail.lastRun ? `#${detail.lastRun.seq} · ${fmtTime(detail.lastRun.startedAt)}` : '실행 기록 없음'}
        </span>}
        rootClassName="flex min-h-0 min-w-0 flex-col" bodyPadding="p-0" className="min-h-0 flex-1 overflow-auto"
        actions={<SegTabs mode="tabs" label="결과 보기" value={view} onChange={(v) => setParams({ view: v === 'results' ? null : v })}
          options={[['results', '결과'], ['history', '이력']] as const} />}>
        {view === 'history' ? (
          runsQ.isLoading ? <LoadingState compact />
            : runsQ.isError ? <ErrorState compact error={runsQ.error} onRetry={() => void runsQ.refetch()} />
            : !runsQ.data?.length ? <EmptyState compact title="실행 기록 없음" />
            : <HistoryTable runs={runsQ.data} names={groupNames} />
        ) : (
          <>
            {live && live.clusterId === clusterId && <Progress live={live} />}
            <div className="flex items-center gap-3 border-b border-border px-3 py-1.5 text-xs text-muted-foreground">
              <span className="tabular-nums">
                {counts.fail ? <span className="font-semibold text-status-critical">실패 {counts.fail} · </span> : null}
                {counts.warn ? <span className="text-status-warning">경고 {counts.warn} · </span> : null}
                {counts.error ? <span>수집 실패 {counts.error} · </span> : null}
                통과 {(counts.pass ?? 0) + (counts.na ?? 0)}{counts.pending ? ` · 미실행 ${counts.pending}` : ''}
              </span>
              <label className="ml-auto flex items-center gap-1"><Search className="h-3.5 w-3.5" aria-hidden />
                <input className="h-6 w-40 bg-transparent outline-none" placeholder="항목·노드" value={q} onChange={(e) => setQ(e.target.value)} aria-label="결과 검색" />
              </label>
            </div>
            {shown.length === 0 ? <EmptyState compact title="실행할 항목 없음" description="그룹·영역·실행기 조건을 바꾸세요." /> : (
              <table className={TABLE}>
                <thead>
                  <tr>
                    <th className={cn(SHEET_TH, 'w-8')} aria-label="상태" />
                    <th className={SHEET_TH}>항목</th><th className={SHEET_TH}>영역</th><th className={SHEET_TH}>실행기</th>
                    <th className={SHEET_TH}>대상</th><th className={SHEET_TH}>결과</th><th className={SHEET_TH}>통과 조건</th><th className={SHEET_TH}>그룹</th>
                  </tr>
                </thead>
                <tbody>
                  {bad.map(renderRow)}
                  {ok.length > 0 && (
                    <tr className={cn(ROW, 'cursor-pointer')} onClick={() => setShowOk((v) => !v)} aria-expanded={showOk}>
                      <td className={SHEET_TD}>{showOk ? <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden /> : <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />}</td>
                      <td className={cn(SHEET_TD, 'text-muted-foreground')} colSpan={7}>정상 {ok.length}개</td>
                    </tr>
                  )}
                  {showOk && ok.map(renderRow)}
                </tbody>
              </table>
            )}
          </>
        )}
      </MacCard>
    </div>
  );
}
