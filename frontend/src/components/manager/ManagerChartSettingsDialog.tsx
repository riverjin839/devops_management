// 차트 편집(관리자) — 차트는 코드가 아니라 AppSetting `manager.charts` 의 PromQL 이다(UI-First).
// 범위별 목록: 클러스터(홈 — `$cluster`) · 앱 서비스(상세 — `$ns`·`$pods`) · 노드 OS(상세 — `$cluster`). `$w` = rate 창.
// 클러스터마다 그 클러스터의 Prometheus 로 질의한다. Grafana 공유 패널 차트(홈 「+ 차트 추가」에서 만든다)는
// 여기서 제목·단위·최대·순서·삭제만 바꾼다 — 패널 정보는 그대로 보낸다.
import { useEffect, useState } from 'react';
import { BusyLabel } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Plus, RotateCcw, Trash2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/components/common';
import { formatApiError } from '@/lib/utils';
import { useManagerSettings, useSaveManagerSettings } from '@/hooks/useManager';
import type { ManagerChartDef, ManagerChartScope, ManagerChartSettings } from '@/types';
import { BTN, BTN_PRIMARY } from './shared';

import { fieldClass } from '@/components/ui/input';
const INPUT = cn(fieldClass, 'h-8 w-full px-2.5 text-sm');

type Field = 'charts' | 'appCharts' | 'osCharts';
const SCOPES: { scope: ManagerChartScope; field: Field; defaults: keyof ManagerChartSettings; label: string; help: string }[] = [
  { scope: 'cluster', field: 'charts', defaults: 'defaults', label: '클러스터', help: '홈 차트 — $cluster 는 클러스터 이름, $w 는 시간 범위에 맞춘 rate 창.' },
  { scope: 'app', field: 'appCharts', defaults: 'appDefaults', label: '앱 서비스', help: '앱 서비스 상세 — $ns 는 네임스페이스, $pods 는 앱 워크로드 파드 이름 정규식, $w 는 rate 창.' },
  { scope: 'os', field: 'osCharts', defaults: 'osDefaults', label: '노드 OS', help: '노드 OS 상세 — $cluster 는 클러스터 이름, $w 는 rate 창.' },
];

export function ManagerChartSettingsDialog({ open, onClose, scope: initial = 'cluster' }: {
  open: boolean; onClose: () => void; scope?: ManagerChartScope;
}) {
  const toast = useToast();
  const { data } = useManagerSettings(open);
  const save = useSaveManagerSettings();
  const [scope, setScope] = useState<ManagerChartScope>(initial);
  const [edits, setEdits] = useState<Partial<Record<Field, ManagerChartDef[]>>>({});
  const meta = SCOPES.find((x) => x.scope === scope)!;
  const rows: ManagerChartDef[] | null = edits[meta.field] ?? (data ? data[meta.field] : null);
  const setRows = (fn: (r: ManagerChartDef[] | null) => ManagerChartDef[] | null) =>
    setEdits((e) => ({ ...e, [meta.field]: fn(e[meta.field] ?? (data ? data[meta.field] : null)) ?? [] }));

  useEffect(() => { if (open) setScope(initial); }, [open, initial]);

  const patch = (i: number, p: Partial<ManagerChartDef>) => setRows((r) => r && r.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const onSave = async () => {
    const body = Object.fromEntries(Object.entries(edits).map(([f, list]) => [f, (list ?? []).map((r) => ({ ...r, key: r.key || r.title }))]));
    if (!Object.keys(body).length) { onClose(); return; }
    try {
      await save.mutateAsync(body);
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
          <DialogDescription>{meta.help}</DialogDescription>
        </DialogHeader>
        <div role="tablist" aria-label="차트 범위" className="mx-5 flex gap-1 border-b border-border">
          {SCOPES.map((x) => (
            <button key={x.scope} type="button" role="tab" aria-selected={scope === x.scope} onClick={() => setScope(x.scope)}
              className={cn('-mb-px border-b-2 px-3 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                scope === x.scope ? 'border-primary font-semibold text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
              {x.label}{edits[x.field] ? ' ·' : ''}
            </button>
          ))}
        </div>
        <div className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto px-5 py-1">
          {(rows ?? []).map((r, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_72px_72px_32px] gap-2 rounded-xl border border-border p-2">
              <input className={INPUT} value={r.title} onChange={(e) => patch(i, { title: e.target.value })} placeholder="제목" aria-label={`차트 ${i + 1} 제목`} />
              <input className={INPUT} value={r.unit} onChange={(e) => patch(i, { unit: e.target.value })} placeholder="단위" aria-label={`차트 ${i + 1} 단위`} />
              <input className={INPUT} value={r.max ?? ''} inputMode="decimal" placeholder="최대"
                onChange={(e) => patch(i, { max: e.target.value === '' ? null : Number(e.target.value) || null })} aria-label={`차트 ${i + 1} 최대값`} />
              <button type="button" className="grid h-8 w-8 place-items-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-status-critical focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => setRows((x) => x && x.filter((_, j) => j !== i))} title="차트 삭제" aria-label={`차트 ${i + 1} 삭제`}>
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
              {r.source === 'grafana' && r.grafana ? (
                <div className="col-span-4 truncate px-1 text-xs text-muted-foreground" title={`${r.grafana.base}/d/${r.grafana.uid}`}>
                  Grafana 패널 {r.grafana.panelId} · {r.grafana.mode === 'live' ? '실시간' : '임베드'} · {r.grafana.base.replace(/^https?:\/\//, '')}/d/{r.grafana.uid}
                </div>
              ) : (
                <textarea className={cn(fieldClass, 'col-span-4 min-h-[56px] px-2.5 py-1.5 font-mono text-xs')}
                  value={r.promql ?? ''} onChange={(e) => patch(i, { promql: e.target.value })} aria-label={`차트 ${i + 1} PromQL`} spellCheck={false} />
              )}
            </div>
          ))}
        </div>
        <DialogFooter className="sm:justify-between">
          <div className="flex gap-2">
            <button type="button" className={BTN} disabled={!rows || rows.length >= 12}
              onClick={() => setRows((x) => [...(x ?? []), { key: '', title: '', unit: '', max: null, promql: '' }])}>
              <Plus className="h-4 w-4" aria-hidden="true" />추가
            </button>
            <button type="button" className={BTN} disabled={!data} onClick={() => data && setRows(() => data[meta.defaults] as ManagerChartDef[])}>
              <RotateCcw className="h-4 w-4" aria-hidden="true" />기본값
            </button>
          </div>
          <div className="flex gap-2">
            <button type="button" className={BTN} onClick={onClose} disabled={save.isPending}>취소</button>
            <button type="button" className={BTN_PRIMARY} onClick={() => void onSave()}
              disabled={save.isPending || Object.values(edits).some((l) => (l ?? []).some((r) => !r.title.trim() || (r.source !== 'grafana' && !(r.promql ?? '').trim())))} aria-busy={save.isPending}><BusyLabel busy={save.isPending}>저장</BusyLabel></button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
