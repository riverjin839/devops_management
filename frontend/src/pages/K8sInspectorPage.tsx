// K8S 인스펙터 — 클러스터 생명주기 점검 + 노드 검사(옛 노드 인스펙터를 옮겨 합침). K8s 클러스터 허브 ▸ 점검 ▸ K8S 인스펙터
// (`/manager/clusters/:clusterId/inspector?kind=day1`, 노드 검사는 `?scope=node` — `components/k8s-inspector/NodeInspectorView.tsx`). 점검 종류 = 기본 Day 0 설계 · Day 1 구축 · Day 2 운영 · Day 3 고도화 +
// 사용자 정의(항목 묶음, `lifecycle_kinds`). 종류 안의 항목은 대상 그룹 클러스터(PEP 데이터) · 노드(K8S API·에이전트·노드 인스펙터 결과)로 나뉜다.
// - 부분 실행: 항목마다 체크(그룹 머리·빠른 선택 — 전체/필수만/문제만/해제)로 고른 것만 실행한다.
// - 실시간 진행: SSE `check` 이벤트로 항목 행이 대기 → 진행 중 → 결과로 바뀌고, 결과 카드 머리에 진행 n/m.
// - 단계 전환: 현재 단계 게이트(필수 실패·대기 0, 경고 확인)를 서버가 판정한다. 수동 항목은 담당자 「확인」.
// 배치(DESIGN_SYSTEM §12.6.1): 좌 실행 조건(≤320px, 하단 고정 실행 바) / 우 상단 실행 로그(중심) / 우 하단 결과.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, Boxes, CircleDashed, Clock, ExternalLink, ListChecks, Loader2, Pencil, Play, Plus, ScanSearch, Server,
  ServerCog, Undo2, UserCheck,
} from 'lucide-react';
import { useClusters } from '@/hooks/useCluster';
import { useK8sHub } from '@/lib/k8sHub';
import { pickParam, useUrlParams } from '@/hooks/useUrlParams';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useLogPref } from '@/hooks/useLogPref';
import { streamLogged, useRunLog } from '@/hooks/useRunLog';
import {
  useAdvanceLifecycle, useConfirmLifecycleCheck, useInvalidateLifecycle, useLifecycleCluster, useLifecycleKinds,
  useLifecycleRuns, useSetLifecycleState,
} from '@/hooks/useLifecycle';
import { useAuthStore } from '@/stores/authStore';
import { lifecycleApi } from '@/services/api';
import { cn, formatApiError } from '@/lib/utils';
import {
  ClusterSidebar, InfoHint, LoadingState, PageShell, RunLogPanel, SegTabs, SelectClusterEmptyState,
} from '@/components/common';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState, ErrorState } from '@/components/common/EmptyState';
import { MacCard } from '@/components/ui/MacCard';
import { LevelIcon } from '@/components/manager/badges';
import { KindDialog } from '@/components/k8s-inspector/KindDialog';
import { NodeInspectorView } from '@/components/k8s-inspector/NodeInspectorView';
import { nodeInspectorPanelOf } from '@/components/k8s-inspector/nodePanel';
import { BTN, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import {
  NODE_MODE_HINT, NODE_MODE_LABEL, STAGES, STAGE_META, STATUS_LABEL, STATUS_LEVEL, hrefOf, nextStage, nodeModesOf, stageLabel,
} from '@/components/manager/lifecycle/meta';
import type {
  LifecycleCheck, LifecycleClusterDetail, LifecycleKind, LifecycleNodeMode, LifecycleResult, LifecycleRun, LifecycleStage,
  LifecycleStatus,
} from '@/types';

type Tab = 'results' | 'history';
type Progress = 'queued' | 'running' | 'done';
interface RunState { kindId: string; order: string[]; progress: Record<string, Progress>; seq: number | null; finished: boolean }
/** 화면의 점검 종류 — 기본(단계) 또는 사용자 정의. */
interface Kind { id: string; label: string; name: string; hint: string; stage?: LifecycleStage; checkKeys?: string[]; custom?: LifecycleKind }

const PRIMARY = 'inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-sm text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
const SECONDARY = 'inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 text-sm text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
const CHIP = 'rounded-xl border border-border px-2 py-0.5 text-xs text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
const ICON_BTN = 'grid h-7 w-7 shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40';
const INPUT = 'w-full rounded-xl border border-border bg-background px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-primary';

const PENDING: LifecycleResult = { status: 'pending', evidence: '아직 평가 전', nodes: [] };
const BUILTIN: Kind[] = STAGES.map((s) => ({ id: s, label: STAGE_META[s].label, name: STAGE_META[s].name, hint: STAGE_META[s].hint, stage: s }));
const isProblem = (r: LifecycleResult) => r.status === 'fail' || r.status === 'warn' || r.status === 'pending';
const fmt = (iso: string | null | undefined) => (iso ? iso.slice(0, 16).replace('T', ' ') : '');

/** 그룹 머리·좌측 대상의 3상태 체크박스. */
function TriCheckbox({ checked, indeterminate, onChange, disabled, label }: {
  checked: boolean; indeterminate: boolean; onChange: () => void; disabled?: boolean; label: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = indeterminate; }, [indeterminate]);
  return <input ref={ref} type="checkbox" aria-label={label} checked={checked} onChange={onChange} disabled={disabled} className="h-4 w-4 rounded accent-primary" />;
}

function ProgressIcon({ p, r }: { p?: Progress; r: LifecycleResult }) {
  if (p === 'running') return <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-primary" aria-label="진행 중" role="img" />;
  if (p === 'queued') return <Clock className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-label="대기" role="img" />;
  return <LevelIcon level={STATUS_LEVEL[r.status]} className="mt-0.5" />;
}

function ResultRow({ check, r, progress, included, stale, selectable, onToggle, clusterId, canOperate, withHint, onConfirm, busy, showStage }: {
  check: LifecycleCheck; r: LifecycleResult; progress?: Progress; included: boolean; stale: boolean; selectable: boolean;
  onToggle: () => void; clusterId: string; canOperate: boolean; withHint: (s: string) => string;
  onConfirm: (undo: boolean) => void; busy: boolean; showStage: boolean;
}) {
  const href = hrefOf(check, clusterId);
  const live = progress === 'running' || progress === 'queued';
  const evidence = progress === 'running' ? (check.target === 'node' ? '노드 사실 읽는 중…' : '판정 중…')
    : progress === 'queued' ? '대기' : r.evidence;
  const confirmLabel = `${check.title} 확인 표시`;
  const undoLabel = `${check.title} 확인 취소`;
  return (
    <li className={cn('grid grid-cols-[16px_18px_minmax(0,1fr)_auto] items-start gap-2 px-4 py-2',
      progress === 'running' ? 'bg-primary/5' : 'hover:bg-secondary/40', !included && 'opacity-60')}>
      <input type="checkbox" aria-label={`${check.title} 실행에 포함`} checked={included} onChange={onToggle} disabled={!selectable}
        className="mt-0.5 h-4 w-4 rounded accent-primary" />
      <ProgressIcon p={progress} r={r} />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-sm text-foreground">{check.title}</span>
          {showStage && <span className="rounded border border-border px-1 text-xs text-muted-foreground">{STAGE_META[check.stage].label}</span>}
          {check.required && <span className="rounded bg-secondary px-1 text-xs text-muted-foreground">필수</span>}
          {check.manual && <span className="rounded border border-border px-1 text-xs text-muted-foreground">수동</span>}
          {!included && <span className="rounded border border-dashed border-border px-1 text-xs text-muted-foreground">제외</span>}
          {stale && included && !live && <span className="rounded border border-dashed border-border px-1 text-xs text-muted-foreground" title="이번 실행에 포함되지 않아 이전 결과">이전 결과</span>}
          <InfoHint text={`${check.hint}\n근거: ${check.fact}${r.checkedAt ? `\n판정 ${fmt(r.checkedAt)}` : ''}`} label={`${check.title} 설명`} />
        </div>
        <div className={cn('truncate text-xs', progress === 'running' ? 'text-primary' : 'text-muted-foreground')}
          title={evidence}>
          {!live && <span className="sr-only">{STATUS_LABEL[r.status]} — </span>}{evidence}
          {!live && r.confirmedBy && <span className="ml-1.5 text-muted-foreground">· 확인 {r.confirmedBy}</span>}
        </div>
        {!live && r.nodes.length > 0 && (
          <ul className="mt-1 flex flex-wrap gap-1" aria-label={`${check.title} 해당 노드`}>
            {r.nodes.slice(0, 30).map((n) => (
              <li key={n.name} title={n.value}
                className="rounded border border-border px-1.5 text-xs text-foreground">
                {n.name} <span className="text-muted-foreground">{n.value}</span>
              </li>
            ))}
            {r.nodes.length > 30 && <li className="text-xs text-muted-foreground">외 {r.nodes.length - 30}대</li>}
          </ul>
        )}
      </div>
      <div className="flex items-center gap-1">
        {check.manual && !live && (r.confirmedBy ? (
          <button type="button" disabled={!canOperate || busy} title={withHint(undoLabel)} aria-label={undoLabel} onClick={() => onConfirm(true)} className={ICON_BTN}>
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : (
          <button type="button" disabled={!canOperate || busy} title={withHint(confirmLabel)} aria-label={confirmLabel} onClick={() => onConfirm(false)}
            className={cn(BTN, 'h-7 px-2 text-xs')}>
            <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />확인
          </button>
        ))}
        {href && (
          <Link to={href} title={`${check.title} — 해당 화면으로 이동`} aria-label={`${check.title} 화면으로 이동`} className={ICON_BTN}>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        )}
      </div>
    </li>
  );
}

/** 단계·담당자 — 담당자는 운영자, 단계 직접 지정은 관리자(게이트 무시, 이력에 남김). */
function StateLine({ detail, clusterId, canOperate, withHint, isAdmin }: {
  detail: LifecycleClusterDetail; clusterId: string; canOperate: boolean; withHint: (s: string) => string; isAdmin: boolean;
}) {
  const st = detail.state;
  const [edit, setEdit] = useState(false);
  const [owner, setOwner] = useState(st.owner ?? '');
  const [stage, setStage] = useState<LifecycleStage>(st.stage);
  const [err, setErr] = useState<string | null>(null);
  const m = useSetLifecycleState(clusterId);
  const open = () => { setOwner(st.owner ?? ''); setStage(st.stage); setErr(null); setEdit(true); };
  const save = () => m.mutate({ owner, ...(isAdmin && stage !== st.stage ? { stage, note: '관리자 지정' } : {}) },
    { onSuccess: () => setEdit(false), onError: (e) => setErr(formatApiError(e)) });
  const last = st.history[st.history.length - 1];
  if (!edit) {
    return (
      <div className="flex items-center gap-1.5 whitespace-nowrap text-sm">
        <span className="shrink-0 font-medium text-foreground">{stageLabel(st.stage)}</span>
        {!st.stageSet && <span className="shrink-0 text-xs text-muted-foreground" title="단계를 지정하지 않아 운영 중(Day 2)으로 봅니다">미지정</span>}
        <span className="min-w-0 truncate text-muted-foreground" title={st.owner ? `담당 ${st.owner}` : '담당 미지정'}>· {st.owner ?? '담당 미지정'}</span>
        <InfoHint label="단계 이력" text={[
          st.since ? `단계 시작 ${fmt(st.since)}` : '단계 시작 기록 없음',
          ...st.history.slice(-5).reverse().map((h) => `${fmt(h.at)} ${STAGE_META[h.from]?.label ?? h.from} → ${STAGE_META[h.to]?.label ?? h.to} · ${h.by}${h.kind === 'set' ? ' (지정)' : ''}${h.warns.length ? ` · 경고 확인 ${h.warns.length}` : ''}`),
        ].join('\n') + (last?.note ? `\n메모: ${last.note}` : '')} />
        <button type="button" className={cn(ICON_BTN, 'ml-auto')} onClick={open} disabled={!canOperate}
          title={withHint('단계·담당자 고치기')} aria-label="단계·담당자 고치기">
          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    );
  }
  return (
    <div className="space-y-1.5 text-sm">
      <label className="block">
        <span className="mb-0.5 block text-xs text-muted-foreground">담당자</span>
        <input className={INPUT} value={owner} onChange={(e) => setOwner(e.target.value)} maxLength={128} />
      </label>
      <label className="block">
        <span className="mb-0.5 block text-xs text-muted-foreground">단계</span>
        <select className={INPUT} value={stage} disabled={!isAdmin} title={isAdmin ? undefined : '관리자 전용'} onChange={(e) => setStage(e.target.value as LifecycleStage)}>
          {STAGES.map((s) => <option key={s} value={s}>{stageLabel(s)}</option>)}
        </select>
      </label>
      {err && <p className="text-xs text-status-critical" role="alert">{err}</p>}
      <div className="flex justify-end gap-1">
        <button type="button" className={CHIP} onClick={() => setEdit(false)} disabled={m.isPending}>취소</button>
        <button type="button" className={CHIP} onClick={save} disabled={m.isPending}>저장</button>
      </div>
    </div>
  );
}

/** 생명주기(Day 0~3 · 사용자 정의) 보기 — 단계별 체크 항목 판정·전환 게이트. */
function LifecycleView({ clusterId, clusterName }: { clusterId: string; clusterName: string }) {
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const detailQ = useLifecycleCluster(clusterId);
  const detail = detailQ.data && detailQ.data.cluster.id === clusterId ? detailQ.data : undefined;
  const checks = useMemo(() => (detail?.checks ?? []).filter((c) => c.enabled), [detail]);
  const saved = useMemo<Record<string, LifecycleResult>>(
    () => Object.fromEntries((detail?.results ?? []).map(({ key, ...r }) => [key, r])), [detail]);
  const kindsQ = useLifecycleKinds();
  const customKinds = useMemo<Kind[]>(() => (kindsQ.data ?? []).map((k) => ({
    id: k.id, label: k.label, name: k.name, hint: k.hint, checkKeys: k.checkKeys, custom: k,
  })), [kindsQ.data]);
  const [params, setParams] = useUrlParams({ kind: '', tab: 'results' });
  const currentStage: LifecycleStage = detail?.state.stage ?? 'day2';
  // 고른 종류는 화면 상태로 들고(대화상자가 닫히며 뒤로가기로 URL 을 되돌려도 유지), URL 은 공유·바로가기용으로만 맞춘다.
  const [kindId, setKindId] = useState(params.kind);
  useEffect(() => { if (params.kind) setKindId(params.kind); }, [params.kind]);
  const kind: Kind = [...BUILTIN, ...customKinds].find((k) => k.id === kindId) ?? BUILTIN[STAGES.indexOf(currentStage)];
  const selectKind = (id: string) => { setKindId(id); setParams({ kind: id }); };
  const tab: Tab = params.tab === 'history' ? 'history' : 'results';
  const [modeByStage, setModeByStage] = useState<Partial<Record<LifecycleStage, LifecycleNodeMode>>>({});
  const stageModes = kind.stage ? nodeModesOf(checks, kind.stage) : [];
  const nodeMode = kind.stage ? (modeByStage[kind.stage] ?? stageModes[0]) : undefined;
  const [excluded, setExcluded] = useState<Record<string, Record<string, true>>>({});
  // 이번 화면에서 실행해 받은 결과(SSE `check`) — 클러스터가 바뀌면 버린다. 끝나면 서버 결과로 다시 읽는다.
  const [live, setLive] = useState<{ clusterId: string; results: Record<string, LifecycleResult> }>({ clusterId: '', results: {} });
  const [runState, setRunState] = useState<RunState | null>(null);
  const [ack, setAck] = useState(false);
  const [dialog, setDialog] = useState<{ open: boolean; edit: LifecycleKind | null }>({ open: false, edit: null });
  const [showLog, setShowLog] = useLogPref('k8s-inspector');
  const run = useRunLog();
  const { canOperate, withHint } = useCanOperate(clusterId || null);
  const invalidate = useInvalidateLifecycle();
  const confirmM = useConfirmLifecycleCheck(clusterId);
  const advanceM = useAdvanceLifecycle(clusterId);
  const runsQ = useLifecycleRuns(clusterId, tab === 'history');
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => { setRunState(null); setAck(false); }, [clusterId]);

  const running = !!runState && !runState.finished;
  const liveResults = live.clusterId === clusterId ? live.results : {};
  const result = (c: LifecycleCheck): LifecycleResult => liveResults[c.key] ?? saved[c.key] ?? PENDING;
  const kindChecks = useMemo<LifecycleCheck[]>(() => (kind.stage
    ? checks.filter((c) => c.stage === kind.stage && (c.target === 'cluster' || c.nodeMode === nodeMode))
    : checks.filter((c) => kind.checkKeys?.includes(c.key))), [kind, nodeMode, checks]);
  const ex = excluded[kind.id] ?? {};
  const isIncluded = (key: string) => !ex[key];
  const selected = kindChecks.filter((c) => isIncluded(c.key));
  const groups = [
    { target: 'cluster' as const, icon: Boxes, label: '클러스터', checks: kindChecks.filter((c) => c.target === 'cluster'),
      hint: 'PEP 데이터(DC 인벤토리·서비스 구성·알람·운영 점검 등)를 근거로 판정합니다. 권한 적용만 K8S API 를 조회합니다.' },
    { target: 'node' as const, icon: Server, label: nodeMode && kind.stage ? `노드 · ${NODE_MODE_LABEL[nodeMode]}` : '노드', checks: kindChecks.filter((c) => c.target === 'node'),
      hint: nodeMode && kind.stage ? NODE_MODE_HINT[nodeMode] : 'K8S API·노드 에이전트 사실 또는 노드 인스펙터 마지막 결과로 노드마다 판정합니다.' },
  ].filter((g) => g.checks.length > 0);

  const setExcl = (fn: (cur: Record<string, true>) => Record<string, true>) => setExcluded((p) => ({ ...p, [kind.id]: fn(p[kind.id] ?? {}) }));
  const toggleOne = (key: string) => setExcl((cur) => { const n = { ...cur }; if (n[key]) delete n[key]; else n[key] = true; return n; });
  const setMany = (keys: string[], include: boolean) => setExcl((cur) => {
    const n = { ...cur };
    keys.forEach((k) => { if (include) delete n[k]; else n[k] = true; });
    return n;
  });
  const quick = (pred: (c: LifecycleCheck) => boolean) => setExcl(() => Object.fromEntries(kindChecks.filter((c) => !pred(c)).map((c) => [c.key, true] as const)));

  // 전환 게이트 — 현재 단계 종류에서만, 서버 판정(그 Day 의 모든 항목, 노드 모드 전부).
  const gate = kind.stage && detail ? detail.gates[kind.stage] : null;
  const next = kind.stage && kind.stage === currentStage ? nextStage(kind.stage) : null;
  const advanceLabel = next ? `${stageLabel(next)} 단계로 전환` : '';
  const blocked = !!gate && gate.blockers.length > 0;
  const needAck = !!gate && gate.warns.length > 0 && !ack;

  const execute = async () => {
    if (!clusterId || !selected.length) return;
    const order = selected.map((c) => c.key);
    const ac = new AbortController();
    abortRef.current = ac;
    const runKind = kind.id;
    setRunState({ kindId: runKind, order, seq: null, finished: false, progress: Object.fromEntries(order.map((k) => [k, 'queued' as Progress])) });
    const setP = (key: string, p: Progress) => setRunState((s) => (s ? { ...s, progress: { ...s.progress, [key]: p } } : s));
    const res = await streamLogged<{ run: LifecycleRun }>(run, {
      title: `${clusterName} ${kind.name} 점검`,
      first: `실행 요청 — ${kind.label} ${kind.name}${nodeMode && kind.stage ? ` · 노드 ${NODE_MODE_LABEL[nodeMode]}` : ''} · 항목 ${order.length}/${kindChecks.length}개${order.length < kindChecks.length ? ' (부분 실행)' : ''}`,
      url: lifecycleApi.runStreamUrl(clusterId),
      body: { kindId: runKind, checkKeys: order, nodeMode: kind.stage ? nodeMode ?? null : null },
      signal: ac.signal,
      onEvent: (evt) => {
        if (evt.type !== 'check') return;
        const key = String(evt.key ?? '');
        if (evt.status === 'running') { setP(key, 'running'); return; }
        const r: LifecycleResult = {
          status: (evt.status as LifecycleStatus) ?? 'pending', evidence: String(evt.evidence ?? ''),
          nodes: Array.isArray(evt.nodes) ? (evt.nodes as LifecycleResult['nodes']) : [],
        };
        setLive((p) => ({ clusterId, results: { ...(p.clusterId === clusterId ? p.results : {}), [key]: r } }));
        setP(key, 'done');
      },
      summarize: ({ run: r }) => {
        const s = r.summary ?? {};
        return [[r.status === 'done' && !s.fail ? 'info' : 'warn',
          r.status === 'done'
            ? `결과 #${r.seq} — 통과 ${s.pass ?? 0} · 경고 ${s.warn ?? 0} · 실패 ${s.fail ?? 0} · 대기 ${s.pending ?? 0}`
            : `실행 #${r.seq} 실패 — ${r.error ?? ''}`]];
      },
    });
    abortRef.current = null;
    setRunState((s) => (s ? { ...s, finished: true, seq: res.ok ? res.data.run.seq : s.seq } : s));
    await invalidate();
  };

  const advance = () => {
    if (!next || !kind.stage) return;
    const from = kind.stage;
    const h = run.begin(`${clusterName} 단계 전환`, `${stageLabel(from)} → ${stageLabel(next)} 요청`);
    if (gate?.warns.length) h.log('warn', `경고 ${gate.warns.length}건 확인 후 진행: ${gate.warns.map((w) => w.title).join(', ')}`);
    advanceM.mutate({ ackWarns: ack }, {
      onSuccess: (st) => {
        h.log('info', `${stageLabel(st.stage)} 단계로 전환했습니다.`);
        h.end();
        selectKind(st.stage);
        setAck(false);
      },
      onError: (e) => { h.log('error', `전환 실패 — ${formatApiError(e)}`); h.end(); },
    });
  };

  const confirm = (c: LifecycleCheck, undo: boolean) => {
    const h = run.begin(`${clusterName} 수동 확인`, `${c.title} ${undo ? '확인 취소' : '확인 표시'} 요청`);
    confirmM.mutate({ key: c.key, undo }, {
      onSuccess: (r) => {
        setLive((p) => ({ clusterId, results: { ...(p.clusterId === clusterId ? p.results : {}), [c.key]: r } }));
        h.log('info', undo ? `${c.title} — 확인을 취소했습니다.` : `${c.title} — ${r.confirmedBy ?? ''} 확인으로 통과 처리했습니다.`);
        h.end();
      },
      onError: (e) => { h.log('error', `실패 — ${formatApiError(e)}`); h.end(); },
    });
  };

  const rs = runState && runState.kindId === kind.id ? runState : null;
  const doneN = rs ? rs.order.filter((k) => rs.progress[k] === 'done').length : 0;
  const tally = rs ? rs.order.reduce((a, k) => {
    if (rs.progress[k] !== 'done') return a;
    const st = (liveResults[k] ?? saved[k] ?? PENDING).status;
    return { ...a, [st]: (a[st] ?? 0) + 1 };
  }, {} as Partial<Record<LifecycleStatus, number>>) : {};
  const kindStats = (k: Kind) => {
    const cs = k.stage ? checks.filter((c) => c.stage === k.stage) : checks.filter((c) => k.checkKeys?.includes(c.key));
    const rsx = cs.map((c) => result(c));
    return {
      total: cs.length,
      pass: rsx.filter((r) => r.status === 'pass' || r.status === 'na').length,
      bad: cs.filter((c, i) => c.required && rsx[i].status === 'fail').length,
    };
  };
  const lastRunAt = useMemo(() => {
    const ts = Object.values(saved).map((r) => r.checkedAt).filter(Boolean) as string[];
    return ts.sort().pop();
  }, [saved]);

  const renderKind = (k: Kind) => {
    const st = kindStats(k);
    const sel = k.id === kind.id;
    const isRunning = running && runState?.kindId === k.id;
    const future = !!k.stage && STAGES.indexOf(k.stage) > STAGES.indexOf(currentStage);
    return (
      <div key={k.id} className="flex items-center gap-1">
        <button type="button" role="radio" aria-checked={sel} disabled={running && !sel}
          onClick={() => { selectKind(k.id); setAck(false); }} title={k.hint || k.name}
          className={cn('flex min-w-0 flex-1 items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50',
            sel ? 'border-primary/40 bg-primary/10' : 'border-border hover:bg-secondary')}>
          <span className="w-12 shrink-0 truncate font-semibold text-foreground">{k.label}</span>
          <span className="min-w-0 flex-1 truncate text-foreground">{k.name}</span>
          {k.stage === currentStage && <span className="inline-flex shrink-0 items-center gap-0.5 text-xs text-primary"><CircleDashed className="h-3 w-3" aria-hidden="true" />현재</span>}
          {isRunning
            ? <span className="inline-flex shrink-0 items-center gap-1 text-xs tabular-nums text-primary"><Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />{doneN}/{rs?.order.length}</span>
            : <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{st.pass}/{st.total}</span>}
          {!isRunning && !future && st.bad > 0 && <span className="shrink-0 text-xs font-semibold text-status-critical" title={`필수 실패 ${st.bad}건`}>{st.bad}</span>}
        </button>
        {k.custom && (
          <button type="button" className={ICON_BTN} disabled={running || !canOperate} onClick={() => setDialog({ open: true, edit: k.custom ?? null })}
            title={withHint(`${k.name} 고치기`)} aria-label={`${k.name} 고치기`}>
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    );
  };

  return (
    <>
      {dialog.open && (
        <KindDialog key={dialog.edit?.id ?? 'new'} open initial={dialog.edit} checks={detail?.checks ?? []}
          onClose={() => setDialog({ open: false, edit: null })}
          onSaved={(k) => { setDialog({ open: false, edit: null }); selectKind(k.id); }}
          onDeleted={() => { setDialog({ open: false, edit: null }); selectKind(currentStage); }} />
      )}

      <div className="grid grid-cols-1 gap-3 lg:h-[calc(100vh-var(--topbar-h)-10rem)] lg:min-h-[640px] lg:grid-cols-[320px_minmax(0,1fr)]">
        {/* 좌: 실행 조건 */}
        <MacCard title="실행 조건" rootClassName="flex min-w-0 flex-col lg:min-h-0" bodyPadding="p-0" className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3">
            {detail && <StateLine key={`${clusterId}-${detail.state.stage}-${detail.state.owner ?? ''}`} detail={detail} clusterId={clusterId}
              canOperate={canOperate} withHint={withHint} isAdmin={isAdmin} />}
            <div role="radiogroup" aria-label="점검 종류" className="space-y-1.5">
              <p className="flex items-center gap-1 text-sm text-muted-foreground">
                점검 종류 <InfoHint text="생명주기(Day 0~3)는 기본 제공 — 「현재」 단계의 항목이 다음 단계로 넘어가는 관문입니다. 사용자 정의 종류는 항목을 골라 묶은 것으로 단계 전환과 무관합니다." />
              </p>
              {BUILTIN.map(renderKind)}
              <div className="flex items-center gap-1 pt-2 text-xs text-muted-foreground">
                사용자 정의
                <button type="button" className={cn(CHIP, 'ml-auto inline-flex items-center gap-1')} disabled={running || !canOperate || !detail}
                  onClick={() => setDialog({ open: true, edit: null })} title={withHint('점검 종류 만들기')}>
                  <Plus className="h-3 w-3" aria-hidden="true" />점검 종류
                </button>
              </div>
              {customKinds.length === 0
                ? <p className="text-xs text-muted-foreground">만든 점검 종류 없음</p>
                : customKinds.map(renderKind)}
            </div>

            <fieldset className="space-y-1.5">
              <legend className="mb-1 flex w-full items-center text-sm text-muted-foreground">
                항목 선택 <span className="ml-auto text-xs tabular-nums">{selected.length}/{kindChecks.length}</span>
              </legend>
              {groups.map((g) => {
                const inc = g.checks.filter((c) => isIncluded(c.key)).length;
                return (
                  <label key={g.target} className="flex items-center gap-2 text-sm">
                    <TriCheckbox label={`${g.label} 항목 전체`} checked={inc === g.checks.length} indeterminate={inc > 0 && inc < g.checks.length}
                      disabled={running} onChange={() => setMany(g.checks.map((c) => c.key), inc < g.checks.length)} />
                    <g.icon className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                    {g.target === 'node' ? '노드' : '클러스터'}
                    <span className="ml-auto text-xs tabular-nums text-muted-foreground">{inc}/{g.checks.length}</span>
                  </label>
                );
              })}
              {kind.stage && stageModes.length > 1 && nodeMode && (
                <div className="pl-6">
                  <SegTabs label="노드 검사 모드" value={nodeMode} onChange={(m) => kind.stage && setModeByStage((p) => ({ ...p, [kind.stage as LifecycleStage]: m }))}
                    options={stageModes.map((m) => [m, NODE_MODE_LABEL[m], NODE_MODE_HINT[m]] as const)} />
                </div>
              )}
              <div className="flex flex-wrap gap-1 pt-1" role="group" aria-label="빠른 선택">
                <button type="button" className={CHIP} disabled={running} onClick={() => quick(() => true)}>전체</button>
                <button type="button" className={CHIP} disabled={running} onClick={() => quick((c) => c.required)}>필수만</button>
                <button type="button" className={CHIP} disabled={running} onClick={() => quick((c) => isProblem(result(c)))}
                  title="직전 결과가 실패·경고·대기인 항목만">문제만</button>
                <button type="button" className={CHIP} disabled={running} onClick={() => quick(() => false)}>해제</button>
              </div>
            </fieldset>

            {kind.custom ? (
              <p className="flex items-center gap-1 text-xs text-muted-foreground">만든 사람 {kind.custom.createdBy ?? '—'}<InfoHint label="사용자 정의" text="사용자 정의 종류는 단계 전환과 무관합니다." /></p>
            ) : next && gate && (
              <div className="space-y-1.5 text-sm">
                <p className="flex items-center gap-1 text-muted-foreground">
                  전환 게이트 <InfoHint text={'이 Day 의 모든 항목(노드 모드 전부) 기준. 필수 항목이 실패·대기면 막히고, 경고는 확인 표시 후 넘어갈 수 있습니다.'} />
                </p>
                {gate.blockers.map((b) => (
                  <div key={b.key} className="flex items-center gap-1.5 text-foreground">
                    <LevelIcon level={STATUS_LEVEL[b.status]} className="h-3.5 w-3.5" /><span className="truncate">{b.title}</span>
                  </div>
                ))}
                {gate.warns.map((w) => (
                  <div key={w.key} className="flex items-center gap-1.5 text-foreground">
                    <LevelIcon level="warning" className="h-3.5 w-3.5" /><span className="truncate">{w.title}</span>
                  </div>
                ))}
                {!blocked && gate.warns.length > 0 && (
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="h-4 w-4 rounded accent-primary" />
                    경고 {gate.warns.length}건 확인
                  </label>
                )}
                {!blocked && gate.warns.length === 0 && <p className="text-muted-foreground">막힌 항목 없음</p>}
              </div>
            )}
          </div>
          {/* 하단 고정 실행 바 */}
          <div className="space-y-2 border-t border-border px-4 py-3">
            <button type="button" className={PRIMARY} onClick={() => void execute()} disabled={running || selected.length === 0 || !canOperate || !detail}
              title={!canOperate ? withHint('점검 실행') : selected.length === 0 ? '항목을 하나 이상 고르세요' : `${kind.name} 점검 실행 — 조회만 하고 노드를 바꾸지 않습니다`}>
              {running ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
              {running ? `실행 중 ${doneN}/${rs?.order.length ?? selected.length}` : selected.length < kindChecks.length ? `항목 ${selected.length}개 실행` : `${kind.label} 점검 실행`}
            </button>
            {next && (
              <button type="button" className={SECONDARY} onClick={advance} aria-label={advanceLabel}
                disabled={!canOperate || blocked || needAck || running || advanceM.isPending}
                title={!canOperate ? withHint(advanceLabel) : blocked ? `필수 미통과 ${gate?.blockers.length}건` : needAck ? `경고 ${gate?.warns.length}건 확인 필요` : advanceLabel}>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />{advanceLabel}
              </button>
            )}
          </div>
        </MacCard>

        {/* 우: 실행 로그(중심) + 결과 */}
        <div className="flex min-h-0 min-w-0 flex-col gap-3">
          <div className="flex min-h-[200px] flex-1 flex-col">
            <RunLogPanel run={run} show={showLog} onShowChange={setShowLog} fill
              idleHint="점검을 실행하면 항목별 판정 과정이 여기에 실시간으로 쌓입니다. 관리자에게는 클러스터에 보낸 조회 명령도 보입니다." />
          </div>
          <MacCard title={kind.custom ? kind.name : `${kind.label} ${kind.name}`} rootClassName="flex min-h-0 flex-[2] flex-col" bodyPadding="p-0" className="min-h-0 flex-1 overflow-y-auto"
            titleExtra={rs ? (
              <span className="inline-flex items-center gap-2 text-xs">
                <span role="status" className={cn('tabular-nums', running ? 'text-primary' : 'text-muted-foreground')}>{running ? '진행' : rs.seq ? `#${rs.seq} 완료` : '완료'} {doneN}/{rs.order.length}</span>
                <span className="tabular-nums text-muted-foreground">
                  통과 {tally.pass ?? 0}{tally.warn ? <span className="text-status-warning"> · 경고 {tally.warn}</span> : null}{tally.fail ? <span className="text-status-critical"> · 실패 {tally.fail}</span> : null}
                </span>
              </span>
            ) : <span className="text-xs text-muted-foreground">{lastRunAt ? `최근 판정 ${fmt(lastRunAt)}` : '판정 기록 없음'}</span>}
            actions={<SegTabs mode="tabs" label="결과 보기" value={tab} onChange={(t) => setParams({ tab: t })} options={[['results', '결과'], ['history', '이력']] as const} />}>
            {tab === 'history' ? (
                  runsQ.isLoading ? <LoadingState compact />
                    : runsQ.isError ? <ErrorState compact error={runsQ.error} onRetry={() => void runsQ.refetch()} />
                    : (runsQ.data ?? []).length === 0 ? <EmptyState compact title="실행 기록 없음" description="점검을 실행하면 실행마다 한 줄씩 남습니다." />
                    : (
                  <table className="w-full border-collapse text-sm">
                    <thead>
                      <tr>
                        <th className={cn(SHEET_TH, 'text-right')}>#</th><th className={SHEET_TH}>시각</th><th className={SHEET_TH}>점검 종류</th>
                        <th className={SHEET_TH}>범위</th><th className={cn(SHEET_TH, 'text-right')}>통과</th><th className={cn(SHEET_TH, 'text-right')}>경고</th>
                        <th className={cn(SHEET_TH, 'text-right')}>실패</th><th className={cn(SHEET_TH, 'text-right')}>대기</th><th className={SHEET_TH}>실행</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(runsQ.data ?? []).map((h) => (
                        <tr key={h.id} className="hover:bg-secondary/40">
                          <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{h.seq}</td>
                          <td className={cn(SHEET_TD, 'whitespace-nowrap tabular-nums')}>{fmt(h.startedAt)}</td>
                          <td className={SHEET_TD}>{h.stage ? STAGE_META[h.stage].label : h.kindLabel}{h.status === 'failed' && <span className="ml-1 text-xs text-status-critical" title={h.error ?? ''}>실패</span>}</td>
                          <td className={SHEET_TD}>{h.scope} <span className="text-xs text-muted-foreground">· {h.checkCount}개</span></td>
                          <td className={cn(SHEET_TD, 'text-right tabular-nums')}>{h.summary.pass ?? 0}</td>
                          <td className={cn(SHEET_TD, 'text-right tabular-nums', h.summary.warn ? 'text-status-warning' : 'text-muted-foreground')}>{h.summary.warn ?? 0}</td>
                          <td className={cn(SHEET_TD, 'text-right tabular-nums', h.summary.fail ? 'text-status-critical' : 'text-muted-foreground')}>{h.summary.fail ?? 0}</td>
                          <td className={cn(SHEET_TD, 'text-right tabular-nums text-muted-foreground')}>{h.summary.pending ?? 0}</td>
                          <td className={SHEET_TD}>{h.requestedBy}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                    )
                ) : !detail ? (
                  !clusterId ? <SelectClusterEmptyState compact />
                    : detailQ.isError ? <ErrorState compact error={detailQ.error} onRetry={() => void detailQ.refetch()} />
                    : <LoadingState compact />
            ) : (
              <>
                {groups.length === 0 && <EmptyState compact title="켜진 항목 없음" description="관리자가 끈 항목만 남은 종류입니다. 다른 종류를 고르세요." />}
                {groups.map((g) => {
                  const inc = g.checks.filter((c) => isIncluded(c.key)).length;
                  return (
                    <section key={g.target} aria-label={`${g.label} 항목`}>
                      <div className="flex items-center gap-2 border-b border-border bg-muted/20 px-4 py-1.5 text-xs text-muted-foreground">
                        <TriCheckbox label={`${g.label} 항목 전체`} checked={inc === g.checks.length} indeterminate={inc > 0 && inc < g.checks.length}
                          disabled={running} onChange={() => setMany(g.checks.map((c) => c.key), inc < g.checks.length)} />
                        <g.icon className="h-3.5 w-3.5" aria-hidden="true" />
                        <span className="font-semibold text-foreground">{g.label}</span>
                        <span className="tabular-nums">선택 {inc}/{g.checks.length}</span>
                        <InfoHint text={g.hint} label={`${g.label} 설명`} />
                      </div>
                      <ul className="divide-y divide-border">
                        {g.checks.map((c) => (
                          <ResultRow key={c.key} check={c} r={result(c)} progress={rs?.progress[c.key]} included={isIncluded(c.key)}
                            stale={!!rs && rs.finished && !rs.order.includes(c.key)} selectable={!running} onToggle={() => toggleOne(c.key)}
                            clusterId={clusterId} canOperate={canOperate} withHint={withHint} showStage={!!kind.custom}
                            busy={confirmM.isPending || running} onConfirm={(undo) => confirm(c, undo)} />
                        ))}
                      </ul>
                    </section>
                  );
                })}
                {kind.stage && (
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-border px-4 py-2 text-xs text-muted-foreground">
                    <span>{kind.label} 도구</span>
                    {STAGE_META[kind.stage].tools.map((t) => (
                      <Link key={t.to} to={t.to} className="rounded border border-border px-1.5 py-0.5 text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t.label}</Link>
                    ))}
                  </div>
                )}
              </>
            )}
          </MacCard>
        </div>
      </div>
    </>
  );
}

const NODE_HINT = '노드를 바꾸지 않는 조회형 검사. K8S 노드 정보·노드 에이전트 보고·(켜면) SSH 조회 묶음으로 버전·커널·OS 일치, sysctl 기준, 이름 해석·시간·스왑·디스크를 판정한다. 비교는 같은 역할(control-plane·worker·gpu…) 노드끼리, 유지보수 중인 노드는 기본 제외.';
const LIFECYCLE_HINT = '클러스터 생명주기 점검 — 기본 Day 0 설계 · Day 1 구축 · Day 2 운영 · Day 3 고도화 + 사용자 정의(항목 묶음).\n각 종류 안에 클러스터 항목(PEP 데이터)과 노드 항목(K8S API·에이전트·노드 검사 결과)이 있고, 항목마다 골라 일부만 실행할 수 있습니다.\n현재 단계의 필수 항목이 모두 통과하면 다음 단계로 전환합니다. 실행은 조회만 하고 노드를 바꾸지 않습니다.';
const HEAD_BTN = 'h-8 inline-flex items-center gap-1.5 rounded-xl border border-border px-3 text-sm text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
type Scope = 'lifecycle' | 'node';
const SCOPES = ['lifecycle', 'node'] as const;

/**
 * K8S 인스펙터 — 생명주기(Day 0~3 · 사용자 정의) 와 노드 검사(옛 노드 인스펙터 — 정기·업그레이드 전·노드 추가 전·검사 관리)를
 * 한 화면에서 `?scope=lifecycle|node` 로 나눈다. 옛 허브 뷰 `node-inspector` 는 `inspector?scope=node` 로 온다(RETIRED_HUB_VIEWS).
 */
export function K8sInspectorPage() {
  const { data: clusters = [], isLoading } = useClusters();
  const hub = useK8sHub();
  const [selectedCluster, setSelectedCluster] = useState('');
  const clusterId = hub ? hub.clusterId : (selectedCluster || clusters[0]?.id || '');
  const clusterName = clusters.find((c) => c.id === clusterId)?.name ?? '';
  const [params, setParams] = useUrlParams({ scope: 'lifecycle', panel: '', mode: '', tab: '', run: '', filter: '', kind: '' });
  const scope: Scope = pickParam(params.scope, SCOPES, 'lifecycle');
  const nodePanel = nodeInspectorPanelOf(params);
  // 보기를 바꾸면 다른 보기의 쿼리(tab·run·kind…)는 버린다 — 두 보기가 `tab` 같은 키를 다른 값으로 쓴다.
  const switchScope = (next: Scope) => {
    if (next !== scope) setParams({ scope: next, panel: null, mode: null, tab: null, run: null, filter: null, kind: null });
  };

  const nodeActions = scope === 'node' && clusterId ? (
    nodePanel === 'run' ? (
      <>
        <button type="button" onClick={() => setParams({ mode: 'prejoin', run: null })}
          title="클러스터에 넣기 전 새 호스트를 검사(노드 지정 → 접속 정보 → 검사 → 노드 그룹)" className={HEAD_BTN}>
          <ServerCog className="h-4 w-4" aria-hidden /> 노드 추가 전
        </button>
        <button type="button" onClick={() => setParams({ panel: 'checks' })} className={HEAD_BTN}>
          <ListChecks className="h-4 w-4" aria-hidden /> 검사 관리
        </button>
      </>
    ) : (
      <button type="button" onClick={() => setParams({ panel: null, mode: null })} className={HEAD_BTN}>
        <ArrowLeft className="h-4 w-4" aria-hidden /> 실행 화면
      </button>
    )
  ) : null;

  return (
    <div className="app-min-h-screen bg-background">
      <PageShell density="console" className="flex gap-3">
        <ClusterSidebar clusters={clusters} selectedId={clusterId || null} onSelect={(id) => setSelectedCluster(id ?? '')} iconOnly />
        <div className="min-w-0 flex-1">
          <PageHeader className="mb-3" icon={ScanSearch}
            title={scope === 'node' && nodePanel === 'checks' ? 'K8S 인스펙터 — 검사 관리'
              : scope === 'node' && nodePanel === 'prejoin' ? 'K8S 인스펙터 — 노드 추가 전' : 'K8S 인스펙터'}
            titleExtra={(
              <span className="inline-flex items-center gap-2">
                {clusterName && !hub && <span className="text-sm text-muted-foreground">— <span className="font-medium text-foreground">{clusterName}</span></span>}
                <InfoHint text={scope === 'node' ? NODE_HINT : LIFECYCLE_HINT} />
              </span>
            )}
            actions={(
              <span className="flex items-center gap-2">
                <SegTabs mode="tabs" label="인스펙터 보기" value={scope} onChange={switchScope} size="md"
                  options={[['lifecycle', '생명주기', 'Day 0~3 단계 점검·전환 게이트·사용자 정의 종류'],
                    ['node', '노드', '노드 OS 기준 준수·노드 간 일관성 — 정기·업그레이드 전·노드 추가 전·검사 관리']] as const} />
                {nodeActions}
              </span>
            )} />
          {isLoading && !clusterId ? (
            <LoadingState />
          ) : !clusterId ? (
            <SelectClusterEmptyState />
          ) : scope === 'node' ? (
            <NodeInspectorView clusterId={clusterId} clusterName={clusterName} />
          ) : (
            <LifecycleView clusterId={clusterId} clusterName={clusterName} />
          )}
        </div>
      </PageShell>
    </div>
  );
}
