// 차트메이커 — 브라우저에서 차트 데이터를 만든다. 원천(Prometheus·노드 메트릭·K8S 목록·지식 허브 문서)은 PEP 백엔드가
// 클러스터 접근 권한을 확인하고 읽기 전용으로 넘겨 주고, 변환(OHLC·군집·흐름 등)은 vendor/chart-maker 가 한다.
import { chartMakerApi } from '@/services/api';
import type { ChartMakerClusterRef } from '@/types';
import { exprsOf, isNodeExpr } from '@/lib/nodeMetricExpr';
import type { ChartSpec } from '@/vendor/chart-maker/core/spec';
import { probeLabels, resolveChart, type Ctx, type LabelProbe } from '@/vendor/chart-maker/resolve/resolvers';
import { scopeQuery, type ClusterSource, type DocumentSource, type MetricsSource, type PromSeries, type PromVector } from '@/vendor/chart-maker/resolve/sources';
import type { ParsedDoc } from '@/vendor/chart-maker/transforms/docs';

/** 문서만 쓰는 차트 — 클러스터 없이 그린다 (백엔드 `_uses_cluster` 와 같은 판정) */
export function usesCluster(spec: ChartSpec): boolean {
  if (spec.chart === 'arc') return false;
  if (spec.chart === 'dendrogram' && spec.source.kind === 'documents') return false;
  return true;
}

/** Prometheus 를 쓰는 차트인지 — 꺼진 클러스터 경고용. VPA 잔차는 식 없이 쓴다 */
export const usesPrometheus = (spec: ChartSpec) =>
  exprsOf(spec).some((e) => !isNodeExpr(e)) || (spec.chart === 'residual' && spec.prediction.kind === 'vpa');
export const usesNodeMetrics = (spec: ChartSpec) => exprsOf(spec).some(isNodeExpr);

function noCluster(): never {
  throw new Error('클러스터를 고르세요');
}

function metricsFor(clusterId: string | null): MetricsSource {
  return {
    async queryRange(expr, startMs, endMs, stepSec): Promise<PromSeries[]> {
      if (!clusterId) noCluster();
      const r = await (isNodeExpr(expr) ? chartMakerApi.nodeMetricQueryRange : chartMakerApi.promQueryRange)(clusterId, expr, startMs / 1000, endMs / 1000, stepSec);
      return r.result.map((s) => ({ metric: s.metric, values: s.values.map(([t, v]) => [t * 1000, Number(v)] as [number, number]) }));
    },
    async instant(expr, timeMs): Promise<PromVector[]> {
      if (!clusterId) noCluster();
      const r = await (isNodeExpr(expr) ? chartMakerApi.nodeMetricQuery : chartMakerApi.promQuery)(clusterId, expr, timeMs ? timeMs / 1000 : undefined);
      return r.result.map((s) => ({ metric: s.metric, value: Number(s.value[1]) }));
    },
  };
}

function clusterFor(clusterId: string | null): ClusterSource {
  const list = async <T>(kind: string, ns: string[] | 'all' = 'all', sel?: string): Promise<T[]> => {
    if (!clusterId) noCluster();
    return (await chartMakerApi.k8sList<T>(clusterId, kind, ns, sel)).items;
  };
  return {
    // 접근 권한은 클러스터 단위(백엔드 require_cluster_access) — 고른 네임스페이스가 없으면 전체
    allowedNamespaces: async (requested) => (requested.length ? requested : 'all'),
    listJobs: (ns, sel) => list('jobs', ns, sel),
    listNodeEvents: () => list('node-events'),
    listArgoApps: () => list('argo-apps'),
    listVpas: (ns) => list('vpas', ns),
    listPods: (ns) => list('pods', ns),
    listReplicaSets: (ns) => list('replicasets', ns),
    listNetworkPolicies: (ns) => list('networkpolicies', ns),
    listNodes: () => list('nodes'),
  };
}

const pepDocs: DocumentSource = {
  load: async (scope) => (await chartMakerApi.docs<ParsedDoc>(scope)).docs,
};

export function makeCtx(spec: ChartSpec, clusters: ChartMakerClusterRef[]): Ctx {
  const id = usesCluster(spec) ? clusters.find((c) => c.name === spec.cluster)?.id ?? null : null;
  return { metrics: metricsFor(id), cluster: clusterFor(id), docs: { pep: pepDocs } };
}

/** 노드에는 네임스페이스가 없다 — 섞어 쓴 차트는 PromQL 에만 네임스페이스를 넣고, 노드 메트릭 식은 그대로 보낸다 */
function scoped<T>(value: T, namespaces: string[]): T {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== 'object') return v;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'expr' && typeof x === 'string' && !isNodeExpr(x) ? scopeQuery(x, namespaces) : walk(x)]));
  };
  return walk(value) as T;
}

export function chartData(spec: ChartSpec, clusters: ChartMakerClusterRef[]) {
  const mixed = spec.namespaces.length > 0 && spec.chart !== 'cartogram' && usesNodeMetrics(spec);
  return resolveChart(mixed ? { ...scoped(spec, spec.namespaces), namespaces: [] } : spec, makeCtx(spec, clusters));
}

export function probe(spec: ChartSpec, clusters: ChartMakerClusterRef[], expr: string): Promise<LabelProbe> {
  return probeLabels({ expr, namespaces: isNodeExpr(expr) ? [] : spec.namespaces ?? [], range: spec.range }, makeCtx(spec, clusters));
}
