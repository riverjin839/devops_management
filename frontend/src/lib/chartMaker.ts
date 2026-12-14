// 차트메이커 — 브라우저에서 차트 데이터를 만든다. 원천(Prometheus·K8S 목록·지식 허브 문서)은 PEP 백엔드가
// 클러스터 접근 권한을 확인하고 읽기 전용으로 넘겨 주고, 변환(OHLC·군집·흐름 등)은 vendor/chart-maker 가 한다.
import { chartMakerApi } from '@/services/api';
import type { ChartMakerClusterRef } from '@/types';
import type { ChartSpec } from '@/vendor/chart-maker/core/spec';
import { probeLabels, resolveChart, type Ctx, type LabelProbe } from '@/vendor/chart-maker/resolve/resolvers';
import type { ClusterSource, DocumentSource, MetricsSource, PromSeries, PromVector } from '@/vendor/chart-maker/resolve/sources';
import type { ParsedDoc } from '@/vendor/chart-maker/transforms/docs';

/** 문서만 쓰는 차트 — 클러스터 없이 그린다 (백엔드 `_uses_cluster` 와 같은 판정) */
export function usesCluster(spec: ChartSpec): boolean {
  if (spec.chart === 'arc') return false;
  if (spec.chart === 'dendrogram' && spec.source.kind === 'documents') return false;
  return true;
}

/** Prometheus 를 쓰는 차트인지 — 꺼진 클러스터 경고용 */
export function usesMetrics(spec: ChartSpec): boolean {
  switch (spec.chart) {
    case 'gantt':
    case 'arc':
      return false;
    case 'dendrogram':
      return false;
    case 'cartogram':
      return spec.source.kind === 'promql' || !!spec.source.colorExpr;
    default:
      return true;
  }
}

function noCluster(): never {
  throw new Error('클러스터를 고르세요');
}

function metricsFor(clusterId: string | null): MetricsSource {
  return {
    async queryRange(expr, startMs, endMs, stepSec): Promise<PromSeries[]> {
      if (!clusterId) noCluster();
      const r = await chartMakerApi.promQueryRange(clusterId, expr, startMs / 1000, endMs / 1000, stepSec);
      return r.result.map((s) => ({ metric: s.metric, values: s.values.map(([t, v]) => [t * 1000, Number(v)] as [number, number]) }));
    },
    async instant(expr, timeMs): Promise<PromVector[]> {
      if (!clusterId) noCluster();
      const r = await chartMakerApi.promQuery(clusterId, expr, timeMs ? timeMs / 1000 : undefined);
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

export function chartData(spec: ChartSpec, clusters: ChartMakerClusterRef[]) {
  return resolveChart(spec, makeCtx(spec, clusters));
}

export function probe(spec: ChartSpec, clusters: ChartMakerClusterRef[], expr: string): Promise<LabelProbe> {
  return probeLabels({ expr, namespaces: spec.namespaces ?? [], range: spec.range }, makeCtx(spec, clusters));
}

