// 시트 목록 — 시트형 표(행 = 문서). 새 시트·가져오기·xlsx 내보내기·삭제.
import { BusyLabel } from '@/components/ui/button';
import { SHEET_TH } from '@/components/ui/sheet';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Download, FileUp, Plus, Search, Table2, Trash2 } from 'lucide-react';
import type { SheetDocSummary } from '@/types';
import { ConfirmDialog, EmptyState, ErrorState, LoadingState, PageShell, useToast } from '@/components/common';
import { PageHeader } from '@/components/common/PageHeader';
import { SheetImportDialog } from '@/components/sheets';
import { useCreateSheet, useDeleteSheet, useSheetList } from '@/hooks/useSheets';
import { useCanOperate } from '@/hooks/useCanOperate';
import { useAuthStore } from '@/stores/authStore';
import { sheetsApi } from '@/services/api';
import { downloadBlob } from '@/lib/download';
import { cn, formatApiError, formatRelativeTime, formatNumber } from '@/lib/utils';
import { fieldClass } from '@/components/ui/input';

const BTN = 'inline-flex h-8 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-sm text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
const ICON_BTN = 'rounded-xl p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40';
const SOURCE_LABEL: Record<SheetDocSummary['source'], string> = { pep: 'PEP', xlsx: 'xlsx', csv: 'csv' };

function newTitle() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `새 시트 ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function SheetsPage() {
  const toast = useToast();
  const navigate = useNavigate();
  const me = useAuthStore((s) => s.user?.username);
  const { canOperate, withHint } = useCanOperate();
  const [q, setQ] = useState('');
  const [mine, setMine] = useState(false);
  const [warnOnly, setWarnOnly] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [confirmDel, setConfirmDel] = useState<SheetDocSummary | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const list = useSheetList();
  const create = useCreateSheet();
  const del = useDeleteSheet();

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (list.data ?? []).filter((d) =>
      (!needle || d.title.toLowerCase().includes(needle) || (d.sourceFilename ?? '').toLowerCase().includes(needle))
      && (!mine || d.owner === me || d.updatedBy === me)
      && (!warnOnly || d.compatWarnings.length > 0));
  }, [list.data, q, mine, warnOnly, me]);

  const onCreate = async () => {
    try {
      const doc = await create.mutateAsync({ title: newTitle() });
      navigate(`/sheets/${doc.id}`);
    } catch (e) {
      toast.error('새 시트를 만들지 못했습니다', formatApiError(e));
    }
  };

  const onExport = async (d: SheetDocSummary) => {
    setExporting(d.id);
    try {
      const res = await sheetsApi.exportFile(d.id, 'xlsx');
      downloadBlob(`${d.title.replace(/[\\/:*?"<>|]+/g, '_')}.xlsx`, res.data);
    } catch (e) {
      toast.error('내보내지 못했습니다', `${d.title} — ${formatApiError(e)}`);
    } finally {
      setExporting(null);
    }
  };

  const onDelete = async () => {
    if (!confirmDel) return;
    try {
      await del.mutateAsync(confirmDel.id);
      toast.success('삭제했습니다', confirmDel.title);
      setConfirmDel(null);
    } catch (e) {
      toast.error('삭제하지 못했습니다', `${confirmDel.title} — ${formatApiError(e)}`);
    }
  };

  const chip = (on: boolean) => cn(
    'h-8 rounded-xl border px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
    on ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-card text-muted-foreground hover:text-foreground',
  );

  return (
    <div className="app-min-h-screen bg-background">
      <PageShell density="hub" className="space-y-4">
        <PageHeader
          title="시트"
          actions={(
            <>
              <button type="button" className={BTN} onClick={() => setImportOpen(true)}>
                <FileUp className="h-4 w-4" aria-hidden /> 가져오기
              </button>
              <button type="button" className={cn(BTN, 'border-primary bg-primary text-primary-foreground hover:bg-primary/90')} disabled={create.isPending} onClick={() => { void onCreate(); }} aria-busy={create.isPending}>
                <BusyLabel busy={create.isPending}><Plus className="h-4 w-4" aria-hidden /> 새 시트</BusyLabel>
              </button>
            </>
          )}
        />

        <div className="flex flex-wrap items-center gap-2">
          <label className="relative">
            <span className="sr-only">검색</span>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input className={cn(fieldClass, 'h-8 w-64 pl-8')} placeholder="제목·파일 이름" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <button type="button" className={chip(mine)} aria-pressed={mine} onClick={() => setMine((v) => !v)}>내 문서</button>
          <button type="button" className={chip(warnOnly)} aria-pressed={warnOnly} onClick={() => setWarnOnly((v) => !v)}>호환 경고</button>
        </div>

        {list.isLoading ? <LoadingState /> : list.isError ? (
          <ErrorState error={list.error} onRetry={() => { void list.refetch(); }} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={Table2}
            title={list.data?.length ? '조건에 맞는 시트 없음' : '시트 없음'}
            action={list.data?.length ? undefined : { label: '새 시트', onClick: () => { void onCreate(); } }}
            secondaryAction={list.data?.length ? undefined : { label: 'Excel 가져오기', onClick: () => setImportOpen(true) }}
          />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full min-w-[860px] text-sm">
              <thead>
                <tr>
                  <th className={cn(SHEET_TH, 'px-4')}>제목</th>
                  <th className={cn(SHEET_TH, 'text-right')}>시트</th>
                  <th className={cn(SHEET_TH, 'text-right')}>셀</th>
                  <th className={SHEET_TH}>호환</th>
                  <th className={SHEET_TH}>출처</th>
                  <th className={SHEET_TH}>수정자</th>
                  <th className={SHEET_TH}>수정일</th>
                  <th className={SHEET_TH} aria-label="행 동작" />
                </tr>
              </thead>
              <tbody>
                {rows.map((d) => (
                  <tr key={d.id} className="border-b border-border last:border-b-0 hover:bg-row-hover">
                    <td className="px-4 py-2">
                      <Link to={`/sheets/${d.id}`} className="text-foreground hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{d.title}</Link>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{d.tabCount}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{d.cellCount.toLocaleString()}</td>
                    <td className="px-3 py-2">
                      {d.compatWarnings.length > 0 ? (
                        <span className="text-status-warning" title={d.compatWarnings.map((w) => `${w.sheet ? `[${w.sheet}] ` : ''}${w.detail} (${formatNumber(w.count)})`).join('\n')}>
                          빠짐 {d.compatWarnings.length}
                        </span>
                      ) : <span className="text-muted-foreground">-</span>}
                    </td>
                    <td className="px-3 py-2 text-muted-foreground" title={d.sourceFilename ?? undefined}>{SOURCE_LABEL[d.source] ?? d.source}</td>
                    <td className="px-3 py-2">{d.updatedBy ?? d.owner ?? '-'}</td>
                    <td className="px-3 py-2 text-muted-foreground">{d.updatedAt ? formatRelativeTime(d.updatedAt) : '-'}</td>
                    <td className="px-3 py-2">
                      <span className="flex justify-end gap-0.5">
                        <button type="button" className={ICON_BTN} title="xlsx 내보내기" aria-label={`${d.title} xlsx 내보내기`} disabled={exporting === d.id} onClick={() => { void onExport(d); }}>
                          <Download className="h-4 w-4" aria-hidden />
                        </button>
                        <button type="button" className={ICON_BTN} title={withHint('삭제')} aria-label={`${d.title} 삭제`} disabled={!canOperate} onClick={() => setConfirmDel(d)}>
                          <Trash2 className="h-4 w-4" aria-hidden />
                        </button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PageShell>

      <SheetImportDialog open={importOpen} onClose={() => setImportOpen(false)} onImported={(doc) => { setImportOpen(false); void list.refetch(); navigate(`/sheets/${doc.id}`); }} />
      <ConfirmDialog
        open={!!confirmDel}
        title="시트 삭제"
        description={confirmDel ? `'${confirmDel.title}' 과 버전 기록이 지워집니다.` : undefined}
        confirmLabel="삭제"
        danger
        busy={del.isPending}
        onConfirm={() => { void onDelete(); }}
        onCancel={() => setConfirmDel(null)}
      />
    </div>
  );
}
