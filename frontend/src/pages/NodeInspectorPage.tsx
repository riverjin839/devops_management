// 노드 인스펙터 — 클러스터 노드들의 OS 기준 준수·노드 간 일관성(버전·커널·OS·sysctl)을 한 번에 검사한다.
// K8s 클러스터 허브 ▸ 점검 ▸ 노드 인스펙터(`/manager/clusters/:clusterId/node-inspector`). 조회형(노드를 바꾸지 않음).
// 배치(D7, DESIGN_SYSTEM §12.6.1): 좌 실행 조건(≤320px, 하단 고정 실행 바) / 우 상단 실행 로그(중심) /
// 우 하단 실행 단계 레일 + 검사 결과(결과·노드별·버전·이력). 단계 레일은 서버의 단계 이벤트만 본다.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, FileJson, FileText, ListChecks, Play, RotateCcw, ScanSearch, ServerCog, ShieldCheck, Square } from 'lucide-react';
import { useClusters } from '@/hooks/useCluster';
import { useK8sHub } from '@/lib/k8sHub';
import { pickParam, useUrlParams } from '@/hooks/useUrlParams';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useAuthStore } from '@/stores/authStore';
import { useLogPref } from '@/hooks/useLogPref';
import { streamLogged, useRunLog } from '@/hooks/useRunLog';
import {
  useAckNodeInspectRun, useInvalidateNodeInspector, useLatestNodeInspectRun, useNodeInspectChecks,
  useNodeInspectGate, useNodeInspectRun, useNodeInspectRuns, useReevaluateNodeInspectRun,
} from '@/hooks/useNodeInspector';
import { nodeInspectorApi } from '@/services/api';
import { downloadBlob } from '@/lib/download';
import { formatApiError, formatRelativeTime, cn } from '@/lib/utils';
import {
  ClusterSidebar, EmptyState, ErrorState, InfoHint, LoadingState, PageShell, RunLogPanel, SegTabs,
  SelectClusterEmptyState, StepRail, SwitchToggle, useToast,
} from '@/components/common';
import type { StepRailItem } from '@/components/common';
import { PageHeader } from '@/components/common/PageHeader';
import { MacCard } from '@/components/ui/MacCard';
import {
  ChecksManager, EMPTY_SSH_ACCESS, GROUP_LABEL, HistoryTab, NodesTab, PrejoinWizard, SshAccessFields, ValidationsTable,
  VersionMatrixTab, sshReady, sshRequest,
} from '@/components/node-inspector';
import type { SshAccess } from '@/components/node-inspector';
import type { InspectMode, InspectStep, NodeInspectRun } from '@/types';
import { fieldClass } from '@/components/ui/input';

const TABS = ['results', 'nodes', 'versions', 'history'] as const;
type Tab = typeof TABS[number];

const STEP_DEFS: ReadonlyArray<readonly [InspectStep['name'], string]> = [
  ['target', '대상 확인'], ['facts', '사실 읽기'], ['ssh', 'SSH 수집'], ['judge', '판정'], ['result', '결과'],
];


const MODES: ReadonlyArray<readonly [InspectMode, string, string]> = [
  ['regular', '정기 점검', '운영 중인 노드의 기준 준수·노드 간 일관성'],
  ['preupgrade', '업그레이드 전', '업그레이드 전에 버전 차이(skew)·일관성 확인 — 실패가 없고 경고를 확인해야 준비됨'],
];

const INPUT = cn(fieldClass, 'w-full h-8 px-3 text-sm');

function railSteps(steps: InspectStep[] | undefined | null): StepRailItem[] {
  return STEP_DEFS.map(([id, label]) => {
    const s = steps?.find((x) => x.name === id);
    return { id, label, status: s?.status ?? 'pending', sub: s?.detail || undefined };
  });
}

export function NodeInspectorPage() {
  const toast = useToast();
  const { data: clusters = [], isLoading: clustersLoading } = useClusters();
  const hub = useK8sHub();
  const [selected, setSelected] = useState('');
  const clusterId = hub ? hub.clusterId : (selected || clusters[0]?.id || '');
  const clusterName = clusters.find((c) => c.id === clusterId)?.name ?? '';
  const [params, setParams] = useUrlParams({ tab: 'results', run: '', filter: '', panel: '', mode: '' });
  const managing = params.panel === 'checks';
  const prejoin = !managing && params.mode === 'prejoin';
  const isAdmin = useAuthStore((st) => st.user?.role === 'admin');
  const tab: Tab = pickParam(params.tab, TABS, 'results');
  const problemsOnly = params.filter === 'problem';

  const { canOperate, hint: operateHint, withHint, ariaWithHint } = useCanOperate(clusterId);
  const checksQ = useNodeInspectChecks(clusterId);
  const runsQ = useNodeInspectRuns(clusterId);
  const latestQ = useLatestNodeInspectRun(clusterId);
  const pickedQ = useNodeInspectRun(clusterId, params.run || null);
  const invalidate = useInvalidateNodeInspector();
  const reevaluate = useReevaluateNodeInspectRun(clusterId);
  const ack = useAckNodeInspectRun(clusterId);

  // 실행 조건
  const [mode, setMode] = useState<InspectMode>('regular');
  const [groups, setGroups] = useState<string[]>([]);
  const [nodeGlob, setNodeGlob] = useState('');
  const [includeMaintenance, setIncludeMaintenance] = useState(false);
  // SSH 접속 정보 — 실행 요청에만 싣고 저장하지 않는다(클러스터를 바꾸면 지운다).
  const [ssh, setSsh] = useState<SshAccess>(EMPTY_SSH_ACCESS);

  // 실행
  const runLog = useRunLog();
  const [showLog, setShowLog] = useLogPref('node-inspector-run');
  const abortRef = useRef<AbortController | null>(null);
  const [liveSteps, setLiveSteps] = useState<InspectStep[] | null>(null);
  const [streamed, setStreamed] = useState<NodeInspectRun | null>(null);
  const [runError, setRunError] = useState<string | null>(null);

  // 클러스터를 바꾸면 이전 클러스터의 실행 결과·단계를 지운다.
  useEffect(() => {
    setStreamed(null); setLiveSteps(null); setRunError(null); setGroups([]); setSsh(EMPTY_SSH_ACCESS);
  }, [clusterId]);

  const allGroups = useMemo(() => {
    const seen: string[] = [];
    for (const c of checksQ.data ?? []) if (c.enabled && !seen.includes(c.group)) seen.push(c.group);
    return seen;
  }, [checksQ.data]);
  const selectedChecks = (checksQ.data ?? []).filter((c) => c.enabled && c.modes.includes(mode)
    && (groups.length === 0 || groups.includes(c.group)));
  const enabledCount = selectedChecks.length;
  const sshCheckCount = selectedChecks.filter((c) => c.sources.includes('ssh')).length;
  const credsReady = sshReady(ssh);

  const shown: NodeInspectRun | null | undefined = params.run
    ? pickedQ.data
    : (streamed && streamed.clusterId === clusterId ? streamed : latestQ.data);
  // 업그레이드 전 게이트 — 보고 있는 실행이 업그레이드 전일 때만(실패 0 · 경고 확인 · 제한 시간 안).
  const gateQ = useNodeInspectGate(clusterId, 'preupgrade', shown?.id ?? null,
    !!shown && shown.mode === 'preupgrade' && shown.status === 'done');
  const running = runLog.running;
  const rail = railSteps(running ? liveSteps : shown?.steps);

  const start = async () => {
    const ac = new AbortController();
    abortRef.current = ac;
    setRunError(null);
    setLiveSteps(STEP_DEFS.map(([name, label]) => ({ name, label, status: 'pending' })));
    setParams({ run: null });
    const res = await streamLogged<{ run: NodeInspectRun }>(runLog, {
      title: `${clusterName} 노드 인스펙터`,
      first: `실행 요청 — ${MODES.find((m) => m[0] === mode)?.[1]} · 검사 ${enabledCount}개`
        + (nodeGlob.trim() ? ` · 대상 ${nodeGlob.trim()}` : '') + (includeMaintenance ? ' · 유지보수 노드 포함' : '')
        + (ssh.enabled ? ` · SSH ${ssh.username.trim()}:${ssh.port}${ssh.useSudo ? ' sudo' : ''}` : ' · SSH 없음'),
      url: nodeInspectorApi.runStreamUrl(clusterId),
      body: {
        mode,
        groups: groups.length ? groups : null,
        nodeGlob: nodeGlob.trim() || null,
        includeMaintenance,
        ssh: sshRequest(ssh),
      },
      signal: ac.signal,
      onEvent: (evt) => {
        if (evt.type !== 'step') return;
        const name = String(evt.name ?? '') as InspectStep['name'];
        setLiveSteps((prev) => (prev ?? []).map((s) => (s.name === name
          ? { ...s, status: (evt.status as InspectStep['status']) ?? s.status, detail: evt.detail ? String(evt.detail) : s.detail }
          : s)));
      },
      summarize: ({ run }) => {
        const s = run.summary ?? {};
        return [[run.status === 'done' && !s.fail ? 'info' : 'warn',
          run.status === 'done'
            ? `결과 #${run.seq} — 실패 ${s.fail ?? 0} · 경고 ${s.warn ?? 0} · 수집 실패 ${s.error ?? 0} · 통과 ${s.pass ?? 0}`
            : `실행 #${run.seq} 실패 — ${run.error ?? ''}`]];
      },
    });
    abortRef.current = null;
    void invalidate();
    if (res.ok) {
      setStreamed(res.data.run);
      setLiveSteps(null);
      if (res.data.run.status !== 'done') setRunError(res.data.run.error ?? '실행 실패');
    } else if (!res.aborted) {
      const msg = res.error instanceof Error && !('response' in res.error) ? res.error.message : formatApiError(res.error);
      setRunError(msg);
      toast.error('노드 인스펙터 실행 실패', msg);
    }
  };

  const download = async (format: 'txt' | 'json') => {
    if (!shown) return;
    try {
      const r = await nodeInspectorApi.report(clusterId, shown.id, format);
      downloadBlob(`node-inspector-${clusterName || 'cluster'}-${shown.seq}.${format}`, r.data);
    } catch (e) {
      toast.error('보고서를 받지 못했습니다', formatApiError(e));
    }
  };

  const doReevaluate = async () => {
    if (!shown) return;
    try {
      const run = await reevaluate.mutateAsync(shown.id);
      setStreamed(run.clusterId === clusterId && !params.run ? run : streamed);
      toast.success(`#${run.seq} 다시 판정`, `실패 ${run.summary.fail ?? 0} · 경고 ${run.summary.warn ?? 0}`);
    } catch (e) {
      toast.error('다시 판정하지 못했습니다', formatApiError(e));
    }
  };

  const doAck = async () => {
    if (!shown) return;
    try {
      const run = await ack.mutateAsync({ runId: shown.id });
      if (!params.run) setStreamed(run);
      toast.success('경고를 확인했습니다', `#${run.seq} · ${run.ack?.by ?? ''}`);
    } catch (e) {
      toast.error('경고를 확인하지 못했습니다', formatApiError(e));
    }
  };

  const toggleGroup = (g: string) => setGroups((prev) => (prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g]));
  const s = shown?.summary ?? {};
  const attention = (s.warn ?? 0) + (s.error ?? 0);
  const canAck = !!shown && shown.status === 'done' && attention > 0 && (s.fail ?? 0) === 0
    && (!shown.ack || (shown.ack.count ?? 0) < attention);
  const tabs = [
    ['results', s.fail ? `검사 결과 (실패 ${s.fail})` : s.warn ? `검사 결과 (경고 ${s.warn})` : '검사 결과'],
    ['nodes', '노드별'],
    ['versions', '버전'],
    ['history', '이력'],
  ] as const;

  const resultsBody = () => {
    if (tab === 'history') {
      return runsQ.isError
        ? <ErrorState compact error={runsQ.error} title="이력을 불러오지 못했습니다" onRetry={() => { void runsQ.refetch(); }} />
        : <HistoryTab runs={runsQ.data ?? []} selectedId={shown?.id ?? null}
            onOpen={(id) => setParams({ run: id, tab: 'results' })} />;
    }
    if ((params.run ? pickedQ.isLoading : latestQ.isLoading) && !shown) return <LoadingState />;
    if (!shown) {
      return <EmptyState compact icon={ScanSearch} title="아직 실행하지 않았습니다"
        description="왼쪽 실행 조건을 정하고 「인스펙터 실행」을 누르세요." />;
    }
    if (shown.status !== 'done') {
      return <EmptyState compact icon={ScanSearch} title={shown.status === 'running' ? '실행 중' : '실행 실패'}
        description={shown.error ?? undefined} />;
    }
    if (tab === 'nodes') return <NodesTab rows={shown.nodes ?? []} />;
    if (tab === 'versions') return <VersionMatrixTab matrix={shown.versionMatrix ?? {}} />;
    return (
      <ValidationsTable findings={shown.findings ?? []} problemsOnly={problemsOnly} />
    );
  };

  return (
    <div className="app-min-h-screen bg-background">
      <PageShell density="console" className="flex gap-3">
        <ClusterSidebar clusters={clusters} selectedId={clusterId || null} onSelect={(id) => setSelected(id ?? '')} iconOnly />
        <div className="flex-1 min-w-0">
          <PageHeader
            className="mb-3"
            icon={ScanSearch}
            title={managing ? '노드 인스펙터 — 검사 관리' : prejoin ? '노드 인스펙터 — 노드 추가 전' : '노드 인스펙터'}
            actions={clusterId ? (
              <span className="flex items-center gap-2">
                {!managing && !prejoin && (
                  <button type="button" onClick={() => setParams({ mode: 'prejoin', run: null })}
                    title="클러스터에 넣기 전 새 호스트를 검사(노드 지정 → 접속 정보 → 검사 → 노드 그룹)"
                    className="h-8 inline-flex items-center gap-1.5 rounded-xl border border-border px-3 text-sm text-foreground hover:bg-secondary">
                    <ServerCog className="h-4 w-4" aria-hidden /> 노드 추가 전
                  </button>
                )}
                {(managing || prejoin) ? (
                  <button type="button" onClick={() => setParams({ panel: null, mode: null })}
                    className="h-8 inline-flex items-center gap-1.5 rounded-xl border border-border px-3 text-sm text-foreground hover:bg-secondary">
                    <ArrowLeft className="h-4 w-4" aria-hidden /> 실행 화면
                  </button>
                ) : (
                  <button type="button" onClick={() => setParams({ panel: 'checks' })}
                    className="h-8 inline-flex items-center gap-1.5 rounded-xl border border-border px-3 text-sm text-foreground hover:bg-secondary">
                    <ListChecks className="h-4 w-4" aria-hidden /> 검사 관리
                  </button>
                )}
              </span>
            ) : undefined}
            titleExtra={(
              <span className="inline-flex items-center gap-2">
                {clusterName && !hub && <span className="text-sm text-muted-foreground">— <span className="font-medium text-foreground">{clusterName}</span></span>}
                <InfoHint text="노드를 바꾸지 않는 조회형 검사. K8s 노드 정보·노드 에이전트 보고·(켜면) SSH 조회 묶음으로 버전·커널·OS 일치, sysctl 기준, 이름 해석·시간·스왑·디스크를 판정한다. 비교는 같은 역할(control-plane·worker·gpu…) 노드끼리, 유지보수 중인 노드는 기본 제외." />
              </span>
            )}
          />
          {clustersLoading ? (
            <LoadingState />
          ) : !clusterId ? (
            <SelectClusterEmptyState />
          ) : prejoin ? (
            <PrejoinWizard key={clusterId} clusterId={clusterId} clusterName={clusterName} checks={checksQ.data ?? []}
              canOperate={canOperate} withHint={withHint} ariaWithHint={ariaWithHint} />
          ) : managing ? (
            <ChecksManager clusterId={clusterId} clusterName={clusterName} isAdmin={isAdmin} canOperate={canOperate}
              operateHint={operateHint} nodeNames={(latestQ.data?.nodes ?? []).map((n) => n.node)}
              ssh={ssh} onSshChange={setSsh} />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)] gap-3 lg:h-[calc(100vh-var(--topbar-h)-10rem)] lg:min-h-[560px]">
              {/* 좌: 실행 조건 */}
              <MacCard title="실행 조건" rootClassName="min-w-0 flex flex-col lg:min-h-0" bodyPadding="p-0" className="flex flex-col flex-1 min-h-0">
                <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-4">
                  <div>
                    <p className="mb-1 text-sm text-muted-foreground">모드</p>
                    <SegTabs label="실행 모드" value={mode} onChange={setMode} size="md"
                      options={MODES.map(([k, l, h]) => [k, l, h] as const)} />
                  </div>
                  <fieldset>
                    <legend className="mb-1 flex items-center gap-1 text-sm text-muted-foreground">
                      검사 그룹 <InfoHint text="비우면 전부. 검사 정의는 DB 행이며 모드별로 켜고 끈다." />
                    </legend>
                    {checksQ.isError ? (
                      <ErrorState compact error={checksQ.error} title="검사 정의를 불러오지 못했습니다" onRetry={() => { void checksQ.refetch(); }} />
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {allGroups.map((g) => {
                          const on = groups.includes(g);
                          return (
                            <button key={g} type="button" aria-pressed={on} onClick={() => toggleGroup(g)}
                              className={`inline-flex items-center h-7 rounded-xl border px-2.5 text-xs ${on ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-secondary'}`}>
                              {GROUP_LABEL[g] ?? g}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    <p className="mt-1 text-xs text-muted-foreground">검사 {enabledCount}개</p>
                  </fieldset>
                  <div>
                    <label htmlFor="ni-glob" className="mb-1 flex items-center gap-1 text-sm text-muted-foreground">
                      대상 노드 <InfoHint text="비우면 전체. glob 패턴, 쉼표로 여러 개 (예: wk-*, gpu-0[1-4])" />
                    </label>
                    <input id="ni-glob" type="text" value={nodeGlob} onChange={(e) => setNodeGlob(e.target.value)}
                      placeholder="전체" className={`${INPUT} font-mono`}
                      onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && canOperate && !running) void start(); }} />
                  </div>
                  <SwitchToggle checked={includeMaintenance} onChange={setIncludeMaintenance} label="유지보수 중 노드 포함" />
                  <SshAccessFields value={ssh} onChange={setSsh} sshCheckCount={sshCheckCount} />
                </div>
                {/* 실행 바 — 스크롤과 무관하게 항상 보인다. 조회형이라 확인 없이 실행. */}
                <div className="border-t border-border p-3 space-y-2">
                  {runError && (
                    <div role="alert" className="px-3 py-2 text-sm rounded-md bg-status-critical/10 text-status-critical border border-status-critical/30">
                      {runError}
                    </div>
                  )}
                  {running ? (
                    <button type="button" onClick={() => abortRef.current?.abort()}
                      title="로그 따라가기 중지 — 서버 쪽 검사는 끝까지 진행된다"
                      className="w-full flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold bg-secondary hover:bg-secondary/80 text-foreground border border-border rounded-xl">
                      <Square className="w-4 h-4 fill-current" aria-hidden /> 중지
                    </button>
                  ) : (
                    <button type="button" onClick={() => { void start(); }}
                      disabled={!canOperate || enabledCount === 0 || !credsReady}
                      title={withHint(enabledCount === 0 ? '선택한 모드·그룹에 켜진 검사가 없습니다'
                        : !credsReady ? 'SSH 계정과 비밀번호 또는 개인 키를 넣으세요' : '인스펙터 실행')}
                      aria-label={ariaWithHint('인스펙터 실행')}
                      className="w-full flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl disabled:opacity-50 disabled:cursor-not-allowed">
                      <Play className="w-4 h-4" aria-hidden /> 인스펙터 실행
                    </button>
                  )}
                </div>
              </MacCard>

              {/* 우: 실행 로그(전체 폭) / 실행 단계 레일 + 검사 결과 */}
              <div className="min-w-0 min-h-0 flex flex-col gap-3">
                <div className="flex flex-col min-h-[200px] lg:min-h-0 flex-[2]">
                  <RunLogPanel run={runLog} show={showLog} onShowChange={setShowLog} fill
                    idleHint="실행하면 대상 확인·사실 읽기·판정 과정이 여기에 실시간으로 쌓입니다." />
                </div>
                <div className="flex flex-col gap-3 md:flex-row min-h-[320px] lg:min-h-0 flex-[3]">
                  <MacCard title="실행 단계" rootClassName="md:w-60 shrink-0 flex flex-col" bodyPadding="px-4 py-3"
                    className="flex-1 min-h-0 overflow-y-auto space-y-3">
                    <StepRail steps={rail} />
                    {shown && !running && (
                      <p className="border-t border-border pt-2 text-xs text-muted-foreground">
                        #{shown.seq} · {shown.startedAt ? formatRelativeTime(shown.startedAt) : ''}
                        <br />{shown.inspectedCount ?? 0}/{shown.nodeCount ?? 0}대 · {shown.requestedBy ?? 'system'}
                        {Object.keys(shown.skippedNodes ?? {}).length > 0 && (
                          <><br />제외 {Object.keys(shown.skippedNodes).join(', ')}</>
                        )}
                      </p>
                    )}
                  </MacCard>
                  <MacCard
                    title="검사 결과"
                    titleExtra={shown && shown.status === 'done' ? (
                      <span className="text-xs text-muted-foreground tabular-nums">
                        #{shown.seq}{params.run ? ' (이력)' : ''}
                        {s.previousSeq ? ` · 직전 #${s.previousSeq} 대비 새로 ${s.new ?? 0} · 해소 ${s.resolved ?? 0}` : ''}
                        {shown.ack ? ` · ${shown.ack.by} 확인` : ''}
                      </span>
                    ) : undefined}
                    actions={shown && shown.status === 'done' ? (
                      <span className="flex items-center gap-1">
                        {canAck && (
                          <button type="button" onClick={() => { void doAck(); }} disabled={!canOperate || ack.isPending}
                            title={withHint(`경고·수집 실패 ${attention}건을 확인했다고 기록한다(확인자·시각)`)} aria-label={ariaWithHint('경고 확인')}
                            className="h-7 inline-flex items-center gap-1 rounded-xl border border-border px-2 text-xs hover:bg-secondary disabled:opacity-50">
                            <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> 경고 {attention}건 확인
                          </button>
                        )}
                        <button type="button" onClick={() => { void doReevaluate(); }} disabled={!canOperate || reevaluate.isPending || running}
                          title={withHint('저장된 사실을 현재 검사 정의로 다시 판정(수집 없음)')} aria-label={ariaWithHint('다시 판정')}
                          className="rounded-xl p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-50">
                          <RotateCcw className="h-4 w-4" aria-hidden />
                        </button>
                        <button type="button" onClick={() => { void download('txt'); }} title="텍스트 보고서" aria-label="텍스트 보고서"
                          className="rounded-xl p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground">
                          <FileText className="h-4 w-4" aria-hidden />
                        </button>
                        <button type="button" onClick={() => { void download('json'); }} title="JSON 내보내기" aria-label="JSON 내보내기"
                          className="rounded-xl p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground">
                          <FileJson className="h-4 w-4" aria-hidden />
                        </button>
                      </span>
                    ) : undefined}
                    rootClassName="min-w-0 flex-1 flex flex-col"
                    bodyPadding="p-0"
                    className="flex flex-1 min-h-0 flex-col"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <SegTabs mode="tabs" label="검사 결과 보기" value={tab} onChange={(t) => setParams({ tab: t })} options={tabs} />
                      {tab === 'results' && shown?.status === 'done' && (
                        <SwitchToggle checked={problemsOnly} onChange={(v) => setParams({ filter: v ? 'problem' : null })} label="문제만 보기" />
                      )}
                    </div>
                    {tab === 'results' && gateQ.data && shown?.mode === 'preupgrade' && (
                      <p role={gateQ.data.state === 'blocked' ? 'alert' : undefined}
                        className={`border-y border-border px-3 py-2 text-sm ${gateQ.data.state === 'blocked' ? 'text-status-critical'
                          : gateQ.data.ready ? 'text-muted-foreground' : 'text-status-warning'}`}>
                        업그레이드 준비 — {gateQ.data.ready ? '됨' : '안 됨'} · {gateQ.data.reason}
                      </p>
                    )}
                    {resultsBody()}
                  </MacCard>
                </div>
              </div>
            </div>
          )}
        </div>
      </PageShell>
    </div>
  );
}
