import { useState } from 'react';
import { useSshLogin } from '@/hooks/useSshLogin';
import type { InspectorSshAuth } from '@/types';

/** `typedOnly` = 저장할 접속 정보 — 세션 자동 입력(자리표시자)을 쓰지 않고 직접 입력만 받는다. */
export function useSshAuth({ typedOnly = false, username = 'root', port = 22, useSudo = true }: {
  typedOnly?: boolean; username?: string; port?: number; useSudo?: boolean;
} = {}) {
  const session = useSshLogin();
  const [typed, setTyped] = useState({ username, password: '' });
  const login = typedOnly
    ? {
      username: typed.username, password: typed.password,
      setUsername: (username: string) => setTyped((t) => ({ ...t, username })),
      setPassword: (password: string) => setTyped((t) => ({ ...t, password })),
    }
    : session;
  const [ssh, setSsh] = useState({ port, privateKey: '', keyMode: false, useSudo });
  const secret = ssh.keyMode ? ssh.privateKey : login.password;
  const auth: InspectorSshAuth | undefined = secret
    ? { username: login.username, port: ssh.port, useSudo: ssh.useSudo, ...(ssh.keyMode ? { privateKey: secret } : { password: secret }) }
    : undefined;
  return { login, ssh, setSsh, auth };
}
