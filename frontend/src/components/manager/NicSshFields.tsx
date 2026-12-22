// NIC 튜닝 창의 SSH 접속 칸 — 자격증명은 창의 메모리에만 둔다.
import { cn } from '@/lib/utils';
import { Input, Textarea } from '@/components/ui/input';
import type { NicTuneTarget } from '@/types';

export interface NicSshCred { username: string; port: number; password: string; privateKey: string; useKey: boolean; useSudo: boolean }
// eslint-disable-next-line react-refresh/only-export-components
export const EMPTY_CRED: NicSshCred = { username: 'root', port: 22, password: '', privateKey: '', useKey: false, useSudo: false };
// eslint-disable-next-line react-refresh/only-export-components
export const credBody = (c: NicSshCred): Omit<NicTuneTarget, 'node' | 'iface'> => ({
  port: c.port, username: c.username, useSudo: c.useSudo, ...(c.useKey ? { privateKey: c.privateKey } : { password: c.password }),
});

const FIELD = 'flex flex-col gap-1 text-xs font-semibold text-foreground';

export function NicSshFields({ cred, setCred, disabled = false }: { cred: NicSshCred; setCred: (c: NicSshCred) => void; disabled?: boolean }) {
  return (
    <fieldset disabled={disabled} className="flex min-w-0 flex-col gap-3">
      <div className="flex gap-2.5">
        <label htmlFor="nic-tune-user" className={cn(FIELD, 'min-w-0 flex-1')}>사용자
          <Input id="nic-tune-user" value={cred.username} required onChange={(e) => setCred({ ...cred, username: e.target.value })} className="font-mono font-normal" />
        </label>
        <label htmlFor="nic-tune-port" className={cn(FIELD, 'w-24')}>포트
          <Input id="nic-tune-port" type="number" min={1} max={65535} value={cred.port} onChange={(e) => setCred({ ...cred, port: Number(e.target.value) || 22 })} className="font-mono font-normal" />
        </label>
      </div>
      <label htmlFor="nic-tune-secret" className={FIELD}>{cred.useKey ? '개인키' : '비밀번호'}
        {cred.useKey
          ? <Textarea id="nic-tune-secret" rows={4} required value={cred.privateKey} onChange={(e) => setCred({ ...cred, privateKey: e.target.value })} className="font-mono font-normal" />
          : <Input id="nic-tune-secret" type="password" required autoComplete="off" value={cred.password} placeholder="저장하지 않음"
            onChange={(e) => setCred({ ...cred, password: e.target.value })} className="font-normal" />}
      </label>
      <div className="flex items-center gap-4 text-sm">
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={cred.useKey} onChange={(e) => setCred({ ...cred, useKey: e.target.checked })} />개인키</label>
        <label className="flex items-center gap-1.5" title="비밀번호 없는 sudo(sudo -n) 로 실행">
          <input type="checkbox" checked={cred.useSudo} onChange={(e) => setCred({ ...cred, useSudo: e.target.checked })} />sudo
        </label>
      </div>
    </fieldset>
  );
}
