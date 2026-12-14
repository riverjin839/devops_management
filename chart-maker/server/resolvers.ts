/**
 * 차트 스펙 → 렌더러 입력 데이터.
 * 데이터 원천은 MetricsSource / ClusterSource 인터페이스로만 접근해 테스트에서 가짜로 바꿀 수 있다.
 */
import { absoluteRange, type TimeRange } from '../src/core/spec';
import type { GanttTask, ArcSpec, CandlestickSpec, CartogramSpec, ChordSpec, ChartData, ChartSpec, DendrogramSpec, DualAxisSpec, GanttSpec, HorizonSeries, HorizonSpec, ResidualSpec } from '../src/core/spec';
import { clipToRange, pairEvents, tasksFromArgoApps, tasksFromJobs } from '../src/transforms/intervals';
import { coarsen, toOHLC } from '../src/transforms/ohlc';
import { alignSeries } from '../src/transforms/align';
import { toResiduals, type Pair } from '../src/transforms/residuals';
import { scopeQuery, sumSeries, type MetricsSource } from './connectors/prometheus';
import { parseQuantity, type ClusterSource } from './connectors/kubernetes';
import { DocSourceError, type DocumentSource } from './connectors/documents';
import { rankSeries, toGrid } from '../src/transforms/horizon';
import { buildResourceTree } from '../src/transforms/tree';
import { cosineDistance, distanceMatrix, tfidf } from '../src/transforms/text';
import { agglomerate } from '../src/transforms/cluster';
import { arrangeArc, linkGraph } from '../src/transforms/docs';
import type { Sample } from '../src/transforms/ohlc';
import { flowMatrix, namespacesWithIngressPolicy } from '../src/transforms/flows';
import { aggregateNodes, averageByRegion, toRegions } from '../src/transforms/regions';

export interface Ctx {
  metrics: MetricsSource;
  cluster: ClusterSource;
  /** 서버에 설정된 문서 원천 (없으면 문서 차트 요청은 400) */
  docs?: Partial<Record<'git' | 'confluence', DocumentSource>>;
  now?: () => number;
}

/**
 * 격자 칸(gridSec) 평균용 원 표본 간격: 1분(칸이 짧으면 칸의 1/4), 최소 15초.
 * 기간이 길면 Prometheus 한 시계열 11,000점 한도에 맞춰 늘린다.
 */
export function sampleStepSec(range: { start: number; end: number }, gridSec: number): number {
  const byLimit = Math.ceil((range.end - range.start) / 1000 / 10_000);
  return Math.min(gridSec, Math.max(15, byLimit, Math.min(60, Math.floor(gridSec / 4))));
}

/** kube-apiserver --event-ttl 기본값 */
const EVENT_TTL_MS = 3600_000;

/** 계층 군집은 O(n³) — 이 이상이면 scope 를 좁히도록 */
export const MAX_CLUSTER_DOCS = 300;

const rangeOf = (s: { range: TimeRange }, ctx: Ctx) => {
  const { start, end } = absoluteRange(s.range, ctx.now?.() ?? Date.now());
  if (!(end > start)) throw Object.assign(new Error('range.end 는 range.start 보다 뒤여야 합니다'), { status: 400 });
  return { start, end };
};

export async function resolveGantt(spec: GanttSpec, ctx: Ctx): Promise<ChartData['gantt']> {
  const range = rangeOf(spec, ctx);
  const now = ctx.now?.() ?? Date.now();
  const ns = await ctx.cluster.allowedNamespaces(spec.namespaces);
  const inScope = (n?: string) => ns === 'all' || (n != null && ns.includes(n));

  const warnings: string[] = [];
  const forbidden = (err: { code?: number; status?: number }) => err.code === 403 || err.status === 403;

  const jobs = spec.sources.includes('jobs') ? ctx.cluster.listJobs(ns, spec.jobLabelSelector).then(tasksFromJobs) : [];
  const deploys = spec.sources.includes('argocd')
    ? ctx.cluster
        .listArgoApps()
        .then((apps) => tasksFromArgoApps(apps).filter((t) => inScope(t.namespace)))
        .catch((err) => {
          // Argo CD Application 은 argocd 네임스페이스에 있어 일반 사용자는 못 읽는 경우가 많다 → 배포만 빼고 그린다
          if (!forbidden(err)) throw err;
          warnings.push('Argo CD 배포 이력: Application 조회 권한이 없어 제외');
          return [];
        })
    : [];

  let maint: Promise<GanttTask[]> | GanttTask[] = [];
  if (spec.sources.includes('nodeMaintenance')) {
    if (ns !== 'all') {
      // 노드는 클러스터 범위 자원 → 전체 권한이 있는 사용자에게만
      warnings.push('노드 유지보수: 클러스터 전체 조회 권한이 없어 제외');
    } else {
      maint = Promise.all([ctx.cluster.listNodeEvents(), ctx.cluster.listNodes()]).then(([evs, nodes]) => {
        const paired = pairEvents(evs, {
          startReason: 'NodeNotSchedulable',
          endReason: 'NodeSchedulable',
          category: 'maintenance',
          label: (node) => `${node} 유지보수 (cordon)`,
        });
        const open = new Set(paired.tasks.filter((t) => t.end == null).map((t) => t.label));
        const cordonedUnknown = nodes
          .filter((n) => n.spec?.unschedulable && n.metadata?.name && !open.has(`${n.metadata.name} 유지보수 (cordon)`))
          .map((n) => n.metadata!.name!);
        if (paired.unknownStart.length) warnings.push(`시작 시각을 알 수 없는 uncordon ${paired.unknownStart.length}건 (${paired.unknownStart.slice(0, 3).join(', ')}) — 막대에서 제외`);
        if (cordonedUnknown.length) warnings.push(`지금 cordon 상태지만 시작 시각을 알 수 없는 노드 ${cordonedUnknown.length}대 (${cordonedUnknown.slice(0, 3).join(', ')})`);
        // kube-apiserver --event-ttl 기본 1시간: 그보다 오래된 cordon/uncordon 은 이벤트가 이미 지워졌다
        if (range.start < now - EVENT_TTL_MS) warnings.push('노드 유지보수는 K8s Event 보존 기간(기본 1시간) 안의 것만 보입니다');
        return paired.tasks;
      });
    }
  }

  const all = (await Promise.all([jobs, deploys, maint])).flat();
  return { tasks: clipToRange(all, range.start, range.end, spec.options.sort), now, ...(warnings.length ? { warnings } : {}) };
}

export async function resolveCandlestick(spec: CandlestickSpec, ctx: Ctx): Promise<ChartData['candlestick']> {
  const range = rangeOf(spec, ctx);
  const ns = await ctx.cluster.allowedNamespaces(spec.namespaces);
  const q = spec.query;
  const series = await ctx.metrics.queryRange(scopeQuery(q.expr, ns), range.start, range.end, q.sampleStepSec);
  const candles = coarsen(toOHLC(sumSeries(series), range, q.bucketSec * 1000), spec.options.maxCandles);

  const references = await Promise.all(
    spec.referenceLines.map(async (r) => {
      if (r.value != null) return { label: r.label, value: r.value };
      if (!r.expr) throw Object.assign(new Error(`기준선 "${r.label}" 에 value 또는 expr 이 필요합니다`), { status: 400 });
      const vec = await ctx.metrics.instant(scopeQuery(r.expr, ns), range.end);
      return { label: r.label, value: vec.reduce((s, x) => s + x.value, 0) };
    }),
  );
  return { candles, references, unit: q.unit };
}

export async function resolveDualAxis(spec: DualAxisSpec, ctx: Ctx): Promise<ChartData['dualAxis']> {
  const range = rangeOf(spec, ctx);
  const ns = await ctx.cluster.allowedNamespaces(spec.namespaces);
  const sampleStep = sampleStepSec(range, spec.stepSec);
  const [l, r] = await Promise.all(
    [spec.left, spec.right].map((s) => ctx.metrics.queryRange(scopeQuery(s.expr, ns), range.start, range.end, sampleStep)),
  );
  return { points: alignSeries(sumSeries(l!), sumSeries(r!), range, spec.stepSec * 1000) };
}

export async function resolveResidual(spec: ResidualSpec, ctx: Ctx): Promise<ChartData['residual']> {
  const range = rangeOf(spec, ctx);
  const ns = await ctx.cluster.allowedNamespaces(spec.namespaces);
  const windowSec = Math.round((range.end - range.start) / 1000);
  const p = spec.prediction;

  if (p.kind === 'promql') {
    const [pred, act] = await Promise.all([
      ctx.metrics.instant(scopeQuery(p.predictedExpr, ns), range.end),
      ctx.metrics.instant(scopeQuery(p.actualExpr, ns), range.end),
    ]);
    const key = (m: Record<string, string>) => [m.namespace ?? '', m.pod ?? '', m.container ?? ''].join('/');
    const actual = new Map(act.map((a) => [key(a.metric), a.value]));
    const pairs: Pair[] = pred.flatMap((x) => {
      const a = actual.get(key(x.metric));
      return a == null ? [] : [{ id: labelOf(x.metric), namespace: x.metric.namespace, predicted: x.value, actual: a }];
    });
    return { points: toResiduals(pairs), unit: p.unit };
  }

  // VPA: target 추천값(컨테이너 단위) vs 기간 중 각 Pod 컨테이너의 최대 사용량
  const vpas = await ctx.cluster.listVpas(ns);
  const pairs: Pair[] = [];
  await Promise.all(
    vpas.map(async (vpa) => {
      const namespace = vpa.metadata?.namespace;
      const workload = vpa.spec?.targetRef?.name;
      if (!namespace || !workload) return;
      for (const rec of vpa.status?.recommendation?.containerRecommendations ?? []) {
        const target = rec.target?.[p.resource];
        if (!target || !rec.containerName) continue;
        const predicted = parseQuantity(target);
        const podRe = podPattern(vpa.spec?.targetRef?.kind, workload);
        if (!podRe) continue;
        const sel = `namespace="${namespace}",container="${rec.containerName}",pod=~"${podRe}"`;
        // cpu 는 rate 결과에 대한 subquery 로 기간 최대값
        const inner =
          p.resource === 'memory'
            ? `container_memory_working_set_bytes{${sel}}[${windowSec}s]`
            : `rate(container_cpu_usage_seconds_total{${sel}}[5m])[${windowSec}s:1m]`;
        const expr = `max by (namespace, pod, container) (max_over_time(${inner}))`;
        const vec = await ctx.metrics.instant(expr, range.end);
        for (const v of vec) pairs.push({ id: labelOf(v.metric), namespace, predicted, actual: v.value });
      }
    }),
  );
  return { points: toResiduals(pairs), unit: p.resource === 'memory' ? 'bytes' : 'cores' };
}

/**
 * 워크로드 이름 → Pod 이름 정규식. "api-.*" 처럼 접두어만 쓰면 api-gateway 의 Pod 까지 섞이므로
 * 컨트롤러별 이름 규칙에 맞춘다. 규칙을 모르는 종류는 null (잘못 짝짓느니 뺀다).
 */
export function podPattern(kind: string | undefined, name: string): string | null {
  const n = escapeRe(name);
  switch (kind) {
    case 'Deployment':
    case 'Rollout': // Argo Rollouts 도 같은 규칙
      return `${n}-[a-z0-9]{5,10}-[a-z0-9]{5}`; // <deploy>-<pod-template-hash>-<suffix>
    case 'StatefulSet':
      return `${n}-[0-9]+`;
    case 'CronJob':
      return `${n}-[0-9]+-[a-z0-9]{5}`; // <cronjob>-<예약 시각>-<suffix>
    case 'DaemonSet':
    case 'ReplicaSet':
    case 'Job':
      return `${n}-[a-z0-9]{5}`;
    default:
      return null;
  }
}

const labelOf = (m: Record<string, string>) => (m.container ? `${m.pod ?? '?'}/${m.container}` : (m.pod ?? JSON.stringify(m)));
/** PromQL 문자열 안의 정규식이므로 역슬래시를 두 번 */
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\\\$&');

export async function resolveHorizon(spec: HorizonSpec, ctx: Ctx): Promise<ChartData['horizon']> {
  const range = rangeOf(spec, ctx);
  const ns = await ctx.cluster.allowedNamespaces(spec.namespaces);
  const q = spec.query;
  const stepMs = q.stepSec * 1000;
  // 칸마다 점 하나만 찍으면 칸 사이의 급등을 놓친다 → 촘촘히 받아 칸 평균
  const raw = await ctx.metrics.queryRange(scopeQuery(q.expr, ns), range.start, range.end, sampleStepSec(range, q.stepSec));
  // 같은 라벨 값의 시계열은 한 계열로 (격자 칸 평균)
  const groups = new Map<string, Sample[]>();
  for (const s of raw) {
    const key = s.metric[q.seriesLabel] ?? '(라벨 없음)';
    groups.set(key, [...(groups.get(key) ?? []), ...s.values]);
  }
  const series: HorizonSeries[] = [...groups.entries()].map(([key, samples]) => ({ key, values: toGrid(samples, range, stepMs) }));
  const observedMax = Math.max(0, ...series.flatMap((s) => s.values.filter((v): v is number => v != null)));
  const max = spec.scale.kind === 'percent' ? 100 : spec.scale.kind === 'fixed' ? spec.scale.max : observedMax || 1;
  const ranked = rankSeries(series, spec.options.sort, spec.options.maxSeries);
  return { start: Math.floor(range.start / stepMs) * stepMs, stepMs, max, unit: q.unit, series: ranked.series, omitted: ranked.omitted };
}

function docSource(ctx: Ctx, name: 'git' | 'confluence'): DocumentSource {
  const s = ctx.docs?.[name];
  if (!s) throw new DocSourceError(`문서 원천 "${name}" 이 서버에 설정되지 않았습니다`);
  return s;
}

export async function resolveDendrogram(spec: DendrogramSpec, ctx: Ctx): Promise<ChartData['dendrogram']> {
  const src = spec.source;
  if (src.kind === 'resources') {
    const ns = await ctx.cluster.allowedNamespaces(spec.namespaces);
    const [pods, replicaSets, jobs] = await Promise.all([ctx.cluster.listPods(ns), ctx.cluster.listReplicaSets(ns), ctx.cluster.listJobs(ns)]);
    return { root: buildResourceTree(spec.cluster, { pods, replicaSets, jobs }), mode: 'hierarchy', valueLabel: 'Pod 수' };
  }
  const docs = await docSource(ctx, src.docs.source).load(src.docs.scope);
  if (docs.length > MAX_CLUSTER_DOCS) throw new DocSourceError(`문서 ${docs.length}건 — 계층 군집은 ${MAX_CLUSTER_DOCS}건 이하에서 지원합니다. scope 를 좁혀 주세요`);
  const vecs = tfidf(docs.map((d) => d.text));
  const D = distanceMatrix(vecs, cosineDistance);
  const root = agglomerate(
    docs.map((d) => ({ id: d.id, name: d.title, kind: d.category, url: d.url })),
    D,
    src.linkage,
  );
  return { root, mode: 'linkage', valueLabel: '코사인 거리', cutHeight: src.cutHeight };
}

export async function resolveArc(spec: ArcSpec, ctx: Ctx): Promise<ChartData['arc']> {
  const docs = await docSource(ctx, spec.docs.source).load(spec.docs.scope);
  return arrangeArc(linkGraph(docs), spec.options);
}

export async function resolveChord(spec: ChordSpec, ctx: Ctx): Promise<ChartData['chord']> {
  const range = rangeOf(spec, ctx);
  const ns = await ctx.cluster.allowedNamespaces(spec.namespaces);
  const q = spec.query;
  const expr = scopeQuery(q.expr.replaceAll('$range', `${Math.round((range.end - range.start) / 1000)}s`), ns);
  const vec = await ctx.metrics.instant(expr, range.end);
  const { names, matrix, folded } = flowMatrix(vec, { sourceLabel: q.sourceLabel, targetLabel: q.targetLabel, ...spec.options });

  let unprotected: string[] | null = null;
  if (spec.checkNetworkPolicies) {
    const policies = await ctx.cluster.listNetworkPolicies(ns).catch((err: { code?: number; status?: number }) => {
      // NetworkPolicy 조회 권한만 없는 경우: 차트는 그리고 경고만 "확인 안 함" 으로
      if (err.code === 403 || err.status === 403) return null;
      throw err;
    });
    if (policies) {
      const protectedNs = namespacesWithIngressPolicy(policies);
      const inScope = (n: string) => ns === 'all' || ns.includes(n);
      // "기타" 로 묶인 네임스페이스도 빠뜨리지 않도록 원 벡터에서 도착지를 모은다
      const targets = new Set<string>();
      for (const v of vec) {
        const s = v.metric[q.sourceLabel] || 'unknown';
        const t = v.metric[q.targetLabel] || 'unknown';
        if (Number.isFinite(v.value) && v.value > 0 && v.value >= spec.options.minValue && s !== t) targets.add(t);
      }
      unprotected = [...targets].filter((n) => n !== 'unknown' && inScope(n) && !protectedNs.has(n)).sort();
    }
  }
  return { names, matrix, unit: q.unit, folded, unprotected };
}

export async function resolveCartogram(spec: CartogramSpec, ctx: Ctx): Promise<ChartData['cartogram']> {
  const range = rangeOf(spec, ctx);
  const src = spec.source;
  const ns = await ctx.cluster.allowedNamespaces(spec.namespaces);

  if (src.kind === 'kubernetes') {
    // 노드는 클러스터 범위 자원
    if (ns !== 'all') throw Object.assign(new Error('kubernetes 원천 카토그램은 클러스터 전체 조회 권한이 필요합니다'), { status: 403 });
    const [nodes, pods] = await Promise.all([ctx.cluster.listNodes(), src.size === 'pods' ? ctx.cluster.listPods('all') : []]);
    const agg = aggregateNodes(nodes, pods, src.regionLabel);
    let colors = new Map<string, number>();
    if (src.colorExpr) {
      const vec = await ctx.metrics.instant(scopeQuery(src.colorExpr, ns), range.end);
      const values = vec.map((v) => ({ node: v.metric[src.colorNodeLabel] ?? '', value: v.value }));
      // 라벨 값이 노드 이름이 아니면(예: node_exporter 의 instance="10.0.1.2:9100") 조용히 "데이터 없음" 이 되므로 알려 준다
      if (values.length && !values.some((x) => agg.regionOfNode.has(x.node))) {
        throw Object.assign(
          new Error(`colorExpr 결과의 "${src.colorNodeLabel}" 라벨 값이 노드 이름과 하나도 일치하지 않습니다 (예: "${values[0]!.node}"). 노드 이름을 담은 라벨을 colorNodeLabel 로 지정하세요`),
          { status: 400 },
        );
      }
      colors = averageByRegion(values, agg.regionOfNode);
    }
    const sizes = src.size === 'pods' ? agg.pods : agg.nodes;
    const details = new Map([...agg.nodes].map(([r, n]) => [r, `노드 ${n}대`]));
    return {
      ...toRegions(sizes, colors, spec.coordinates, details),
      sizeLabel: src.size === 'pods' ? 'Pod 수' : '노드 수',
      colorUnit: src.colorExpr ? src.colorUnit : null,
    };
  }

  /** 규모는 리전별 합계, 지표(사용률 등)는 리전별 평균 — 한 리전에 클러스터가 여럿이면 합하면 안 됨 */
  const byRegion = (vec: { metric: Record<string, string>; value: number }[], how: 'sum' | 'mean') => {
    const acc = new Map<string, [number, number]>();
    for (const v of vec) {
      if (!Number.isFinite(v.value)) continue;
      const r = v.metric[src.regionLabel] ?? '(region 라벨 없음)';
      const a = acc.get(r) ?? [0, 0];
      acc.set(r, [a[0] + v.value, a[1] + 1]);
    }
    return new Map([...acc].map(([r, [sum, n]]) => [r, how === 'sum' ? sum : sum / n]));
  };
  const [sizeVec, colorVec] = await Promise.all([
    ctx.metrics.instant(scopeQuery(src.sizeExpr, ns), range.end),
    src.colorExpr ? ctx.metrics.instant(scopeQuery(src.colorExpr, ns), range.end) : Promise.resolve([]),
  ]);
  return {
    ...toRegions(byRegion(sizeVec, 'sum'), byRegion(colorVec, 'mean'), spec.coordinates),
    sizeLabel: src.sizeLabel,
    colorUnit: src.colorExpr ? src.colorUnit : null,
  };
}

export async function resolveChart(spec: ChartSpec, ctx: Ctx): Promise<ChartData[ChartSpec['chart']]> {
  switch (spec.chart) {
    case 'gantt':
      return resolveGantt(spec, ctx);
    case 'candlestick':
      return resolveCandlestick(spec, ctx);
    case 'dualAxis':
      return resolveDualAxis(spec, ctx);
    case 'residual':
      return resolveResidual(spec, ctx);
    case 'horizon':
      return resolveHorizon(spec, ctx);
    case 'dendrogram':
      return resolveDendrogram(spec, ctx);
    case 'arc':
      return resolveArc(spec, ctx);
    case 'chord':
      return resolveChord(spec, ctx);
    case 'cartogram':
      return resolveCartogram(spec, ctx);
  }
}

/* ───────────── 편집 화면 보조: PromQL 결과 라벨 확인 (필드 매핑용) ───────────── */

export interface LabelProbe {
  /** 결과 시계열 수 */
  series: number;
  /** 라벨 이름별 서로 다른 값 수와 예시 값 (최대 5개) */
  labels: { name: string; distinct: number; examples: string[] }[];
}

/**
 * 쿼리를 한 번 instant 로 실행해 결과에 어떤 라벨이 있는지 알려 준다.
 * 차트 조회와 같은 권한 규칙($namespace 치환)을 따르고, 값이 아니라 라벨만 돌려준다.
 */
export async function probeLabels(input: { expr: string; namespaces: string[]; range?: ChartSpec['range'] }, ctx: Ctx): Promise<LabelProbe> {
  const range = input.range ? rangeOf({ range: input.range }, ctx) : { start: (ctx.now?.() ?? Date.now()) - 3600_000, end: ctx.now?.() ?? Date.now() };
  const ns = await ctx.cluster.allowedNamespaces(input.namespaces);
  const expr = scopeQuery(input.expr.replaceAll('$range', `${Math.round((range.end - range.start) / 1000)}s`), ns);
  const vec = await ctx.metrics.instant(expr, range.end);
  const values = new Map<string, Set<string>>();
  for (const v of vec) {
    for (const [k, val] of Object.entries(v.metric)) {
      if (k === '__name__') continue;
      let set = values.get(k);
      if (!set) values.set(k, (set = new Set()));
      if (set.size < 1000) set.add(val);
    }
  }
  const labels = [...values.entries()]
    .map(([name, set]) => ({ name, distinct: set.size, examples: [...set].sort().slice(0, 5) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { series: vec.length, labels };
}
