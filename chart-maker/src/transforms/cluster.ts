/**
 * 병합(agglomerative) 계층 군집 — Lance–Williams 갱신식.
 * n ≤ 수백 개 문서 규모를 가정한 O(n³) 구현 (n=300 에서 수십 ms).
 * 결과는 TreeNode: 내부 노드 height = 합쳐진 거리, 잎 height = 0.
 */
import type { TreeNode } from '../core/spec';

export type Linkage = 'single' | 'complete' | 'average';

export function agglomerate(labels: { id: string; name: string; kind?: string; url?: string }[], D: number[][], linkage: Linkage): TreeNode {
  const n = labels.length;
  if (n === 0) return { id: 'root', name: '(비어 있음)', height: 0, children: [] };
  const nodes: (TreeNode & { size: number })[] = labels.map((l) => ({ ...l, height: 0, size: 1 }));
  const active = new Set(nodes.map((_, i) => i));
  const dist = D.map((row) => [...row]);
  let next = 0;

  while (active.size > 1) {
    let bi = -1;
    let bj = -1;
    let best = Infinity;
    const act = [...active];
    for (let x = 0; x < act.length; x++)
      for (let y = x + 1; y < act.length; y++) {
        const i = act[x]!;
        const j = act[y]!;
        const d = dist[i]![j]!;
        // 동률이면 인덱스가 작은 쌍 → 결과가 결정적
        if (d < best) {
          best = d;
          bi = i;
          bj = j;
        }
      }
    const a = nodes[bi]!;
    const b = nodes[bj]!;
    const merged = { id: `c${next++}`, name: '', height: best, size: a.size + b.size, children: [a, b] };
    // bi 자리에 병합 노드, bj 제거
    for (const k of active) {
      if (k === bi || k === bj) continue;
      const dik = dist[bi]![k]!;
      const djk = dist[bj]![k]!;
      const d = linkage === 'single' ? Math.min(dik, djk) : linkage === 'complete' ? Math.max(dik, djk) : (a.size * dik + b.size * djk) / (a.size + b.size);
      dist[bi]![k] = d;
      dist[k]![bi] = d;
    }
    nodes[bi] = merged;
    active.delete(bj);
  }
  const root = nodes[[...active][0]!]!;
  return strip(root);
}

function strip(n: TreeNode & { size?: number }): TreeNode {
  const { size: _size, ...rest } = n;
  return rest.children ? { ...rest, children: rest.children.map(strip) } : rest;
}

/** cutHeight 에서 잘랐을 때 각 잎이 속한 군집 번호 (큰 군집부터 0,1,2…) */
export function clustersAt(root: TreeNode, cutHeight: number): Map<string, number> {
  const groups: string[][] = [];
  const leaves = (n: TreeNode): string[] => (n.children?.length ? n.children.flatMap(leaves) : [n.id]);
  const walk = (n: TreeNode) => {
    if (!n.children?.length || (n.height ?? 0) <= cutHeight) groups.push(leaves(n));
    else n.children.forEach(walk);
  };
  walk(root);
  groups.sort((a, b) => b.length - a.length);
  const out = new Map<string, number>();
  groups.forEach((g, i) => g.forEach((id) => out.set(id, i)));
  return out;
}
