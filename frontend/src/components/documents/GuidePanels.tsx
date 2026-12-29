import { useState } from 'react';
import { RotateCcw, Send, Trash2 } from 'lucide-react';
import { BusyLabel } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { SHEET_TD } from '@/components/ui/sheet';
import { fieldClass } from '@/components/ui/input';
import { ConfirmDialog, EmptyState, ErrorState, LoadingState, useToast } from '@/components/common';
import { RichContent } from '@/components/editor';
import {
  useAddComment, useDeleteComment, useGuideComments, useGuideVersion, useGuideVersions, useRestoreVersion,
} from '@/hooks/useDocHub';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useAuthStore } from '@/stores/authStore';
import { cn, formatApiError } from '@/lib/utils';
import { BTN, BTN_PRIMARY, ICON_BTN } from './styles';

const when = (iso: string) => iso.slice(0, 16).replace('T', ' ');

/** 문서 이력(D-291) — 저장마다 직전 상태가 한 줄. 누르면 그 버전 본문을 보고 되돌린다. */
export function GuideHistoryPanel({ guideId }: { guideId: string }) {
  const list = useGuideVersions(guideId);
  const [openId, setOpenId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const version = useGuideVersion(guideId, openId);
  const restore = useRestoreVersion(guideId);
  const toast = useToast();
  const { canOperate, withHint } = useCanOperate();

  if (list.isLoading) return <LoadingState />;
  if (list.isError) return <ErrorState error={list.error} title="이력을 불러오지 못했습니다" onRetry={() => { void list.refetch(); }} />;
  if (!list.data?.length) return <div className="py-6"><EmptyState title="이력 없음" /></div>;

  const doRestore = () => {
    if (!openId) return;
    restore.mutate(openId, {
      onSuccess: () => { setConfirm(false); setOpenId(null); toast.success('되돌렸습니다', `v${version.data?.version}`); },
      onError: (e) => toast.error('되돌리지 못했습니다', formatApiError(e)),
    });
  };

  return (
    <>
      <table className="w-full text-sm">
        <tbody>
          {list.data.map((v) => (
            <tr key={v.id} className="cursor-pointer hover:bg-row-hover" onClick={() => setOpenId(v.id)}>
              <td className={cn(SHEET_TD, 'w-12 tabular-nums text-muted-foreground')}>v{v.version}</td>
              <td className={SHEET_TD}>
                <button type="button" onClick={(e) => { e.stopPropagation(); setOpenId(v.id); }}
                  className="text-left text-primary hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary rounded">
                  {when(v.createdAt)}
                </button>
              </td>
              <td className={cn(SHEET_TD, 'text-xs text-muted-foreground')} title="이 상태를 바꾼 사람">{v.editedBy ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <Dialog open={!!openId} onOpenChange={(o) => { if (!o) setOpenId(null); }}>
        <DialogContent className="flex max-h-[85vh] w-[min(900px,95vw)] max-w-none flex-col gap-3">
          <DialogTitle>{version.data ? `v${version.data.version} · ${version.data.title}` : '버전'}</DialogTitle>
          <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-border px-5 py-4">
            {version.isLoading ? <LoadingState /> : version.isError ? (
              <ErrorState error={version.error} title="버전을 불러오지 못했습니다" />
            ) : version.data?.content?.trim() ? <RichContent content={version.data.content} /> : <EmptyState title="본문 없음" />}
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className={BTN} onClick={() => setOpenId(null)}>닫기</button>
            <button type="button" className={BTN_PRIMARY} disabled={!canOperate || !version.data}
              title={withHint('이 버전으로 되돌리기 — 지금 상태도 이력에 남습니다')} onClick={() => setConfirm(true)}>
              <RotateCcw className="h-4 w-4" /> 되돌리기
            </button>
          </div>
        </DialogContent>
      </Dialog>
      <ConfirmDialog open={confirm} title="이 버전으로 되돌리기" confirmLabel="되돌리기" busy={restore.isPending}
        description={version.data ? `v${version.data.version}(${when(version.data.createdAt)}) 본문으로 바꿉니다. 지금 본문은 이력에 남습니다.` : undefined}
        onConfirm={doRestore} onCancel={() => setConfirm(false)} />
    </>
  );
}

/** 문서 댓글(D-291) — 쓴 사람·관리자만 지운다. */
export function GuideCommentsPanel({ guideId }: { guideId: string }) {
  const list = useGuideComments(guideId);
  const add = useAddComment(guideId);
  const del = useDeleteComment(guideId);
  const toast = useToast();
  const me = useAuthStore((s) => s.user);
  const [body, setBody] = useState('');

  const submit = () => {
    const text = body.trim();
    if (!text) return;
    add.mutate(text, {
      onSuccess: () => setBody(''),
      onError: (e) => toast.error('댓글을 남기지 못했습니다', formatApiError(e)),
    });
  };

  return (
    <div>
      {list.isLoading ? <LoadingState /> : list.isError ? (
        <ErrorState error={list.error} title="댓글을 불러오지 못했습니다" onRetry={() => { void list.refetch(); }} />
      ) : !list.data?.length ? (
        <div className="py-4"><EmptyState title="댓글 없음" /></div>
      ) : (
        <ul className="max-h-[50vh] overflow-y-auto">
          {list.data.map((c) => (
            <li key={c.id} className="group border-b border-border px-3 py-2 text-sm">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="font-semibold text-foreground">{c.author ?? '—'}</span>
                <span className="tabular-nums">{when(c.createdAt)}</span>
                {(me?.role === 'admin' || me?.username === c.author) && (
                  <button type="button" className={cn(ICON_BTN, 'ml-auto h-6 w-6')} aria-label="댓글 삭제" title="삭제"
                    disabled={del.isPending}
                    onClick={() => del.mutate(c.id, { onError: (e) => toast.error('댓글을 지우지 못했습니다', formatApiError(e)) })}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <p className="mt-0.5 whitespace-pre-wrap break-words">{c.body}</p>
            </li>
          ))}
        </ul>
      )}
      <div className="space-y-2 p-3">
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} maxLength={5000}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit(); }}
          placeholder="댓글" aria-label="댓글" className={cn(fieldClass, 'w-full resize-y px-3 py-2 text-sm')} />
        <div className="flex justify-end">
          <button type="button" className={BTN_PRIMARY} onClick={submit} disabled={!body.trim() || add.isPending} aria-busy={add.isPending}>
            <BusyLabel busy={add.isPending}><Send className="h-4 w-4" /> 남기기</BusyLabel>
          </button>
        </div>
      </div>
    </div>
  );
}
