// 실행 확인 — 대상·실제 명령·막는 사유를 보이고, 클러스터 이름을 다시 입력해야 실행된다.
import { useState } from 'react';
import { ErrorState, LoadingState } from '@/components/common';
import { BTN, BTN_PRIMARY } from '@/components/manager/shared';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { fieldClass } from '@/components/ui/input';
import { useInjectorPlan } from '@/hooks/useInjector';
import { cn, formatNumber } from '@/lib/utils';
import type { InjectorJob, InspectorSshAuth } from '@/types';
import { NODE_EXECUTORS } from './injectorMeta';
import { SshFields } from './SshFields';
import { useSshAuth } from './useSshAuth';

export function RunDialog({ clusterId, clusterName, job, onClose, onRun }: {
  clusterId: string; clusterName: string; job: InjectorJob; onClose: () => void;
  onRun: (confirm: string, ssh?: InspectorSshAuth) => void;
}) {
  const q = useInjectorPlan(clusterId, job.id);
  const ssh = useSshAuth();
  const [name, setName] = useState('');
  const needsSsh = NODE_EXECUTORS.includes(job.executor);
  const ready = !!q.data && !q.data.blocked.length && name === clusterName && (!needsSsh || !!ssh.auth);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>실행 확인</DialogTitle>
          <DialogDescription>{clusterName} · {job.name}</DialogDescription>
        </DialogHeader>
        <form className="space-y-3 px-5 pb-3" onSubmit={(e) => { e.preventDefault(); if (ready) onRun(name, needsSsh ? ssh.auth : undefined); }}>
          {q.isLoading ? <LoadingState /> : q.isError || !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : (
            <>
              <details>
                <summary className="cursor-pointer text-sm font-semibold tabular-nums">대상 {formatNumber(q.data.targets.length)}</summary>
                <p className="max-h-24 overflow-y-auto break-all pt-1 font-mono text-xs">{q.data.targets.join(', ')}</p>
              </details>
              <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-all rounded-xl bg-secondary p-3 font-mono text-xs">{q.data.command}</pre>
              {q.data.blocked.map((b) => <p key={b} className="text-sm text-status-critical" role="alert">{b}</p>)}
              {needsSsh && <SshFields state={ssh} />}
              <label className="block text-sm"><span className="mb-1 block font-semibold">클러스터 이름</span>
                <input className={cn(fieldClass, 'h-8 w-full px-2.5')} value={name} onChange={(e) => setName(e.target.value)} placeholder={clusterName} autoComplete="off" />
              </label>
            </>
          )}
          <DialogFooter className="justify-end px-0 pb-0">
            <button type="button" className={BTN} onClick={onClose}>취소</button>
            <button type="submit" className={BTN_PRIMARY} disabled={!ready}>실행</button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
