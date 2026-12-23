// 인스펙터 ▸ GitLab — 고른 GitLab 값을 이 클러스터에 적용.
import { Download, Loader2 } from 'lucide-react';
import { useToast } from '@/components/common';
import { BTN, BTN_PRIMARY } from '@/components/manager/shared';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useApplyInspectorGit } from '@/hooks/useInspector';
import { formatApiError } from '@/lib/utils';
import type { InspectorGitEntry } from '@/types';
import { GitChangeList } from './GitChangeList';

export function GitApplyDialog({ clusterId, clusterName, head, picked, onClose }: {
  clusterId: string; clusterName: string; head: string; picked: InspectorGitEntry[]; onClose: () => void;
}) {
  const toast = useToast();
  const applyM = useApplyInspectorGit(clusterId);
  const warnings = picked.flatMap((e) => e.warning ?? []);
  // 충돌에서 GitLab 을 고른 줄은 비교 표와 반대 방향(PEP → GitLab)의 변경을 보인다.
  const rows = picked.map((e) => ({ ...e, ...e.apply }));
  const apply = () => applyM.mutate({ head, files: picked.map(({ path, rev }) => ({ path, rev })) }, {
    onSuccess: (r) => { toast.success(`${clusterName} 에 ${r.files}건 적용`); onClose(); },
    onError: (e) => { toast.error('적용하지 못함', formatApiError(e)); onClose(); },
  });
  return (
    <Dialog open onOpenChange={(next) => { if (!next && !applyM.isPending) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>GitLab 값 적용</DialogTitle>
          <DialogDescription className="sr-only">고른 GitLab 값을 이 클러스터에 적용합니다</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 px-5 pb-3 text-sm">
          <p title="다른 클러스터의 값은 바뀌지 않습니다"><span className="font-semibold">대상</span> {clusterName}
            <span className="ml-3 font-semibold">커밋</span> <span className="font-mono text-xs">{head.slice(0, 8)}</span></p>
          {warnings.map((w) => <p key={w} className="text-status-warning" role="alert">{w}</p>)}
          <GitChangeList rows={rows} />
        </div>
        <DialogFooter className="justify-end">
          <button type="button" className={BTN} onClick={onClose} disabled={applyM.isPending}>취소</button>
          <button type="button" className={BTN_PRIMARY} onClick={apply} disabled={applyM.isPending}>
            {applyM.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />}적용
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
