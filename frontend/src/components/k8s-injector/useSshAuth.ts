import { useState } from 'react';
import { useSshLogin } from '@/hooks/useSshLogin';
import type { InspectorSshAuth } from '@/types';

export function useSshAuth() {
  const login = useSshLogin();
  const [ssh, setSsh] = useState({ port: 22, privateKey: '', keyMode: false, useSudo: true });
  const secret = ssh.keyMode ? ssh.privateKey : login.password;
  const auth: InspectorSshAuth | undefined = secret
    ? { username: login.username, port: ssh.port, useSudo: ssh.useSudo, ...(ssh.keyMode ? { privateKey: secret } : { password: secret }) }
    : undefined;
  return { login, ssh, setSsh, auth };
}
