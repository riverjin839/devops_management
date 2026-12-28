import type { ClusterSource } from '../server/connectors/kubernetes';
import type { MetricsSource, PromSeries, PromVector } from '../server/connectors/prometheus';

export class FakeMetrics implements MetricsSource {
  calls: { kind: 'range' | 'instant'; expr: string }[] = [];
  constructor(
    private range: (expr: string) => PromSeries[] = () => [],
    private inst: (expr: string) => PromVector[] = () => [],
  ) {}
  async queryRange(expr: string) {
    this.calls.push({ kind: 'range', expr });
    return this.range(expr);
  }
  async instant(expr: string) {
    this.calls.push({ kind: 'instant', expr });
    return this.inst(expr);
  }
}

export function fakeCluster(over: Partial<ClusterSource> = {}): ClusterSource {
  return {
    allowedNamespaces: async (req) => (req.length ? req : 'all'),
    listJobs: async () => [],
    listNodeEvents: async () => [],
    listArgoApps: async () => [],
    listVpas: async () => [],
    listPods: async () => [],
    listReplicaSets: async () => [],
    listNetworkPolicies: async () => [],
    listNodes: async () => [],
    ...over,
  };
}
