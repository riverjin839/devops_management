// 차트 편집(관리자) — 차트는 코드가 아니라 AppSetting `manager.charts` 의 PromQL 이다(UI-First).
// `$cluster` = 클러스터 이름, `$w` = 시간창에 맞춘 rate 창. 클러스터마다 그 클러스터의 Prometheus 로 질의한다.
import { useEffect, useState } from 'react';
import { Plus, RotateCcw, Trash2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/components/common';
import { formatApiError } from '@/lib/utils';
import { useManagerSettings, useSaveManagerSettings } from '@/hooks/useManager';
import type { ManagerChartDef } from '@/types';
import { BTN, BTN_PRIMARY } from './shared';

const INPUT = 'h-8 w-full rounded-xl border border-border bg-card px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function ManagerChartSettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const { data } = useManagerSettings(open);
  const save = useSaveManagerSettings();
  const [rows, setRows] = useState<ManagerChartDef[] | null>(null);

  useEffect(() => {
    if (open && data && rows === null) setRows(data.charts);
  }, [open, data, rows]);

  const patch = (i: number, p: Partial<ManagerChartDef>) => setRows((r) => r && r.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const onSave = async () => {
    if (!rows) return;
    try {
      await save.mutateAsync(rows.map((r) => ({ ...r, key: r.key || r.title })));
      toast.success('차트 저장됨');
      onClose();
    } catch (e) {
      toast.error('저장 실패', formatApiError(e));
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !save.isPending) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>차트 편집</DialogTitle>
          <DialogDescription>PromQL 안의 $cluster 는 클러스터 이름, $w 는 시간 범위에 맞춘 rate 창으로 바뀐다.</DialogDescription>
        </DialogHeader>
        <div className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto pr-1">
          {(rows ?? []).map((r, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_72px_72px_32px] gap-2 rounded-md border border-border p-2">
              <input className={INPUT} value={r.title} onChange={(e) => patch(i, { title: e.target.value })} placeholder="제목" aria-label={`차트 ${i + 1} 제목`} />
              <input className={INPUT} value={r.unit} onChange={(e) => patch(i, { unit: e.target.value })} placeholder="단위" aria-label={`차트 ${i + 1} 단위`} />
              <input className={INPUT} value={r.max ?? ''} inputMode="decimal" placeholder="최대"
                onChange={(e) => patch(i, { max: e.target.value === '' ? null : Number(e.target.value) || null })} aria-label={`차트 ${i + 1} 최대값`} />
              <button type="button" className="grid h-8 w-8 place-items-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-status-critical focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => setRows((x) => x && x.filter((_, j) => j !== i))} title="차트 삭제" aria-label={`차트 ${i + 1} 삭제`}>
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
              <textarea className="col-span-4 min-h-[56px] rounded-xl border border-border bg-card px-2.5 py-1.5 font-mono text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={r.promql} onChange={(e) => patch(i, { promql: e.target.value })} aria-label={`차트 ${i + 1} PromQL`} spellCheck={false} />
            </div>
          ))}
        </div>
        <DialogFooter className="sm:justify-between">
          <div className="flex gap-2">
            <button type="button" className={BTN} disabled={!rows || rows.length >= 12}
              onClick={() => setRows((x) => [...(x ?? []), { key: '', title: '', unit: '', max: null, promql: '' }])}>
              <Plus className="h-4 w-4" aria-hidden="true" />추가
            </button>
            <button type="button" className={BTN} disabled={!data} onClick={() => data && setRows(data.defaults)}>
              <RotateCcw className="h-4 w-4" aria-hidden="true" />기본값
            </button>
          </div>
          <div className="flex gap-2">
            <button type="button" className={BTN} onClick={onClose} disabled={save.isPending}>취소</button>
            <button type="button" className={BTN_PRIMARY} onClick={() => void onSave()}
              disabled={!rows || save.isPending || rows.some((r) => !r.title.trim() || !r.promql.trim())}>저장</button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
