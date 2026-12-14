// 버전 — 저장할 때마다 남는 직전 내용(최근 50개). 되돌리면 현재 내용도 새 버전으로 남는다.
import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { SheetDoc, SheetVersionItem } from '@/types';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { EmptyState, useToast } from '@/components/common';
import { sheetsApi } from '@/services/api';
import { formatApiError, formatDateTime } from '@/lib/utils';

interface Props {
  open: boolean;
  docId: string;
  currentVersion: number;
  onClose: () => void;
  /** 되돌리기 전에 저장 안 한 변경을 먼저 저장한다 — 실패하면 false */
  beforeRestore: () => Promise<boolean>;
  onRestored: (doc: SheetDoc) => void;
}

export function SheetVersionsDialog({ open, docId, currentVersion, onClose, beforeRestore, onRestored }: Props) {
  const toast = useToast();
  const [items, setItems] = useState<SheetVersionItem[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    setItems(null);
    sheetsApi.versions(docId)
      .then((r) => setItems(r.data))
      .catch((e) => { toast.error('버전 목록을 읽지 못했습니다', formatApiError(e)); setItems([]); });
  }, [open, docId, currentVersion, toast]);

  const restore = async (v: number) => {
    setBusy(v);
    try {
      if (!(await beforeRestore())) return;
      const res = await sheetsApi.restore(docId, v);
      toast.success(`v${v} 로 되돌렸습니다`, `현재 v${res.data.version}`);
      onRestored(res.data);
      onClose();
    } catch (e) {
      toast.error(`v${v} 로 되돌리지 못했습니다`, formatApiError(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && busy === null) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>버전</DialogTitle>
          <DialogDescription>현재 v{currentVersion}</DialogDescription>
        </DialogHeader>
        {items === null ? (
          <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="읽는 중" /></div>
        ) : items.length === 0 ? (
          <EmptyState title="저장된 이전 버전 없음" />
        ) : (
          <div className="max-h-[50vh] overflow-auto rounded-md border border-border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="px-3 py-1.5 font-medium">버전</th>
                  <th className="px-3 py-1.5 font-medium">저장한 사람</th>
                  <th className="px-3 py-1.5 font-medium">시각</th>
                  <th className="px-3 py-1.5" aria-label="동작" />
                </tr>
              </thead>
              <tbody>
                {items.map((v) => (
                  <tr key={v.version} className="border-b border-border last:border-b-0">
                    <td className="px-3 py-1.5 tabular-nums">v{v.version}</td>
                    <td className="px-3 py-1.5">{v.author ?? '-'}</td>
                    <td className="px-3 py-1.5 text-muted-foreground">{v.createdAt ? formatDateTime(v.createdAt) : '-'}</td>
                    <td className="px-3 py-1.5 text-right">
                      <button
                        type="button"
                        disabled={busy !== null}
                        className="inline-flex h-7 items-center gap-1 rounded-xl border border-border px-2 text-xs hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                        onClick={() => { void restore(v.version); }}
                      >
                        {busy === v.version && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />} 되돌리기
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
