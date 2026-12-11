// DevOps Manager ▸ AI 운영 — 여러 클러스터의 AI 진단 이슈 요약(왼쪽) + 운영 점검 리포트(오른쪽).
// 이슈 상세·조치 가이드는 클러스터 허브 ▸ 점검 ▸ AI 진단에서 본다. 리포트 「지금 생성」은 SSE 실행 로그와 함께.
import { CLUSTER_BASE } from '@/lib/clusterHref';
import { useMemo, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronRight, FileBarChart, Play, Sparkles, Square } from 'lucide-react';
import { cn, formatApiError, formatRelativeTime } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import { useLogPref } from '@/hooks/useLogPref';
import { streamLogged, useRunLog } from '@/hooks/useRunLog';
import { useInvalidateLlmOps, useLlmOpsOverview, useLlmOpsReport, useLlmOpsReports } from '@/hooks/useLlmOps';
import { llmOpsApi } from '@/services/api';
import { EmptyState, ErrorState, InfoHint, LoadingState, RunLogPanel, useToast } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import { ReportView, StatusText } from '@/components/llm-ops';
import type { LlmOpsRun } from '@/types';
import { BTN, BTN_PRIMARY } from './shared';

export function ManagerAiTab() {
  const toast = useToast();
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const [params, setParams] = useSearchParams();
  const overviewQ = useLlmOpsOverview();
  const reportsQ = useLlmOpsReports({ scopeKey: 'all' });
  const reports = useMemo(() => reportsQ.data ?? [], [reportsQ.data]);
  const pickedId = params.get('report') || reports[0]?.id || null;
  const reportQ = useLlmOpsReport(pickedId);
  const invalidate = useInvalidateLlmOps();

  const runLog = useRunLog();
  const [showLog, setShowLog] = useLogPref('llm-ops-report');
  const abortRef = useRef<AbortController | null>(null);
  const running = runLog.running;

  const clusters = useMemo(() => [...(overviewQ.data?.clusters ?? [])]
    .sort((a, b) => (b.critical - a.critical) || (b.open - a.open) || a.clusterName.localeCompare(b.clusterName)),
  [overviewQ.data]);

  const pick = (id: string) => {
    const next = new URLSearchParams(params);
    next.set('report', id);
    setParams(next, { replace: true });
  };

  const generate = async () => {
    const ac = new AbortController();
    abortRef.current = ac;
    const res = await streamLogged<{ run: LlmOpsRun }>(runLog, {
      title: '운영 점검 리포트',
      first: '리포트 생성 요청 — 전체 클러스터',
      url: llmOpsApi.generateStreamUrl,
      body: {},
      signal: ac.signal,
      summarize: ({ run }) => [[run.status === 'failed' ? 'error' : 'info',
        run.status === 'failed' ? `실패 — ${run.error ?? ''}` : `리포트 ${(run.summary.reports as unknown[] | undefined)?.length ?? 0}건 저장`]],
    });
    abortRef.current = null;
    await invalidate();
    if (!res.ok && !res.aborted) toast.error('리포트를 만들지 못했습니다', res.error instanceof Error && !('response' in res.error) ? res.error.message : formatApiError(res.error));
    else if (res.ok) {
      const made = (res.data.run.summary.reports as { id: string }[] | undefined)?.[0];
      if (made) pick(made.id);
    }
  };

  const s = overviewQ.data?.settings;

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(300px,420px)_minmax(0,1fr)]">
      <MacCard title="클러스터별 AI 이슈" bodyPadding="p-0"
        titleExtra={<InfoHint text="AI 진단이 만든 열린 이슈(열림·확인함). 클러스터를 누르면 허브 ▸ 점검 ▸ AI 진단에서 원인·조치 가이드를 본다." />}>
        {overviewQ.isError ? (
          <ErrorState compact error={overviewQ.error} title="AI 이슈를 불러오지 못했습니다" onRetry={() => { void overviewQ.refetch(); }} />
        ) : overviewQ.isLoading ? (
          <LoadingState />
        ) : clusters.length === 0 ? (
          <EmptyState compact icon={Sparkles} title="클러스터 없음" />
        ) : (
          <ul>
            {clusters.map((c) => (
              <li key={c.clusterId} className="border-b border-border last:border-b-0">
                <Link to={`${CLUSTER_BASE}/${c.clusterId}/ai-diagnose`}
                  className="grid grid-cols-[minmax(0,1fr)_auto_16px] items-center gap-2 px-3 py-2 text-sm hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-foreground">{c.clusterName}</span>
                    <span className="block truncate text-xs text-muted-foreground" title={c.topTitles.join('\n')}>
                      {c.open ? c.topTitles.join(' · ') : '열린 이슈 없음'}
                    </span>
                  </span>
                  <span className="text-xs tabular-nums">
                    {c.critical > 0 && <span className="text-status-critical">심각 {c.critical}</span>}
                    {c.critical > 0 && c.warning > 0 && <span className="text-muted-foreground"> · </span>}
                    {c.warning > 0 && <span className="text-status-warning">경고 {c.warning}</span>}
                  </span>
                  <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
        {s && (
          <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
            자동 분석 {s.autoAnalyze === 'off' ? '끔' : s.autoAnalyze === 'critical' ? '심각 결과 시' : '경고 이상 결과 시'}
            {' · '}리포트 {s.reportEnabled ? `${s.reportCron} (${s.reportTimezone})` : '끔'}
          </p>
        )}
      </MacCard>

      <div className="flex min-w-0 flex-col gap-4">
        <MacCard
          title="운영 점검 리포트"
          titleExtra={reportQ.data ? (
            <span className="text-xs text-muted-foreground tabular-nums">
              {reportQ.data.reportDate} · {reportQ.data.trigger === 'cron' ? '자동' : '수동'}
              {reportQ.data.updatedAt ? ` · ${formatRelativeTime(reportQ.data.updatedAt)}` : ''}
            </span>
          ) : undefined}
          actions={(
            <span className="flex items-center gap-1.5">
              {running ? (
                <button type="button" className={BTN} onClick={() => abortRef.current?.abort()} title="로그 따라가기 중지 — 서버 쪽 생성은 계속된다">
                  <Square className="h-3.5 w-3.5 fill-current" aria-hidden /> 중지
                </button>
              ) : (
                <button type="button" className={BTN_PRIMARY} disabled={!isAdmin} onClick={() => { void generate(); }}
                  title={isAdmin ? '오늘 리포트를 지금 생성(설정에 따라 클러스터별 AI 진단을 먼저 돌린다)' : '전체 리포트 생성은 관리자만 할 수 있습니다'}>
                  <Play className="h-3.5 w-3.5" aria-hidden /> 지금 생성
                </button>
              )}
            </span>
          )}
        >
          <div className="grid gap-4 md:grid-cols-[150px_minmax(0,1fr)]">
            <nav aria-label="리포트 날짜" className="max-h-[480px] overflow-y-auto">
              {reportsQ.isLoading ? <LoadingState /> : reports.length === 0 ? (
                <p className="text-xs text-muted-foreground">리포트 없음</p>
              ) : (
                <ul className="space-y-0.5">
                  {reports.map((r) => (
                    <li key={r.id}>
                      <button type="button" onClick={() => pick(r.id)} aria-current={r.id === pickedId ? 'true' : undefined}
                        className={cn('flex w-full items-center justify-between gap-2 rounded-xl px-2 py-1 text-left text-sm tabular-nums hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          r.id === pickedId && 'bg-secondary')}>
                        <span>{r.reportDate.slice(5)}</span>
                        <StatusText status={r.overallStatus} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </nav>
            <div className="min-w-0">
              {reportQ.isError ? (
                <ErrorState compact error={reportQ.error} title="리포트를 불러오지 못했습니다" onRetry={() => { void reportQ.refetch(); }} />
              ) : reportQ.data ? (
                <ReportView report={reportQ.data} />
              ) : reportsQ.isLoading ? null : (
                <EmptyState compact icon={FileBarChart} title="아직 리포트가 없습니다" />
              )}
            </div>
          </div>
        </MacCard>
        <RunLogPanel run={runLog} show={showLog} onShowChange={setShowLog}
          idleHint="「지금 생성」을 누르면 클러스터별 진단·집계·요약 작성 과정이 여기에 쌓입니다." />
      </div>
    </div>
  );
}
