import { useState } from 'react';
import { Copy, Plus, Trash2 } from 'lucide-react';
import { BusyLabel } from '@/components/ui/button';
import { MacCard } from '@/components/ui/MacCard';
import { SHEET_TD, SHEET_TH } from '@/components/ui/sheet';
import { fieldClass } from '@/components/ui/input';
import {
  ConfirmDialog, EmptyState, ErrorState, InfoHint, LoadingState, PageShell, useToast,
} from '@/components/common';
import { PageHeader } from '@/components/common/PageHeader';
import { RichTextEditor } from '@/components/editor';
import { DOC_TEMPLATES } from '@/components/editor/docTemplates';
import {
  BTN, BTN_PRIMARY, DOC_TYPE_LABEL, DOC_TYPES, DocsNav, ICON_BTN, ROW_ACTIVE,
} from '@/components/documents';
import { useDeleteDocTemplate, useDocTemplates, useSaveDocTemplate } from '@/hooks/useDocHub';
import { useCanOperate } from '@/hooks/useCanOperate';
import { cn, formatApiError, formatNumber } from '@/lib/utils';
import type { DocTemplateInput, DocType } from '@/types';

type Draft = DocTemplateInput & { id?: string };

const EMPTY: Draft = { name: '', description: '', docType: null, html: '' };

/**
 * 문서 템플릿 (`/documents/templates`, D-290) — 파트가 함께 고쳐 쓰는 템플릿(DB)과 코드에 든 기본 템플릿.
 * 기본 템플릿은 읽기 전용이라 「복사」로 파트 템플릿을 만들어 고친다. 편집기 「템플릿」 메뉴에 파트 템플릿이 먼저 뜬다.
 */
export function DocTemplatesPage() {
  const list = useDocTemplates();
  const save = useSaveDocTemplate();
  const del = useDeleteDocTemplate();
  const toast = useToast();
  const { canOperate, withHint, ariaWithHint } = useCanOperate();
  const [draft, setDraft] = useState<Draft | null>(null);
  // 다른 템플릿을 고를 때만 편집기를 새로 띄워 본문을 갈아 끼운다(입력 중에는 그대로).
  const [editorKey, setEditorKey] = useState(0);
  const pick = (d: Draft | null) => { setDraft(d); setEditorKey((k) => k + 1); };
  const [confirmDel, setConfirmDel] = useState<{ id: string; name: string } | null>(null);
  const rows = list.data ?? [];

  const onSave = () => {
    if (!draft) return;
    const { id, ...data } = draft;
    save.mutate({ id, data: { ...data, name: data.name.trim() } }, {
      onSuccess: (t) => { setDraft({ ...t }); toast.success('템플릿 저장됨', t.name); },
      onError: (e) => toast.error('템플릿을 저장하지 못했습니다', formatApiError(e)),
    });
  };

  const onDelete = () => {
    if (!confirmDel) return;
    del.mutate(confirmDel.id, {
      onSuccess: () => { if (draft?.id === confirmDel.id) setDraft(null); setConfirmDel(null); },
      onError: (e) => toast.error('템플릿을 지우지 못했습니다', formatApiError(e)),
    });
  };

  return (
    <PageShell density="hub" className="space-y-4">
      <PageHeader
        title="문서 관리"
        titleExtra={<InfoHint label="문서 관리" text={'템플릿 — 편집기 「템플릿」 메뉴에 파트 템플릿이 기본 템플릿보다 먼저 뜹니다.\n기본 템플릿은 「복사」해서 고칩니다.'} />}
        actions={
          <button type="button" className={BTN_PRIMARY} disabled={!canOperate} title={withHint('새 템플릿')}
            onClick={() => pick({ ...EMPTY })}>
            <Plus className="h-4 w-4" aria-hidden /> 새 템플릿
          </button>
        }
        tabs={<DocsNav />}
      />

      <div className="flex items-start gap-4">
        <div className="w-[440px] flex-none space-y-4">
          <MacCard title="파트 템플릿" bodyPadding="p-0">
            {list.isLoading ? <LoadingState /> : list.isError ? (
              <ErrorState error={list.error} title="템플릿을 불러오지 못했습니다" onRetry={() => { void list.refetch(); }} />
            ) : rows.length === 0 ? (
              <EmptyState title="파트 템플릿 없음" />
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className={SHEET_TH}>이름</th>
                    <th className={SHEET_TH}>유형</th>
                    <th className={cn(SHEET_TH, 'text-right')}>
                      사용 <InfoHint text="편집기에서 이 템플릿을 넣은 횟수" />
                    </th>
                    <th className={SHEET_TH}>수정</th>
                    <th className={SHEET_TH} aria-label="행 동작" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((t) => (
                    <tr key={t.id} onClick={() => pick({ ...t })}
                      className={cn('cursor-pointer hover:bg-secondary/50', draft?.id === t.id && ROW_ACTIVE)}>
                      <td className={SHEET_TD} title={t.description ?? undefined}>
                        <button type="button" className="text-left font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary rounded"
                          onClick={(e) => { e.stopPropagation(); pick({ ...t }); }}>
                          {t.name}
                        </button>
                      </td>
                      <td className={cn(SHEET_TD, 'text-muted-foreground whitespace-nowrap')}>
                        {t.docType ? DOC_TYPE_LABEL[t.docType as DocType] ?? t.docType : '—'}
                      </td>
                      <td className={cn(SHEET_TD, 'text-right tabular-nums text-muted-foreground')}>{formatNumber(t.useCount)}</td>
                      <td className={cn(SHEET_TD, 'whitespace-nowrap text-muted-foreground')} title={t.updatedBy ?? undefined}>
                        {(t.updatedAt ?? '').slice(0, 10)}
                      </td>
                      <td className={cn(SHEET_TD, 'w-9')} onClick={(e) => e.stopPropagation()}>
                        <button type="button" className={ICON_BTN} disabled={!canOperate}
                          title={withHint('삭제')} aria-label={ariaWithHint(`${t.name} 삭제`)}
                          onClick={() => setConfirmDel({ id: t.id, name: t.name })}>
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </MacCard>

          <MacCard title="기본 템플릿" bodyPadding="p-0"
            titleExtra={<InfoHint label="기본 템플릿" text="코드에 든 읽기 전용 템플릿입니다. 「복사」하면 파트 템플릿으로 고칠 수 있습니다." />}>
            <table className="w-full text-sm">
              <tbody>
                {DOC_TEMPLATES.map((t) => (
                  <tr key={t.id}>
                    <td className={SHEET_TD} title={t.description}>{t.label}</td>
                    <td className={cn(SHEET_TD, 'w-9')}>
                      <button type="button" className={ICON_BTN} disabled={!canOperate}
                        title={withHint('복사해서 고치기')} aria-label={ariaWithHint(`${t.label} 복사`)}
                        onClick={() => pick({ name: t.label, description: t.description, docType: null, html: t.html.trim() })}>
                        <Copy className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </MacCard>
        </div>

        <MacCard title={draft?.id ? '템플릿 편집' : draft ? '새 템플릿' : '템플릿'} rootClassName="min-w-0 flex-1"
          actions={draft ? (
            <>
              <button type="button" className={BTN} onClick={() => setDraft(null)}>닫기</button>
              <button type="button" className={BTN_PRIMARY} onClick={onSave}
                disabled={!canOperate || save.isPending || !draft.name.trim()} title={withHint('저장')} aria-busy={save.isPending}>
                <BusyLabel busy={save.isPending}>저장</BusyLabel>
              </button>
            </>
          ) : undefined}>
          {!draft ? (
            <EmptyState title="템플릿을 고르세요" />
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-[1fr_160px] gap-3">
                <label className="space-y-1 text-sm">
                  <span className="font-semibold text-foreground">이름</span>
                  <input value={draft.name} maxLength={100} onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    className={cn(fieldClass, 'h-8 w-full px-3 text-sm')} />
                </label>
                <label className="space-y-1 text-sm">
                  <span className="font-semibold text-foreground">유형</span>
                  <select value={draft.docType ?? ''} onChange={(e) => setDraft({ ...draft, docType: (e.target.value || null) as DocType | null })}
                    className={cn(fieldClass, 'h-8 w-full px-3 text-sm')}>
                    <option value="">— 없음 —</option>
                    {DOC_TYPES.map((t) => <option key={t} value={t}>{DOC_TYPE_LABEL[t]}</option>)}
                  </select>
                </label>
              </div>
              <label className="block space-y-1 text-sm">
                <span className="font-semibold text-foreground">설명</span>
                <input value={draft.description ?? ''} maxLength={300} onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                  className={cn(fieldClass, 'h-8 w-full px-3 text-sm')} />
              </label>
              <RichTextEditor key={editorKey} value={draft.html} minHeight="360px"
                onChange={(html) => setDraft((d) => (d ? { ...d, html } : d))} />
            </div>
          )}
        </MacCard>
      </div>

      <ConfirmDialog open={!!confirmDel} danger title="템플릿 삭제" confirmLabel="삭제" busy={del.isPending}
        description={confirmDel ? `「${confirmDel.name}」 템플릿을 지웁니다.` : undefined}
        onConfirm={onDelete} onCancel={() => setConfirmDel(null)} />
    </PageShell>
  );
}
