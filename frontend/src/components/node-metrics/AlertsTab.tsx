// 노드 메트릭 ▸ 알림 — 노드 상태를 정하는 규칙과 알림 발송. 모든 클러스터가 함께 쓴다.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Save } from 'lucide-react';
import { BusyLabel } from '@/components/ui/button';
import type { NodeAlertRule, NodeAlertSettings } from '@/types';
import { useNodeAlertSettings, useSaveNodeAlertSettings } from '@/hooks/useNodeMetrics';
import { cn, formatApiError } from '@/lib/utils';
import { InfoHint, LoadingState, SwitchToggle, useToast } from '@/components/common';
import { ErrorState } from '@/components/common/EmptyState';
import { MacCard } from '@/components/ui/MacCard';
import { BTN, BTN_PRIMARY, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { INPUT, LABEL } from '@/components/k8s-inspector/inspectorMeta';
import { ADMIN_HINT } from './EditorBar';

const ROLES = [['admin', '관리자'], ['operator', '운영자'], ['viewer', '조회자']] as const;

export function AlertsTab({ isAdmin, onMetrics }: { isAdmin: boolean; onMetrics: () => void }) {
  const q = useNodeAlertSettings();
  if (q.isLoading) return <LoadingState />;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return <AlertForm saved={q.data} isAdmin={isAdmin} onMetrics={onMetrics} />;
}

const inRange = (v: number, lo: number, hi: number) => Number.isInteger(v) && v >= lo && v <= hi;

function AlertForm({ saved, isAdmin, onMetrics }: { saved: NodeAlertSettings; isAdmin: boolean; onMetrics: () => void }) {
  const toast = useToast();
  const saveM = useSaveNodeAlertSettings();
  const [d, setD] = useState(saved);
  const set = (patch: Partial<NodeAlertSettings>) => setD({ ...d, ...patch });
  const setRule = (key: string, patch: Partial<NodeAlertRule>) => set({ rules: d.rules.map((r) => (r.key === key ? { ...r, ...patch } : r)) });
  const ok = d.roles.length > 0 && inRange(d.repeat, 1, 10) && inRange(d.groupMin, 2, 1000);
  const save = () => saveM.mutate(d, {
    onSuccess: () => toast.success('알림 저장', d.alertsEnabled ? '30초 안에 적용됩니다' : '기록만 합니다'),
    onError: (e) => toast.error('알림 저장 실패', formatApiError(e)),
  });
  return (
    <div className="max-w-3xl">
      <MacCard title="알림" titleExtra={<InfoHint text="같은 문제는 한 번만 알리고, 심해지면 다시, 풀리면 복구를 알립니다. 유지보수 중인 노드는 기록만 합니다." />}
        actions={<Link to="/notifications?tab=settings" className={BTN} title="메일·메신저로도 받을지 각자 고릅니다">내 채널</Link>}>
        <fieldset disabled={!isAdmin} className="space-y-4">
          <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
            <div className="flex h-8 items-center">
              <SwitchToggle checked={d.alertsEnabled} onChange={(v) => set({ alertsEnabled: v })} label="보내기" disabled={!isAdmin} hint={ADMIN_HINT} title="끄면 상태 탭에 기록만 합니다" />
            </div>
            <div className="space-y-1"><span className={LABEL}>받는 사람 <InfoHint text="이 클러스터를 볼 수 있는 사용자 중 고른 역할만 받습니다." /></span>
              <span className="flex h-8 items-center gap-4">
                {ROLES.map(([r, label]) => (
                  <label key={r} className="flex items-center gap-1.5 text-sm">
                    <input type="checkbox" checked={d.roles.includes(r)} onChange={(e) => set({ roles: ROLES.map(([k]) => k).filter((k) => (k === r ? e.target.checked : d.roles.includes(k))) })} />{label}
                  </label>
                ))}
              </span></div>
            <label className="w-24 space-y-1"><span className={LABEL}>연속(회) <InfoHint text="메트릭이 기준을 몇 번 이어서 넘어야 문제로, 몇 번 이어서 내려가야 복구로 볼지 — 1~10. 보고 주기 × 횟수만큼 늦게 압니다." /></span>
              <input className={INPUT} type="number" min={1} max={10} value={d.repeat} onChange={(e) => set({ repeat: Number(e.target.value) })} /></label>
            <label className="w-24 space-y-1"><span className={LABEL}>묶기(대) <InfoHint text="같은 문제가 이만큼의 노드에서 한꺼번에 생기면 클러스터 알림 하나로 보냅니다." /></span>
              <input className={INPUT} type="number" min={2} max={1000} value={d.groupMin} onChange={(e) => set({ groupMin: Number(e.target.value) })} /></label>
          </div>
          <table className="w-full text-sm">
            <thead><tr><th className={SHEET_TH}>규칙</th><th className={cn(SHEET_TH, 'w-32')}>경고</th><th className={cn(SHEET_TH, 'w-32')}>위험</th><th className={cn(SHEET_TH, 'w-16')}>단위</th></tr></thead>
            <tbody>
              {d.rules.map((r) => (
                <tr key={r.key}>
                  <td className={SHEET_TD} title={r.help}><SwitchToggle checked={r.enabled} onChange={(v) => setRule(r.key, { enabled: v })} label={r.name} disabled={!isAdmin} hint={`${r.help} ${ADMIN_HINT}`} title={r.help} /></td>
                  {r.key === 'metric' ? <td className={SHEET_TD} colSpan={3}><button type="button" className="text-primary hover:underline" onClick={onMetrics}>메트릭마다</button></td> : (
                    <>
                      {(['warn', 'crit'] as const).map((f) => (
                        <td key={f} className={SHEET_TD}><input className={INPUT} type="number" min={1} placeholder="없음" aria-label={`${r.name} ${f === 'warn' ? '경고' : '위험'}`} disabled={!r.enabled} value={r[f] ?? ''}
                          onChange={(e) => setRule(r.key, { [f]: e.target.value === '' ? null : Number(e.target.value) })} /></td>
                      ))}
                      <td className={cn(SHEET_TD, 'text-muted-foreground')}>{r.unit}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex"><button type="button" className={cn(BTN_PRIMARY, 'ml-auto')} onClick={save} disabled={!isAdmin || !ok || saveM.isPending} title={isAdmin ? undefined : ADMIN_HINT} aria-busy={saveM.isPending}>
            <BusyLabel busy={saveM.isPending}><Save className="h-4 w-4" aria-hidden />저장</BusyLabel></button></div>
        </fieldset>
      </MacCard>
    </div>
  );
}
