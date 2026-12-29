// 공지사항(`/notices`) — 구분 탭 + 제목 검색 + 시트(고정 먼저·최신순). 행을 누르면 내용을 보고, operator 이상은 같은 창에서
// 고치거나 지운다. DevOps 홈 롤링 공지가 같은 목록을 읽는다.
import { useState } from 'react';
import { Pin, Plus } from 'lucide-react';
import { BusyLabel } from '@/components/ui/button';
import { cn, formatApiError } from '@/lib/utils';
import { PageShell } from '@/components/common/PageShell';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState } from '@/components/common/EmptyState';
import { ConfirmDialog, useToast } from '@/components/common';
import { MacCard } from '@/components/ui/MacCard';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { BTN, BTN_PRIMARY, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useDeleteNotice, useNotices, useSaveNotice } from '@/hooks/useNotices';
import type { Notice, NoticeInput, NoticeKind } from '@/types';
import { fieldClass } from '@/components/ui/input';

const KINDS: NoticeKind[] = ['점검', '장애', '안내'];
const KIND_CLS: Record<NoticeKind, string> = {
  안내: 'border-border text-muted-foreground',
  점검: 'border-status-warning/40 text-status-warning',
  장애: 'border-status-critical/40 text-status-critical',
};
const INPUT = cn(fieldClass, 'h-8 w-full px-2.5');
const ymd = (iso: string) => iso.slice(0, 10);

function KindChip({ kind }: { kind: NoticeKind }) {
  return <span className={cn('inline-block whitespace-nowrap rounded border px-1.5 py-px text-xs', KIND_CLS[kind])}>{kind}</span>;
}

function NoticeDialog({ notice, onClose }: { notice?: Notice; onClose: () => void }) {
  const toast = useToast();
  const { canOperate, withHint } = useCanOperate();
  const save = useSaveNotice();
  const remove = useDeleteNotice();
  const [editing, setEditing] = useState(!notice);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [form, setForm] = useState<NoticeInput>({
    kind: notice?.kind ?? '안내', title: notice?.title ?? '', content: notice?.content ?? '',
    target: notice?.target ?? '', pinned: notice?.pinned ?? false,
  });
  const set = <K extends keyof NoticeInput>(k: K, v: NoticeInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    try {
      await save.mutateAsync({ id: notice?.id, data: { ...form, title: form.title.trim(), target: form.target?.trim() || null } });
      toast.success(notice ? '공지 저장됨' : '공지 등록됨', form.title.trim());
      onClose();
    } catch (e) {
      toast.error(notice ? '저장 실패' : '등록 실패', formatApiError(e));
    }
  };
  const doDelete = async () => {
    if (!notice) return;
    try {
      await remove.mutateAsync(notice.id);
      toast.success('공지 삭제됨', notice.title);
      onClose();
    } catch (e) {
      toast.error('삭제 실패', formatApiError(e));
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{!notice ? '공지 쓰기' : editing ? '공지 편집' : notice.title}</DialogTitle>
        </DialogHeader>
        {editing ? (
          <div className="flex flex-col gap-3">
            <div role="group" aria-label="구분" className="inline-flex w-fit rounded-xl border border-border bg-secondary p-0.5">
              {KINDS.map((k) => (
                <button key={k} type="button" aria-pressed={form.kind === k} onClick={() => set('kind', k)}
                  className={cn('rounded-lg px-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    form.kind === k ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>{k}</button>
              ))}
            </div>
            <input className={INPUT} aria-label="제목" placeholder="제목" maxLength={200} value={form.title}
              onChange={(e) => set('title', e.target.value)} />
            <input className={INPUT} aria-label="대상" placeholder="대상 (K8S·CICD·NEXUS…)" maxLength={60} value={form.target ?? ''}
              onChange={(e) => set('target', e.target.value)} />
            <textarea className={cn(INPUT, 'h-40 py-2')} aria-label="내용" placeholder="내용" value={form.content ?? ''}
              onChange={(e) => set('content', e.target.value)} />
            <label className="inline-flex items-center gap-2 text-sm text-foreground">
              <input type="checkbox" checked={form.pinned} onChange={(e) => set('pinned', e.target.checked)} />고정
            </label>
          </div>
        ) : notice && (
          <div className="flex flex-col gap-3 text-sm">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <KindChip kind={notice.kind} />
              {notice.target && <span>{notice.target}</span>}
              <span>{notice.author}</span>
              <span className="tabular-nums">{ymd(notice.createdAt)}</span>
            </div>
            <p className="whitespace-pre-wrap text-foreground">{notice.content || '내용 없음'}</p>
          </div>
        )}
        <DialogFooter>
          {notice && !editing && (
            <>
              <button type="button" className={cn(BTN, 'mr-auto')} disabled={!canOperate} title={withHint('삭제')}
                onClick={() => setConfirmDelete(true)}>삭제</button>
              <button type="button" className={BTN_PRIMARY} disabled={!canOperate} title={withHint('편집')}
                onClick={() => setEditing(true)}>편집</button>
            </>
          )}
          {editing && (
            <>
              <button type="button" className={BTN} onClick={notice ? () => setEditing(false) : onClose}>취소</button>
              <button type="button" className={BTN_PRIMARY} disabled={!form.title.trim() || save.isPending}
                onClick={() => void submit()} aria-busy={save.isPending}><BusyLabel busy={save.isPending}>{notice ? '저장' : '등록'}</BusyLabel></button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
      <ConfirmDialog open={confirmDelete} title="공지 삭제" description={notice?.title} confirmLabel="삭제" danger
        busy={remove.isPending} onConfirm={() => void doDelete()} onCancel={() => setConfirmDelete(false)} />
    </Dialog>
  );
}

export function NoticesPage() {
  const { canOperate, withHint } = useCanOperate();
  const [kind, setKind] = useState<NoticeKind | ''>('');
  const [q, setQ] = useState('');
  const list = useNotices({ kind: kind || undefined, q: q.trim() || undefined });
  const rows = list.data ?? [];
  const [open, setOpen] = useState<Notice | 'new' | null>(null);

  return (
    <PageShell density="hub" className="flex flex-col gap-4">
      <PageHeader title="공지사항" actions={(
        <button type="button" className={BTN_PRIMARY} disabled={!canOperate} title={withHint('글쓰기')} onClick={() => setOpen('new')}>
          <Plus className="h-4 w-4" aria-hidden="true" />글쓰기
        </button>
      )} />

      <MacCard title="공지" titleExtra={<span className="text-xs tabular-nums text-muted-foreground">{rows.length}</span>} bodyPadding="p-0"
        actions={(
          <div className="flex items-center gap-2">
            <div role="tablist" aria-label="구분" className="flex gap-1">
              {(['', ...KINDS] as const).map((k) => (
                <button key={k || 'all'} type="button" role="tab" aria-selected={kind === k} onClick={() => setKind(k)}
                  className={cn('rounded-xl px-2.5 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    kind === k ? 'bg-secondary font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground')}>
                  {k || '전체'}
                </button>
              ))}
            </div>
            <input type="search" className={cn(INPUT, 'w-48')} aria-label="제목 검색" placeholder="제목 검색" value={q}
              onChange={(e) => setQ(e.target.value)} />
          </div>
        )}>
        {list.isError ? (
          <EmptyState title="공지를 읽지 못했습니다" action={{ label: '다시 시도', onClick: () => void list.refetch() }} />
        ) : list.isLoading ? (
          <div className="h-40 animate-pulse bg-secondary" />
        ) : rows.length === 0 ? (
          <EmptyState title={q || kind ? '맞는 공지 없음' : '공지 없음'} />
        ) : (
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                <th scope="col" className={SHEET_TH}>구분</th>
                <th scope="col" className={cn(SHEET_TH, 'w-full')}>제목</th>
                <th scope="col" className={SHEET_TH}>대상</th>
                <th scope="col" className={SHEET_TH}>작성자</th>
                <th scope="col" className={cn(SHEET_TH, 'text-right')}>게시일</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((n) => (
                <tr key={n.id} className={cn('hover:bg-row-hover', n.pinned && 'bg-primary/5')}>
                  <td className={SHEET_TD}><KindChip kind={n.kind} /></td>
                  <td className={SHEET_TD}>
                    <button type="button" onClick={() => setOpen(n)}
                      className="inline-flex max-w-full items-center gap-1.5 text-left text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      {n.pinned && <Pin className="h-3.5 w-3.5 shrink-0" aria-label="고정" />}
                      <span className="truncate">{n.title}</span>
                    </button>
                  </td>
                  <td className={cn(SHEET_TD, 'whitespace-nowrap text-muted-foreground')}>{n.target || '전체'}</td>
                  <td className={cn(SHEET_TD, 'whitespace-nowrap text-muted-foreground')}>{n.author}</td>
                  <td className={cn(SHEET_TD, 'whitespace-nowrap text-right tabular-nums text-muted-foreground')}>{ymd(n.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </MacCard>

      {open && <NoticeDialog notice={open === 'new' ? undefined : open} onClose={() => setOpen(null)} />}
    </PageShell>
  );
}
