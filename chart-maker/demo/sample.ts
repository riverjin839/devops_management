/**
 * 데모·렌더 테스트용 샘플 데이터 (결정적 난수). 실데이터가 아님을 화면에 표시한다.
 */
import { toOHLC, type Sample } from '../src/transforms/ohlc';
import { alignSeries } from '../src/transforms/align';
import { toResiduals } from '../src/transforms/residuals';
import type { ChartData, GanttTask, HorizonSeries, TreeNode } from '../src/core/spec';
import { buildResourceTree, type PodLike } from '../src/transforms/tree';
import { arrangeArc, linkGraph, parseMarkdownDocs } from '../src/transforms/docs';
import { cosineDistance, distanceMatrix, tfidf } from '../src/transforms/text';
import { agglomerate } from '../src/transforms/cluster';
import { SAMPLE_DOCS } from './sampleDocs';
import { flowMatrix } from '../src/transforms/flows';
import { aggregateNodes, averageByRegion, toRegions, type NodeLike, type PlacedPodLike } from '../src/transforms/regions';

export const DAY_START = Date.parse('2026-12-11T00:00:00+09:00');
export const DAY_END = DAY_START + 24 * 3600_000;
const H = 3600_000;

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}
function gauss(r: () => number) {
  return Math.sqrt(-2 * Math.log(Math.max(1e-9, r()))) * Math.cos(2 * Math.PI * r());
}

export function sampleGantt(): ChartData['gantt'] {
  const t = (h: number) => DAY_START + h * H;
  const tasks: GanttTask[] = [
    { id: '1', label: 'etcd-backup (CronJob)', category: 'job', status: 'succeeded', start: t(1), end: t(1.6), namespace: 'kube-system' },
    { id: '2', label: 'worker-03 유지보수 (cordon)', category: 'maintenance', status: 'succeeded', start: t(2), end: t(4.5) },
    { id: '3', label: 'worker-05 유지보수 (cordon)', category: 'maintenance', status: 'succeeded', start: t(5), end: t(9.5) },
    { id: '4', label: 'payment-api 배포', category: 'deploy', status: 'succeeded', start: t(9), end: t(9.75), namespace: 'payment', detail: 'revision 3f9a2c1e' },
    { id: '5', label: 'report-gen (CronJob)', category: 'job', status: 'failed', start: t(6), end: t(6.8), namespace: 'batch' },
    { id: '6', label: 'search-reindex', category: 'job', status: 'running', start: t(10.5), end: null, namespace: 'search' },
    { id: '7', label: 'frontend 배포', category: 'deploy', status: 'succeeded', start: t(8), end: t(8.4), namespace: 'frontend' },
    { id: '8', label: 'cert-renew (CronJob)', category: 'job', status: 'succeeded', start: t(3), end: t(3.2), namespace: 'cert-manager' },
  ];
  return { tasks: tasks.sort((a, b) => a.start - b.start), now: t(11.5) };
}

/** 1분 샘플 → 1시간 캔들 (실제 파이프라인과 같은 변환 사용) */
export function sampleCandles(): ChartData['candlestick'] {
  const r = rng(7);
  const samples: Sample[] = [];
  let v = 2.4;
  for (let m = 0; m < 24 * 60 - 30; m++) {
    const hour = m / 60;
    const target = 2.2 + 2 * Math.max(0, Math.sin(((hour - 7) / 15) * Math.PI));
    v += (target - v) * 0.05 + gauss(r) * 0.12;
    if (hour > 14 && hour < 14.4) v += 0.25; // 순간 피크
    samples.push([DAY_START + m * 60_000, Math.max(0.2, v)]);
  }
  return { candles: toOHLC(samples, { start: DAY_START, end: DAY_END }, H), references: [{ label: 'CPU limit', value: 5 }], unit: 'cores' };
}

export function sampleDual(): ChartData['dualAxis'] {
  const r = rng(5);
  const rps: Sample[] = [];
  const lat: Sample[] = [];
  for (let m = 0; m < 24 * 60; m += 5) {
    const hour = m / 60;
    const load = 260 + 1050 * Math.max(0, Math.sin(((hour - 6) / 17) * Math.PI)) + r() * 80;
    rps.push([DAY_START + m * 60_000, load]);
    lat.push([DAY_START + m * 60_000, 90 + load * 0.07 + (hour >= 20 && hour < 21 ? 90 : 0) + r() * 12]);
  }
  return { points: alignSeries(rps, lat, { start: DAY_START, end: DAY_END }, H) };
}

export function sampleResidual(): ChartData['residual'] {
  const r = rng(11);
  const GiB = 1024 ** 3;
  const ns = ['payment', 'search', 'frontend', 'batch'];
  const pairs = Array.from({ length: 80 }, (_, i) => {
    const predicted = (0.5 + r() * 7.5) * GiB;
    const sd = (0.05 + 0.04 * (predicted / GiB)) * GiB;
    return { id: `pod-${(i + 100).toString(36)}/app`, namespace: ns[i % 4], predicted, actual: Math.max(0.1 * GiB, predicted + gauss(r) * sd) };
  });
  pairs.push({ id: 'search-indexer-7f9/indexer', namespace: 'search', predicted: 6.2 * GiB, actual: 7.9 * GiB });
  pairs.push({ id: 'bff-5c2/app', namespace: 'frontend', predicted: 3.1 * GiB, actual: 2.2 * GiB });
  return { points: toResiduals(pairs), unit: 'bytes' };
}

/* ───────── 2단계 샘플 ───────── */

/** 노드 14대의 30분 CPU 사용률 (%) */
export function sampleHorizon(): ChartData['horizon'] {
  const r = rng(21);
  const stepMs = 30 * 60_000;
  const n = 48;
  const series: HorizonSeries[] = Array.from({ length: 14 }, (_, k) => {
    const key = k < 3 ? `cp-0${k + 1}` : `worker-${String(k - 2).padStart(2, '0')}`;
    const base = k < 3 ? 18 : 30 + ((k * 37) % 25);
    return {
      key,
      values: Array.from({ length: n }, (_, i) => {
        if (k === 9 && i >= 20 && i < 23) return null; // 수집 누락
        let v = base + 22 * Math.max(0, Math.sin(((i / n) * 24 - 7) / 15 * Math.PI)) + (r() - 0.5) * 12;
        if (k === 6 && i >= 27 && i <= 31) v += 38;
        if (k === 11 && i >= 38) v += 30;
        return Math.max(1, Math.min(99, v));
      }),
    };
  });
  return { start: DAY_START, stepMs, max: 100, unit: 'percent', series: series.sort((a, b) => Math.max(...b.values.map((v) => v ?? 0)) - Math.max(...a.values.map((v) => v ?? 0))), omitted: 0 };
}

/** Pod·ReplicaSet·Job 메타데이터 → 실제 트리 변환 */
export function sampleResourceTree(): ChartData['dendrogram'] {
  const wl: [string, string, string, number, number][] = [
    // ns, kind, name, pods, running
    ['frontend', 'Deployment', 'web', 6, 6], ['frontend', 'Deployment', 'bff', 3, 3],
    ['payment', 'Deployment', 'payment-api', 8, 7], ['payment', 'StatefulSet', 'ledger-db', 3, 3], ['payment', 'CronJob', 'settlement', 2, 0],
    ['search', 'Deployment', 'query', 5, 5], ['search', 'StatefulSet', 'indexer', 4, 4], ['search', 'Deployment', 'docs-embed', 2, 2],
    ['monitoring', 'StatefulSet', 'prometheus', 2, 2], ['monitoring', 'Deployment', 'grafana', 1, 1], ['monitoring', 'DaemonSet', 'node-exporter', 14, 14],
    ['kube-system', 'DaemonSet', 'cilium', 14, 14], ['kube-system', 'Deployment', 'coredns', 2, 2],
  ];
  const pods: PodLike[] = [];
  const replicaSets: { metadata: { name: string; namespace: string; ownerReferences: { kind: string; name: string }[] } }[] = [];
  const jobs: typeof replicaSets = [];
  for (const [ns, kind, name, total, running] of wl) {
    let owner = { kind, name };
    if (kind === 'Deployment') {
      replicaSets.push({ metadata: { name: `${name}-7d9f`, namespace: ns, ownerReferences: [{ kind, name }] } });
      owner = { kind: 'ReplicaSet', name: `${name}-7d9f` };
    } else if (kind === 'CronJob') {
      jobs.push({ metadata: { name: `${name}-2912`, namespace: ns, ownerReferences: [{ kind, name }] } });
      owner = { kind: 'Job', name: `${name}-2912` };
    }
    for (let i = 0; i < total; i++)
      pods.push({ metadata: { name: `${name}-${i}`, namespace: ns, ownerReferences: [owner] }, status: { phase: i < running ? 'Running' : 'Succeeded' } });
  }
  return { root: buildResourceTree('prod-cluster-01', { pods, replicaSets, jobs }), mode: 'hierarchy', valueLabel: 'Pod 수' };
}

const sampleParsed = () => parseMarkdownDocs(SAMPLE_DOCS);

export function sampleDocClusters(cutHeight = 0.9): ChartData['dendrogram'] {
  const docs = sampleParsed();
  const D = distanceMatrix(tfidf(docs.map((d) => d.text)), cosineDistance);
  const root: TreeNode = agglomerate(docs.map((d) => ({ id: d.id, name: d.title, kind: d.category })), D, 'average');
  return { root, mode: 'linkage', valueLabel: '코사인 거리', cutHeight };
}

export function sampleArc(): ChartData['arc'] {
  return arrangeArc(linkGraph(sampleParsed()), { maxNodes: 40, minWeight: 1, order: 'category', categories: [] });
}

/* ───────────── 3단계 ───────────── */

/** 서비스 메시 요청량(rps) — 10개 네임스페이스라 하위 3개는 "기타" 로 묶인다 */
export function sampleChord(): ChartData['chord'] {
  const f: [string, string, number][] = [
    ['ingress', 'api-gateway', 1840],
    ['api-gateway', 'order', 620],
    ['api-gateway', 'catalog', 540],
    ['api-gateway', 'auth', 410],
    ['api-gateway', 'payment', 260],
    ['api-gateway', 'search', 230],
    ['order', 'payment', 240],
    ['order', 'catalog', 180],
    ['order', 'auth', 90],
    ['payment', 'auth', 120],
    ['catalog', 'search', 150],
    ['search', 'catalog', 40],
    ['order', 'notification', 70],
    ['payment', 'notification', 45],
    ['batch', 'catalog', 35],
    ['batch', 'order', 20],
    ['monitoring', 'api-gateway', 12],
    ['monitoring', 'payment', 8],
  ];
  const { names, matrix, folded } = flowMatrix(
    f.map(([s, t, value]) => ({ metric: { source: s, destination: t }, value })),
    { sourceLabel: 'source', targetLabel: 'destination', maxGroups: 8, includeSelf: false, minValue: 0 },
  );
  return { names, matrix, unit: 'rps', folded, unprotected: ['catalog', 'search'] };
}

/** 3개 클러스터의 노드(리전 라벨) + Pod 배치. 온프레미스 노드와 라벨 없는 노드 포함 */
export function sampleCartogram(): ChartData['cartogram'] {
  const r = rng(31);
  const plan: [region: string | null, nodes: number, podsPerNode: number, cpu: number | null][] = [
    ['ap-northeast-2', 24, 38, 71],
    ['ap-northeast-1', 10, 30, 58],
    ['ap-northeast-3', 4, 22, 34],
    ['ap-southeast-1', 6, 26, 49],
    ['us-east-1', 8, 28, 82],
    ['us-west-2', 3, 18, null],
    ['eu-central-1', 5, 24, 27],
    ['onprem-dc1', 4, 20, 40],
    [null, 2, 12, 15],
  ];
  const nodes: NodeLike[] = [];
  const pods: PlacedPodLike[] = [];
  const cpu: { node: string; value: number }[] = [];
  for (const [region, n, ppn, c] of plan) {
    for (let i = 0; i < n; i++) {
      const name = `${region ?? 'node'}-${i}`;
      nodes.push({ metadata: { name, labels: region ? { 'topology.kubernetes.io/region': region } : {} } });
      const k = Math.round(ppn * (0.7 + r() * 0.6));
      for (let j = 0; j < k; j++) pods.push({ spec: { nodeName: name } });
      if (c != null) cpu.push({ node: name, value: Math.max(2, Math.min(98, c + gauss(r) * 8)) });
    }
  }
  const agg = aggregateNodes(nodes, pods, 'topology.kubernetes.io/region');
  const colors = averageByRegion(cpu, agg.regionOfNode);
  const details = new Map([...agg.nodes].map(([k, n]) => [k, `노드 ${n}대`]));
  return { ...toRegions(agg.pods, colors, {}, details), sizeLabel: 'Pod 수', colorUnit: 'percent' };
}
