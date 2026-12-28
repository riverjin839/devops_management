import type { WorkflowStep, WorkflowEdge } from '@/types';
import { CARD_W, CARD_H } from './constants';

// ─── helpers ──────────────────────────────────────────────────────────────────
export function bezierPath(sx: number, sy: number, tx: number, ty: number): string {
  const dx = Math.abs(tx - sx);
  const cx1 = sx + dx * 0.6;
  const cy1 = sy;
  const cx2 = tx - dx * 0.6;
  const cy2 = ty;
  return `M ${sx} ${sy} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${tx} ${ty}`;
}

export function computeAutoLayout(
  steps: WorkflowStep[],
  edges: WorkflowEdge[],
): Record<string, { x: number; y: number }> {
  const adj: Record<string, string[]> = {};
  const inDeg: Record<string, number> = {};
  steps.forEach((s) => { adj[s.id] = []; inDeg[s.id] = 0; });
  edges.forEach((e) => {
    adj[e.sourceStepId]?.push(e.targetStepId);
    if (e.targetStepId in inDeg) inDeg[e.targetStepId]++;
  });
  const queue = steps.map((s) => s.id).filter((id) => inDeg[id] === 0);
  const depth: Record<string, number> = {};
  queue.forEach((id) => { depth[id] = 0; });
  const visited = new Set(queue);
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    for (const next of adj[cur]) {
      if (!visited.has(next)) { visited.add(next); queue.push(next); }
      depth[next] = Math.max(depth[next] ?? 0, (depth[cur] ?? 0) + 1);
    }
  }
  const byDepth: Record<number, string[]> = {};
  steps.forEach((s) => {
    const d = depth[s.id] ?? 0;
    (byDepth[d] = byDepth[d] ?? []).push(s.id);
  });
  const out: Record<string, { x: number; y: number }> = {};
  Object.entries(byDepth).forEach(([colStr, ids]) => {
    const col = Number(colStr);
    ids.forEach((id, row) => {
      out[id] = { x: 80 + col * (CARD_W + 90), y: 80 + row * (CARD_H + 60) };
    });
  });
  return out;
}
