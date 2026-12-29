import type { ReactNode } from 'react';
import { BusyLabel } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { fieldClass } from '@/components/ui/input';
import { BTN, BTN_PRIMARY } from '@/components/manager/shared';
import { cn } from '@/lib/utils';

export const INPUT = cn(fieldClass, 'h-8 w-full px-2 text-sm');

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block min-w-0 text-sm">
      <span className="mb-1 block font-semibold" title={hint}>{label}</span>
      {children}
    </label>
  );
}

/** 입력 대화상자 틀 — 처리 중에는 닫히지 않는다. */
export function FormDialog({ title, ok, busy, disabled, onSubmit, onClose, wide, children }: {
  title: string; ok: string; busy: boolean; disabled?: boolean; onSubmit: () => void; onClose: () => void; wide?: boolean; children: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className={wide ? 'max-w-2xl' : 'max-w-lg'}>
        <form onSubmit={(e) => { e.preventDefault(); if (!busy && !disabled) onSubmit(); }}>
          <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
          <div className="flex flex-col gap-3 px-5 pb-4">{children}</div>
          <DialogFooter className="justify-end">
            <button type="button" className={BTN} onClick={onClose} disabled={busy}>취소</button>
            <button type="submit" className={BTN_PRIMARY} disabled={busy || disabled} aria-busy={busy}><BusyLabel busy={busy}>{ok}</BusyLabel></button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
