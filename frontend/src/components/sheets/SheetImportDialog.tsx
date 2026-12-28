// xlsx·csv 가져오기 — 파일 → 미리보기(호환 보고서) → 가져오기. 실행 로그 없음, 실패는 오류 토스트.
import { SHEET_TH } from '@/components/ui/sheet';
import { useRef, useState } from 'react';
import { FileSpreadsheet, Loader2 } from 'lucide-react';
import type { SheetDoc, SheetImportReport } from '@/types';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/components/common';
import { sheetsApi } from '@/services/api';
import { formatApiError, cn, formatNumber } from '@/lib/utils';
import { fieldClass } from '@/components/ui/input';

const KIND_LABEL: Record<string, string> = {
  chart: '차트', chartsheet: '차트 시트', image: '그림', pivot: '피벗 표', conditional_format: '조건부 서식',
  data_validation: '데이터 유효성', comment: '메모', theme_color: '테마 색', auto_filter: '자동 필터',
  macro: '매크로', defined_names: '이름 정의', too_many_sheets: '시트 수 초과', freeze: '틀 고정',
};

const BTN = 'inline-flex h-8 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-sm text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
const BTN_PRIMARY = 'inline-flex h-8 items-center gap-1.5 rounded-xl bg-primary px-3 text-sm text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';

interface Props {
  open: boolean;
  onClose: () => void;
  /** 편집기에서 열면 「이 문서 내용 바꾸기」를 고를 수 있다 */
  target?: { id: string; title: string };
  onImported: (doc: SheetDoc) => void;
  /** 가져오기 직전 — 편집기의 저장 안 된 변경을 먼저 저장한다. false 면 가져오지 않는다(사유 토스트는 호출부). */
  beforeImport?: () => Promise<boolean>;
}

export function SheetImportDialog({ open, onClose, target, onImported, beforeImport }: Props) {
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [mode, setMode] = useState<'new' | 'replace'>('new');
  const [report, setReport] = useState<SheetImportReport | null>(null);
  const [busy, setBusy] = useState<'preview' | 'import' | null>(null);

  const reset = () => { setFile(null); setTitle(''); setReport(null); setMode('new'); setBusy(null); };
  const close = () => { if (busy) return; reset(); onClose(); };

  const pick = async (f: File | null) => {
    setFile(f);
    setReport(null);
    if (!f) return;
    setTitle(f.name.replace(/\.(xlsx|xlsm|csv|tsv|txt)$/i, ''));
    setBusy('preview');
    try {
      const res = await sheetsApi.importFile(f, { dryRun: true });
      setReport(res.data.report);
    } catch (e) {
      toast.error('파일을 읽지 못했습니다', formatApiError(e));
      setFile(null);
    } finally {
      setBusy(null);
    }
  };

  const run = async () => {
    if (!file) return;
    setBusy('import');
    try {
      if (beforeImport && !(await beforeImport())) { setBusy(null); return; }
      const res = await sheetsApi.importFile(file, {
        dryRun: false,
        title: mode === 'new' ? title.trim() || undefined : undefined,
        targetId: mode === 'replace' ? target?.id : undefined,
      });
      if (!res.data.doc) throw new Error('서버가 만든 문서를 돌려주지 않았습니다');
      const w = res.data.report.warnings.length;
      toast.success('가져왔습니다', `${res.data.report.stats.cells.toLocaleString()}칸${w ? ` · 빠진 기능 ${w}종` : ''}`);
      const doc = res.data.doc;
      reset();
      onImported(doc);
    } catch (e) {
      toast.error('가져오지 못했습니다', formatApiError(e));
      setBusy(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) close(); }}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>가져오기</DialogTitle>
          <DialogDescription>.xlsx · .xlsm · .csv</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <button type="button" className={BTN} disabled={!!busy} onClick={() => fileRef.current?.click()}>
              <FileSpreadsheet className="h-4 w-4" aria-hidden /> 파일 선택
            </button>
            <span className="min-w-0 truncate text-sm text-muted-foreground">{file ? file.name : '선택한 파일 없음'}</span>
            {busy === 'preview' && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="읽는 중" />}
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xlsm,.csv,.tsv,.txt"
              className="sr-only"
              aria-label="가져올 파일"
              onChange={(e) => { void pick(e.target.files?.[0] ?? null); e.target.value = ''; }}
            />
          </div>

          {target && (
            <fieldset className="flex items-center gap-4 text-sm">
              <legend className="sr-only">대상</legend>
              <label className="inline-flex items-center gap-1.5">
                <input type="radio" name="sheet-import-target" checked={mode === 'new'} onChange={() => setMode('new')} /> 새 문서
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input type="radio" name="sheet-import-target" checked={mode === 'replace'} onChange={() => setMode('replace')} /> 이 문서 내용 바꾸기
              </label>
            </fieldset>
          )}

          {mode === 'new' && (
            <label className="block text-sm">
              <span className="mb-1 block text-xs text-muted-foreground">제목</span>
              <input className={cn(fieldClass, 'w-full')} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
            </label>
          )}

          {report && (
            <div className="overflow-hidden rounded-xl border border-border">
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className={SHEET_TH}>시트</th>
                    <th className={cn(SHEET_TH, 'text-right')}>셀</th>
                    <th className={cn(SHEET_TH, 'text-right')}>수식</th>
                    <th className={cn(SHEET_TH, 'text-right')}>병합</th>
                  </tr>
                </thead>
                <tbody>
                  {report.sheets.map((s) => (
                    <tr key={s.name} className="border-b border-border last:border-b-0">
                      <td className="px-3 py-1.5">{s.name}{s.hidden && <span className="ml-1.5 text-xs text-muted-foreground">숨김</span>}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{s.cells.toLocaleString()}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{s.formulas.toLocaleString()}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{s.merges.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {(report.preserved || (report.names ?? 0) > 0) && (
                <p className="border-t border-border px-3 py-1.5 text-xs text-muted-foreground">
                  {[
                    (report.names ?? 0) > 0 && `정의된 이름 ${formatNumber(report.names)}개`,
                    report.preserved?.vba && '매크로(VBA) 원본 보관 — 실행하지 않음',
                    report.preserved?.sheets && Object.values(report.preserved.sheets).some((x) => x.charts || x.images)
                      && `차트 ${formatNumber(Object.values(report.preserved.sheets).reduce((a, x) => a + x.charts, 0))}·그림 ${formatNumber(Object.values(report.preserved.sheets).reduce((a, x) => a + x.images, 0))} 원본 보관 — 내보낼 때 되살림`,
                  ].filter(Boolean).join(' · ')}
                </p>
              )}
              {report.warnings.length > 0 && (
                <table className="w-full border-t border-border text-sm">
                  <caption className="px-3 pt-2 text-left text-xs text-muted-foreground">빠지는 것</caption>
                  <tbody>
                    {report.warnings.map((w, i) => (
                      <tr key={`${w.kind}-${w.sheet}-${i}`} className="border-b border-border last:border-b-0">
                        <td className="px-3 py-1.5 text-status-warning">{KIND_LABEL[w.kind] ?? w.kind}</td>
                        <td className="px-3 py-1.5 text-muted-foreground">{w.sheet ?? '전체'}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{w.count.toLocaleString()}</td>
                        <td className="px-3 py-1.5 text-xs text-muted-foreground">{w.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          <button type="button" className={BTN} disabled={busy === 'import'} onClick={close}>취소</button>
          <button type="button" className={BTN_PRIMARY} disabled={!report || !!busy || (mode === 'new' && !title.trim())} onClick={() => { void run(); }}>
            {busy === 'import' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} 가져오기
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
