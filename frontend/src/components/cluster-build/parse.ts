import type { BuildHost } from '@/types';

/** 한 줄에 `이름 IP` — 쉼표·탭도 받는다. */
export function parseHosts(text: string): { hosts: BuildHost[]; bad: string | null } {
  const hosts: BuildHost[] = [];
  for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
    const [name, address, ...rest] = line.split(/[\s,]+/).map((x) => x.replace(/^ansible_host=/, ''));
    if (!address || rest.length || !/^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$/.test(name) || !/^[0-9a-fA-F.:]{3,45}$/.test(address)) return { hosts, bad: line };
    hosts.push({ name, address });
  }
  return { hosts, bad: null };
}
