// 유지보수 시작 — 범위(노드 glob / 클러스터 전체) · 종료 시각(필수) · 사유(필수) · 효과.
// 상태 판정은 계속된다. 바뀌는 건 알림(억제)과 일괄 작업 대상(기본 제외)뿐이다.
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/common';
import { useStartMaintenance } from '@/hooks/useNodeHub';
import { formatApiError } from '@/lib/utils';
import type { MaintenanceScope, NodeHubRow } from '@/types';
import { matchesQuery } from './nodeHubShared';

const INPUT = 'w-full text-sm px-2.5 py-1.5 rounded-xl border border-border bg-card text-foreground focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-60';

function Field({ label, help, children }: { label: string; help?: ReactNode; children: ReactNode }) {
  return (
    <label className="block text-xs">
      <span className="text-muted-foreground">{label}</span>
      <div className="mt-1">{children}</div>
      {help && <span className="mt-1 block text-xs leading-snug text-muted-foreground">{help}</span>}
    </label>
  );
}

/** `<input type="datetime-local">` 값(로컬 시각) ↔ Date. */
function toLocalInput(d: Date): string {
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function matchCount(nodes: NodeHubRow[], target: string): string[] {
  const pats = target.split(',').map((s) => s.trim()).filter(Boolean);
  if (!pats.length) return [];
  return nodes.filter((n) => pats.some((p) => (/[*?[]/.test(p) ? matchesQuery(n, p) : n.name === p))).map((n) => n.name);
}

export function MaintenanceDialog({ open, onClose, clusterId, clusterName, nodes, initialTarget, maxHours }: {
  open: boolean;
  onClose: () => void;
  clusterId: string;
  clusterName: string;
  nodes: NodeHubRow[];
  initialTarget: string;
  maxHours: number;
}) {
  const toast = useToast();
  const start = useStartMaintenance(clusterId);
  const [scope, setScope] = useState<MaintenanceScope>('node');
  const [target, setTarget] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [reason, setReason] = useState('');
  const [suppressAlerts, setSuppressAlerts] = useState(true);
  const [excludeBulk, setExcludeBulk] = useState(true);

  useEffect(() => {
    if (!open) return;
    setScope('node');
    setTarget(initialTarget);
    setEndsAt(toLocalInput(new Date(Date.now() + 4 * 3600_000)));
    setReason('');
    setSuppressAlerts(true);
    setExcludeBulk(true);
  }, [open, initialTarget]);

  const matched = useMemo(() => (scope === 'node' ? matchCount(nodes, target) : []), [scope, nodes, target]);
  const end = endsAt ? new Date(endsAt) : null;
  const hours = end ? (end.getTime() - Date.now()) / 3600_000 : 0;
  const endError = !end || Number.isNaN(end.getTime()) ? '종료 시각을 고르세요.'
    : hours <= 0 ? '종료 시각이 이미 지났습니다.'
      : hours > maxHours ? `최대 ${maxHours}시간까지 걸 수 있습니다.` : null;
  const invalid = !reason.trim() || !!endError || (scope === 'node' && !target.trim());

  const onSave = async () => {
    if (!end) return;
    try {
      await start.mutateAsync({
        scope, target: scope === 'node' ? target.trim() : null, reason: reason.trim(),
        startsAt: null, endsAt: end.toISOString(), suppressAlerts, excludeBulk,
      });
      toast.success('유지보수를 시작했습니다', scope === 'cluster' ? `${clusterName} 전체` : `${matched.length}개 노드 일치`);
      onClose();
    } catch (e) {
      toast.error('유지보수 시작 실패', formatApiError(e));
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !start.isPending) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>유지보수 시작</DialogTitle>
          <DialogDescription>상태 점검은 계속하고, 알림과 일괄 작업 대상만 바뀐다. 종료 시각이 되면 저절로 끝난다.</DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] space-y-3 overflow-y-auto px-5 pb-3">
          <Field label="범위">
            <select className={INPUT} value={scope} onChange={(e) => setScope(e.target.value as MaintenanceScope)} aria-label="범위">
              <option value="node">노드</option>
              <option value="cluster">클러스터 전체 ({clusterName})</option>
            </select>
          </Field>
          {scope === 'node' && (
            <Field label="대상 노드" help={target.trim() ? `일치 ${matched.length}개${matched.length ? ` : ${matched.slice(0, 5).join(', ')}${matched.length > 5 ? ' …' : ''}` : ' — 지금 목록에 없는 이름도 등록은 된다'}` : '노드 이름 또는 glob, 쉼표로 여러 개 (예: lake-gpu-00[45], lake-w-1*).'}>
              <input className={`${INPUT} font-mono`} value={target} onChange={(e) => setTarget(e.target.value)}
                placeholder="lake-gpu-00[45]" aria-label="대상 노드" autoFocus />
            </Field>
          )}
          <Field label={`종료 시각 (필수 · 최대 ${maxHours}시간)`} help={endError ?? undefined}>
            <input type="datetime-local" className={INPUT} value={endsAt} onChange={(e) => setEndsAt(e.target.value)} aria-label="종료 시각" />
          </Field>
          <Field label="사유 (필수)" help="감사 로그와 노드 상세에 그대로 남는다.">
            <textarea className={`${INPUT} min-h-[64px]`} value={reason} onChange={(e) => setReason(e.target.value)}
              placeholder="GPU 보드 교체 · 벤더 작업" aria-label="사유" maxLength={2000} />
          </Field>
          <fieldset className="space-y-2 rounded-md border border-border p-3 text-sm">
            <legend className="px-1 text-xs text-muted-foreground">적용할 효과</legend>
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-0.5" checked={suppressAlerts} onChange={(e) => setSuppressAlerts(e.target.checked)} />
              <span>알림 억제 <span className="text-xs text-muted-foreground">— 알람은 인박스에 남고 개인 알림·채널 전송만 멈춘다</span></span>
            </label>
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-0.5" checked={excludeBulk} onChange={(e) => setExcludeBulk(e.target.checked)} />
              <span>일괄 작업 대상에서 기본 제외 <span className="text-xs text-muted-foreground">— 작업 화면에서 다시 넣을 수 있다</span></span>
            </label>
          </fieldset>
        </div>
        <DialogFooter>
          <Button variant="outline" className="rounded-xl" onClick={onClose} disabled={start.isPending}>취소</Button>
          <Button className="rounded-xl" onClick={() => { void onSave(); }} disabled={invalid || start.isPending}>
            {start.isPending ? '시작하는 중…' : '유지보수 시작'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
