// 버전 — 저장할 때마다 남는 직전 내용(최근 50개). 되돌리면 현재 내용도 새 버전으로 남는다.
// 「비교」 — 그 버전 → 현재 내용의 셀 단위 차이(시트형 표).
import { useEffect, useState } from 'react';
import { ArrowLeft, Loader2 } from 'lucide-react';
import type { SheetCellValue, SheetDiff, SheetDoc, SheetVersionItem } from '@/types';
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
  const [diff, setDiff] = useState<SheetDiff | null>(null);
  const [diffing, setDiffing] = useState<number | null>(null);

  const compare = async (v: number) => {
    setDiffing(v);
    try {
      setDiff((await sheetsApi.diff(docId, v)).data);
    } catch (e) {
      toast.error(`v${v} 와 비교하지 못했습니다`, formatApiError(e));
    } finally {
      setDiffing(null);
    }
  };

  useEffect(() => {
    if (!open) return;
    setItems(null);
    setDiff(null);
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
      <DialogContent className={diff ? 'max-w-3xl' : 'max-w-lg'}>
        <DialogHeader>
          <DialogTitle>{diff ? `v${diff.from} → v${diff.to}` : '버전'}</DialogTitle>
          <DialogDescription>
            {diff
              ? `추가 ${diff.counts.added} · 삭제 ${diff.counts.removed} · 변경 ${diff.counts.changed} · 서식 ${diff.counts.style}${diff.truncated ? ` · 앞 ${diff.changes.length.toLocaleString()}건만` : ''}`
              : `현재 v${currentVersion}`}
          </DialogDescription>
        </DialogHeader>
        {diff ? <DiffTable diff={diff} onBack={() => setDiff(null)} /> : items === null ? (
          <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="읽는 중" /></div>
        ) : items.length === 0 ? (
          <EmptyState title="저장된 이전 버전 없음" />
        ) : (
          <div className="max-h-[50vh] overflow-auto rounded-xl border border-border">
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
                    <td className="flex justify-end gap-1 px-3 py-1.5">
                      <button
                        type="button"
                        disabled={diffing !== null}
                        className="inline-flex h-7 items-center gap-1 rounded-xl border border-border px-2 text-xs hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                        title="이 버전 → 현재 내용 셀 단위 비교"
                        onClick={() => { void compare(v.version); }}
                      >
                        {diffing === v.version && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />} 비교
                      </button>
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

const KIND: Record<SheetDiff['changes'][number]['kind'], { label: string; cls: string }> = {
  added: { label: '추가', cls: 'text-foreground' },
  removed: { label: '삭제', cls: 'text-status-critical' },
  changed: { label: '변경', cls: 'text-status-warning' },
  style: { label: '서식', cls: 'text-muted-foreground' },
};
const show = (v: SheetCellValue | null) => (v === null || v === undefined ? '' : String(v));

function DiffTable({ diff, onBack }: { diff: SheetDiff; onBack: () => void }) {
  return (
    <div className="flex flex-col gap-2">
      <button type="button" onClick={onBack}
        className="inline-flex h-7 w-fit items-center gap-1 rounded-xl px-2 text-xs text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> 버전 목록
      </button>
      {diff.sheets.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {diff.sheets.map((x) => `${x.sheet} 시트 ${x.kind === 'added' ? '추가' : '삭제'}`).join(' · ')}
        </p>
      )}
      {diff.changes.length === 0 ? <EmptyState title="셀 변경 없음" /> : (
        <div className="max-h-[55vh] overflow-auto rounded-xl border border-border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-card">
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="px-3 py-1.5 font-medium">시트</th>
                <th className="px-3 py-1.5 font-medium">셀</th>
                <th className="px-3 py-1.5 font-medium">구분</th>
                <th className="px-3 py-1.5 font-medium">이전</th>
                <th className="px-3 py-1.5 font-medium">이후</th>
              </tr>
            </thead>
            <tbody>
              {diff.changes.map((c) => (
                <tr key={`${c.sheet}!${c.addr}`} className="border-b border-border last:border-b-0">
                  <td className="px-3 py-1 text-muted-foreground">{c.sheet}</td>
                  <td className="px-3 py-1 tabular-nums">{c.addr}</td>
                  <td className={`px-3 py-1 text-xs ${KIND[c.kind].cls}`}>{KIND[c.kind].label}</td>
                  <td className="max-w-[220px] truncate px-3 py-1 text-muted-foreground line-through" title={show(c.before)}>{show(c.before)}</td>
                  <td className="max-w-[220px] truncate px-3 py-1" title={show(c.after)}>{show(c.after)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
