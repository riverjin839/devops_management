// 시트 편집 — Excel 배치 그대로. 1.5초마다 자동 저장(낙관적 잠금), 충돌·실패는 오류 토스트.
import { useCallback, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Download, FileUp, History, Loader2, RefreshCw } from 'lucide-react';
import type { SheetDoc } from '@/types';
import { EmptyState, ErrorState, LoadingState, PageShell, useToast } from '@/components/common';
import { PageHeader } from '@/components/common/PageHeader';
import { SheetEditor, SheetImportDialog, SheetVersionsDialog, type SheetEditorActions } from '@/components/sheets';
import { useRenameSheet, useSheetDoc } from '@/hooks/useSheets';
import { sheetsApi } from '@/services/api';
import { downloadBlob } from '@/lib/download';
import { cn, formatApiError } from '@/lib/utils';
import { fieldClass } from '@/components/ui/input';

const BTN = 'inline-flex h-8 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-sm text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';

type SaveState = { state: 'saved' | 'dirty' | 'saving' | 'error' | 'conflict'; version: number; detail?: string };

export function SheetEditorPage() {
  const { id } = useParams<{ id: string }>();
  const q = useSheetDoc(id);
  if (q.isLoading) return <div className="app-min-h-screen bg-background"><LoadingState /></div>;
  if (q.isError) return <div className="app-min-h-screen bg-background p-6"><ErrorState error={q.error} onRetry={() => { void q.refetch(); }} /></div>;
  if (!q.data) return <div className="app-min-h-screen bg-background p-6"><EmptyState title="시트를 찾을 수 없음" /></div>;
  return <Loaded key={q.data.id} initial={q.data} />;
}

function Loaded({ initial }: { initial: SheetDoc }) {
  const toast = useToast();
  const navigate = useNavigate();
  const rename = useRenameSheet();
  const [doc, setDoc] = useState(initial);
  const [title, setTitle] = useState<string | null>(null);
  const [status, setStatus] = useState<SaveState>({ state: 'saved', version: initial.version });
  const [importOpen, setImportOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [exporting, setExporting] = useState<'xlsx' | 'csv' | null>(null);
  const actions = useRef<SheetEditorActions | null>(null);
  const lastToast = useRef<string>('');

  const onSave = useCallback(async (tabs: SheetDoc['tabs'], baseVersion: number) => {
    const res = await sheetsApi.save(doc.id, baseVersion, tabs);
    return { version: res.data.version, tabIds: res.data.tabs.map((t) => t.id) };
  }, [doc.id]);

  const onStatus = useCallback((s: SaveState) => {
    setStatus(s);
    if (s.state === 'conflict' || s.state === 'error') {
      const key = `${s.state}:${s.detail ?? ''}`;
      if (lastToast.current !== key) {
        lastToast.current = key;
        if (s.state === 'conflict') toast.error('저장 충돌', s.detail ?? '다른 사람이 먼저 저장했습니다 — 새로 불러온 뒤 다시 고쳐 주세요');
        else toast.error('저장하지 못했습니다', s.detail ?? '서버에 닿지 않았습니다 — 다음 변경 때 다시 저장합니다');
      }
    } else if (s.state === 'saved') lastToast.current = '';
  }, [toast]);

  const bindActions = useCallback((a: SheetEditorActions) => { actions.current = a; }, []);

  const reload = async () => {
    try {
      const res = await sheetsApi.get(doc.id);
      actions.current?.replace(res.data);
      setDoc(res.data);
      toast.info('새로 불러왔습니다', `v${res.data.version} · ${res.data.updatedBy ?? ''}`);
    } catch (e) {
      toast.error('새로 불러오지 못했습니다', formatApiError(e));
    }
  };

  const saveTitle = async () => {
    const next = (title ?? '').trim();
    setTitle(null);
    if (!next || next === doc.title) return;
    try {
      const res = await rename.mutateAsync({ id: doc.id, title: next });
      setDoc((d) => ({ ...d, title: res.title }));
    } catch (e) {
      toast.error('제목을 바꾸지 못했습니다', formatApiError(e));
    }
  };

  const doExport = async (format: 'xlsx' | 'csv') => {
    setExporting(format);
    try {
      if (actions.current && !(await actions.current.saveNow())) {
        toast.error('내보내지 못했습니다', '저장되지 않은 변경이 있어 내보내지 않았습니다 — 저장 상태를 확인해 주세요');
        return;
      }
      // csv 는 지금 보는 시트 하나 — 탭 id 를 안 보내면 서버가 첫 시트를 내보낸다
      const tab = format === 'csv' ? actions.current?.activeTab() : undefined;
      const res = await sheetsApi.exportFile(doc.id, format, tab?.id);
      const base = doc.title.replace(/[\\/:*?"<>|]+/g, '_');
      const name = tab && tab.tabCount > 1 ? `${base}-${tab.name.replace(/[\\/:*?"<>|]+/g, '_')}` : base;
      downloadBlob(`${name}.${format}`, res.data);
    } catch (e) {
      toast.error('내보내지 못했습니다', formatApiError(e));
    } finally {
      setExporting(null);
    }
  };

  const statusText = {
    saved: `저장됨 · v${status.version}`,
    dirty: '변경 있음',
    saving: '저장 중',
    error: '저장 안 됨',
    conflict: '충돌',
  }[status.state];

  return (
    <PageShell density="console" sidebar={false} className="app-h-screen flex min-h-0 flex-col gap-2">
      <PageHeader
        back={{ to: '/sheets', label: '시트' }}
        title={title === null ? (
          <button type="button" className="rounded-xl text-left hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" title="제목 바꾸기" onClick={() => setTitle(doc.title)}>
            {doc.title}
          </button>
        ) : (
          <input
            aria-label="제목"
            className={cn(fieldClass, 'h-8 w-96 text-base')}
            value={title}
            maxLength={200}
            autoFocus
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => { void saveTitle(); }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void saveTitle(); } if (e.key === 'Escape') setTitle(null); }}
          />
        )}
        titleExtra={(
          <span className="flex items-center gap-2 text-xs">
            <span
              className={cn(status.state === 'error' || status.state === 'conflict' ? 'text-status-critical' : 'text-muted-foreground')}
              title={status.detail}
              aria-live="polite"
            >
              {status.state === 'saving' && <Loader2 className="mr-1 inline h-3 w-3 animate-spin" aria-hidden />}{statusText}
            </span>
            {doc.compatWarnings.length > 0 && (
              <span className="text-status-warning" title={doc.compatWarnings.map((w) => `${w.sheet ? `[${w.sheet}] ` : ''}${w.detail} (${w.count})`).join('\n')}>
                가져올 때 빠짐 {doc.compatWarnings.length}
              </span>
            )}
          </span>
        )}
        actions={(
          <>
            {status.state === 'conflict' && (
              <button type="button" className={BTN} onClick={() => { void reload(); }}>
                <RefreshCw className="h-4 w-4" aria-hidden /> 새로 불러오기
              </button>
            )}
            <button type="button" className={BTN} onClick={() => setVersionsOpen(true)}>
              <History className="h-4 w-4" aria-hidden /> 버전
            </button>
            <button type="button" className={BTN} onClick={() => setImportOpen(true)}>
              <FileUp className="h-4 w-4" aria-hidden /> 가져오기
            </button>
            <button type="button" className={BTN} disabled={!!exporting} onClick={() => { void doExport('xlsx'); }}>
              {exporting === 'xlsx' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />} xlsx
            </button>
            <button type="button" className={BTN} disabled={!!exporting} title="지금 보는 시트를 CSV 로" onClick={() => { void doExport('csv'); }}>
              {exporting === 'csv' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />} csv
            </button>
          </>
        )}
      />
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border border-border">
        <SheetEditor doc={doc} onSave={onSave} onStatus={onStatus} bindActions={bindActions} />
      </div>

      <SheetImportDialog
        open={importOpen}
        target={{ id: doc.id, title: doc.title }}
        onClose={() => setImportOpen(false)}
        beforeImport={async () => {
          const ok = actions.current ? await actions.current.saveNow() : true;
          if (!ok) toast.error('가져오지 않았습니다', '저장되지 않은 변경이 있습니다 — 저장 상태를 먼저 확인해 주세요');
          return ok;
        }}
        onImported={(next) => {
          setImportOpen(false);
          if (next.id === doc.id) { actions.current?.replace(next); setDoc(next); } else navigate(`/sheets/${next.id}`);
        }}
      />
      <SheetVersionsDialog
        open={versionsOpen}
        docId={doc.id}
        currentVersion={status.version}
        onClose={() => setVersionsOpen(false)}
        beforeRestore={async () => {
          const ok = actions.current ? await actions.current.saveNow() : true;
          if (!ok) toast.error('되돌리지 않았습니다', '저장되지 않은 변경이 있습니다 — 저장 상태를 먼저 확인해 주세요');
          return ok;
        }}
        onRestored={(next) => { actions.current?.replace(next); setDoc(next); }}
      />
    </PageShell>
  );
}
