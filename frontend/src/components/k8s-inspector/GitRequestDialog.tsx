// 인스펙터 ▸ GitLab — 고른 변경으로 MR 만들기.
import { useState } from 'react';
import { GitPullRequest, Loader2 } from 'lucide-react';
import { useToast } from '@/components/common';
import { BTN, BTN_PRIMARY, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { fieldClass } from '@/components/ui/input';
import { useCreateInspectorGitRequest } from '@/hooks/useInspector';
import { cn, formatApiError } from '@/lib/utils';
import type { InspectorGitEntry, InspectorGitStatus } from '@/types';
import { INPUT, TABLE } from './inspectorMeta';
import { changeText, KIND_LABEL } from './gitMeta';

export function GitRequestDialog({ clusterId, clusterName, data, picked, onClose, onCreated }: {
  clusterId: string; clusterName: string; data: InspectorGitStatus; picked: InspectorGitEntry[]; onClose: () => void; onCreated: () => void;
}) {
  const toast = useToast();
  const createM = useCreateInspectorGitRequest(clusterId);
  const [title, setTitle] = useState(() => `${clusterName}: ${data.exists ? `${picked[0].name}${picked.length > 1 ? ` 외 ${picked.length - 1}건` : ''}` : '첫 내보내기'}`.slice(0, 200));
  const [note, setNote] = useState('');
  const save = () => createM.mutate({ title, note, head: data.head, files: picked.map(({ path, rev }) => ({ path, rev })) }, {
    onSuccess: (r) => { toast.success(`MR !${r.iid} 만듦`); onCreated(); },
    onError: (e) => { toast.error('MR 을 만들지 못함', formatApiError(e)); onClose(); },
  });
  return (
    <Dialog open onOpenChange={(next) => { if (!next && !createM.isPending) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>MR 만들기</DialogTitle>
          <DialogDescription className="sr-only">고른 변경을 GitLab MR 로 올립니다</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 px-5 pb-3 text-sm">
          <p><span className="font-semibold">대상 브랜치</span> <span className="font-mono text-xs">{data.branch}</span>
            {!data.exists && <span className="ml-2 text-muted-foreground" title="기본 브랜치에서 갈라 만든다">새로 만듦</span>}</p>
          <label className="block"><span className="mb-1 block font-semibold">제목</span>
            <input className={INPUT} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} /></label>
          <label className="block"><span className="mb-1 block font-semibold">설명</span>
            <textarea className={cn(fieldClass, 'block w-full px-2.5 py-1.5')} rows={2} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} /></label>
          <div className="max-h-[40vh] overflow-auto rounded-xl border border-border">
            <table className={TABLE}>
              <thead><tr>{['종류', '이름', '변경'].map((h) => <th key={h} className={cn(SHEET_TH, 'sticky top-0')}>{h}</th>)}</tr></thead>
              <tbody>{picked.map((e) => (
                <tr key={e.path}><td className={cn(SHEET_TD, 'text-muted-foreground')}>{KIND_LABEL[e.kind]}</td><td className={SHEET_TD} title={e.path}>{e.name}</td>
                  <td className={SHEET_TD}>{changeText(e)}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </div>
        <DialogFooter className="justify-end">
          <button type="button" className={BTN} onClick={onClose} disabled={createM.isPending}>취소</button>
          <button type="button" className={BTN_PRIMARY} onClick={save} disabled={!title.trim() || createM.isPending}>
            {createM.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <GitPullRequest className="h-4 w-4" aria-hidden />}MR 만들기
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
