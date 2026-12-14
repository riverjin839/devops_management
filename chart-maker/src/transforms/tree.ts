/**
 * K8s 자원 → 계층 트리 (Cluster → Namespace → 워크로드).
 * Pod 의 ownerReferences 를 따라 ReplicaSet→Deployment, Job→CronJob 까지 올라가 최상위 워크로드로 묶는다.
 */
import type { TreeNode } from '../core/spec';

interface Owner {
  kind?: string;
  name?: string;
  controller?: boolean;
}
export interface OwnedLike {
  metadata?: { name?: string; namespace?: string; ownerReferences?: Owner[] };
}
export interface PodLike extends OwnedLike {
  spec?: { nodeName?: string };
  status?: { phase?: string };
}

const controllerOf = (o: OwnedLike) => o.metadata?.ownerReferences?.find((r) => r.controller !== false) ?? o.metadata?.ownerReferences?.[0];

export function buildResourceTree(
  cluster: string,
  input: { pods: PodLike[]; replicaSets: OwnedLike[]; jobs: OwnedLike[] },
): TreeNode {
  // 중간 소유자(ReplicaSet, Job) → 그 위 소유자
  const parentOf = new Map<string, Owner>();
  for (const rs of input.replicaSets) {
    const o = controllerOf(rs);
    if (o) parentOf.set(`ReplicaSet/${rs.metadata?.namespace}/${rs.metadata?.name}`, o);
  }
  for (const j of input.jobs) {
    const o = controllerOf(j);
    if (o) parentOf.set(`Job/${j.metadata?.namespace}/${j.metadata?.name}`, o);
  }

  const byNs = new Map<string, Map<string, { kind: string; name: string; total: number; running: number }>>();
  for (const p of input.pods) {
    const ns = p.metadata?.namespace ?? 'default';
    let owner = controllerOf(p);
    // 최대 2단계 위로 (Pod→RS→Deployment, Pod→Job→CronJob)
    for (let i = 0; i < 2 && owner; i++) {
      const up = parentOf.get(`${owner.kind}/${ns}/${owner.name}`);
      if (!up) break;
      owner = up;
    }
    const kind = owner?.kind ?? 'Pod';
    const name = owner?.name ?? '(단독 Pod)';
    const key = `${kind}/${name}`;
    const wl = byNs.get(ns) ?? new Map();
    const w = wl.get(key) ?? { kind, name, total: 0, running: 0 };
    w.total++;
    if (p.status?.phase === 'Running') w.running++;
    wl.set(key, w);
    byNs.set(ns, wl);
  }

  const namespaces: TreeNode[] = [...byNs.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([ns, wl]) => ({
      id: `ns/${ns}`,
      name: ns,
      kind: 'Namespace',
      children: [...wl.values()]
        .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
        .map((w) => ({
          id: `wl/${ns}/${w.kind}/${w.name}`,
          name: w.name,
          kind: w.kind,
          value: w.total,
          detail: `Running ${w.running}/${w.total}`,
        })),
    }));
  return { id: `cluster/${cluster}`, name: cluster, kind: 'Cluster', children: namespaces };
}

export function countLeaves(n: TreeNode): number {
  return n.children?.length ? n.children.reduce((s, c) => s + countLeaves(c), 0) : 1;
}
