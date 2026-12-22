import { cn } from '@/lib/utils';
import { SSH_KEEP_NOTE } from '@/lib/sshSession';
import { Input, Textarea } from '@/components/ui/input';
import type { useNicSsh } from '@/hooks/useNicSsh';

const FIELD = 'flex flex-col gap-1 text-xs font-semibold text-foreground';

/** NIC 튜닝 창(개별·묶음)의 SSH 접속 칸. */
export function NicSshFields({ ssh, disabled = false }: { ssh: ReturnType<typeof useNicSsh>; disabled?: boolean }) {
  return (
    <fieldset disabled={disabled} className="flex min-w-0 flex-col gap-3">
      <div className="flex gap-2.5">
        <label htmlFor="nic-tune-user" className={cn(FIELD, 'min-w-0 flex-1')}>사용자
          <Input id="nic-tune-user" value={ssh.username} required onChange={(e) => ssh.setUsername(e.target.value)} className="font-mono font-normal" />
        </label>
        <label htmlFor="nic-tune-port" className={cn(FIELD, 'w-24')}>포트
          <Input id="nic-tune-port" type="number" min={1} max={65535} value={ssh.port} onChange={(e) => ssh.setPort(Number(e.target.value) || 22)} className="font-mono font-normal" />
        </label>
      </div>
      <label htmlFor="nic-tune-secret" className={FIELD}>{ssh.useKey ? '개인키' : '비밀번호'}
        {ssh.useKey
          ? <Textarea id="nic-tune-secret" rows={4} required value={ssh.privateKey} onChange={(e) => ssh.setPrivateKey(e.target.value)} className="font-mono font-normal" />
          : <Input id="nic-tune-secret" type="password" required autoComplete="off" value={ssh.password} title={SSH_KEEP_NOTE}
            onChange={(e) => ssh.setPassword(e.target.value)} className="font-normal" />}
      </label>
      <div className="flex items-center gap-4 text-sm">
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={ssh.useKey} onChange={(e) => ssh.setUseKey(e.target.checked)} />개인키</label>
        <label className="flex items-center gap-1.5" title="비밀번호 없는 sudo(sudo -n) 로 실행">
          <input type="checkbox" checked={ssh.useSudo} onChange={(e) => ssh.setUseSudo(e.target.checked)} />sudo
        </label>
      </div>
    </fieldset>
  );
}
