import { useCallback, useState } from 'react';
import { useSshLogin } from '@/hooks/useSshLogin';
import { EMPTY_SSH_ACCESS, type SshAccess } from './sshAccess';

/** 노드 인스펙터 SSH 접속 상태 — 계정·비밀번호는 세션에 보관된 것으로 자동 입력된다. */
export function useSshAccess(enabled = false) {
  const [rest, setRest] = useState<SshAccess>({ ...EMPTY_SSH_ACCESS, enabled });
  const { username, setUsername, password, setPassword, resetPassword } = useSshLogin();
  const ssh: SshAccess = { ...rest, username, password };
  const setSsh = (v: SshAccess) => {
    setRest(v);
    if (v.username !== username) setUsername(v.username);
    if (v.password !== password) setPassword(v.password);
  };
  const resetSsh = useCallback(() => {
    setRest({ ...EMPTY_SSH_ACCESS, enabled });
    setUsername(null);
    resetPassword();
  }, [enabled, setUsername, resetPassword]);
  return { ssh, setSsh, resetSsh };
}
