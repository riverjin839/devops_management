/**
 * 코드 다이어그램용 흐름 행렬.
 * Prometheus 벡터(출발·도착 라벨) → 이름 목록 + N×N 행렬. 큰 순서로 정렬, 상한을 넘으면 "기타" 로 묶는다.
 */
export interface FlowVector {
  metric: Record<string, string>;
  value: number;
}

export const OTHER = '기타';

export function flowMatrix(
  vec: readonly FlowVector[],
  opts: { sourceLabel: string; targetLabel: string; maxGroups: number; includeSelf: boolean; minValue: number },
): { names: string[]; matrix: number[][]; folded: string[] } {
  const flows = new Map<string, number>();
  const total = new Map<string, number>();
  for (const v of vec) {
    const s = v.metric[opts.sourceLabel] || 'unknown';
    const t = v.metric[opts.targetLabel] || 'unknown';
    if (!Number.isFinite(v.value) || v.value <= 0) continue;
    if (s === t && !opts.includeSelf) continue;
    const k = `${s}\u0000${t}`;
    flows.set(k, (flows.get(k) ?? 0) + v.value);
  }
  for (const [k, val] of flows) {
    if (val < opts.minValue) {
      flows.delete(k);
      continue;
    }
    const [s, t] = k.split('\u0000') as [string, string];
    total.set(s, (total.get(s) ?? 0) + val);
    total.set(t, (total.get(t) ?? 0) + val);
  }

  const ranked = [...total.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([n]) => n);
  const fold = ranked.length > opts.maxGroups;
  const kept = fold ? ranked.slice(0, opts.maxGroups - 1) : ranked;
  const folded = fold ? ranked.slice(opts.maxGroups - 1) : [];
  const names = fold ? [...kept, OTHER] : kept;
  const idx = new Map(names.map((n, i) => [n, i]));
  const at = (n: string) => idx.get(n) ?? idx.get(OTHER)!;

  const matrix = names.map(() => new Array<number>(names.length).fill(0));
  for (const [k, val] of flows) {
    const [s, t] = k.split('\u0000') as [string, string];
    const i = at(s);
    const j = at(t);
    // 기타→기타 내부 흐름은 includeSelf 일 때만
    if (i === j && !opts.includeSelf) continue;
    matrix[i]![j]! += val;
  }
  return { names, matrix, folded };
}

export interface NetworkPolicyLike {
  metadata?: { namespace?: string };
  spec?: { policyTypes?: string[]; ingress?: unknown[] };
}

/**
 * Ingress 격리 정책이 하나라도 있는 네임스페이스 집합.
 * policyTypes 가 없으면 K8s 기본값대로 Ingress 를 포함한 것으로 본다.
 * (CiliumNetworkPolicy 등 CNI 전용 정책은 보지 않음)
 */
export function namespacesWithIngressPolicy(policies: readonly NetworkPolicyLike[]): Set<string> {
  const out = new Set<string>();
  for (const p of policies) {
    const types = p.spec?.policyTypes;
    if (!types || types.includes('Ingress')) if (p.metadata?.namespace) out.add(p.metadata.namespace);
  }
  return out;
}
