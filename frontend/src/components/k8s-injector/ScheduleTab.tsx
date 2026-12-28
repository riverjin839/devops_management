// 정기 실행 — 작업별 cron. 위험 「낮음」만, 저장한 SSH 접속 정보(암호화)로 돈다. 실패하면 알림 채널로 보낸다. 편집은 관리자.
import { useState } from 'react';
import { EmptyState, ErrorState, LoadingState, useToast } from '@/components/common';
import { BTN, BTN_PRIMARY, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { MacCard } from '@/components/ui/MacCard';
import { fieldClass } from '@/components/ui/input';
import { useInjectorJobs, useSaveInjectorSchedule } from '@/hooks/useInjector';
import { cn, formatApiError } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import type { InjectorJob } from '@/types';
import { NODE_EXECUTORS, RUN_LABEL, RUN_TEXT, fmtTime } from './injectorMeta';
import { SshFields } from './SshFields';
import { useSshAuth } from './useSshAuth';

function ScheduleForm({ clusterId, job }: { clusterId: string; job: InjectorJob }) {
  const [cron, setCron] = useState(job.cron ?? '');
  const [enabled, setEnabled] = useState(job.cronEnabled);
  const ssh = useSshAuth({ typedOnly: true, username: job.sshUsername ?? undefined, port: job.sshPort, useSudo: job.useSudo });
  const saveM = useSaveInjectorSchedule(clusterId);
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const toast = useToast();
  const onNodes = NODE_EXECUTORS.includes(job.executor);
  const save = (body: { cron: string; enabled: boolean; clearSsh?: boolean }, done: string) =>
    saveM.mutate({ jobId: job.id, body: { ...body, ssh: body.clearSsh || !onNodes ? undefined : ssh.auth } }, {
      onSuccess: () => { toast.success(`${job.name} ${done}`); if (body.clearSsh) setEnabled(false); },
      onError: (e) => toast.error(`${job.name} 정기 실행 저장 실패`, formatApiError(e)),
    });

  return (
    <MacCard title={job.name} bodyPadding="p-3">
      {job.risk !== 'low' ? <p className="text-sm text-status-warning">위험이 「낮음」인 작업만 정기 실행합니다.</p> : (
        <form className="max-w-md space-y-3" onSubmit={(e) => { e.preventDefault(); save({ cron, enabled }, '정기 실행 저장'); }}>
          <label className="block text-sm"><span className="mb-1 block font-semibold" title="분 시 일 월 요일 — 예: 0 2 * * *">주기</span>
            <input className={cn(fieldClass, 'h-8 w-full px-2.5 font-mono')} value={cron} onChange={(e) => setCron(e.target.value)} placeholder="0 2 * * *" disabled={!isAdmin} />
          </label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-primary" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} disabled={!isAdmin} />사용</label>
          {onNodes && isAdmin && (
            <>
              <SshFields state={ssh} />
              {job.hasSsh && (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  저장됨 · {job.sshUsername}
                  <button type="button" className={BTN} onClick={() => save({ cron, enabled: false, clearSsh: true }, '접속 정보 삭제')}>지우기</button>
                </p>
              )}
            </>
          )}
          <div className="flex justify-end"><button type="submit" className={BTN_PRIMARY} disabled={!isAdmin || saveM.isPending} title={isAdmin ? undefined : '관리자 전용'}>저장</button></div>
        </form>
      )}
    </MacCard>
  );
}

export function ScheduleTab({ clusterId }: { clusterId: string }) {
  const q = useInjectorJobs(clusterId);
  const [jobId, setJobId] = useState('');
  if (q.isLoading) return <LoadingState />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const jobs = q.data ?? [];
  const job = jobs.find((j) => j.id === jobId) ?? jobs[0];
  if (!job) return <EmptyState title="작업 없음" />;

  return (
    <div className="space-y-3">
      <MacCard title="정기 실행" bodyPadding="p-0">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead><tr><th className={SHEET_TH}>작업명</th><th className={SHEET_TH}>주기</th><th className={SHEET_TH}>다음 실행</th><th className={SHEET_TH}>최근 JOB</th><th className={SHEET_TH}>켜짐</th></tr></thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.id} className={cn('cursor-pointer', j.id === job.id && 'bg-primary/5')} onClick={() => setJobId(j.id)}>
                  <td className={SHEET_TD}><button type="button" className="text-left font-semibold">{j.name}</button></td>
                  <td className={cn(SHEET_TD, 'font-mono')}>{j.cron ?? '-'}</td>
                  <td className={cn(SHEET_TD, 'tabular-nums')} title={j.lastNote ?? undefined}>{fmtTime(j.nextRunAt)}{j.lastNote && <span className="ml-1 text-status-warning">건너뜀</span>}</td>
                  <td className={cn(SHEET_TD, j.lastRun && RUN_TEXT[j.lastRun.status])} title={j.lastRun?.error ?? undefined}>
                    {j.lastRun ? `${RUN_LABEL[j.lastRun.status]} · ${fmtTime(j.lastRun.startedAt)}` : '-'}
                  </td>
                  <td className={cn(SHEET_TD, !j.cronEnabled && 'text-muted-foreground')}>{j.cronEnabled ? '켬' : '끔'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </MacCard>
      <ScheduleForm key={job.id} clusterId={clusterId} job={job} />
    </div>
  );
}
