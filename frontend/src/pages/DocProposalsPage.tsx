import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Loader2, Sparkles, X } from 'lucide-react';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { fieldClass } from '@/components/ui/input';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import {
  EmptyState, ErrorState, InfoHint, LoadingState, PageShell, SegTabs, useToast,
} from '@/components/common';
import { PageHeader } from '@/components/common/PageHeader';
import { RichContent, RichTextEditor } from '@/components/editor';
import {
  BTN, BTN_PRIMARY, DOC_SERVICES, DOC_TYPE_LABEL, DocsNav, ROW_ACTIVE,
} from '@/components/documents';
import { useCreateProposal, useDocProposals, useReviewProposal } from '@/hooks/useDocHub';
import { useGuideTree } from '@/hooks/useWorkGuide';
import { useCanOperate } from '@/hooks/useCanOperate';
import { cn, formatApiError } from '@/lib/utils';
import type { DocProposal, ProposalKind, ProposalStatus } from '@/types';

const KIND_LABEL: Record<ProposalKind, string> = { summary: '요약', sop: 'SOP', faq: 'FAQ', incident: '장애 회고' };
const STATUS_LABEL: Record<ProposalStatus, string> = { pending: '대기', approved: '승인', rejected: '거절', failed: '실패' };
// 비정상만 색 글자 — 대기·승인·거절은 중립
const STATUS_TEXT: Partial<Record<ProposalStatus, string>> = { failed: 'text-status-critical' };
const MAX_SOURCES = 12;

/** 새 정리 — 정리할 문서(최대 12건)·만들 문서 종류·제목을 고른다. */
function NewProposalDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (p: DocProposal) => void }) {
  const tree = useGuideTree();
  const create = useCreateProposal();
  const toast = useToast();
  const [kind, setKind] = useState<ProposalKind>('summary');
  const [title, setTitle] = useState('');
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const nodes = useMemo(() => (tree.data ?? []).filter((n) => !q.trim() || n.title.toLowerCase().includes(q.trim().toLowerCase())), [tree.data, q]);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= MAX_SOURCES ? p : [...p, id]));

  const submit = () => create.mutate({ kind, title: title.trim(), sourceIds: picked }, {
    onSuccess: (p) => {
      if (p.status === 'failed') toast.error('AI 정리에 실패했습니다', p.error ?? 'LLM 응답 없음');
      setPicked([]); setTitle(''); onCreated(p);
    },
    onError: (e) => toast.error('AI 정리를 요청하지 못했습니다', formatApiError(e)),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !create.isPending) onClose(); }}>
      <DialogContent className="flex max-h-[85vh] w-[min(640px,95vw)] max-w-none flex-col gap-3">
        <DialogTitle>새 정리</DialogTitle>
        <div className="grid grid-cols-[140px_1fr] gap-3">
          <label className="space-y-1 text-sm">
            <span className="font-semibold text-foreground">만들 문서</span>
            <select value={kind} onChange={(e) => setKind(e.target.value as ProposalKind)} className={cn(fieldClass, 'h-8 w-full px-3 text-sm')}>
              {(Object.keys(KIND_LABEL) as ProposalKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-semibold text-foreground">제목</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className={cn(fieldClass, 'h-8 w-full px-3 text-sm')} />
          </label>
        </div>
        <div className="flex items-center gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="문서 검색" aria-label="문서 검색"
            className={cn(fieldClass, 'h-8 flex-1 px-3 text-sm')} />
          <span className="text-xs tabular-nums text-muted-foreground">{picked.length}/{MAX_SOURCES}</span>
        </div>
        <div className="min-h-[200px] flex-1 overflow-y-auto rounded-lg border border-border bg-card">
          {tree.isLoading ? <LoadingState /> : nodes.length === 0 ? <EmptyState title="문서 없음" /> : (
            <table className="w-full text-sm">
              <tbody>
                {nodes.map((n) => (
                  <tr key={n.id} className={cn('cursor-pointer hover:bg-row-hover', picked.includes(n.id) && ROW_ACTIVE)} onClick={() => toggle(n.id)}>
                    <td className={cn(SHEET_TD, 'w-8')}>
                      <input type="checkbox" checked={picked.includes(n.id)} onChange={() => toggle(n.id)} onClick={(e) => e.stopPropagation()}
                        aria-label={`${n.title} 선택`} disabled={!picked.includes(n.id) && picked.length >= MAX_SOURCES} />
                    </td>
                    <td className={SHEET_TD}>{n.title}</td>
                    <td className={cn(SHEET_TD, 'whitespace-nowrap text-xs text-muted-foreground')}>{n.docType ? DOC_TYPE_LABEL[n.docType] : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" className={BTN} onClick={onClose} disabled={create.isPending}>취소</button>
          <button type="button" className={BTN_PRIMARY} onClick={submit} disabled={create.isPending || !title.trim() || picked.length === 0}>
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} 정리
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** 선택한 제안 — 대기면 본문을 고쳐 승인하거나 거절한다. */
function ProposalDetail({ p, titles }: { p: DocProposal; titles: Map<string, string> }) {
  const review = useReviewProposal();
  const toast = useToast();
  const { canOperate, withHint } = useCanOperate();
  const tree = useGuideTree();
  const [content, setContent] = useState(p.content ?? '');
  const [serviceKey, setServiceKey] = useState('');
  const [parentId, setParentId] = useState('');
  const pending = p.status === 'pending';

  const decide = (approve: boolean) => review.mutate(
    { id: p.id, approve: approve ? { content, serviceKey: serviceKey || null, parentId: parentId || null } : undefined },
    {
      onSuccess: (r) => toast.success(approve ? '문서로 만들었습니다' : '거절했습니다', r.title),
      onError: (e) => toast.error(approve ? '승인하지 못했습니다' : '거절하지 못했습니다', formatApiError(e)),
    },
  );

  return (
    <MacCard title={p.title} rootClassName="min-w-0 flex-1"
      actions={(pending || p.status === 'failed') ? (
        <>
          <button type="button" className={BTN} onClick={() => decide(false)} disabled={!canOperate || review.isPending} title={withHint('거절')}>
            <X className="h-4 w-4" /> 거절
          </button>
          {pending && (
            <button type="button" className={BTN_PRIMARY} onClick={() => decide(true)} disabled={!canOperate || review.isPending || !content.trim()}
              title={withHint('문서로 만들기')}>
              <Check className="h-4 w-4" /> 승인
            </button>
          )}
        </>
      ) : p.guideId ? <Link to={`/documents/guide/${p.guideId}`} className={BTN}>문서 열기</Link> : undefined}>
      <div className="space-y-3">
        <dl className="grid grid-cols-[72px_minmax(0,1fr)] text-sm">
          <dt className={cn(SHEET_TD, 'text-xs text-muted-foreground')}>원본</dt>
          <dd className={SHEET_TD}>
            <div className="flex flex-wrap gap-x-3 gap-y-1">
              {p.sourceIds.map((id) => (
                <Link key={id} to={`/documents/guide/${id}`} className="text-primary hover:underline">{titles.get(id) ?? id.slice(0, 8)}</Link>
              ))}
            </div>
          </dd>
          {p.error && (
            <>
              <dt className={cn(SHEET_TD, 'text-xs text-muted-foreground')}>오류</dt>
              <dd className={cn(SHEET_TD, 'text-status-critical')}>{p.error}</dd>
            </>
          )}
        </dl>
        {pending ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <select value={serviceKey} onChange={(e) => setServiceKey(e.target.value)} aria-label="서비스" className={cn(fieldClass, 'h-8 px-3 text-sm')}>
                <option value="">서비스: 없음</option>
                {DOC_SERVICES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
              <select value={parentId} onChange={(e) => setParentId(e.target.value)} aria-label="상위 문서" className={cn(fieldClass, 'h-8 max-w-[280px] px-3 text-sm')}>
                <option value="">상위: 최상위</option>
                {(tree.data ?? []).map((n) => <option key={n.id} value={n.id}>{n.title}</option>)}
              </select>
            </div>
            <RichTextEditor value={content} onChange={setContent} minHeight="360px" />
          </>
        ) : p.content?.trim() ? (
          <div className="rounded-lg border border-border px-5 py-4"><RichContent content={p.content} /></div>
        ) : null}
      </div>
    </MacCard>
  );
}

/**
 * AI 정리 제안함 (`/documents/proposals`, D-293) — LLM 이 고른 문서를 묶어 요약·SOP·FAQ·장애 회고 초안을 만든다.
 * 초안은 사람이 고쳐 승인해야 문서가 되고, 승인하면 메신저 알림 설정을 따른다. LLM 이 죽어도 실패 행으로 남는다.
 */
export function DocProposalsPage() {
  const [filter, setFilter] = useState<'pending' | 'all'>('pending');
  const list = useDocProposals(filter === 'pending' ? 'pending' : undefined);
  const tree = useGuideTree();
  const { canOperate, withHint } = useCanOperate();
  const [newOpen, setNewOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const rows = list.data ?? [];
  const selected = rows.find((r) => r.id === selectedId) ?? null;
  const titles = useMemo(() => new Map((tree.data ?? []).map((n) => [n.id, n.title])), [tree.data]);

  return (
    <PageShell density="hub" className="space-y-4">
      <PageHeader
        title="문서 관리"
        titleExtra={<InfoHint label="문서 관리" text={'AI 정리 — LLM 이 고른 문서만 근거로 새 페이지 초안을 씁니다.\n초안은 고쳐서 승인해야 문서가 됩니다.'} />}
        actions={
          <button type="button" className={BTN_PRIMARY} onClick={() => setNewOpen(true)} disabled={!canOperate} title={withHint('새 정리')}>
            <Sparkles className="h-4 w-4" aria-hidden /> 새 정리
          </button>
        }
      />
      <DocsNav />

      <div className="flex items-start gap-4">
        <MacCard title="제안" rootClassName="w-[460px] flex-none" bodyPadding="p-0"
          actions={<SegTabs<'pending' | 'all'> label="제안 상태" value={filter}
            options={[['pending', '대기'], ['all', '전체']] as const} onChange={setFilter} />}>
          {list.isLoading ? <LoadingState /> : list.isError ? (
            <ErrorState error={list.error} title="제안을 불러오지 못했습니다" onRetry={() => { void list.refetch(); }} />
          ) : rows.length === 0 ? (
            <EmptyState title={filter === 'pending' ? '대기 중인 제안 없음' : '제안 없음'} />
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className={SHEET_TH}>만든 날</th>
                  <th className={SHEET_TH}>종류</th>
                  <th className={SHEET_TH}>제목</th>
                  <th className={SHEET_TH}>상태</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} onClick={() => setSelectedId(r.id)} className={cn('cursor-pointer hover:bg-row-hover', selectedId === r.id && ROW_ACTIVE)}>
                    <td className={cn(SHEET_TD, 'whitespace-nowrap tabular-nums text-muted-foreground')}>{r.createdAt.slice(5, 16).replace('T', ' ')}</td>
                    <td className={cn(SHEET_TD, 'whitespace-nowrap')}>{KIND_LABEL[r.kind]}</td>
                    <td className={SHEET_TD} title={r.createdBy ? `요청: ${r.createdBy}` : undefined}>
                      <button type="button" onClick={(e) => { e.stopPropagation(); setSelectedId(r.id); }}
                        className="text-left font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary rounded">
                        {r.title}
                      </button>
                    </td>
                    <td className={cn(SHEET_TD, 'whitespace-nowrap', STATUS_TEXT[r.status] ?? 'text-muted-foreground')} title={r.error ?? undefined}>
                      {STATUS_LABEL[r.status]}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </MacCard>
        {selected ? <ProposalDetail key={selected.id} p={selected} titles={titles} /> : (
          <MacCard rootClassName="min-w-0 flex-1"><EmptyState title="제안을 고르세요" /></MacCard>
        )}
      </div>

      <NewProposalDialog open={newOpen} onClose={() => setNewOpen(false)}
        onCreated={(p) => { setNewOpen(false); setFilter(p.status === 'pending' ? 'pending' : 'all'); setSelectedId(p.id); }} />
    </PageShell>
  );
}
