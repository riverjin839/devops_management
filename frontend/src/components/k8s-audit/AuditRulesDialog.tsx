// 권장 설정 점검 규칙 — 규칙 켜고 끄기·제외 네임스페이스(AppSetting `k8s_audit.settings`, 저장은 관리자).
import { useState } from 'react';
import { BusyLabel } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ErrorState, InfoHint, LoadingState, useToast } from '@/components/common';
import { BTN, BTN_PRIMARY, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { useK8sAuditSettings, useSaveK8sAuditSettings } from '@/hooks/useK8sAudit';
import { cn, formatApiError } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import type { K8sAuditSettings } from '@/types';
import { INPUT, ROW, TABLE } from '@/components/k8s-inspector/inspectorMeta';

export function AuditRulesDialog({ onClose }: { onClose: () => void }) {
  const q = useK8sAuditSettings();
  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>권장 설정 규칙</DialogTitle>
          <DialogDescription className="sr-only">규칙 켜고 끄기와 제외 네임스페이스</DialogDescription>
        </DialogHeader>
        {q.isLoading ? <LoadingState compact />
          : q.isError || !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} />
          : <RulesForm initial={q.data} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function RulesForm({ initial, onClose }: { initial: K8sAuditSettings; onClose: () => void }) {
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const toast = useToast();
  const saveM = useSaveK8sAuditSettings();
  const [off, setOff] = useState(new Set(initial.disabledRules));
  const [excluded, setExcluded] = useState(initial.excludedNamespaces.join(', '));
  const toggle = (k: string) => setOff((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  const save = () => saveM.mutate(
    { disabledRules: [...off], excludedNamespaces: excluded.split(/[\s,]+/).filter(Boolean) },
    { onSuccess: onClose, onError: (e) => toast.error('규칙 저장 실패', formatApiError(e)) },
  );

  return (
    <>
      <div className="space-y-3 px-5 pb-3">
        <label className="block text-sm">
          <span className="mb-1 inline-flex items-center gap-1 text-muted-foreground">
            제외 네임스페이스<InfoHint text="쉼표나 공백으로 구분. 이 네임스페이스의 워크로드는 판정하지 않습니다." />
          </span>
          <input className={INPUT} value={excluded} onChange={(e) => setExcluded(e.target.value)} disabled={!isAdmin} />
        </label>
        <div className="max-h-[50vh] overflow-auto border border-border">
          <table className={TABLE}>
            <thead><tr><th className={SHEET_TH}>규칙</th><th className={SHEET_TH}>분류</th><th className={cn(SHEET_TH, 'w-16')}>켜짐</th></tr></thead>
            <tbody>
              {initial.rules.map((r) => (
                <tr key={r.key} className={ROW}>
                  <td className={SHEET_TD} title={r.help}>{r.label}</td>
                  <td className={cn(SHEET_TD, 'text-muted-foreground')}>{r.category}</td>
                  <td className={SHEET_TD}>
                    <input type="checkbox" className="accent-primary" checked={!off.has(r.key)} disabled={!isAdmin}
                      onChange={() => toggle(r.key)} aria-label={`${r.label} 켜짐`} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <DialogFooter>
        <button type="button" className={BTN} onClick={onClose}>닫기</button>
        <button type="button" className={BTN_PRIMARY} onClick={save} disabled={!isAdmin || saveM.isPending}
          title={isAdmin ? undefined : '관리자 전용'} aria-busy={saveM.isPending}><BusyLabel busy={saveM.isPending}>저장</BusyLabel></button>
      </DialogFooter>
    </>
  );
}
