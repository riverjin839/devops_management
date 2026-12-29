import { useEffect, useRef, useState } from 'react';
import { useToast } from '@/components/common';
import { runProbe } from '@/hooks/useClusterBuild';
import { formatApiError, formatNumber } from '@/lib/utils';
import { clusterBuildApi } from '@/services/api';
import type { BuildLogin, BuildSsh } from '@/types';
import { toHosts, type Draft, type PickedNode } from './draft';

const CHUNK = 20;

export interface NodeCheck {
  state: Record<string, { at: 'wait' | 'run' | 'done'; error?: string }>;
  busy: boolean;
  run: (nodes: PickedNode[], ssh: BuildSsh, showBad: () => void) => Promise<void>;
}

/** 접속 확인 — PEP 에서 로그인(점검이 쓰는 길)하고, 실행 클러스터에서 포트에 접속(설치가 쓰는 길)한다. */
export function useNodeCheck(runner: string, patch: (p: (d: Draft) => Partial<Draft>) => void): NodeCheck {
  const [state, setState] = useState<NodeCheck['state']>({});
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const alive = useRef(true);
  const failToasts = useRef<string[]>([]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const run: NodeCheck['run'] = async (nodes, ssh, showBad) => {
    const mark = (names: string[], v: NodeCheck['state'][string]) => setState((s) => ({ ...s, ...Object.fromEntries(names.map((n) => [n, v])) }));
    failToasts.current.forEach(toast.dismiss);
    failToasts.current = [];
    setBusy(true);
    setState(Object.fromEntries(nodes.map((n) => [n.name, { at: 'wait' }])));
    const hosts = toHosts(nodes);
    const probing = runProbe({ kind: 'ssh', runner, hosts: hosts.map((h) => h.address), port: ssh.port })
      .then((p) => (p.status === 'done' ? new Map(p.results?.map((r) => [r.address, r.error])) : p.error ?? '확인 실패'), (e) => formatApiError(e));
    const got = new Map<string, BuildLogin>();
    const errors = new Map<string, string>();
    const chunks = Array.from({ length: Math.ceil(hosts.length / CHUNK) }, (_, i) => hosts.slice(i * CHUNK, (i + 1) * CHUNK));
    const worker = async () => {
      for (let c = chunks.shift(); c && alive.current; c = chunks.shift()) {
        const names = c.map((h) => h.name);
        mark(names, { at: 'run' });
        try {
          (await clusterBuildApi.checkServers(c, ssh)).data.forEach((r) => { got.set(r.name, r); if (r.error) errors.set(r.name, r.error); });
        } catch (e) { names.forEach((n) => errors.set(n, formatApiError(e))); }
      }
    };
    await Promise.all([worker(), worker()]);
    const ports = await probing;
    if (!alive.current) return;
    if (typeof ports !== 'string') {
      hosts.forEach((h) => { const why = ports.get(`${h.address}:${ssh.port}`); if (why && !errors.has(h.name)) errors.set(h.name, `실행 클러스터에서 ${why}`); });
    }
    setState(Object.fromEntries(nodes.map((n) => [n.name, { at: 'done', error: errors.get(n.name) }])));
    patch((d) => ({ nodes: d.nodes.map((n) => { const r = got.get(n.name); return r?.ok ? { ...n, cpu: r.cpu ?? n.cpu, memoryGb: r.memoryGb ?? n.memoryGb } : n; }) }));
    setBusy(false);
    if (typeof ports === 'string') failToasts.current.push(toast.show({ variant: 'error', title: '실행 클러스터에서 확인하지 못함', description: ports, durationMs: 0 }));
    const bad = nodes.filter((n) => errors.has(n.name));
    if (bad.length) {
      failToasts.current.push(toast.show({
        variant: 'error', title: `접속 실패 ${formatNumber(bad.length)}대`, description: `${bad[0].name} — ${errors.get(bad[0].name)}`, durationMs: 0,
        details: bad.map((n) => `${n.name} ${n.address} — ${errors.get(n.name)}`), action: { label: '실패만 보기', onClick: showBad },
      }));
    } else if (typeof ports !== 'string') toast.success(`${formatNumber(nodes.length)}대 접속 성공`);
  };
  return { state, busy, run };
}
