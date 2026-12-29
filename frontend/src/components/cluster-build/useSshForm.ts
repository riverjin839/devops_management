import { useState } from 'react';
import { useSshLogin } from '@/hooks/useSshLogin';
import type { BuildSsh } from '@/types';

export function useSshForm() {
  const login = useSshLogin();
  const [port, setPort] = useState(22);
  const [mode, setMode] = useState<'password' | 'key'>('key');
  const [key, setKey] = useState('');
  const value: BuildSsh = {
    username: login.username.trim(), port, useSudo: true, ...(mode === 'password' ? { password: login.password } : { privateKey: key }),
  };
  return { login, port, setPort, mode, setMode, key, setKey, value, ready: !!value.username && (mode === 'password' ? !!login.password : !!key.trim()) };
}
