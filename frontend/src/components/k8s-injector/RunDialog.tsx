// 실행 확인 — 대상·유지보수로 뺀 노드·실제 명령·막는 사유를 보이고, 클러스터 이름을 다시 입력해야 실행된다.
import { useState } from 'react';
import { ErrorState, LoadingState } from '@/components/common';
import { BTN, BTN_PRIMARY } from '@/components/manager/shared';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { fieldClass } from '@/components/ui/input';
import { useInjectorPlan } from '@/hooks/useInjector';
import { cn, formatDateTime, formatNumber } from '@/lib/utils';
import type { InjectorJob, InspectorSshAuth } from '@/types';
import { NODE_EXECUTORS } from './injectorMeta';
import { SshFields } from './SshFields';
import { useSshAuth } from './useSshAuth';

export function RunDialog({ clusterId, clusterName, job, onClose, onRun }: {
  clusterId: string; clusterName: string; job: InjectorJob; onClose: () => void;
  onRun: (confirm: string, includeMaintenance: string[], ssh?: InspectorSshAuth) => void;
}) {
  const q = useInjectorPlan(clusterId, job.id);
  const ssh = useSshAuth();
  const [name, setName] = useState('');
  const [checked, setChecked] = useState<string[]>([]);
  const needsSsh = NODE_EXECUTORS.includes(job.executor);
  const excluded = q.data?.excluded ?? [];
  // 창을 연 사이 유지보수가 끝난 노드는 대상 쪽에 이미 있다.
  const included = excluded.map((n) => n.name).filter((name) => checked.includes(name));
  const targets = [...(q.data?.targets ?? []), ...included];
  const ready = !!q.data && !q.data.blocked.length && targets.length > 0 && name === clusterName && (!needsSsh || !!ssh.auth);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>실행 확인</DialogTitle>
          <DialogDescription>{clusterName} · {job.name}</DialogDescription>
        </DialogHeader>
        <form className="space-y-3 px-5 pb-3" onSubmit={(e) => { e.preventDefault(); if (ready) onRun(name, included, needsSsh ? ssh.auth : undefined); }}>
          {q.isLoading ? <LoadingState /> : q.isError || !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : (
            <>
              <details>
                <summary className="cursor-pointer text-sm font-semibold tabular-nums">대상 {formatNumber(targets.length)}</summary>
                <p className="max-h-24 overflow-y-auto break-all pt-1 font-mono text-xs">{targets.join(', ')}</p>
              </details>
              {excluded.length > 0 && (
                <fieldset className="text-sm">
                  <legend className="sr-only">유지보수 중인 노드</legend>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold tabular-nums" title="체크한 노드만 실행 대상에 넣습니다">유지보수 제외 {formatNumber(excluded.length - included.length)}</span>
                    <button type="button" className={cn(BTN, 'ml-auto')} onClick={() => setChecked(included.length === excluded.length ? [] : excluded.map((n) => n.name))}>
                      {included.length === excluded.length ? '모두 제외' : '모두 포함'}
                    </button>
                  </div>
                  <div className="max-h-32 overflow-y-auto pt-1">
                    {excluded.map((n) => (
                      <label key={n.name} className="flex items-center gap-2 py-0.5">
                        <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary" checked={included.includes(n.name)}
                          onChange={(e) => setChecked((cur) => (e.target.checked ? [...cur, n.name] : cur.filter((x) => x !== n.name)))} />
                        <span className="font-mono text-xs">{n.name}</span>
                        <span className="truncate text-xs text-muted-foreground" title={n.reason}>{n.reason} · {formatDateTime(n.endsAt)} 까지</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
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
