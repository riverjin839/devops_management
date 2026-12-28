// K8S 인스펙터 실행 설정 — 그룹 탭에서 정하고 실행 탭이 쓴다. 이 화면을 떠나거나 클러스터를 바꾸면 처음 값으로 돌아간다.
import { useState } from 'react';
import { useSshLogin } from '@/hooks/useSshLogin';
import type { InspectorArea, InspectorExecutor, InspectorItem, InspectorSshAuth } from '@/types';

type Axis = InspectorArea | InspectorExecutor;

export const needsSsh = (items: InspectorItem[]) => items.some((it) => it.executor === 'bash' || it.executor === 'ansible');

export function useRunOptions() {
  // 그룹마다 이번 실행에서 뺀 영역·실행기.
  const [off, setOff] = useState<Record<string, Axis[]>>({});
  const [ssh, setSsh] = useState({ port: 22, privateKey: '', keyMode: false, useSudo: true });
  const login = useSshLogin();
  const isOff = (group: string, v: Axis) => !!off[group]?.includes(v);
  const secret = ssh.keyMode ? ssh.privateKey : login.password;
  const auth: InspectorSshAuth | null = secret
    ? { username: login.username, port: ssh.port, useSudo: ssh.useSudo, ...(ssh.keyMode ? { privateKey: secret } : { password: secret }) }
    : null;
  return {
    isOff,
    toggle: (group: string, v: Axis) => setOff((cur) => {
      const list = cur[group] ?? [];
      return { ...cur, [group]: list.includes(v) ? list.filter((x) => x !== v) : [...list, v] };
    }),
    /** 이 그룹을 실행하면 보낼 항목. */
    itemsOf: (group: string, items: InspectorItem[]) =>
      items.filter((it) => it.enabled && it.groups.includes(group) && !isOff(group, it.area) && !isOff(group, it.executor)),
    ssh, setSsh, login, auth,
  };
}
export type RunOptions = ReturnType<typeof useRunOptions>;
