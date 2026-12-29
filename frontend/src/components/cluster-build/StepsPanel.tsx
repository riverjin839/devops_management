// 실행 중인 작업의 세부 단계(Ansible 플레이) — 왼쪽 단계, 오른쪽은 호스트별 결과이고 단계를 누르면 그 단계의 로그가 열린다(D-342).
import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { EmptyState, ErrorState, LogViewer } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { fieldClass } from '@/components/ui/input';
import { BTN } from '@/components/manager/shared';
import { useBuildLog } from '@/hooks/useClusterBuild';
import { cn, formatNumber } from '@/lib/utils';
import type { BuildRun } from '@/types';
import { StepDot } from './BuildStepper';
import { KIND_META, duration } from './buildMeta';

const NUM = cn(SHEET_TD, 'text-right tabular-nums');

function StepLog({ run, attempt, step, onBack }: { run: BuildRun; attempt: number; step: number; onBack: () => void }) {
  const live = run.status === 'running' && attempt === run.attempt && step === run.steps.at(-1)?.no;
  const q = useBuildLog(run.clusterId!, run.id, attempt, step, live);
  const [host, setHost] = useState('');
  const s = attempt === run.attempt ? run.steps.find((x) => x.no === step) : undefined;
  const text = (q.data?.lines ?? []).filter((l) => !host || l.includes(`[${host}`) || l.startsWith('TASK') || l.startsWith('PLAY')).join('\n');
  return (
    <div className="min-w-0 p-3">
      <div className="mb-2 flex items-center gap-2">
        <button type="button" className={BTN} onClick={onBack}><ArrowLeft className="h-4 w-4" aria-hidden />호스트</button>
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">{s?.title ?? `${step}단계`}</span>
        {s && s.hosts.length > 1 && (
          <select className={cn(fieldClass, 'h-8 px-2 text-sm')} aria-label="호스트" value={host} onChange={(e) => setHost(e.target.value)}>
            <option value="">전체</option>{s.hosts.map((h) => <option key={h}>{h}</option>)}
          </select>
        )}
      </div>
      {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        : text ? <LogViewer text={(q.data?.skipped ? `… 앞 ${formatNumber(q.data.skipped)}줄 생략\n` : '') + text} follow={live || s?.status === 'failed'} maxHeight="max-h-[30rem]" popoutTitle={`${run.clusterName} #${run.seq} ${step}단계`} />
          : <EmptyState compact title={q.isLoading ? '읽는 중' : live ? '첫 줄을 기다리는 중' : '로그 없음'} />}
    </div>
  );
}

export function StepsPanel({ run }: { run: BuildRun }) {
  const [open, setOpen] = useState<{ attempt: number; step: number } | null>(null);
  const attempts = [...new Set(run.logs.map((l) => l.attempt))].filter((a) => a !== run.attempt);
  // 실패하면 사유가 있는 단계의 로그를 바로 연다. 닫으면 호스트 표로 돌아간다.
  const failed = run.status === 'failed' && run.issue ? { attempt: run.attempt, step: run.issue.step } : null;
  const [closed, setClosed] = useState(false);
  const shown = open ?? (closed ? null : failed);
  const attempt = shown?.attempt ?? run.attempt;
  const steps = attempt === run.attempt ? run.steps.map((s) => ({ no: s.no, title: s.title, status: s.status, seconds: s.seconds }))
    : run.logs.filter((l) => l.attempt === attempt).map((l) => ({ no: l.step, title: `${l.step}단계`, status: 'done' as const, seconds: 0 }));
  const bad = run.hosts.some((h) => h.failed || h.unreachable);
  return (
    <>
      {run.issue && (
        <div role="alert" className="rounded-lg border border-status-critical/40 bg-status-critical/10 p-3 text-sm">
          <p className="font-semibold text-status-critical">{run.issue.host} — {run.issue.task}</p>
          <p className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap break-words">{run.issue.message}</p>
        </div>
      )}
      <MacCard title={KIND_META[run.kind].run} bodyPadding="p-0" titleExtra={<span className="text-xs tabular-nums text-muted-foreground">{formatNumber(run.hosts.length)}대</span>}
        actions={attempts.length > 0 && (
          <select className={cn(fieldClass, 'h-8 px-2 text-sm')} aria-label="실행 회차" value={attempt} onChange={(e) => {
            const a = Number(e.target.value);
            setClosed(true);
            setOpen(a === run.attempt ? null : { attempt: a, step: run.logs.find((l) => l.attempt === a)!.step });
          }}>
            {[...attempts, run.attempt].map((a) => <option key={a} value={a}>{a}회차</option>)}
          </select>
        )}>
        {steps.length === 0 ? <EmptyState compact title={run.status === 'queued' ? '실행 환경 준비 중' : run.status === 'running' ? 'Ansible 시작 중' : '기록 없음'} description={run.status === 'queued' ? run.error ?? undefined : undefined} /> : (
          <div className="grid lg:grid-cols-[20rem_minmax(0,1fr)]">
            <ol aria-label="세부 단계" className="max-h-[34rem] overflow-y-auto border-b border-border p-2 lg:border-b-0 lg:border-r">
              {steps.map((s) => (
                <li key={s.no}>
                  <button type="button" aria-pressed={shown?.step === s.no} title={`${s.title} — 로그`} onClick={() => setOpen({ attempt, step: s.no })}
                    className={cn('flex w-full items-center gap-2.5 rounded-xl px-2 py-1 text-left text-sm hover:bg-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', shown?.step === s.no && 'bg-row-hover font-semibold')}>
                    <StepDot small mark={s.status === 'running' ? 'now' : s.status === 'failed' ? 'fail' : 'done'} no={s.no} />
                    <span className="min-w-0 flex-1 truncate">{s.title}</span>
                    {s.seconds >= 1 && <span className="flex-none text-xs tabular-nums text-muted-foreground">{duration(s.seconds)}</span>}
                  </button>
                </li>
              ))}
            </ol>
            {shown ? <StepLog key={`${shown.attempt}-${shown.step}`} run={run} attempt={shown.attempt} step={shown.step} onBack={() => { setOpen(null); setClosed(true); }} /> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[420px] text-sm">
                  <thead><tr><th scope="col" className={SHEET_TH}>호스트</th>{['성공', '변경', '실패'].map((h) => <th key={h} scope="col" className={cn(SHEET_TH, 'text-right')}>{h}</th>)}{bad && <th scope="col" className={cn(SHEET_TH, 'text-right')}>접속 불가</th>}</tr></thead>
                  <tbody>{run.hosts.map((h) => (
                    <tr key={h.host}>
                      <td className={SHEET_TD}>{h.host}</td><td className={NUM}>{formatNumber(h.ok)}</td><td className={NUM}>{formatNumber(h.changed)}</td>
                      <td className={cn(NUM, h.failed ? 'text-status-critical' : 'text-muted-foreground')}>{formatNumber(h.failed)}</td>
                      {bad && <td className={cn(NUM, h.unreachable ? 'text-status-critical' : 'text-muted-foreground')}>{formatNumber(h.unreachable)}</td>}
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </MacCard>
    </>
  );
}
