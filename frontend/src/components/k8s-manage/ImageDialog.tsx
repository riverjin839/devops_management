// 이미지 변경 — Deployment·StatefulSet·DaemonSet 의 컨테이너 이미지를 바꾸고 롤아웃이 끝날 때까지 지켜본다.
import { useState } from 'react';
import { LoadingState, useToast } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { fieldClass } from '@/components/ui/input';
import { SHEET_TD as TD, SHEET_TH as TH } from '@/components/ui/sheet';
import { useWorkloadImages } from '@/hooks/useWorkloadImages';
import { cn, formatApiError, formatNumber } from '@/lib/utils';
import type { K8sImageChange, K8sRolloutState } from '@/types';
import { errMsg } from './k8sManageHelpers';

const STATE: Record<K8sRolloutState, { label: string; cls?: string }> = {
  done: { label: '완료' },
  progressing: { label: '진행 중' },
  failed: { label: '실패', cls: 'text-status-critical' },
  paused: { label: '일시 중지됨', cls: 'text-status-warning' },
  manual: { label: '파드를 지워야 바뀜 (OnDelete)', cls: 'text-status-warning' },
};

export function ImageDialog({ clusterId, kind, namespace, name, onClose }: {
  clusterId: string; kind: string; namespace: string; name: string; onClose: () => void;
}) {
  const toast = useToast();
  const { images, setImages } = useWorkloadImages(clusterId, kind, namespace, name);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [undo, setUndo] = useState<K8sImageChange[] | null>(null);

  const data = images.data;
  const changes: K8sImageChange[] = (data?.containers ?? [])
    .map((c) => ({ container: c.name, current: c.image, image: (draft[c.name] ?? c.image).trim() }))
    .filter((c) => c.image !== c.current);

  const apply = (next: K8sImageChange[], undoing: boolean) => setImages.mutate(next, {
    onSuccess: () => {
      setDraft({});
      setUndo(undoing ? null : next.map((c) => ({ container: c.container, current: c.image, image: c.current })));
    },
    onError: (e) => toast.error(undoing ? '이미지 되돌리기 실패' : '이미지 변경 실패', formatApiError(e)),
  });

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !setImages.isPending) onClose(); }}>
      <DialogContent className="max-w-3xl">
        <form className="space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); if (changes.length) apply(changes, false); }}>
          <DialogTitle>이미지 변경 <span className="ml-1 font-mono text-sm font-normal text-muted-foreground">{namespace}/{name}</span></DialogTitle>
          {images.isLoading && <LoadingState />}
          {images.isError && <p className="text-sm text-status-critical">조회 실패: {errMsg(images.error)}</p>}
          {data && (
            <>
              {data.managedBy && (
                <p className="text-sm text-status-warning">{data.managedBy} 관리 대상 — 다음 배포·동기화 때 되돌아갈 수 있음</p>
              )}
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead><tr><th className={cn(TH, 'w-32 text-left')}>컨테이너</th><th className={cn(TH, 'text-left')}>현재</th><th className={cn(TH, 'w-[45%] text-left')}>변경</th></tr></thead>
                  <tbody>
                    {data.containers.map((c) => (
                      <tr key={c.name}>
                        <td className={TD}>{c.name}{c.init && <span className="ml-1 text-xs text-muted-foreground">init</span>}</td>
                        <td className={cn(TD, 'max-w-0 break-all font-mono text-xs text-muted-foreground')}>{c.image}</td>
                        <td className={TD}>
                          <input value={draft[c.name] ?? c.image} aria-label={`${c.name} 이미지`} spellCheck={false} disabled={setImages.isPending}
                            onChange={(e) => setDraft((d) => ({ ...d, [c.name]: e.target.value }))}
                            className={cn(fieldClass, 'h-8 w-full px-2 font-mono text-xs')} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <dl className="detail-section">
                <dt>롤아웃</dt><dd className={STATE[data.rollout.state].cls} role="status">{STATE[data.rollout.state].label}</dd>
                <dt>새 파드</dt><dd className="tabular-nums">{formatNumber(data.rollout.updated)}/{formatNumber(data.rollout.target)}</dd>
                <dt>준비</dt><dd className="tabular-nums">{formatNumber(data.rollout.ready)}/{formatNumber(data.rollout.desired)}</dd>
              </dl>
              {(data.rollout.reason || data.waiting.length > 0) && (
                <ul className="space-y-1 text-sm text-status-critical">
                  {data.rollout.reason && <li>{data.rollout.reason}</li>}
                  {data.waiting.map((w) => (
                    <li key={`${w.container}:${w.reason}`} className="break-all">
                      {w.pod} / {w.container}: {w.reason}{w.message && ` — ${w.message}`}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          <div className="flex items-center justify-end gap-2">
            {undo && <Button type="button" variant="outline" className="mr-auto" disabled={setImages.isPending} onClick={() => apply(undo, true)}>되돌리기</Button>}
            <Button type="button" variant="outline" disabled={setImages.isPending} onClick={onClose}>닫기</Button>
            <Button type="submit" loading={setImages.isPending} disabled={changes.length === 0}>적용</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
