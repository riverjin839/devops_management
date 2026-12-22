import { useState } from 'react';
import { useSshLogin } from '@/hooks/useSshLogin';
import type { NicTuneTarget } from '@/types';

/** NIC 튜닝 창의 SSH 접속 정보 — 비밀번호는 다른 SSH 화면처럼 자동 입력(D-304), 개인키는 창의 메모리에만. */
export function useNicSsh() {
  const { username, setUsername, password, setPassword } = useSshLogin();
  const [port, setPort] = useState(22);
  const [privateKey, setPrivateKey] = useState('');
  const [useKey, setUseKey] = useState(false);
  const [useSudo, setUseSudo] = useState(false);
  const body: Omit<NicTuneTarget, 'node' | 'iface'> = { port, username, useSudo, ...(useKey ? { privateKey } : { password }) };
  return { username, setUsername, password, setPassword, port, setPort, privateKey, setPrivateKey, useKey, setUseKey, useSudo, setUseSudo, body };
}
