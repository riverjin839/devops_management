// 작업 — 왼쪽 작업 시트, 오른쪽 상세(처음엔 보기만, 「수정」을 눌러야 열린다). 만들기는 틀에서 시작한다. 편집은 관리자.
import { useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { ConfirmDialog, EmptyState, ErrorState, LoadingState, useToast } from '@/components/common';
import { BTN, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { MacCard } from '@/components/ui/MacCard';
import { fieldClass } from '@/components/ui/input';
import { useDeleteInjectorJob, useInjectorJobs, useInjectorMeta } from '@/hooks/useInjector';
import { cn, formatApiError } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import type { InjectorJobInput } from '@/types';
import { BLANK_JOB } from './injectorMeta';
import { JobForm } from './JobForm';

export function JobsTab({ clusterId }: { clusterId: string }) {
  const jobsQ = useInjectorJobs(clusterId);
  const metaQ = useInjectorMeta();
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const [jobId, setJobId] = useState('');
  const [creating, setCreating] = useState<InjectorJobInput | null>(null);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const deleteM = useDeleteInjectorJob(clusterId);
  const toast = useToast();

  if (jobsQ.isLoading || metaQ.isLoading) return <LoadingState />;
  if (jobsQ.isError || metaQ.isError || !metaQ.data) return <ErrorState error={jobsQ.error ?? metaQ.error} onRetry={() => { void jobsQ.refetch(); void metaQ.refetch(); }} />;
  const jobs = jobsQ.data ?? [];
  const meta = metaQ.data;
  const job = jobs.find((j) => j.id === jobId) ?? jobs[0];
  const label = (executor: string) => meta.executors.find((e) => e.value === executor)?.label ?? executor;

  const create = (templateKey: string) => {
    const t = meta.templates.find((x) => x.key === templateKey);
    setCreating(t ? { ...BLANK_JOB, ...t, targetNodes: [], enabled: true } : BLANK_JOB);
    setEditing(false);
  };
  const close = () => { setCreating(null); setEditing(false); };
  const remove = () => deleteM.mutate(job.id, {
    onSuccess: () => { toast.success(`${job.name} 삭제`); setDeleting(false); setJobId(''); },
    onError: (e) => toast.error(`${job.name} 삭제 실패`, formatApiError(e)),
  });

  return (
    <div className="grid items-start gap-3 lg:grid-cols-[minmax(300px,380px)_minmax(0,1fr)]">
      <MacCard title="작업" bodyPadding="p-0"
        actions={isAdmin ? (
          <select className={cn(fieldClass, 'h-8 w-32 px-2')} value="" aria-label="작업 만들기" onChange={(e) => create(e.target.value)}>
            <option value="">+ 작업</option>
            {meta.templates.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
            <option value="blank">빈 작업</option>
          </select>
        ) : undefined}>
        {!jobs.length ? <EmptyState title="작업 없음" /> : (
          <table className="w-full">
            <thead><tr><th className={SHEET_TH}>작업명</th><th className={SHEET_TH}>EXECUTOR</th><th className={SHEET_TH}>켜짐</th></tr></thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.id} className={cn('cursor-pointer', !creating && j.id === job?.id && 'bg-primary/5')} onClick={() => { setJobId(j.id); close(); }}>
                  <td className={SHEET_TD}><button type="button" className="text-left font-semibold">{j.name}</button></td>
                  <td className={SHEET_TD}>{label(j.executor)}</td>
                  <td className={cn(SHEET_TD, !j.enabled && 'text-muted-foreground')}>{j.enabled ? '켬' : '끔'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </MacCard>
      {creating ? (
        <MacCard title="새 작업" bodyPadding="p-0">
          <JobForm key={creating.name} clusterId={clusterId} initial={creating} meta={meta} editable onSaved={(id) => { setJobId(id); close(); }} onCancel={close} />
        </MacCard>
      ) : job ? (
        <MacCard title={job.name} bodyPadding="p-0"
          actions={isAdmin && !editing ? (
            <>
              <button type="button" className={BTN} onClick={() => setEditing(true)}><Pencil className="h-4 w-4" aria-hidden />수정</button>
              <button type="button" className={cn(BTN, 'text-status-critical')} onClick={() => setDeleting(true)}><Trash2 className="h-4 w-4" aria-hidden />삭제</button>
            </>
          ) : undefined}>
          <JobForm key={`${job.id}-${editing}`} clusterId={clusterId} jobId={job.id} initial={{
            name: job.name, executor: job.executor, spec: job.spec, params: job.params, targetMode: job.targetMode, targetRole: job.targetRole,
            targetNodes: job.targetNodes, parallel: job.parallel, stopOnFail: job.stopOnFail, timeout: job.timeout, risk: job.risk,
            preChecks: job.preChecks, postChecks: job.postChecks, enabled: job.enabled,
          }} meta={meta} editable={editing} onSaved={close} onCancel={close} />
        </MacCard>
      ) : <div />}
      {job && <ConfirmDialog open={deleting} danger title={`${job.name} 삭제`} description="실행 이력은 남습니다." confirmLabel="삭제" busy={deleteM.isPending} onConfirm={remove} onCancel={() => setDeleting(false)} />}
    </div>
  );
}
