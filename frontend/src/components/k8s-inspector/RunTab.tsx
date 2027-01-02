// K8S 인스펙터 ▸ 실행 — 좌: 현재 DAY 그룹 + 내가 만든 그룹(그룹명·설명·실행 개수) / 우: 진행(실행기 단계 바·진행 막대) + 결과 시트.
// 실행 중에는 SSE `step`·`item` 이벤트로 단계가 대기 → 진행(회전, 강조색) → 완료(채움)·실패(위험색)로 바뀌고,
// 행은 대기 → 진행 → 결과(레벨 글자, D-266)로 바뀐다. 오류는 toast 로만 띄운다.
// 「로그」가 켜져 있으면(기본) 실행할 때 양쪽이 좁아지고 가운데에 단계별 로그(RunSteps)가 펼쳐진다. 끝나면 로그가 좁아지고 결과가 다시 넓어진다(D-384).
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Play, Search, Square, Terminal, X } from 'lucide-react';
import { useCanOperate } from '@/hooks/useCanOperate';
import { streamLogged, useRunLog } from '@/hooks/useRunLog';
import { useRunCancel } from '@/hooks/useRunCancel';
import { useUrlParams } from '@/hooks/useUrlParams';
import { useInspectorCluster, useInspectorDefs, useInspectorRuns, useInvalidateInspector } from '@/hooks/useInspector';
import { inspectorApi } from '@/services/api';
import { cn, formatApiError, formatNumber } from '@/lib/utils';
import { LoadingState, MorphText, RunProgress, SegTabs, useToast } from '@/components/common';
import { EmptyState, ErrorState } from '@/components/common/EmptyState';
import { MacCard } from '@/components/ui/MacCard';
import { BTN, BTN_PRIMARY, SHEET_TD, SHEET_TH, LEVEL_TEXT } from '@/components/manager/shared';
import type {
  InspectorExecutor, InspectorItem, InspectorNodeHit, InspectorResult, InspectorRun, InspectorStatus, InspectorStep,
} from '@/types';
import {
  AREA_LABEL, EX_LABEL, LAYOUT, ROW, STATUS_LABEL, STATUS_LEVEL, STATUS_RANK, TABLE, fmtTime, targetLabel,
} from './inspectorMeta';
import { PassCell, ResultDetail } from './InspectorCells';
import { RunSteps, type RunNode, type RunState } from './RunSteps';
import { RunHistory } from './RunHistory';
import { needsSsh, type RunOptions } from './runOptions';

/** 「로그」를 껐는지 — 계정에 남는다(`localPrefsSync`, 기본 켜짐 D-384). 옛 키 `pep:inspector-log` 의 「꺼짐」은 떠 있던 창의 기본값이라 읽지 않는다. */
const LOG_PREF = 'pep:inspector-steps';
const ORDER: InspectorExecutor[] = ['k8s_api', 'python', 'bash', 'ansible'];
type RowPhase = 'wait' | 'run' | 'done';
interface Live extends RunState { clusterId: string; runId: string | null }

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

/** 진행 수치 — 전환 때 바뀌는 요소를 `aria-live` 가 다시 읽지 않게 읽을 글자는 따로 둔다. */
function LiveCount({ text }: { text: string }) {
  return <><span className="sr-only">{text}</span><span aria-hidden="true"><MorphText text={text} /></span></>;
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
    name: 'result', label: '결과', status: live.finishedAt !== null && !live.stopped ? 'done' : 'pending', done: 0, total: 0,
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
              <span className="h-4 whitespace-nowrap text-xs tabular-nums text-muted-foreground">{s.total ? <LiveCount text={`${formatNumber(s.done)}/${formatNumber(s.total)}`} /> : null}</span>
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
          {live.finishedAt === null && <span className="absolute inset-0 animate-pulse bg-primary/10 motion-reduce:animate-none" />}
        </span>
        <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
          <LiveCount text={`${formatNumber(done)}/${formatNumber(total)}`} />
          {tally.fail ? <span className="ml-2 font-semibold text-status-critical">실패 <LiveCount text={formatNumber(tally.fail)} /></span> : null}
          {tally.warn ? <span className="ml-2 text-status-warning">경고 <LiveCount text={formatNumber(tally.warn)} /></span> : null}
          {tally.error ? <span className="ml-2">수집 실패 <LiveCount text={formatNumber(tally.error)} /></span> : null}
        </span>
      </div>
    </div>
  );
}
// 진행 막대 — 인라인 스타일 금지라 5% 단위 scaleX 클래스로(width 애니메이션 금지, DESIGN_SYSTEM §7).
const SCALE_STEPS = ['scale-x-0', 'scale-x-[0.05]', 'scale-x-[0.1]', 'scale-x-[0.15]', 'scale-x-[0.2]', 'scale-x-[0.25]', 'scale-x-[0.3]', 'scale-x-[0.35]', 'scale-x-[0.4]', 'scale-x-[0.45]',
  'scale-x-[0.5]', 'scale-x-[0.55]', 'scale-x-[0.6]', 'scale-x-[0.65]', 'scale-x-[0.7]', 'scale-x-[0.75]', 'scale-x-[0.8]', 'scale-x-[0.85]', 'scale-x-[0.9]', 'scale-x-[0.95]', 'scale-x-100'];

export function RunTab({ clusterId, clusterName, opts, onGroups }: {
  clusterId: string; clusterName: string; opts: RunOptions; /** 그룹 탭 열기 — 키를 주면 그 그룹의 실행 설정. */ onGroups: (groupKey?: string) => void;
}) {
  const detailQ = useInspectorCluster(clusterId);
  const detail = detailQ.data && detailQ.data.cluster.id === clusterId ? detailQ.data : undefined;
  const itemsQ = useInspectorDefs(clusterId);
  const items = useMemo(() => (itemsQ.data?.items ?? []).filter((it) => it.enabled), [itemsQ.data]);
  const groups = useMemo(() => itemsQ.data?.groups ?? [], [itemsQ.data]);
  const groupNames = useMemo(() => Object.fromEntries(groups.map((g) => [g.key, g.name])), [groups]);
  const [params, setParams] = useUrlParams({ view: 'results', groups: '' });
  const view = params.view === 'history' ? 'history' : 'results';
  const mine = groups.filter((g) => !g.builtin);
  // `-` = 모두 해제. 빈 값은 현재 DAY 그룹 — `/inspect` 가 그 실패 수로 클러스터를 골라 열므로 같은 결과가 먼저 보여야 한다(D-353).
  const stage = detail?.state.stage;
  const defaultGroup = groups.find((g) => g.key === stage) ?? mine[0];
  const selGroups = params.groups ? params.groups.split(',').filter((k) => k in groupNames) : defaultGroup ? [defaultGroup.key] : [];
  const listed = groups.filter((g) => !g.builtin || g.key === stage || selGroups.includes(g.key));
  const [q, setQ] = useState('');
  const [showOk, setShowOk] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const [showLog, setShowLog] = useState(() => localStorage.getItem(LOG_PREF) !== '0');
  const toggleLog = (on: boolean) => { localStorage.setItem(LOG_PREF, on ? '1' : '0'); setShowLog(on); };
  const [openSteps, setOpenSteps] = useState<Record<string, boolean>>({});
  const runLog = useRunLog();
  const toast = useToast();
  const { canOperate, withHint } = useCanOperate(clusterId || null);
  const invalidate = useInvalidateInspector();
  const runsQ = useInspectorRuns(clusterId, { enabled: view === 'history' });
  const setGroups = (g: string[]) => { setLive(null); setParams({ groups: g.join(',') || '-' }); };
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => { abortRef.current?.abort(); setLive(null); setOpen(null); }, [clusterId]);

  const following = !!live && live.finishedAt === null;
  // 다른 창·다른 사람이 시작한 실행도 서버에서 돌고 있으면 여기서 멈출 수 있다
  const lastRun = detail?.lastRun;
  const running = following || lastRun?.status === 'running';
  const groupRunsQ = useInspectorRuns(clusterId, { enabled: selGroups.length > 0, groupKey: selGroups[0], poll: running });
  const groupRun = groupRunsQ.data?.find((r) => selGroups.every((g) => r.groupKeys.includes(g)));
  const { stop, stopping } = useRunCancel(following ? live.runId : lastRun?.status === 'running' ? lastRun.id : null,
    (id) => inspectorApi.cancelRun(clusterId, id));
  const saved = useMemo(() => Object.fromEntries((detail?.results ?? []).map((r) => [r.key, r])), [detail]);
  const liveRes = live && live.clusterId === clusterId ? live.results : {};
  const resultOf = (k: string): InspectorResult => liveRes[k] ?? saved[k] ?? { key: k, status: 'pending', value: '', nodes: [], checkedAt: null };
  const pool = items.filter((it) => selGroups.some((g) => opts.itemsOf(g, [it]).length > 0));
  const sshNeeded = needsSsh(pool);

  const execute = async () => {
    if (!pool.length) return;
    const order = [...pool].sort((a, b) => ORDER.indexOf(a.executor) - ORDER.indexOf(b.executor)).map((it) => it.key);
    const plan = ORDER.filter((ex) => pool.some((it) => it.executor === ex));
    setLive({
      clusterId, runId: null, seq: null, stopped: false, startedAt: Date.now(), finishedAt: null, error: null,
      order, results: {}, readings: {}, nodes: {}, nodeTotal: 0,
      phase: Object.fromEntries(order.map((k) => [k, 'wait' as RowPhase])),
      steps: plan.map((ex) => ({ name: ex, label: EX_LABEL[ex], status: 'pending', done: 0, total: pool.filter((it) => it.executor === ex).length })),
    });
    setShowOk(false);
    setOpenSteps({});
    const ac = new AbortController();
    abortRef.current = ac;
    const title = `${clusterName} 인스펙터 실행`;
    const res = await streamLogged<{ run: InspectorRun }>(runLog, {
      title, url: inspectorApi.runStreamUrl(clusterId), signal: ac.signal,
      body: { groupKeys: selGroups, itemKeys: pool.map((it) => it.key), ssh: sshNeeded ? opts.auth : null },
      onEvent: (evt) => {
        if (evt.type === 'run') {
          setLive((l) => (l ? { ...l, runId: String(evt.id), seq: Number(evt.seq) } : l));
        } else if (evt.type === 'step') {
          const s = evt as unknown as InspectorStep;
          setLive((l) => {
            if (!l) return l;
            const steps = l.steps.map((x) => (x.name === s.name ? { ...x, status: s.status, done: s.done, total: s.total, ms: s.ms } : x));
            if (s.status !== 'pending') return { ...l, steps };
            // 도는 중에 멈춘 단계는 저장되지 않는다 — 먼저 보인 결과도 직전 결과로 되돌린다.
            const keep = (k: string) => pool.find((it) => it.key === k)?.executor !== s.name;
            return {
              ...l, steps, nodes: s.name === 'bash' ? {} : l.nodes,
              phase: Object.fromEntries(Object.entries(l.phase).map(([k, ph]) => [k, keep(k) ? ph : 'wait' as RowPhase])),
              results: Object.fromEntries(Object.entries(l.results).filter(([k]) => keep(k))),
            };
          });
        } else if (evt.type === 'node') {
          setLive((l) => (l ? {
            ...l, nodeTotal: Number(evt.total),
            nodes: { ...l.nodes, [String(evt.name)]: { status: evt.status as RunNode['status'], commands: Number(evt.commands) } },
          } : l));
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
          const readings = (Array.isArray(evt.readings) ? evt.readings : []) as RunState['readings'][string];
          setLive((l) => (l ? {
            ...l, phase: { ...l.phase, [key]: 'done' }, results: { ...l.results, [key]: r },
            readings: { ...l.readings, [key]: readings },
          } : l));
        }
      },
    });
    abortRef.current = null;
    let error: string | null = null;
    if (!res.ok && !res.aborted) {
      error = res.error instanceof Error && !('response' in res.error) ? res.error.message : formatApiError(res.error);
    } else if (res.ok && res.data.run.status === 'failed') {
      error = `실행 #${res.data.run.seq} — ${res.data.run.error || '서버가 사유를 남기지 않았습니다'}`;
    }
    if (error) toast.error(`${title} 실패`, error);
    setLive((l) => (l ? {
      ...l, finishedAt: Date.now(), error, stopped: res.ok && res.data.run.status === 'cancelled',
      phase: Object.fromEntries(Object.entries(l.phase).filter(([, p]) => p === 'done')),
    } : l));
    await invalidate();
  };

  // 결과 시트 — 문제 먼저, 진행·대기 다음, 정상은 접기.
  const shown = live && live.clusterId === clusterId ? items.filter((it) => live.order.includes(it.key)) : pool;
  // 고른 그룹을 함께 돌린 실행이 없으면(따로 돌렸거나 오래됨) 번호 없이 결과의 가장 최근 시각만 보인다.
  const checkedAt = shown.reduce<string | null>((a, it) => { const t = resultOf(it.key).checkedAt; return t && (!a || t > a) ? t : a; }, null);
  const runText = running ? '진행 중' : live?.seq ? `#${live.seq} ${live.stopped ? '중지' : '완료'}`
    : groupRun ? `#${groupRun.seq} · ${fmtTime(groupRun.startedAt)}` : checkedAt ? fmtTime(checkedAt) : !selGroups.length || groupRunsQ.isLoading ? '' : '실행 기록 없음';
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
  // 실행 중에는 이번 실행에서 끝난 항목만 센다 — 직전 결과가 섞이면 로그의 수와 어긋난다.
  const counts = shown.reduce((a, it) => { const s = following && phaseOf(it.key) !== 'done' ? 'pending' : resultOf(it.key).status; return { ...a, [s]: (a[s] ?? 0) + 1 }; }, {} as Record<string, number>);

  // 좁아진 칸에서는 보조 열을 뺀다 — 값은 행을 펼치면 그대로 보인다.
  const logOn = showLog && view === 'results' && !!live && live.clusterId === clusterId;
  const logWide = logOn && (following || Object.values(openSteps).some(Boolean));
  const columns = logWide ? 3 : logOn ? 5 : 8;

  const renderRow = (it: InspectorItem) => {
    const r = resultOf(it.key);
    const ph = phaseOf(it.key);
    const expanded = open === it.key;
    const groupText = it.groups.map((g) => groupNames[g] ?? g).join(' · ');
    return (
      <Fragment key={it.key}>
        <tr className={cn(ROW, 'cursor-pointer transition-colors duration-700', ph === 'run' && 'bg-primary/5',
          ph !== 'run' && ph !== 'wait' && r.status === 'fail' && 'bg-status-critical/5')}
          onClick={() => setOpen(expanded ? null : it.key)}>
          <td className={SHEET_TD}><RowState phase={ph} status={r.status} /></td>
          <td className={cn(SHEET_TD, ph === 'wait' ? 'text-muted-foreground' : 'text-foreground')} title={`${it.title}\n${it.key}\n${it.hint}`}>
            {/* 키보드용 — Enter 의 click 이 행의 onClick 으로 올라간다. */}
            <button type="button" className="block h-6 w-full truncate text-left" aria-expanded={expanded}>{it.title}</button>
          </td>
          <td className={SHEET_TD}>
            {ph === 'run' ? <span className="text-primary">수집 중</span>
              : ph === 'wait' ? <span className="text-muted-foreground">대기</span>
              : <span className="block truncate" title={r.value}>{r.status === 'pending' ? <span className="text-muted-foreground">미실행</span> : r.value}</span>}
          </td>
          {!logWide && <PassCell item={it} />}
          {!logOn && <td className={cn(SHEET_TD, 'text-muted-foreground')}>{AREA_LABEL[it.area]}</td>}
          {!logWide && <td className={SHEET_TD}>{EX_LABEL[it.executor]}</td>}
          {!logOn && <td className={cn(SHEET_TD, 'truncate text-muted-foreground')} title={targetLabel(it)}>{targetLabel(it)}</td>}
          {!logOn && <td className={cn(SHEET_TD, 'truncate text-muted-foreground')} title={groupText}>{groupText}</td>}
        </tr>
        {expanded && (
          <tr>
            <td className={SHEET_TD} aria-hidden />
            <td className={cn(SHEET_TD, 'whitespace-normal break-words')} colSpan={columns - 1}>
              <ResultDetail item={it} result={r} />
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
    <div className={cn(LAYOUT, !logOn ? 'lg:grid-cols-[360px_minmax(0,1fr)]'
      : logWide ? 'lg:grid-cols-[200px_minmax(0,1.15fr)_minmax(0,1fr)]' : 'lg:grid-cols-[200px_280px_minmax(0,1fr)]')}>
      <MacCard title="실행 조건" rootClassName="flex min-w-0 flex-col lg:min-h-0" bodyPadding="p-0" className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-auto">
          {listed.length > 0 && (
            <table className={cn(TABLE, 'table-fixed')}>
              <colgroup><col className="w-9" /><col className={logOn ? undefined : 'w-28'} />{!logOn && <col />}<col className={logOn ? 'w-14' : 'w-20'} /></colgroup>
              <thead>
                <tr>
                  <th className={SHEET_TH} aria-label="선택" /><th className={SHEET_TH}>그룹명</th>{!logOn && <th className={SHEET_TH}>설명</th>}<th className={cn(SHEET_TH, 'text-right')}>{logOn ? '개수' : '실행 개수'}</th>
                </tr>
              </thead>
              <tbody>
                {listed.map((g) => {
                  const on = selGroups.includes(g.key);
                  const toggle = () => { if (!running) setGroups(on ? selGroups.filter((x) => x !== g.key) : [...selGroups, g.key]); };
                  return (
                    <tr key={g.key} className={cn(ROW, 'cursor-pointer', on && 'bg-primary/5')} onClick={toggle}>
                      <td className={SHEET_TD} onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" checked={on} disabled={running} aria-label={`${g.name} 그룹`} className="h-4 w-4 accent-primary" onChange={toggle} />
                      </td>
                      <td className={cn(SHEET_TD, 'truncate font-medium')} title={g.name}>{g.name}</td>
                      {!logOn && <td className={cn(SHEET_TD, 'whitespace-normal break-keep text-muted-foreground')}>{g.hint}</td>}
                      <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{opts.itemsOf(g.key, items).length}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {itemsQ.data && mine.length === 0 && (
            <div className="px-3 py-2"><button type="button" className={BTN} title="자주 돌리는 항목을 묶은 그룹" onClick={() => onGroups()}>그룹 만들기</button></div>
          )}
        </div>
        <div className="space-y-1.5 border-t border-border px-4 py-3">
          {sshNeeded && !opts.auth && (
            <p className="flex items-center gap-2 whitespace-nowrap text-xs text-status-warning">{logOn ? 'SSH 정보 없음' : 'SSH 접속 정보 없음'}
              <button type="button" className="h-6 text-primary hover:underline" onClick={() => onGroups(selGroups[0])}>{logOn ? '입력' : '그룹 탭에서 입력'}</button>
            </p>
          )}
          {running && !logOn && <RunProgress since={following ? null : lastRun?.startedAt} />}
          <button type="button" className={cn(BTN_PRIMARY, 'h-9 w-full justify-center')} onClick={() => void (running ? stop() : execute())}
            disabled={!canOperate || (running ? stopping || (following && !live.runId) : !pool.length)}
            title={!canOperate ? withHint('실행') : running ? '서버 실행 중지 — 끝난 EXECUTOR 결과만 남습니다' : !pool.length ? '실행할 항목이 없습니다' : '조회 전용 명령만 보냅니다'}>
            {running ? <><Square className="h-4 w-4" aria-hidden />{stopping ? '중지 중' : '중지'}</> : <><Play className="h-4 w-4" aria-hidden />실행 · {pool.length}개</>}
          </button>
        </div>
      </MacCard>

      {logOn && (
        <RunSteps key={live.startedAt} state={live} items={items} opened={openSteps}
          onToggle={(step, on) => setOpenSteps((m) => ({ ...m, [step]: on }))} />
      )}

      <MacCard
        title={selGroups.map((g) => groupNames[g] ?? g).join(' + ') || '결과'}
        titleExtra={<span className="text-xs tabular-nums text-muted-foreground">{runText}</span>}
        rootClassName="flex min-h-0 min-w-0 flex-col" bodyPadding="p-0" className="min-h-0 flex-1 overflow-auto"
        actions={(
          <span className="flex items-center gap-2">
            <button type="button" className={cn(BTN, showLog && 'border-primary bg-primary/10')} aria-pressed={showLog}
              title="실행하면 단계별 명령·값·판정을 가운데에 펼칩니다" onClick={() => toggleLog(!showLog)}>
              <Terminal className="h-4 w-4" aria-hidden />로그
            </button>
            <SegTabs mode="tabs" label="결과 보기" value={view} onChange={(v) => setParams({ view: v === 'results' ? null : v })}
              options={[['results', '결과'], ['history', '이력']] as const} />
          </span>
        )}>
        {view === 'history' ? (
          runsQ.isLoading ? <LoadingState compact />
            : runsQ.isError ? <ErrorState compact error={runsQ.error} onRetry={() => void runsQ.refetch()} />
            : !runsQ.data?.length ? <EmptyState compact title="실행 기록 없음" />
            : <RunHistory clusterId={clusterId} runs={runsQ.data} items={itemsQ.data?.items ?? []} names={groupNames} />
        ) : (
          <>
            {live && live.clusterId === clusterId && !logOn && <Progress live={live} />}
            <div className="flex items-center gap-3 border-b border-border px-3 py-1.5 text-xs text-muted-foreground">
              <span className="tabular-nums">
                {counts.fail ? <span className="font-semibold text-status-critical">실패 {formatNumber(counts.fail)} · </span> : null}
                {counts.warn ? <span className="text-status-warning">경고 {formatNumber(counts.warn)} · </span> : null}
                {counts.error ? <span>수집 실패 {formatNumber(counts.error)} · </span> : null}
                통과 {formatNumber((counts.pass ?? 0) + (counts.na ?? 0))}{counts.pending ? ` · ${following ? '대기' : '미실행'} ${formatNumber(counts.pending)}` : ''}
              </span>
              <label className="ml-auto flex items-center gap-1"><Search className="h-3.5 w-3.5" aria-hidden />
                <input className="h-6 w-40 bg-transparent outline-none" placeholder="항목·노드" value={q} onChange={(e) => setQ(e.target.value)} aria-label="결과 검색" />
              </label>
            </div>
            {shown.length === 0 ? <EmptyState compact title="실행할 항목 없음" description="그룹을 고르거나 그룹 탭의 실행 설정을 바꾸세요." /> : (
              <table className={cn(TABLE, 'table-fixed', !logOn && 'min-w-[920px]')}>
                <colgroup>
                  <col className="w-[76px]" />
                  {logWide ? <><col /><col className="w-[48%]" /></>
                    : logOn ? <><col className="w-[25%]" /><col className="w-[28%]" /><col /><col className="w-[104px]" /></>
                    : <><col className="w-[17%]" /><col className="w-[20%]" /><col /><col className="w-[92px]" /><col className="w-[104px]" /><col className="w-20" /><col className="w-24" /></>}
                </colgroup>
                <thead>
                  <tr>
                    <th className={SHEET_TH} aria-label="상태" />
                    <th className={SHEET_TH}>항목</th><th className={SHEET_TH}>결과</th>
                    {!logWide && <th className={SHEET_TH}>통과 조건</th>}
                    {!logOn && <th className={SHEET_TH}>영역</th>}
                    {!logWide && <th className={SHEET_TH}>EXECUTOR</th>}
                    {!logOn && <><th className={SHEET_TH}>대상</th><th className={SHEET_TH}>그룹</th></>}
                  </tr>
                </thead>
                <tbody>
                  {bad.map(renderRow)}
                  {ok.length > 0 && (
                    <tr className={cn(ROW, 'cursor-pointer')} onClick={() => setShowOk((v) => !v)}>
                      <td className={SHEET_TD}>{showOk ? <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden /> : <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />}</td>
                      <td className={cn(SHEET_TD, 'text-muted-foreground')} colSpan={columns - 1}>
                        <button type="button" className="block h-6 w-full text-left" aria-expanded={showOk}>정상 {formatNumber(ok.length)}개</button>
                      </td>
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
