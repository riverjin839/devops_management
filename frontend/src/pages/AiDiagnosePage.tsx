// AI 진단 — 클러스터 하나의 최신 점검 결과(매트릭스·심층 점검·알람·노드 인스펙터)를 등록된 LLM 이 이슈로 묶고
// 원인·조치 가이드를 추천한다. K8s 클러스터 허브 ▸ 점검 ▸ AI 진단(`/manager/clusters/:clusterId/ai-diagnose`).
// 분석 전용 — 가이드의 변경 단계는 실행하지 않고 복사·콘솔 이동만 준다.
// 배치(DESIGN_SYSTEM §12.6.1): 좌 분석 범위(≤320px, 하단 고정 실행 바) / 우 상단 실행 로그 / 우 하단 이슈.
import { useEffect, useRef, useState } from 'react';
import { Play, Sparkles, Square } from 'lucide-react';
import { useClusters } from '@/hooks/useCluster';
import { useK8sHub } from '@/lib/k8sHub';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useLogPref } from '@/hooks/useLogPref';
import { streamLogged, useRunLog } from '@/hooks/useRunLog';
import { useInvalidateLlmOps, useLlmOpsFindings, useLlmOpsRuns, usePatchLlmOpsFinding } from '@/hooks/useLlmOps';
import { llmOpsApi } from '@/services/api';
import { cn, formatApiError, formatRelativeTime } from '@/lib/utils';
import {
  ClusterSidebar, EmptyState, ErrorState, InfoHint, LoadingState, PageShell, RunLogPanel, SegTabs,
  SelectClusterEmptyState, SwitchToggle, useToast,
} from '@/components/common';
import { PageHeader } from '@/components/common/PageHeader';
import { MacCard } from '@/components/ui/MacCard';
import { FindingCard } from '@/components/llm-ops';
import type { LlmOpsFinding, LlmOpsFindingState, LlmOpsRun, LlmOpsSeverity, LlmOpsSourceKey } from '@/types';

const SOURCES: ReadonlyArray<readonly [LlmOpsSourceKey, string]> = [
  ['matrix', '점검 매트릭스'], ['deep', '심층 점검'], ['alert', '알람'], ['node', '노드 인스펙터'],
];
const WINDOWS: ReadonlyArray<readonly [string, string]> = [['6', '6시간'], ['24', '24시간'], ['72', '3일'], ['168', '7일']];
const SEVERITIES: ReadonlyArray<readonly [LlmOpsSeverity, string]> = [['critical', '심각만'], ['warning', '경고 이상'], ['info', '전부']];
const STATES: ReadonlyArray<readonly [string, string]> = [['active', '열림'], ['resolved', '해결됨'], ['dismissed', '무시'], ['all', '전체']];

export function AiDiagnosePage() {
  const toast = useToast();
  const { data: clusters = [], isLoading: clustersLoading } = useClusters();
  const hub = useK8sHub();
  const [selected, setSelected] = useState('');
  const clusterId = hub ? hub.clusterId : (selected || clusters[0]?.id || '');
  const clusterName = clusters.find((c) => c.id === clusterId)?.name ?? '';
  const { canOperate, withHint, ariaWithHint } = useCanOperate(clusterId);

  const [sources, setSources] = useState<LlmOpsSourceKey[]>(SOURCES.map(([k]) => k));
  const [windowHours, setWindowHours] = useState('24');
  const [minSeverity, setMinSeverity] = useState<LlmOpsSeverity>('warning');
  const [useWiki, setUseWiki] = useState(true);
  const [stateFilter, setStateFilter] = useState('active');

  const findingsQ = useLlmOpsFindings(clusterId, stateFilter);
  const runsQ = useLlmOpsRuns(clusterId, 'analysis');
  const patch = usePatchLlmOpsFinding();
  const invalidate = useInvalidateLlmOps();

  const runLog = useRunLog();
  const [showLog, setShowLog] = useLogPref('llm-ops-analyze');
  const abortRef = useRef<AbortController | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const running = runLog.running;

  useEffect(() => { setRunError(null); }, [clusterId]);

  const toggleSource = (k: LlmOpsSourceKey) =>
    setSources((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]));

  const start = async () => {
    const ac = new AbortController();
    abortRef.current = ac;
    setRunError(null);
    const res = await streamLogged<{ run: LlmOpsRun; findings: LlmOpsFinding[] }>(runLog, {
      title: `${clusterName} AI 진단`,
      first: `분석 요청 — 최근 ${WINDOWS.find((w) => w[0] === windowHours)?.[1]} · ${SEVERITIES.find((s) => s[0] === minSeverity)?.[1]}`
        + ` · 입력 ${sources.length}종${useWiki ? ' · 근거 검색' : ''}`,
      url: llmOpsApi.analyzeStreamUrl(clusterId),
      body: { windowHours: Number(windowHours), minSeverity, sources, useWiki },
      signal: ac.signal,
      summarize: ({ run }) => {
        const s = run.summary as Record<string, number | boolean>;
        return [[run.status === 'failed' ? 'error' : 'info',
          run.status === 'failed' ? `분석 실패 — ${run.error ?? ''}`
            : `이슈 ${s.findings ?? 0}건 (새 이슈 ${s.new ?? 0} · 갱신 ${s.updated ?? 0} · 재발 ${s.reopened ?? 0})${s.degraded ? ' — 규칙 기반' : ''}`]];
      },
    });
    abortRef.current = null;
    void invalidate();
    if (res.ok) {
      if (res.data.run.status === 'failed') setRunError(res.data.run.error ?? '분석 실패');
    } else if (!res.aborted) {
      const msg = res.error instanceof Error && !('response' in res.error) ? res.error.message : formatApiError(res.error);
      setRunError(msg);
      toast.error('AI 진단 실패', msg);
    }
  };

  const setState = async (id: string, state: LlmOpsFindingState) => {
    try {
      const f = await patch.mutateAsync({ id, state });
      if (f.wikiProposalId) toast.success('해결됨', '관련 위키 페이지에 운영 사례 추가를 제안했습니다(관리자 승인 대기).');
    } catch (e) {
      toast.error('상태를 바꾸지 못했습니다', formatApiError(e));
    }
  };
  const setFeedback = async (id: string, feedback: 'up' | 'down' | 'none') => {
    try { await patch.mutateAsync({ id, feedback }); } catch (e) { toast.error('피드백을 저장하지 못했습니다', formatApiError(e)); }
  };

  const findings = findingsQ.data ?? [];
  const crit = findings.filter((f) => f.severity === 'critical').length;
  const warn = findings.filter((f) => f.severity === 'warning').length;
  const last = runsQ.data?.[0];

  return (
    <div className="app-min-h-screen bg-background">
      <PageShell density="console" className="flex gap-3">
        <ClusterSidebar clusters={clusters} selectedId={clusterId || null} onSelect={(id) => setSelected(id ?? '')} iconOnly />
        <div className="flex-1 min-w-0">
          <PageHeader
            className="mb-3"
            icon={Sparkles}
            title="AI 진단"
            titleExtra={(
              <span className="inline-flex items-center gap-2">
                {clusterName && !hub && <span className="text-sm text-muted-foreground">— <span className="font-medium text-foreground">{clusterName}</span></span>}
                <InfoHint text="최근 점검 결과를 등록된 LLM(Settings ▸ AI·LLM 의 AI 진단 라우팅)이 같은 원인끼리 이슈로 묶고 원인·조치 가이드를 추천한다. LLM 위키·업무 가이드·운영 노트를 근거로 인용한다. 분석 전용 — 아무것도 실행하지 않는다. LLM 을 쓸 수 없으면 런북 기반 규칙 이슈를 만든다." />
              </span>
            )}
          />
          {clustersLoading ? (
            <LoadingState />
          ) : !clusterId ? (
            <SelectClusterEmptyState />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)] gap-3 lg:h-[calc(100vh-var(--topbar-h)-10rem)] lg:min-h-[560px]">
              <MacCard title="분석 범위" rootClassName="min-w-0 flex flex-col lg:min-h-0" bodyPadding="p-0" className="flex flex-col flex-1 min-h-0">
                <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-4">
                  <fieldset>
                    <legend className="mb-1 text-sm text-muted-foreground">입력</legend>
                    <div className="flex flex-wrap gap-1.5">
                      {SOURCES.map(([k, l]) => {
                        const on = sources.includes(k);
                        return (
                          <button key={k} type="button" aria-pressed={on} onClick={() => toggleSource(k)}
                            className={cn('rounded-xl border px-2.5 py-1 text-xs', on ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-secondary')}>
                            {l}
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>
                  <div>
                    <p className="mb-1 text-sm text-muted-foreground">기간</p>
                    <SegTabs label="분석 기간" value={windowHours} onChange={setWindowHours} options={WINDOWS} />
                  </div>
                  <div>
                    <p className="mb-1 text-sm text-muted-foreground">심각도</p>
                    <SegTabs label="최소 심각도" value={minSeverity} onChange={setMinSeverity} options={SEVERITIES} />
                  </div>
                  <SwitchToggle checked={useWiki} onChange={setUseWiki} label="근거 문서 검색(LLM 위키 등)" />
                  {last && (
                    <p className="border-t border-border pt-2 text-xs text-muted-foreground">
                      마지막 분석 {last.startedAt ? formatRelativeTime(last.startedAt) : ''} · {last.trigger === 'auto' ? '자동' : last.trigger === 'cron' ? '리포트' : '수동'}
                      {last.llm?.model ? ` · ${last.llm.model}` : ''}
                    </p>
                  )}
                </div>
                <div className="border-t border-border p-3 space-y-2">
                  {runError && (
                    <div role="alert" className="px-3 py-2 text-sm rounded-md bg-status-critical/10 text-status-critical border border-status-critical/30">{runError}</div>
                  )}
                  {running ? (
                    <button type="button" onClick={() => abortRef.current?.abort()} title="로그 따라가기 중지 — 서버 쪽 분석은 끝까지 진행된다"
                      className="w-full flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold bg-secondary hover:bg-secondary/80 text-foreground border border-border rounded-xl">
                      <Square className="w-4 h-4 fill-current" aria-hidden /> 중지
                    </button>
                  ) : (
                    <button type="button" onClick={() => { void start(); }} disabled={!canOperate || sources.length === 0}
                      title={withHint(sources.length === 0 ? '입력을 하나 이상 고르세요' : '지금 분석')} aria-label={ariaWithHint('지금 분석')}
                      className="w-full flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl disabled:opacity-50 disabled:cursor-not-allowed">
                      <Play className="w-4 h-4" aria-hidden /> 지금 분석
                    </button>
                  )}
                </div>
              </MacCard>

              <div className="min-w-0 min-h-0 flex flex-col gap-3">
                <div className="flex flex-col min-h-[200px] lg:min-h-0 flex-[2]">
                  <RunLogPanel run={runLog} show={showLog} onShowChange={setShowLog} fill
                    idleHint="분석하면 수집·근거 검색·LLM 호출·이슈 저장 과정이 여기에 실시간으로 쌓입니다." />
                </div>
                <MacCard
                  title="이슈"
                  titleExtra={findings.length ? (
                    <span className="text-xs text-muted-foreground tabular-nums">심각 {crit} · 경고 {warn}</span>
                  ) : undefined}
                  actions={<SegTabs label="이슈 상태" value={stateFilter} onChange={setStateFilter} options={STATES} />}
                  rootClassName="flex flex-col min-h-[320px] lg:min-h-0 flex-[3]"
                  bodyPadding="p-0"
                  className="flex-1 min-h-0 overflow-y-auto"
                >
                  {findingsQ.isError ? (
                    <ErrorState compact error={findingsQ.error} title="이슈를 불러오지 못했습니다" onRetry={() => { void findingsQ.refetch(); }} />
                  ) : findingsQ.isLoading ? (
                    <LoadingState />
                  ) : findings.length === 0 ? (
                    <EmptyState compact icon={Sparkles} title={stateFilter === 'active' ? '열린 이슈 없음' : '이슈 없음'} />
                  ) : (
                    findings.map((f, i) => (
                      <FindingCard key={f.id} finding={f} defaultOpen={i === 0} canOperate={canOperate} withHint={withHint}
                        busy={patch.isPending} onState={(s) => { void setState(f.id, s); }}
                        onFeedback={(fb) => { void setFeedback(f.id, fb); }} />
                    ))
                  )}
                </MacCard>
              </div>
            </div>
          )}
        </div>
      </PageShell>
    </div>
  );
}
