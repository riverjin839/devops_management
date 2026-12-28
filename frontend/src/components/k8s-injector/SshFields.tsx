// SSH 접속 입력 — 계정·비밀번호는 세션 자동 입력(D-304), 개인 키는 화면을 떠나면 사라진다.
import { SegTabs } from '@/components/common';
import { fieldClass } from '@/components/ui/input';
import { SSH_KEEP_NOTE } from '@/lib/sshSession';
import { cn } from '@/lib/utils';

import type { useSshAuth } from './useSshAuth';

const INPUT = cn(fieldClass, 'h-8 w-full px-2.5');

export function SshFields({ state }: { state: ReturnType<typeof useSshAuth> }) {
  const { login, ssh, setSsh } = state;
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-semibold" title={`${SSH_KEEP_NOTE}. 개인 키는 저장하지 않습니다.`}>SSH 접속</legend>
      <div className="grid grid-cols-[1fr_88px] gap-1.5">
        <input className={INPUT} value={login.username} onChange={(e) => login.setUsername(e.target.value)} aria-label="SSH 계정" autoComplete="username" />
        <input className={INPUT} type="number" min={1} max={65535} value={ssh.port} onChange={(e) => setSsh({ ...ssh, port: Number(e.target.value) || 22 })} aria-label="SSH 포트" />
      </div>
      <SegTabs label="인증" value={ssh.keyMode ? 'key' : 'pw'} onChange={(v) => setSsh({ ...ssh, keyMode: v === 'key' })}
        options={[['pw', '비밀번호'], ['key', '개인 키']] as const} />
      {ssh.keyMode
        ? <textarea className={cn(fieldClass, 'w-full p-2 font-mono text-xs')} rows={3} value={ssh.privateKey} onChange={(e) => setSsh({ ...ssh, privateKey: e.target.value })} aria-label="개인 키" spellCheck={false} />
        : <input className={INPUT} type="password" value={login.password} onChange={(e) => login.setPassword(e.target.value)} aria-label="SSH 비밀번호" autoComplete="current-password" />}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-primary" checked={ssh.useSudo} onChange={(e) => setSsh({ ...ssh, useSudo: e.target.checked })} />sudo</label>
    </fieldset>
  );
}
