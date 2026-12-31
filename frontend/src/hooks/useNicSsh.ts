import { useState } from 'react';
import { useSshLogin } from '@/hooks/useSshLogin';
import { SESSION_SSH_PASSWORD } from '@/lib/sshSession';
import type { NicTuneTarget } from '@/types';

const STORE = 'nic-tune:ssh';
interface Saved { port: number; useSudo: boolean }

function load(): Saved {
  try {
    return { port: 22, useSudo: false, ...(JSON.parse(localStorage.getItem(STORE) ?? '{}') as Partial<Saved>) };
  } catch {
    return { port: 22, useSudo: false };
  }
}

/** NIC 튜닝 창의 SSH 접속 정보 — 비밀번호는 다른 SSH 화면처럼 자동 입력(D-304), 개인키는 창의 메모리에만.
 * 포트·sudo 는 브라우저에 남긴다 — 창을 열자마자 자동으로 접속할 때(D-382) 지난번과 같은 방식이어야 한다. */
export function useNicSsh() {
  const { username, setUsername, password, setPassword } = useSshLogin();
  const [{ port, useSudo }, setSaved] = useState(load);
  const [privateKey, setPrivateKey] = useState('');
  const [useKey, setUseKey] = useState(false);
  const save = (patch: Partial<Saved>) => {
    const next = { port, useSudo, ...patch };
    setSaved(next);
    localStorage.setItem(STORE, JSON.stringify(next));
  };
  const body: Omit<NicTuneTarget, 'node' | 'iface'> = { port, username, useSudo, ...(useKey ? { privateKey } : { password }) };
  return {
    username, setUsername, password, setPassword, port, setPort: (v: number) => save({ port: v }), privateKey, setPrivateKey, useKey, setUseKey,
    useSudo, setUseSudo: (v: boolean) => save({ useSudo: v }), body,
    /** 로그인 세션에 보관된 계정이 채워져 있어 묻지 않고 접속할 수 있다. */
    autofilled: !useKey && password === SESSION_SSH_PASSWORD,
  };
}
