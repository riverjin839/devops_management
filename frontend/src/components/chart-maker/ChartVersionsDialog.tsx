// 버전 — 저장할 때마다 남는 스펙(차트당 최근 100개). 불러오면 편집 중 내용이 그 버전으로 바뀌고, 저장하면 새 버전이 된다.
import { useState } from 'react';
import type { ChartMakerVersion, ChartMakerVersionItem } from '@/types';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { EmptyState, useToast } from '@/components/common';
import { chartMakerApi } from '@/services/api';
import { formatApiError, formatDateTime } from '@/lib/utils';

interface Props {
  open: boolean;
  chartId: string;
  currentVersion: number;
  versions: ChartMakerVersionItem[];
  onClose: () => void;
  onLoad: (v: ChartMakerVersion) => void;
}

const BTN = 'h-7 rounded-xl border border-border bg-card px-2 text-xs text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';

export function ChartVersionsDialog({ open, chartId, currentVersion, versions, onClose, onLoad }: Props) {
  const toast = useToast();
  const [busy, setBusy] = useState<number | null>(null);

  const load = async (v: number) => {
    setBusy(v);
    try {
      onLoad(await chartMakerApi.version(chartId, v));
      onClose();
    } catch (e) {
      toast.error(`v${v} 를 읽지 못했습니다`, formatApiError(e));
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
        {versions.length === 0 ? <EmptyState title="저장된 버전 없음" /> : (
          <div className="max-h-[50vh] overflow-auto rounded-md border border-border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="px-3 py-2 font-medium">버전</th>
                  <th className="px-3 py-2 font-medium">메모</th>
                  <th className="px-3 py-2 font-medium">저장</th>
                  <th className="px-3 py-2" aria-label="행 동작" />
                </tr>
              </thead>
              <tbody>
                {versions.map((v) => (
                  <tr key={v.version} className="border-b border-border last:border-b-0">
                    <td className="px-3 py-2 tabular-nums">v{v.version}</td>
                    <td className="max-w-[200px] truncate px-3 py-2" title={v.message ?? undefined}>{v.message || <span className="text-muted-foreground">—</span>}</td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{v.author ?? '—'} · {v.createdAt ? formatDateTime(v.createdAt) : '—'}</td>
                    <td className="px-3 py-2 text-right">
                      <button type="button" className={BTN} disabled={busy !== null || v.version === currentVersion} onClick={() => { void load(v.version); }}>
                        {v.version === currentVersion ? '현재' : '불러오기'}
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
