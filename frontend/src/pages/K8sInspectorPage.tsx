// K8S 인스펙터(목업) — 노드 인스펙터를 클러스터 생명주기로 넓힌 화면. K8s 클러스터 허브 ▸ 점검 ▸ K8S 인스펙터
// (`/manager/clusters/:clusterId/inspector?kind=day1`). 점검 종류 = 기본 Day 0 설계 · Day 1 구축 · Day 2 운영 · Day 3 고도화 +
// 사용자 정의(검사 묶음). 종류 안의 검사는 대상 그룹 클러스터(PEP 데이터 사실) · 노드(노드 인스펙터 사실)로 나뉜다.
// - 부분 실행: 검사마다 체크(그룹 머리·빠른 선택 — 전체/필수만/문제만/해제)로 고른 것만 실행한다.
// - 실시간 진행: 실행 중 검사 행마다 대기 → 진행 중 → 결과가 바뀌고, 결과 카드 머리에 진행 n/m.
// 배치(DESIGN_SYSTEM §12.6.1): 좌 실행 조건(≤320px, 하단 고정 실행 바) / 우 상단 실행 로그(중심) / 우 하단 결과.
// 지금은 목업 — components/k8s-inspector/mockData.ts 의 가짜 결과로 그리고 실행·전환·확인·종류 저장은 화면 안에서만 흉내 낸다.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Boxes, CircleDashed, Clock, ExternalLink, Loader2, Pencil, Play, Plus, ScanSearch, Server, UserCheck } from 'lucide-react';
import { useClusters } from '@/hooks/useCluster';
import { useK8sHub } from '@/lib/k8sHub';
import { useUrlParams } from '@/hooks/useUrlParams';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useLogPref } from '@/hooks/useLogPref';
import { useRunLog } from '@/hooks/useRunLog';
import { cn } from '@/lib/utils';
import { ClusterSidebar, InfoHint, PageShell, RunLogPanel, SegTabs } from '@/components/common';
import { PageHeader } from '@/components/common/PageHeader';
import { MacCard } from '@/components/ui/MacCard';
import { LevelIcon } from '@/components/manager/badges';
import { KindDialog } from '@/components/k8s-inspector/KindDialog';
import type { ManagerLevel } from '@/types';
import {
  BUILTIN_KINDS, CHECKS, MOCK_CURRENT_STAGE, MOCK_HISTORY, MOCK_NODES, NODE_MODE_HINT, NODE_MODE_LABEL, SEED_CUSTOM_KINDS,
  STAGES, STAGE_META, STAGE_NODE_MODES, checksOf, resultOf, simulateResult,
  type CheckStatus, type InspectCheck, type InspectKind, type InspectResult, type NodeMode, type Stage,
} from '@/components/k8s-inspector/mockData';

const STATUS_LEVEL: Record<CheckStatus, ManagerLevel> = { pass: 'ok', na: 'ok', warn: 'warning', fail: 'critical', pending: 'unknown' };
const STATUS_LABEL: Record<CheckStatus, string> = { pass: '통과', na: '해당 없음', warn: '경고', fail: '실패', pending: '미평가' };
type Tab = 'results' | 'history';
type Progress = 'queued' | 'running' | 'done';
interface RunState { kindId: string; order: string[]; progress: Record<string, Progress>; seq: number; finished: boolean }

const PRIMARY = 'inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-sm text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
const SECONDARY = 'inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 text-sm text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
const CHIP = 'rounded-lg border border-border px-2 py-0.5 text-xs text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
const ICON_BTN = 'grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isProblem = (r: InspectResult) => r.status === 'fail' || r.status === 'warn';

/** 그룹 머리·좌측 대상의 3상태 체크박스. */
function TriCheckbox({ checked, indeterminate, onChange, disabled, label }: {
  checked: boolean; indeterminate: boolean; onChange: () => void; disabled?: boolean; label: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = indeterminate; }, [indeterminate]);
  return <input ref={ref} type="checkbox" aria-label={label} checked={checked} onChange={onChange} disabled={disabled} className="h-4 w-4 rounded accent-primary" />;
}

function ProgressIcon({ p, r }: { p?: Progress; r: InspectResult }) {
  if (p === 'running') return <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-primary" aria-label="진행 중" role="img" />;
  if (p === 'queued') return <Clock className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-label="대기" role="img" />;
  return <LevelIcon level={STATUS_LEVEL[r.status]} className="mt-0.5" />;
}

function ResultRow({ check, r, progress, included, stale, selectable, onToggle, clusterId, canOperate, withHint, onConfirm, showStage }: {
  check: InspectCheck; r: InspectResult; progress?: Progress; included: boolean; stale: boolean; selectable: boolean;
  onToggle: () => void; clusterId: string; canOperate: boolean; withHint: (s: string) => string; onConfirm: () => void; showStage: boolean;
}) {
  const href = check.to?.replace('{cid}', clusterId);
  const label = `${check.title} 확인 표시`;
  const live = progress === 'running' || progress === 'queued';
  const evidence = progress === 'running' ? (check.target === 'node' ? `노드 ${MOCK_NODES.length}대 사실 읽는 중…` : '사실 읽는 중…')
    : progress === 'queued' ? '대기' : r.evidence;
  return (
    <li className={cn('grid grid-cols-[16px_18px_minmax(0,1fr)_auto] items-start gap-2 px-4 py-2',
      progress === 'running' ? 'bg-primary/5' : 'hover:bg-secondary/40', !included && 'opacity-60')}>
      <input type="checkbox" aria-label={`${check.title} 실행에 포함`} checked={included} onChange={onToggle} disabled={!selectable}
        className="mt-0.5 h-4 w-4 rounded accent-primary" />
      <ProgressIcon p={progress} r={r} />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-sm text-foreground">{check.title}</span>
          {showStage && <span className="rounded-md border border-border px-1 text-xs text-muted-foreground">{STAGE_META[check.stage].label}</span>}
          {check.required && <span className="rounded-md bg-secondary px-1 text-xs text-muted-foreground">필수</span>}
          {check.manual && <span className="rounded-md border border-border px-1 text-xs text-muted-foreground">수동</span>}
          {check.manual && !href && <span className="rounded-md border border-dashed border-border px-1 text-xs text-muted-foreground">기능 준비 중</span>}
          {!included && <span className="rounded-md border border-dashed border-border px-1 text-xs text-muted-foreground">제외</span>}
          {stale && included && !live && <span className="rounded-md border border-dashed border-border px-1 text-xs text-muted-foreground" title="이번 실행에 포함되지 않아 이전 실행 결과를 보여 줍니다">이전 결과</span>}
          <InfoHint text={`${check.hint}\n사실: ${check.fact}`} label={`${check.title} 설명`} />
        </div>
        <div className={cn('truncate text-xs', !live && r.status === 'fail' ? 'text-status-critical' : !live && r.status === 'warn' ? 'text-status-warning' : progress === 'running' ? 'text-primary' : 'text-muted-foreground')}
          title={evidence}>
          {!live && <span className="sr-only">{STATUS_LABEL[r.status]} — </span>}{evidence}
          {!live && r.confirmedBy && <span className="ml-1.5 text-muted-foreground">· 확인 {r.confirmedBy}</span>}
        </div>
        {!live && r.nodes && r.nodes.length > 0 && (
          <ul className="mt-1 flex flex-wrap gap-1" aria-label={`${check.title} 위반 노드`}>
            {r.nodes.map((n) => (
              <li key={n.name} title={n.value}
                className={cn('rounded-md border px-1.5 text-xs', r.status === 'fail' ? 'border-status-critical/30 text-status-critical' : 'border-status-warning/30 text-status-warning')}>
                {n.name} <span className="text-muted-foreground">{n.value}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex items-center gap-1">
        {check.manual && r.status !== 'pass' && !live && (
          <button type="button" disabled={!canOperate} title={withHint(label)} aria-label={label} onClick={onConfirm}
            className="inline-flex h-7 items-center gap-1 rounded-xl border border-border bg-card px-2 text-xs text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
            <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />확인
          </button>
        )}
        {href && (
          <Link to={href} title={`${check.title} — 해당 화면으로 이동`} aria-label={`${check.title} 화면으로 이동`} className={ICON_BTN}>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        )}
      </div>
    </li>
  );
}

export function K8sInspectorPage() {
  const { data: clusters = [] } = useClusters();
  const hub = useK8sHub();
  const [selectedCluster, setSelectedCluster] = useState('');
  const clusterId = hub ? hub.clusterId : (selectedCluster || clusters[0]?.id || '');
  const clusterName = clusters.find((c) => c.id === clusterId)?.name ?? '목업 클러스터';
  const [params, setParams] = useUrlParams({ kind: '', tab: 'results' });
  const [customKinds, setCustomKinds] = useState<InspectKind[]>(SEED_CUSTOM_KINDS);
  const kinds = useMemo(() => [...BUILTIN_KINDS, ...customKinds], [customKinds]);
  // 고른 종류는 화면 상태로 들고(대화상자가 닫히며 뒤로가기로 URL 을 되돌려도 유지), URL 은 공유·바로가기용으로만 맞춘다.
  const [kindId, setKindId] = useState(params.kind || MOCK_CURRENT_STAGE);
  useEffect(() => { if (params.kind) setKindId(params.kind); }, [params.kind]);
  const kind = kinds.find((k) => k.id === kindId) ?? BUILTIN_KINDS[STAGES.indexOf(MOCK_CURRENT_STAGE)];
  const selectKind = (id: string) => { setKindId(id); setParams({ kind: id }); };
  const tab: Tab = params.tab === 'history' ? 'history' : 'results';
  const [modeByStage, setModeByStage] = useState<Partial<Record<Stage, NodeMode>>>({});
  const nodeMode = kind.stage ? (modeByStage[kind.stage] ?? STAGE_NODE_MODES[kind.stage][0]) : undefined;
  const [excluded, setExcluded] = useState<Record<string, Record<string, true>>>({});
  const [live, setLive] = useState<Record<string, InspectResult>>({});
  const [runState, setRunState] = useState<RunState | null>(null);
  const [history, setHistory] = useState(MOCK_HISTORY);
  const [ack, setAck] = useState(false);
  const [currentStage, setCurrentStage] = useState<Stage>(MOCK_CURRENT_STAGE);
  const [dialog, setDialog] = useState<{ open: boolean; edit: InspectKind | null }>({ open: false, edit: null });
  const [showLog, setShowLog] = useLogPref('k8s-inspector');
  const run = useRunLog();
  const { canOperate, withHint } = useCanOperate(clusterId || null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const running = !!runState && !runState.finished;
  const result = (c: InspectCheck): InspectResult => live[c.key] ?? resultOf(c.key);
  const kindChecks = useMemo<InspectCheck[]>(() => (kind.stage
    ? [...checksOf(kind.stage, 'cluster'), ...checksOf(kind.stage, 'node', nodeMode)]
    : CHECKS.filter((c) => kind.checkKeys?.includes(c.key))), [kind, nodeMode]);
  const ex = excluded[kind.id] ?? {};
  const isIncluded = (key: string) => !ex[key];
  const selected = kindChecks.filter((c) => isIncluded(c.key));
  const groups = [
    { target: 'cluster' as const, icon: Boxes, label: '클러스터', checks: kindChecks.filter((c) => c.target === 'cluster'),
      hint: 'PEP 데이터(DC 인벤토리·서비스 구성·알람·운영 점검 등)를 사실로 읽어 판정합니다 — 클러스터에 새로 묻지 않습니다.' },
    { target: 'node' as const, icon: Server, label: nodeMode ? `노드 · ${NODE_MODE_LABEL[nodeMode]}` : '노드', checks: kindChecks.filter((c) => c.target === 'node'),
      hint: nodeMode ? NODE_MODE_HINT[nodeMode] : '노드 인스펙터 사실(K8S API·에이전트·sysctl·SSH)로 노드마다 판정합니다.' },
  ].filter((g) => g.checks.length > 0);

  const setExcl = (fn: (cur: Record<string, true>) => Record<string, true>) => setExcluded((p) => ({ ...p, [kind.id]: fn(p[kind.id] ?? {}) }));
  const toggleOne = (key: string) => setExcl((cur) => { const n = { ...cur }; if (n[key]) delete n[key]; else n[key] = true; return n; });
  const setMany = (keys: string[], include: boolean) => setExcl((cur) => {
    const n = { ...cur };
    keys.forEach((k) => { if (include) delete n[k]; else n[k] = true; });
    return n;
  });
  const quick = (pred: (c: InspectCheck) => boolean) => setExcl(() => Object.fromEntries(kindChecks.filter((c) => !pred(c)).map((c) => [c.key, true] as const)));

  // 전환 게이트 — 생명주기 종류 중 현재 단계에서만. 그 Day 의 모든 검사(노드 모드 전부) 기준.
  const gate = useMemo(() => {
    if (!kind.stage) return null;
    const all = checksOf(kind.stage).map((c) => ({ c, r: live[c.key] ?? resultOf(c.key) }));
    return {
      blockers: all.filter((x) => x.c.required && (x.r.status === 'fail' || x.r.status === 'pending')),
      warns: all.filter((x) => x.r.status === 'warn'),
    };
  }, [kind.stage, live]);
  const next = kind.stage && kind.stage === currentStage ? STAGES[STAGES.indexOf(kind.stage) + 1] : undefined;
  const advanceLabel = next ? `${STAGE_META[next].label} ${STAGE_META[next].name} 단계로 전환` : '';
  const blocked = !!gate && gate.blockers.length > 0;
  const needAck = !!gate && gate.warns.length > 0 && !ack;

  const execute = async () => {
    const order = selected.map((c) => c.key);
    const seq = history[0].seq + 1;
    const title = `${clusterName} ${kind.name} 점검 #${seq}`;
    setRunState({ kindId: kind.id, order, seq, finished: false, progress: Object.fromEntries(order.map((k) => [k, 'queued' as Progress])) });
    const setP = (key: string, p: Progress) => setRunState((s) => (s ? { ...s, progress: { ...s.progress, [key]: p } } : s));
    const h = run.begin(title, `실행 요청 — ${kind.label} ${kind.name} · 검사 ${order.length}/${kindChecks.length}개${order.length < kindChecks.length ? ' (부분 실행)' : ''}`);
    h.setStep('target', '대상 확인', 'running');
    await sleep(250);
    if (selected.some((c) => c.target === 'node')) {
      h.log('cmd', 'k8s-api GET /api/v1/nodes?resourceVersion=0');
      h.log('info', `노드 ${MOCK_NODES.length}대 (유지보수 0대 제외) — control-plane 3 · gpu 6`);
    }
    h.setStep('target', '대상 확인', 'done');
    h.setStep('checks', `검사 0/${order.length}`, 'running');
    const counts = { pass: 0, warn: 0, fail: 0, pending: 0 };
    for (const [i, c] of selected.entries()) {
      if (!alive.current) { h.end(); return; }
      setP(c.key, 'running');
      h.log('info', `[${i + 1}/${order.length}] ${c.title} — 사실 ${c.fact}`);
      if (c.cmd) {
        await sleep(200);
        h.log('cmd', `ssh ${MOCK_NODES.length}대 — ${c.cmd}`);
      }
      await sleep(c.target === 'node' ? 520 : 340);
      const r = simulateResult(c);
      setLive((p) => ({ ...p, [c.key]: r }));
      setP(c.key, 'done');
      counts[r.status === 'na' ? 'pass' : r.status] += 1;
      h.log(r.status === 'fail' ? 'error' : r.status === 'pass' ? 'info' : 'warn', `  → ${STATUS_LABEL[r.status]}: ${r.evidence}`);
      h.setStep('checks', `검사 ${i + 1}/${order.length}`, 'running');
    }
    h.setStep('checks', `검사 ${order.length}/${order.length}`, counts.fail ? 'failed' : 'done');
    h.log(counts.fail ? 'error' : 'info', `완료 — 통과 ${counts.pass} · 경고 ${counts.warn} · 실패 ${counts.fail} · 미평가 ${counts.pending} (목업 — 저장되지 않음)`);
    h.end();
    setRunState((s) => (s ? { ...s, finished: true } : s));
    setHistory((hs) => [{
      seq, at: new Date().toISOString().slice(0, 16).replace('T', ' '), stage: kind.stage ?? 'day2', scope: `${kind.name} · 검사 ${order.length}/${kindChecks.length}`,
      pass: counts.pass, warn: counts.warn, fail: counts.fail, by: '나', kindLabel: kind.custom ? kind.label : undefined,
    }, ...hs]);
  };

  const advance = () => {
    if (!next || !kind.stage) return;
    const h = run.begin(`${clusterName} 단계 전환`, `${STAGE_META[kind.stage].label} → ${STAGE_META[next].label}`);
    if (gate?.warns.length) h.log('warn', `경고 ${gate.warns.length}건 확인 후 진행: ${gate.warns.map((w) => w.c.title).join(', ')}`);
    h.log('info', `${STAGE_META[next].label} ${STAGE_META[next].name} 단계로 전환했습니다. (목업 — 저장되지 않음)`);
    h.end();
    setCurrentStage(next);
    selectKind(next);
    setAck(false);
  };

  const saveKind = (k: InspectKind) => {
    setCustomKinds((list) => (list.some((x) => x.id === k.id) ? list.map((x) => (x.id === k.id ? k : x)) : [...list, k]));
    setDialog({ open: false, edit: null });
    setKindId(k.id);
  };
  const deleteKind = (id: string) => {
    setCustomKinds((list) => list.filter((x) => x.id !== id));
    setDialog({ open: false, edit: null });
    setKindId(MOCK_CURRENT_STAGE);
  };

  const rs = runState && runState.kindId === kind.id ? runState : null;
  const doneN = rs ? rs.order.filter((k) => rs.progress[k] === 'done').length : 0;
  const pct = rs && rs.order.length ? Math.round((doneN / rs.order.length) * 100) : 0;
  const tally = rs ? rs.order.reduce((a, k) => {
    if (rs.progress[k] !== 'done') return a;
    const st = (live[k] ?? resultOf(k)).status;
    return { ...a, [st]: (a[st] ?? 0) + 1 };
  }, {} as Partial<Record<CheckStatus, number>>) : {};
  const kindStats = (k: InspectKind) => {
    const cs = k.stage ? checksOf(k.stage) : CHECKS.filter((c) => k.checkKeys?.includes(c.key));
    const rsx = cs.map((c) => live[c.key] ?? resultOf(c.key));
    return { total: cs.length, pass: rsx.filter((r) => r.status === 'pass').length, bad: cs.filter((c, i) => c.required && rsx[i].status === 'fail').length };
  };

  const renderKind = (k: InspectKind) => {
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
          <button type="button" className={ICON_BTN} disabled={running || !canOperate} onClick={() => setDialog({ open: true, edit: k })}
            title={withHint(`${k.name} 고치기`)} aria-label={`${k.name} 고치기`}>
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="app-min-h-screen bg-background">
      <PageShell density="console" className="flex gap-3">
        <ClusterSidebar clusters={clusters} selectedId={clusterId || null} onSelect={(id) => setSelectedCluster(id ?? '')} iconOnly />
        <div className="min-w-0 flex-1">
          <PageHeader className="mb-3" icon={ScanSearch} title="K8S 인스펙터"
            titleExtra={(
              <span className="inline-flex items-center gap-2">
                <span className="rounded-md border border-dashed border-border px-1.5 py-0.5 text-xs text-muted-foreground">목업 데이터</span>
                <InfoHint text={'노드 인스펙터를 클러스터 생명주기로 넓힌 화면의 목업입니다.\n점검 종류 = 기본 Day 0 설계 · Day 1 구축 · Day 2 운영 · Day 3 고도화 + 사용자 정의(검사 묶음). 각 종류 안에 클러스터 검사(PEP 데이터)와 노드 검사가 들어가고, 검사마다 골라 일부만 실행할 수 있습니다.\n결과는 가짜 데이터이고, 실행·전환·확인·종류 저장은 이 화면 안에서만 바뀝니다.'} />
              </span>
            )} />

          {dialog.open && (
            <KindDialog key={dialog.edit?.id ?? 'new'} open initial={dialog.edit}
              onClose={() => setDialog({ open: false, edit: null })} onSave={saveKind} onDelete={deleteKind} />
          )}

          <div className="grid grid-cols-1 gap-3 lg:h-[calc(100vh-var(--topbar-h)-10rem)] lg:min-h-[640px] lg:grid-cols-[320px_minmax(0,1fr)]">
            {/* 좌: 실행 조건 */}
            <MacCard title="실행 조건" rootClassName="flex min-w-0 flex-col lg:min-h-0" bodyPadding="p-0" className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3">
                <div role="radiogroup" aria-label="점검 종류" className="space-y-1.5">
                  <p className="flex items-center gap-1 text-sm text-muted-foreground">
                    점검 종류 <InfoHint text="생명주기(Day 0~3)는 기본 제공 — 「현재」 단계의 검사가 다음 단계로 넘어가는 관문입니다. 사용자 정의 종류는 검사를 골라 묶은 것으로 단계 전환과 무관합니다." />
                  </p>
                  {BUILTIN_KINDS.map(renderKind)}
                  <div className="flex items-center gap-1 pt-2 text-xs text-muted-foreground">
                    사용자 정의
                    <button type="button" className={cn(CHIP, 'ml-auto inline-flex items-center gap-1')} disabled={running || !canOperate}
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
                    검사 선택 <span className="ml-auto text-xs tabular-nums">{selected.length}/{kindChecks.length}</span>
                  </legend>
                  {groups.map((g) => {
                    const inc = g.checks.filter((c) => isIncluded(c.key)).length;
                    return (
                      <label key={g.target} className="flex items-center gap-2 text-sm">
                        <TriCheckbox label={`${g.label} 검사 전체`} checked={inc === g.checks.length} indeterminate={inc > 0 && inc < g.checks.length}
                          disabled={running} onChange={() => setMany(g.checks.map((c) => c.key), inc < g.checks.length)} />
                        <g.icon className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                        {g.target === 'node' ? `노드 ${MOCK_NODES.length}대` : '클러스터'}
                        <span className="ml-auto text-xs tabular-nums text-muted-foreground">{inc}/{g.checks.length}</span>
                      </label>
                    );
                  })}
                  {kind.stage && STAGE_NODE_MODES[kind.stage].length > 1 && nodeMode && (
                    <div className="pl-6">
                      <SegTabs label="노드 검사 모드" value={nodeMode} onChange={(m) => kind.stage && setModeByStage((p) => ({ ...p, [kind.stage as Stage]: m }))}
                        options={STAGE_NODE_MODES[kind.stage].map((m) => [m, NODE_MODE_LABEL[m], NODE_MODE_HINT[m]] as const)} />
                    </div>
                  )}
                  <div className="flex flex-wrap gap-1 pt-1" role="group" aria-label="빠른 선택">
                    <button type="button" className={CHIP} disabled={running} onClick={() => quick(() => true)}>전체</button>
                    <button type="button" className={CHIP} disabled={running} onClick={() => quick((c) => c.required)}>필수만</button>
                    <button type="button" className={CHIP} disabled={running} onClick={() => quick((c) => isProblem(result(c)) || result(c).status === 'pending')}
                      title="직전 결과가 실패·경고·미평가인 검사만">문제만</button>
                    <button type="button" className={CHIP} disabled={running} onClick={() => quick(() => false)}>해제</button>
                  </div>
                </fieldset>

                {kind.custom ? (
                  <p className="text-xs text-muted-foreground">사용자 정의 종류 — 만든 사람 {kind.createdBy}. 단계 전환과 무관합니다.</p>
                ) : next && gate && (
                  <div className="space-y-1.5 text-sm">
                    <p className="flex items-center gap-1 text-muted-foreground">
                      전환 게이트 <InfoHint text={'이 Day 의 모든 검사(노드 모드 전부) 기준. 필수 검사가 실패·미평가면 막히고, 경고는 확인 표시 후 넘어갈 수 있습니다.'} />
                    </p>
                    {gate.blockers.map((b) => (
                      <div key={b.c.key} className="flex items-center gap-1.5 text-status-critical">
                        <LevelIcon level={STATUS_LEVEL[b.r.status]} className="h-3.5 w-3.5" /><span className="truncate">{b.c.title}</span>
                      </div>
                    ))}
                    {gate.warns.map((w) => (
                      <div key={w.c.key} className="flex items-center gap-1.5 text-status-warning">
                        <LevelIcon level="warning" className="h-3.5 w-3.5" /><span className="truncate">{w.c.title}</span>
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
                <button type="button" className={PRIMARY} onClick={() => void execute()} disabled={running || selected.length === 0}
                  title={selected.length === 0 ? '검사를 하나 이상 고르세요' : `${kind.name} 점검 실행 — 조회만 하고 노드를 바꾸지 않습니다`}>
                  {running ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
                  {running ? `실행 중 ${doneN}/${rs?.order.length ?? selected.length}` : selected.length < kindChecks.length ? `검사 ${selected.length}개 실행` : `${kind.label} 점검 실행`}
                </button>
                {next && (
                  <button type="button" className={SECONDARY} onClick={advance} aria-label={advanceLabel}
                    disabled={!canOperate || blocked || needAck || running}
                    title={!canOperate ? withHint(advanceLabel) : blocked ? `필수 항목 ${gate?.blockers.length}건이 통과하지 않았습니다` : needAck ? `경고 ${gate?.warns.length}건을 확인해야 합니다` : advanceLabel}>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />{advanceLabel}
                  </button>
                )}
              </div>
            </MacCard>

            {/* 우: 실행 로그(중심) + 결과 */}
            <div className="flex min-h-0 min-w-0 flex-col gap-3">
              <div className="flex min-h-[200px] flex-1 flex-col">
                <RunLogPanel run={run} show={showLog} onShowChange={setShowLog} fill
                  idleHint="점검을 실행하면 검사별 사실 읽기·판정 과정이 여기에 실시간으로 쌓입니다. 관리자에게는 노드에 보낸 조회 명령도 보입니다." />
              </div>
              <MacCard title={kind.custom ? kind.name : `${kind.label} ${kind.name}`} rootClassName="flex min-h-0 flex-[2] flex-col" bodyPadding="p-0" className="min-h-0 flex-1 overflow-y-auto"
                titleExtra={rs ? (
                  <span className="inline-flex items-center gap-2 text-xs">
                    <span className={cn('tabular-nums', running ? 'text-primary' : 'text-muted-foreground')}>{running ? '진행' : `#${rs.seq} 완료`} {doneN}/{rs.order.length}</span>
                    <span className="h-1.5 w-28 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`진행 ${doneN}/${rs.order.length}`}>
                      <span className={cn('block h-full rounded-full', tally.fail ? 'bg-status-critical' : 'bg-primary')} style={{ width: `${pct}%` }} />
                    </span>
                    <span className="tabular-nums text-muted-foreground">
                      통과 {tally.pass ?? 0}{tally.warn ? <span className="text-status-warning"> · 경고 {tally.warn}</span> : null}{tally.fail ? <span className="text-status-critical"> · 실패 {tally.fail}</span> : null}
                    </span>
                  </span>
                ) : <span className="text-xs text-muted-foreground">{kind.custom ? '이 화면에서 아직 실행 전' : '최근 실행 #14 · 12-09 09:12'}</span>}
                actions={<SegTabs mode="tabs" label="결과 보기" value={tab} onChange={(t) => setParams({ tab: t })} options={[['results', '결과'], ['history', '이력']] as const} />}>
                {tab === 'history' ? (
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs text-muted-foreground">
                      <tr className="border-b border-border">
                        <th className="px-4 py-2 font-medium">#</th><th className="px-2 py-2 font-medium">시각</th><th className="px-2 py-2 font-medium">점검 종류</th>
                        <th className="px-2 py-2 font-medium">범위</th><th className="px-2 py-2 font-medium">통과 · 경고 · 실패</th><th className="px-2 py-2 font-medium">실행</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {history.map((h) => (
                        <tr key={h.seq} className="hover:bg-secondary/40">
                          <td className="px-4 py-2 tabular-nums">{h.seq}</td><td className="px-2 py-2 tabular-nums">{h.at}</td>
                          <td className="px-2 py-2">{h.kindLabel ?? STAGE_META[h.stage].label}</td><td className="px-2 py-2">{h.scope}</td>
                          <td className="px-2 py-2 tabular-nums">{h.pass} · <span className={h.warn ? 'text-status-warning' : ''}>{h.warn}</span> · <span className={h.fail ? 'text-status-critical' : ''}>{h.fail}</span></td>
                          <td className="px-2 py-2">{h.by}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <>
                    {groups.map((g) => {
                      const inc = g.checks.filter((c) => isIncluded(c.key)).length;
                      return (
                        <section key={g.target} aria-label={`${g.label} 검사`}>
                          <div className="flex items-center gap-2 border-b border-border bg-muted/20 px-4 py-1.5 text-xs text-muted-foreground">
                            <TriCheckbox label={`${g.label} 검사 전체`} checked={inc === g.checks.length} indeterminate={inc > 0 && inc < g.checks.length}
                              disabled={running} onChange={() => setMany(g.checks.map((c) => c.key), inc < g.checks.length)} />
                            <g.icon className="h-3.5 w-3.5" aria-hidden="true" />
                            <span className="font-semibold text-foreground">{g.label}</span>
                            <span className="tabular-nums">{g.target === 'node' ? `${MOCK_NODES.length}대 · ` : ''}선택 {inc}/{g.checks.length}</span>
                            <InfoHint text={g.hint} label={`${g.label} 설명`} />
                          </div>
                          <ul className="divide-y divide-border">
                            {g.checks.map((c) => (
                              <ResultRow key={c.key} check={c} r={result(c)} progress={rs?.progress[c.key]} included={isIncluded(c.key)}
                                stale={!!rs && rs.finished && !rs.order.includes(c.key)} selectable={!running} onToggle={() => toggleOne(c.key)}
                                clusterId={clusterId} canOperate={canOperate} withHint={withHint} showStage={!!kind.custom}
                                onConfirm={() => setLive((p) => ({ ...p, [c.key]: { status: 'pass', evidence: '담당자 확인 (목업)', confirmedBy: '나' } }))} />
                            ))}
                          </ul>
                        </section>
                      );
                    })}
                    {kind.stage && (
                      <div className="flex flex-wrap items-center gap-1.5 border-t border-border px-4 py-2 text-xs text-muted-foreground">
                        <span>{kind.label} 도구</span>
                        {STAGE_META[kind.stage].tools.map((t) => (
                          <Link key={t.to} to={t.to} className="rounded-md border border-border px-1.5 py-0.5 text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t.label}</Link>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </MacCard>
            </div>
          </div>
        </div>
      </PageShell>
    </div>
  );
}
