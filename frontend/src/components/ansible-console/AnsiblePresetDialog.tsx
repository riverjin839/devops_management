// 클러스터 콘솔 ▸ Ansible ▸ 모듈 프리셋 편집(operator) + 조회 모듈·제한 시간(관리자) — AppSetting `ansible_console.settings`.
import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { InfoHint, useToast } from '@/components/common';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { BTN, BTN_PRIMARY, SHEET_TD, SHEET_TH } from '@/components/manager/shared';
import { fieldClass } from '@/components/ui/input';
import { useSaveAnsibleConsoleSettings, useSaveAnsiblePresets } from '@/hooks/useAnsibleConsole';
import { useAuthStore } from '@/stores/authStore';
import { judgeModule } from '@/lib/ansibleDanger';
import { cn, formatApiError } from '@/lib/utils';
import type { AnsibleConsoleSettings, AnsiblePreset } from '@/types';

const INPUT = cn(fieldClass, 'w-full h-7 px-2 text-sm');
const MODULE_RE = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/;

const newId = () => `p-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function AnsiblePresetDialog({ open, onClose, settings }: {
  open: boolean;
  onClose: () => void;
  settings: AnsibleConsoleSettings;
}) {
  const toast = useToast();
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const savePresets = useSaveAnsiblePresets();
  const saveSettings = useSaveAnsibleConsoleSettings();
  const [rows, setRows] = useState<AnsiblePreset[]>([]);
  const [readModules, setReadModules] = useState('');
  const [timeout, setTimeoutSec] = useState(300);

  useEffect(() => {
    if (!open) return;
    setRows(settings.presets.map((p) => ({ ...p })));
    setReadModules(settings.readModules.join(', '));
    setTimeoutSec(settings.timeoutSeconds);
  }, [open, settings]);

  const update = (i: number, patch: Partial<AnsiblePreset>) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const invalid = rows.some((r) => !r.name.trim() || !MODULE_RE.test(r.module.trim()));
  const busy = savePresets.isPending || saveSettings.isPending;
  const modules = readModules.split(/[\s,]+/).filter(Boolean);

  const onSave = async () => {
    try {
      await savePresets.mutateAsync(rows.map((r) => ({ ...r, name: r.name.trim(), module: r.module.trim() })));
      if (isAdmin) await saveSettings.mutateAsync({ read_modules: modules, timeout_seconds: timeout });
      toast.success('프리셋 저장됨');
      onClose();
    } catch (e) {
      toast.error('프리셋 저장 실패', formatApiError(e));
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !busy) onClose(); }}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>모듈 프리셋</DialogTitle>
        </DialogHeader>
        <div className="max-h-[60vh] space-y-4 overflow-y-auto px-5 pb-3">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                <th className={cn(SHEET_TH, 'w-40')}>이름</th>
                <th className={cn(SHEET_TH, 'w-48')}>모듈</th>
                <th className={SHEET_TH}>인자</th>
                <th className={cn(SHEET_TH, 'w-16 text-center')}>sudo</th>
                <th className={cn(SHEET_TH, 'w-10')} aria-label="삭제" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const danger = !judgeModule(r.module, r.args, modules).readOnly;
                return (
                  <tr key={r.id}>
                    <td className={SHEET_TD}>
                      <input aria-label="이름" value={r.name} maxLength={60} onChange={(e) => update(i, { name: e.target.value })}
                        className={cn(INPUT, !r.name.trim() && 'border-status-critical')} />
                    </td>
                    <td className={SHEET_TD}>
                      <input aria-label="모듈" value={r.module} maxLength={100} onChange={(e) => update(i, { module: e.target.value })}
                        className={cn(INPUT, 'font-mono', !MODULE_RE.test(r.module.trim()) && 'border-status-critical')} />
                    </td>
                    <td className={SHEET_TD}>
                      <div className="flex items-center gap-2">
                        <input aria-label="인자" value={r.args} maxLength={4000} onChange={(e) => update(i, { args: e.target.value })}
                          className={cn(INPUT, 'font-mono')} />
                        {danger && <span className="shrink-0 rounded border border-current px-1.5 text-xs text-status-critical">변경</span>}
                      </div>
                    </td>
                    <td className={cn(SHEET_TD, 'text-center')}>
                      <input type="checkbox" aria-label="권한 상승" checked={r.become} onChange={(e) => update(i, { become: e.target.checked })} className="accent-primary" />
                    </td>
                    <td className={SHEET_TD}>
                      <button type="button" title="삭제" aria-label={`${r.name || '프리셋'} 삭제`}
                        onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                        className="rounded p-1 text-muted-foreground hover:bg-secondary hover:text-status-critical focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <button type="button" className={BTN} onClick={() => setRows((rs) => [...rs, { id: newId(), name: '', module: 'command', args: '', become: false }])}>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />추가
          </button>

          <div className="grid grid-cols-[minmax(0,1fr)_120px] gap-3 border-t border-border pt-3">
            <label className="block text-sm">
              <span className="mb-1 flex items-center gap-1 text-muted-foreground">
                조회 모듈
                <InfoHint text="확인 없이 바로 실행하는 모듈(쉼표 구분). command·shell·raw 는 명령으로 따로 판정한다. 관리자만 바꿀 수 있다." />
              </span>
              <input value={readModules} onChange={(e) => setReadModules(e.target.value)} disabled={!isAdmin}
                title={isAdmin ? undefined : '관리자만 바꿀 수 있습니다'} className={cn(INPUT, 'font-mono')} />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-muted-foreground">제한 시간(초)</span>
              <input type="number" min={10} max={3600} value={timeout} onChange={(e) => setTimeoutSec(Number(e.target.value) || 300)}
                disabled={!isAdmin} title={isAdmin ? undefined : '관리자만 바꿀 수 있습니다'} className={INPUT} />
            </label>
          </div>
        </div>
        <DialogFooter>
          <button type="button" className={BTN} onClick={onClose} disabled={busy}>취소</button>
          <button type="button" className={BTN_PRIMARY} onClick={() => void onSave()} disabled={busy || invalid}>저장</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
