// 인스펙터 ▸ GitLab ▸ 버전 — 좌: 브랜치에 쌓인 버전 / 우: 고른 버전에서 바뀐 것·지금과의 차이, 되돌리기 MR.
import { useState } from 'react';
import { ExternalLink, Loader2, Undo2 } from 'lucide-react';
import { EmptyState, ErrorState, LoadingState, SegTabs, useToast } from '@/components/common';
import { DiffText } from '@/components/k8s-helm/DiffText';
import { BTN, BTN_PRIMARY, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { fieldClass } from '@/components/ui/input';
import { MacCard } from '@/components/ui/MacCard';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useInspectorGitVersion, useInspectorGitVersions, useRollbackInspectorGit } from '@/hooks/useInspector';
import { useUrlParams } from '@/hooks/useUrlParams';
import { cn, formatApiError } from '@/lib/utils';
import type { InspectorGitChange, InspectorGitVersion } from '@/types';
import { GitChangeList } from './GitChangeList';
import { changeText, KIND_LABEL } from './gitMeta';
import { INPUT, ROW, TABLE, fmtTime } from './inspectorMeta';

const nameOf = (v: InspectorGitVersion) => (v.number ? `v${v.number}` : v.id);

function RollbackDialog({ clusterId, clusterName, head, version, files, onClose, onRequested }: {
  clusterId: string; clusterName: string; head: string; version: InspectorGitVersion; files: InspectorGitChange[]; onClose: () => void; onRequested: () => void;
}) {
  const toast = useToast();
  const rollbackM = useRollbackInspectorGit(clusterId);
  const [title, setTitle] = useState(`${clusterName}: ${nameOf(version)} 로 되돌리기`);
  const [note, setNote] = useState('');
  const save = () => rollbackM.mutate({ sha: version.sha, title, note, head }, {
    onSuccess: (r) => { toast.success(`되돌리기 MR !${r.iid} 만듦`); onRequested(); },
    onError: (e) => { toast.error('되돌리기 MR 을 만들지 못함', formatApiError(e)); onClose(); },
  });
  return (
    <Dialog open onOpenChange={(next) => { if (!next && !rollbackM.isPending) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{nameOf(version)} 로 되돌리기</DialogTitle>
          <DialogDescription className="sr-only">브랜치를 이 버전의 내용으로 되돌리는 MR 을 만듭니다</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 px-5 pb-3 text-sm">
          <label className="block"><span className="mb-1 block font-semibold">제목</span>
            <input className={INPUT} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} /></label>
          <label className="block"><span className="mb-1 block font-semibold">설명</span>
            <textarea className={cn(fieldClass, 'block w-full px-2.5 py-1.5')} rows={2} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} /></label>
          <GitChangeList rows={files} />
        </div>
        <DialogFooter className="justify-end">
          <button type="button" className={BTN} onClick={onClose} disabled={rollbackM.isPending}>취소</button>
          <button type="button" className={BTN_PRIMARY} onClick={save} disabled={!title.trim() || rollbackM.isPending} title="병합한 뒤 「변경」에서 적용하면 PEP 가 바뀝니다">
            {rollbackM.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Undo2 className="h-4 w-4" aria-hidden />}MR 만들기
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function VersionDetail({ clusterId, clusterName, head, version, onRequested }: {
  clusterId: string; clusterName: string; head: string; version: InspectorGitVersion; onRequested: () => void;
}) {
  const [params, setParams] = useUrlParams({ vs: '', file: '' });
  const against = params.vs === 'head' ? 'head' : 'prev';
  const { canOperate, withHint } = useCanOperate(clusterId);
  const q = useInspectorGitVersion(clusterId, version.sha, against);
  const [open, setOpen] = useState(false);
  const files = q.data ?? [];
  const current = files.find((f) => f.path === params.file) ?? files[0];
  return (
    <MacCard title={nameOf(version)} rootClassName="min-w-0" bodyPadding="p-0" className="max-h-[70vh] overflow-auto"
      actions={(
        <>
          <SegTabs label="비교" value={against} onChange={(v) => setParams({ vs: v === 'head' ? 'head' : null, file: null })} className="mr-auto"
            options={[['prev', '바뀐 것', '바로 앞 버전과 비교'], ['head', '지금과 차이', '지금 브랜치를 이 버전으로 되돌리면 바뀌는 것']] as const} />
          {against === 'head' && (
            <button type="button" className={BTN_PRIMARY} disabled={!canOperate || !files.length} title={withHint('이 버전의 내용으로 되돌리는 MR 만들기')} onClick={() => setOpen(true)}>
              <Undo2 className="h-4 w-4" aria-hidden />되돌리기
            </button>
          )}
        </>
      )}>
      {q.isLoading ? <LoadingState compact /> : q.isError ? <ErrorState compact error={q.error} onRetry={() => void q.refetch()} />
        : !current ? <EmptyState compact title={against === 'head' ? '지금과 같음' : '바뀐 것 없음'} /> : (
          <>
            <table className={TABLE}>
              <thead><tr>{['종류', '이름', '변경'].map((h) => <th key={h} className={SHEET_TH}>{h}</th>)}</tr></thead>
              <tbody>{files.map((f) => (
                <tr key={f.path} className={cn(ROW, 'cursor-pointer', f === current && 'bg-primary/5')} onClick={() => setParams({ file: f.path })}>
                  <td className={cn(SHEET_TD, 'text-muted-foreground')}>{KIND_LABEL[f.kind]}</td>
                  <td className={SHEET_TD} title={f.path}><button type="button" className="font-medium text-primary" aria-pressed={f === current}>{f.name}</button></td>
                  <td className={SHEET_TD}>{f.error ? <span className="text-status-critical" title={f.error}>파일 오류</span> : changeText(f)}</td>
                </tr>
              ))}</tbody>
            </table>
            <div className="space-y-2 border-t border-border px-4 py-3">
              <p className="font-mono text-xs text-muted-foreground">{current.path}</p>
              {current.error ? <p className="text-sm text-status-critical" role="alert">파일을 읽을 수 없음: {current.error}</p> : <DiffText text={current.diff} />}
            </div>
          </>
        )}
      {open && <RollbackDialog clusterId={clusterId} clusterName={clusterName} head={head} version={version} files={files} onClose={() => setOpen(false)} onRequested={() => { setOpen(false); onRequested(); }} />}
    </MacCard>
  );
}

export function GitVersions({ clusterId, clusterName, onRequested }: { clusterId: string; clusterName: string; /** 되돌리기 MR 을 만들었다. */ onRequested: () => void }) {
  const [params, setParams] = useUrlParams({ ver: '', file: '' });
  const q = useInspectorGitVersions(clusterId);
  if (q.isLoading) return <LoadingState />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const items = q.data?.items ?? [];
  const head = q.data?.head;
  const current = items.find((v) => v.id === params.ver) ?? items[0];
  if (!current || !head) return <EmptyState title="버전 없음" description="첫 MR 을 병합하면 버전이 생깁니다." />;
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 [&>*>div:first-child]:min-h-[53px]">
      <MacCard title="버전" bodyPadding="p-0" className="max-h-[70vh] overflow-auto" rootClassName="min-w-0">
        <table className={TABLE}>
          <thead><tr>{['버전', '제목', 'MR', '만든 사람', '시각'].map((h) => <th key={h} className={cn(SHEET_TH, 'sticky top-0')}>{h}</th>)}</tr></thead>
          <tbody>{items.map((v, i) => (
            <tr key={v.sha} className={cn(ROW, 'cursor-pointer', v === current && 'bg-primary/5')} onClick={() => setParams({ ver: v.id, file: null })}>
              <td className={cn(SHEET_TD, 'tabular-nums')} title={v.id}><button type="button" className="font-medium text-primary" aria-pressed={v === current}>{nameOf(v)}</button>
                {i === 0 && <span className="ml-1.5 text-xs text-primary">현재</span>}</td>
              <td className={cn(SHEET_TD, 'max-w-[320px] truncate')} title={v.title}>{v.title}</td>
              <td className={SHEET_TD} onClick={(e) => e.stopPropagation()}>{v.url && (
                <a href={v.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline" aria-label={`${nameOf(v)} 커밋 열기`}>
                  {v.request ? `!${v.request}` : v.id}<ExternalLink className="h-3 w-3" aria-hidden /></a>
              )}</td>
              <td className={SHEET_TD}>{v.author}</td>
              <td className={cn(SHEET_TD, 'tabular-nums text-muted-foreground')}>{fmtTime(v.at)}</td>
            </tr>
          ))}</tbody>
        </table>
      </MacCard>
      <VersionDetail key={current.sha} clusterId={clusterId} clusterName={clusterName} head={head} version={current} onRequested={onRequested} />
    </div>
  );
}
