// 이미지 파일 설정(admin) — 레지스트리마다 대신 쓸 주소·계정·CA 와 크기 상한(AppSetting `image_files.settings`).
import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { ErrorState, LoadingState, SwitchToggle, useToast } from '@/components/common';
import { BTN, BTN_ICON, BTN_PRIMARY, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { BusyLabel } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { fieldClass } from '@/components/ui/input';
import { useImageFilesSettings, useSaveImageFilesSettings } from '@/hooks/useImageFiles';
import { cn, formatApiError } from '@/lib/utils';
import type { ImageFilesSettings, ImageRegistryInput } from '@/types';

const INPUT = cn(fieldClass, 'h-8 w-full px-2 text-sm');
type Row = ImageRegistryInput & { hasPassword: boolean };
const EMPTY: Row = { host: '', url: '', user: '', password: '', verifyTls: true, caCert: '', hasPassword: false };

export function ImageFilesSettingsDialog({ onClose }: { onClose: () => void }) {
  const q = useImageFilesSettings();
  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>이미지 파일 설정</DialogTitle>
          <DialogDescription className="sr-only">레지스트리 주소·계정과 크기 상한</DialogDescription>
        </DialogHeader>
        {q.isLoading ? <LoadingState compact />
          : q.isError || !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} />
          : <Form initial={q.data} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function Form({ initial, onClose }: { initial: ImageFilesSettings; onClose: () => void }) {
  const toast = useToast();
  const save = useSaveImageFilesSettings();
  const [imageMb, setImageMb] = useState(initial.maxImageMb);
  const [fileMb, setFileMb] = useState(initial.maxFileMb);
  const [rows, setRows] = useState<Row[]>(initial.registries.map((r) => ({ ...r, password: '' })));
  const [at, setAt] = useState(0);
  const row = rows[at];
  const set = (patch: Partial<Row>) => setRows((all) => all.map((r, i) => (i === at ? { ...r, ...patch } : r)));

  const submit = () => save.mutate(
    { maxImageMb: imageMb, maxFileMb: fileMb, registries: rows.map(({ hasPassword: _, ...r }) => r) },
    { onSuccess: onClose, onError: (e) => toast.error('이미지 파일 설정 저장 실패', formatApiError(e)) },
  );

  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div className="space-y-4 px-5 pb-3 text-sm">
        <div className="grid grid-cols-2 gap-3">
          <Field label="이미지 상한(MB)" help="압축된 크기 기준. 넘으면 열지 않습니다.">
            <input type="number" required min={10} max={50000} className={INPUT} value={imageMb} onChange={(e) => setImageMb(Number(e.target.value))} />
          </Field>
          <Field label="받기 상한(MB)" help="파일 하나를 내려받을 수 있는 크기">
            <input type="number" required min={1} max={500} className={INPUT} value={fileMb} onChange={(e) => setFileMb(Number(e.target.value))} />
          </Field>
        </div>
        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="font-semibold" title="적지 않은 레지스트리는 이미지 이름의 주소로 바로 가고, 파드의 imagePullSecret 을 씁니다.">레지스트리</span>
            <button type="button" className={BTN} onClick={() => { setRows([...rows, EMPTY]); setAt(rows.length); }}>
              <Plus className="h-3.5 w-3.5" aria-hidden /> 추가
            </button>
          </div>
          {rows.length > 0 && (
            <div className="max-h-48 overflow-auto">
              <table className="w-full">
                <thead><tr><th className={SHEET_TH}>원본</th><th className={SHEET_TH}>주소</th><th className={SHEET_TH}>계정</th><th className={cn(SHEET_TH, 'w-10')}><span className="sr-only">삭제</span></th></tr></thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i} className={cn('cursor-pointer', i === at && 'bg-row-hover')} onClick={() => setAt(i)}>
                      <td className={SHEET_TD}><button type="button" className="text-primary hover:underline" aria-pressed={i === at}>{r.host || '새 레지스트리'}</button></td>
                      <td className={cn(SHEET_TD, 'break-all text-muted-foreground')}>{r.url || '원본'}</td>
                      <td className={cn(SHEET_TD, 'text-muted-foreground')}>{r.user || '—'}</td>
                      <td className={SHEET_TD}>
                        <button type="button" className={BTN_ICON} aria-label={`${r.host || '새 레지스트리'} 삭제`} title="삭제"
                          onClick={(e) => { e.stopPropagation(); setRows(rows.filter((_, j) => j !== i)); setAt(0); }}>
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        {row && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="원본" help="이미지 이름의 앞부분 — docker.io, registry.example.com:5000">
              <input required className={INPUT} value={row.host} onChange={(e) => set({ host: e.target.value })} placeholder="docker.io" />
            </Field>
            <Field label="주소" help="미러나 Nexus 로 대신 읽을 때만. 비우면 원본에서 읽습니다.">
              <input className={INPUT} value={row.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://nexus.example.com/docker-hub" />
            </Field>
            <Field label="계정" help="비우면 파드의 imagePullSecret 을 씁니다. 주소를 바꿔 읽을 때는 파드의 계정을 보내지 않습니다.">
              <input className={INPUT} autoComplete="off" value={row.user} onChange={(e) => set({ user: e.target.value })} />
            </Field>
            <Field label="암호">
              <input type="password" className={INPUT} autoComplete="new-password" value={row.password} placeholder={row.hasPassword ? '저장됨' : ''}
                onChange={(e) => set({ password: e.target.value })} />
            </Field>
            <div className="col-span-2">
              <SwitchToggle label="인증서 검증" checked={row.verifyTls} onChange={(v) => set({ verifyTls: v })} />
            </div>
            <div className="col-span-2">
              <Field label="CA 인증서" help="사설 인증서를 쓰는 레지스트리만. PEM 전체를 붙여 넣습니다.">
                <textarea className={cn(fieldClass, 'h-20 w-full p-2 font-mono text-xs')} spellCheck={false} value={row.caCert} onChange={(e) => set({ caCert: e.target.value })} />
              </Field>
            </div>
          </div>
        )}
      </div>
      <DialogFooter className="justify-end">
        <button type="button" className={BTN} onClick={onClose}>닫기</button>
        <button type="submit" className={BTN_PRIMARY} disabled={save.isPending} aria-busy={save.isPending}><BusyLabel busy={save.isPending}>저장</BusyLabel></button>
      </DialogFooter>
    </form>
  );
}

function Field({ label, help, children }: { label: string; help?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs text-muted-foreground" title={help}>{label}</span>
      {children}
    </label>
  );
}
