// 테스트 1번의 결과 — 지표와 판정, 단계. 단계를 눌렀을 때만 그 단계의 로그를 연다(D-361).
import { useState } from 'react';
import { ArrowLeft, Play, Square } from 'lucide-react';
import { ConfirmDialog, EmptyState, ErrorState, LoadingState, LogViewer, useToast } from '@/components/common';
import { StepDot } from '@/components/cluster-build/BuildStepper';
import { duration } from '@/components/cluster-build/buildMeta';
import { BTN } from '@/components/manager/shared';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { isBenchLive, useBenchLog, useBenchRun, useStopBench } from '@/hooks/useLoadTest';
import { cn, formatApiError, formatDateTime } from '@/lib/utils';
import type { BenchKind, BenchResultRow, BenchRun, BenchStep } from '@/types';
import { AnalysisCard, AnalyzeButton } from './Analysis';
import { ReportMenu } from './ReportMenu';
import { BENCH_STATUS, LEVEL_NAME, change, isBadBench, limitText, shortVersion, valueText, verdictText } from './benchMeta';

const NUM = cn(SHEET_TD, 'text-right tabular-nums');
const HEAD_NUM = cn(SHEET_TH, 'text-right');
const MARK: Record<BenchStep['status'], 'done' | 'now' | 'fail' | 'wait'> = { wait: 'wait', running: 'now', done: 'done', failed: 'fail', stopped: 'fail' };

function Results({ rows, before }: { rows: BenchResultRow[]; before: string | null }) {
  // 미달을 먼저 — 나머지는 잰 순서
  const sorted = [...rows].sort((a, b) => Number(b.verdict === 'fail') - Number(a.verdict === 'fail'));
  const many = new Set(rows.map((r) => r.target)).size > 1;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-sm">
        <thead><tr>
          <th scope="col" className={SHEET_TH}>항목</th>{many && <th scope="col" className={SHEET_TH}>대상</th>}
          <th scope="col" className={HEAD_NUM}>값</th><th scope="col" className={HEAD_NUM}>기준</th><th scope="col" className={HEAD_NUM} title={`같은 강도로 마친 바로 앞 테스트${before ? `. K8S ${before} 에서 잰 값` : ''}`}>이전{before && ` (${before})`}</th>
          <th scope="col" className={HEAD_NUM}>변화</th><th scope="col" className={SHEET_TH}>판정</th>
        </tr></thead>
        <tbody>{sorted.map((r) => {
          const c = change(r);
          return (
            <tr key={`${r.metric}-${r.target}`}>
              <td className={cn(SHEET_TD, 'font-semibold')}>{r.label}</td>{many && <td className={SHEET_TD}>{r.target}</td>}
              <td className={NUM}>{valueText(r.value, r.unit)}</td><td className={NUM}>{limitText(r)}</td><td className={NUM}>{valueText(r.previous)}</td>
              <td className={NUM}>{c === null ? '—' : `${c > 0 ? '+' : ''}${c.toFixed(1)}%`}</td>
              <td className={cn(SHEET_TD, r.verdict === 'fail' && 'font-semibold text-status-critical', !r.verdict && 'text-muted-foreground')}>{r.verdict === 'fail' ? '미달' : r.verdict === 'pass' ? '정상' : '—'}</td>
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  );
}

function StepLog({ run, step }: { run: BenchRun; step: BenchStep }) {
  const q = useBenchLog(run.clusterId, run.id, step.no);
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (q.isLoading) return <LoadingState />;
  return q.data ? <LogViewer text={q.data} maxHeight="max-h-[30rem]" popoutTitle={`${run.title} #${run.seq} ${step.title}`} /> : <EmptyState compact title="로그 없음" description={step.error ?? undefined} />;
}

function Steps({ run }: { run: BenchRun }) {
  const [picked, setPicked] = useState<number | null>(null);
  const failed = run.steps.find((s) => s.status === 'failed');
  const step = run.steps.find((s) => s.no === picked) ?? failed;
  const ended = step && (step.status === 'done' || step.status === 'failed');
  return (
    <MacCard title="단계" bodyPadding="p-0">
      <div className="grid lg:grid-cols-[20rem_minmax(0,1fr)]">
        <ol aria-label="단계" className="max-h-[34rem] overflow-y-auto border-b border-border p-2 lg:border-b-0 lg:border-r">
          {run.steps.map((s) => (
            <li key={s.no}>
              <button type="button" aria-pressed={step?.no === s.no} title={`${s.title} — 로그`} onClick={() => setPicked(s.no)}
                className={cn('flex w-full items-center gap-2.5 rounded-xl px-2 py-1 text-left text-sm hover:bg-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', step?.no === s.no && 'bg-row-hover font-semibold')}>
                <StepDot small mark={MARK[s.status]} no={s.no} /><span className="min-w-0 flex-1 truncate">{s.title}</span>
                {s.seconds > 0 && <span className="flex-none text-xs tabular-nums text-muted-foreground">{duration(s.seconds)}</span>}
              </button>
            </li>
          ))}
        </ol>
        <div className="min-w-0 p-3">
          {!step ? <EmptyState compact title="단계를 고르세요" /> : ended ? <StepLog key={step.no} run={run} step={step} /> : (
            <><p className="mb-2 text-sm font-semibold">명령</p><pre className="whitespace-pre-wrap break-all rounded-lg border border-border bg-secondary p-2 font-mono text-xs">{step.command}</pre></>
          )}
        </div>
      </div>
    </MacCard>
  );
}

export function BenchResult({ clusterId, runId, canRun, onBack, onAgain }: { clusterId: string; runId: string; canRun: boolean; onBack: (suiteId: string | null) => void; onAgain: (kind: BenchKind) => void }) {
  const q = useBenchRun(clusterId, runId);
  const stop = useStopBench(clusterId);
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <LoadingState />;
  const run = q.data;
  const live = isBenchLive(run.status);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={BTN} onClick={() => onBack(run.suiteId)}><ArrowLeft className="h-4 w-4" aria-hidden />{run.suiteId ? '묶음' : '테스트'}</button>
        <h2 className="text-lg font-semibold">{run.title} #{run.seq}</h2>
        <span className={cn('text-sm font-semibold', isBadBench(run) && 'text-status-critical')} aria-live="polite">{verdictText(run)}</span>
        <div className="ml-auto flex gap-2">
          {live ? <button type="button" className={BTN} disabled={!canRun || run.status === 'cancelling'} onClick={() => setAsking(true)}><Square className="h-4 w-4" aria-hidden />중지</button>
            : (
              <>
                <AnalyzeButton clusterId={clusterId} subject="runs" subjectId={run.id} analysis={run.analysis} />
                <ReportMenu clusterId={clusterId} subject="runs" subjectId={run.id} name={`${run.kind}-${run.seq}`} />
                <button type="button" className={BTN} disabled={!canRun} onClick={() => onAgain(run.kind)}><Play className="h-4 w-4" aria-hidden />다시 실행</button>
              </>
            )}
        </div>
      </div>
      {run.error && <div role="alert" className="rounded-lg border border-status-critical/40 bg-status-critical/10 p-3 text-sm text-status-critical">{run.error}</div>}
      {run.leftovers.length > 0 && (
        <MacCard title="지우지 못한 자원"><ul className="text-sm text-status-warning">{run.leftovers.map((x) => <li key={x}>{x}</li>)}</ul></MacCard>
      )}
      <MacCard title="결과" bodyPadding="p-0">
        {run.results.length ? <Results rows={run.results} before={run.previousK8sVersion && run.previousK8sVersion !== run.k8sVersion ? shortVersion(run.previousK8sVersion) : null} /> : <EmptyState compact title={live ? BENCH_STATUS[run.status] : '결과 없음'} />}
      </MacCard>
      <AnalysisCard analysis={run.analysis} />
      <Steps run={run} />
      <dl className="detail-section">
        <dt>대상</dt><dd>{run.target}</dd><dt>K8S</dt><dd>{shortVersion(run.k8sVersion)}</dd><dt>강도</dt><dd>{LEVEL_NAME[run.level]} · {run.params.map((p) => `${p.label} ${p.value}`).join(' · ')}</dd>
        <dt>실행</dt><dd>{run.requestedBy} · {formatDateTime(run.startedAt ?? run.createdAt)}{run.seconds !== null && ` · ${duration(run.seconds)}`}</dd>
      </dl>
      <ConfirmDialog open={asking} title="테스트 중지" description={run.suiteId ? '테스트가 만든 것을 지우고, 묶음의 남은 테스트도 하지 않습니다' : '테스트가 만든 것을 지우고 끝냅니다'} confirmLabel="중지" danger busy={stop.isPending} onCancel={() => setAsking(false)}
        onConfirm={() => stop.mutate(run.id, { onSettled: () => setAsking(false), onError: (e) => toast.error('중지 실패', formatApiError(e)) })} />
    </>
  );
}
