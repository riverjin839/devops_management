// 실행 — 왼쪽 작업 시트, 오른쪽 단계(대상 확인 → 사전 점검 → 실행 → 사후 확인)·결과·이력. 클러스터마다 한 번에 하나.
import { useState } from 'react';
import { Play, Square } from 'lucide-react';
import { EmptyState, ErrorState, LoadingState, StepRail, type StepRailItem, type StepRailStatus } from '@/components/common';
import { BTN, BTN_PRIMARY, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { MacCard } from '@/components/ui/MacCard';
import { useCanOperate } from '@/hooks/useCanOperate';
import { isActive, useInjectorJobs, useInjectorRun, useInjectorRuns, useInvalidateInjector } from '@/hooks/useInjector';
import { useRunCancel } from '@/hooks/useRunCancel';
import { streamLogged, useRunLog } from '@/hooks/useRunLog';
import { cn, formatApiError, formatNumber } from '@/lib/utils';
import { injectorApi } from '@/services/api';
import type { InjectorRun, InjectorRunRow, InspectorSshAuth } from '@/types';
import { PHASE_LABEL, RISK_LABEL, RISK_TEXT, RUN_LABEL, RUN_TEXT, fmtTime, targetText } from './injectorMeta';
import { RunDialog } from './RunDialog';

const ROW_TEXT = { pass: '', warn: 'text-status-warning', fail: 'text-status-critical', skip: 'text-muted-foreground' };

function stepsOf(rows: InjectorRunRow[], run: InjectorRun | undefined, running: boolean): StepRailItem[] {
  const phase = (key: InjectorRunRow['phase']): StepRailStatus => {
    const mine = rows.filter((r) => r.phase === key);
    if (mine.some((r) => r.status === 'fail')) return 'failed';
    if (!mine.length) return 'pending';
    return running && rows[rows.length - 1].phase === key ? 'running' : 'done';
  };
  const started = rows.length > 0 || (run?.targetCount ?? 0) > 0;
  const target: StepRailStatus = started ? 'done' : running ? 'running' : run?.status === 'failed' ? 'failed' : 'pending';
  const done = rows.filter((r) => r.phase === 'run').length;
  return [
    { id: 'target', label: '대상 확인', status: target },
    { id: 'pre', label: '사전 점검', status: phase('pre') },
    { id: 'run', label: done && run?.targetCount ? `실행 ${formatNumber(done)}/${formatNumber(run.targetCount)}` : '실행', status: phase('run') },
    { id: 'post', label: '사후 확인', status: phase('post') },
  ];
}

export function RunTab({ clusterId, clusterName }: { clusterId: string; clusterName: string }) {
  const jobsQ = useInjectorJobs(clusterId);
  const runsQ = useInjectorRuns(clusterId);
  const canOperate = useCanOperate(clusterId);
  const invalidate = useInvalidateInjector();
  const runLog = useRunLog();
  const [jobId, setJobId] = useState('');
  const [runId, setRunId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [live, setLive] = useState<{ rows: InjectorRunRow[] } | null>(null);

  const jobs = jobsQ.data ?? [];
  const job = jobs.find((j) => j.id === jobId) ?? jobs[0];
  const runs = runsQ.data ?? [];
  const active = runs.find(isActive);
  const shownId = runId ?? active?.id ?? runs.find((r) => r.jobId === job?.id)?.id ?? null;
  const runQ = useInjectorRun(clusterId, shownId);
  const run = runQ.data;
  const rows = live?.rows ?? run?.results ?? [];
  const running = !!live || isActive(run);
  const { stop, stopping } = useRunCancel(running ? shownId : active?.id ?? null, (id) => injectorApi.cancelRun(clusterId, id));

  const start = async (confirm: string, includeMaintenance: string[], ssh?: InspectorSshAuth) => {
    if (!job) return;
    setConfirming(false);
    setLive({ rows: [] });
    const res = await streamLogged<InjectorRun>(runLog, {
      title: job.name,
      url: injectorApi.runStreamUrl(clusterId, job.id),
      body: { confirm, ssh, include_maintenance: includeMaintenance },
      onEvent: (evt) => {
        if (evt.type === 'run') { setRunId(String(evt.id)); void invalidate(); }
        if (evt.type === 'item') setLive((l) => ({ rows: [...(l?.rows ?? []), evt as unknown as InjectorRunRow] }));
      },
    });
    await invalidate();
    setLive(null);
    // 실행 중 오류는 `useRunLog` 가 토스트로 띄운다 — 실행 자체가 거절되거나 실패로 끝난 사유만 더 알린다.
    if (!res.ok) res.run.fail(formatApiError(res.error));
    else if (res.data.status === 'failed') res.run.fail(res.data.error ?? '대상 결과를 확인하세요');
  };

  if (jobsQ.isLoading) return <LoadingState />;
  if (jobsQ.isError) return <ErrorState error={jobsQ.error} onRetry={() => void jobsQ.refetch()} />;
  if (!job) return <EmptyState title="작업 없음" description="「작업」 탭에서 만듭니다." />;

  return (
    <div className="grid items-start gap-3 lg:grid-cols-[minmax(300px,380px)_minmax(0,1fr)]">
      <MacCard title="작업" bodyPadding="p-0"
        actions={running || active ? (
          <button type="button" className={BTN} onClick={() => void stop()} disabled={!canOperate.canOperate || stopping}>
            <Square className="h-4 w-4" aria-hidden />{stopping ? '중지 중' : '중지'}
          </button>
        ) : (
          <button type="button" className={BTN_PRIMARY} onClick={() => setConfirming(true)} disabled={!canOperate.canOperate || !job.enabled} title={canOperate.hint ?? undefined}>
            <Play className="h-4 w-4" aria-hidden />실행
          </button>
        )}>
        <table className="w-full">
          <thead><tr><th className={SHEET_TH}>작업명</th><th className={SHEET_TH}>위험</th><th className={SHEET_TH}>대상</th></tr></thead>
          <tbody>
            {jobs.map((j) => (
              <tr key={j.id} className={cn('cursor-pointer', j.id === job.id && 'bg-primary/5', !j.enabled && 'opacity-50')}
                onClick={() => { setJobId(j.id); setRunId(null); }}>
                <td className={SHEET_TD}>
                  <button type="button" className={cn('text-left font-semibold', j.id === job.id && 'text-primary')} aria-pressed={j.id === job.id}>{j.name}</button>
                </td>
                <td className={cn(SHEET_TD, RISK_TEXT[j.risk])}>{RISK_LABEL[j.risk]}</td>
                <td className={SHEET_TD}>{targetText(j)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </MacCard>

      <div className="min-w-0 space-y-3">
        <MacCard title={run && !live ? `${run.jobName} #${run.seq}` : '결과'} bodyPadding="p-0"
          titleExtra={run && !live ? <span className={cn('text-sm', RUN_TEXT[run.status])}>{RUN_LABEL[run.status]}</span> : undefined}>
          <div className="px-3 py-2"><StepRail orientation="horizontal" steps={stepsOf(rows, run, running)} /></div>
          {run?.error && !live && <p className="px-3 pb-2 text-sm text-status-critical">{run.error}</p>}
          {!rows.length ? <EmptyState title={running ? '실행 중' : '결과 없음'} /> : (
            <div className="max-h-[50vh] overflow-auto">
              <table className="w-full">
                <thead><tr><th className={SHEET_TH}>대상</th><th className={SHEET_TH}>단계</th><th className={SHEET_TH}>항목</th><th className={SHEET_TH}>결과</th><th className={cn(SHEET_TH, 'text-right')}>소요</th></tr></thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i}>
                      <td className={cn(SHEET_TD, 'whitespace-nowrap font-semibold')}>{r.target}</td>
                      <td className={cn(SHEET_TD, 'whitespace-nowrap')}>{PHASE_LABEL[r.phase]}</td>
                      <td className={cn(SHEET_TD, 'whitespace-nowrap')}>{r.label}</td>
                      <td className={cn(SHEET_TD, 'break-all', ROW_TEXT[r.status])}>{r.value}</td>
                      <td className={cn(SHEET_TD, 'whitespace-nowrap text-right tabular-nums')}>{formatNumber(Math.round(r.ms / 100) / 10)}s</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </MacCard>
        {runs.length > 0 && (
          <MacCard title="이력" bodyPadding="p-0">
            <div className="max-h-64 overflow-auto">
              <table className="w-full">
                <thead><tr><th className={cn(SHEET_TH, 'text-right')}>#</th><th className={SHEET_TH}>작업</th><th className={SHEET_TH}>시각</th><th className={SHEET_TH}>결과</th><th className={SHEET_TH}>실행자</th></tr></thead>
                <tbody>
                  {runs.map((r) => (
                    <tr key={r.id} className={cn('cursor-pointer', r.id === shownId && 'bg-primary/5')} onClick={() => setRunId(r.id)}>
                      <td className={cn(SHEET_TD, 'text-right tabular-nums')}><button type="button">{r.seq}</button></td>
                      <td className={SHEET_TD}>{r.jobName}</td>
                      <td className={cn(SHEET_TD, 'tabular-nums')}>{fmtTime(r.startedAt)}</td>
                      <td className={cn(SHEET_TD, RUN_TEXT[r.status])} title={r.error ?? undefined}>{RUN_LABEL[r.status]}</td>
                      <td className={cn(SHEET_TD, 'text-muted-foreground')}>{r.trigger === 'schedule' ? '정기' : r.requestedBy}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </MacCard>
        )}
      </div>
      {confirming && <RunDialog clusterId={clusterId} clusterName={clusterName} job={job} onClose={() => setConfirming(false)} onRun={(...args) => void start(...args)} />}
    </div>
  );
}
