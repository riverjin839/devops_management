// 차트메이커의 노드 메트릭 조회식 — 문법은 백엔드 services/node_metrics/query.py. PromQL 칸에 그대로 적는다.
import type { NodeMetricDef } from '@/types';
import { absoluteRange, type ChartSpec } from '@/vendor/chart-maker/core/spec';
import { FIELDS, template, type ChartKind } from '@/vendor/chart-maker/editor/fields';
import { getAt, setAt } from '@/vendor/chart-maker/editor/path';

export type Agg = 'avg' | 'max' | 'min' | 'sum';
export const AGGS: [Agg, string][] = [['avg', '평균'], ['max', '최대'], ['min', '최소'], ['sum', '합계']];

export interface NodeExpr { metric: string; agg: Agg; byNode: boolean; nodes: string }

/** 노드 메트릭을 고를 수 있는 칸 — 나머지 PromQL 칸은 파드·네임스페이스 라벨이 있어야 한다 */
const PATHS: Partial<Record<ChartKind, string[]>> = {
  candlestick: ['query.expr'],
  dualAxis: ['left.expr', 'right.expr'],
  horizon: ['query.expr'],
  cartogram: ['source.colorExpr'],
};
export const takesNodeMetric = (spec: ChartSpec, path: string) =>
  !!PATHS[spec.chart]?.includes(path) && !(spec.chart === 'cartogram' && spec.source.kind !== 'kubernetes');

export const isNodeExpr = (expr: unknown): expr is string => typeof expr === 'string' && /\bnode_metric\s*\{/.test(expr);

/** 스펙이 실제로 쓰는 조회식 전부(기준선 포함) */
export function exprsOf(spec: ChartSpec): string[] {
  const lines = spec.chart === 'candlestick' ? spec.referenceLines.map((r) => r.expr) : [];
  return [...FIELDS[spec.chart].filter((f) => f.kind === 'promql').map((f) => getAt(spec, f.path)), ...lines]
    .filter((e): e is string => typeof e === 'string' && !!e);
}

const quoted = (nodes: string) => (nodes ? `, node=~"${nodes}"` : '');
export const buildNodeExpr = (e: NodeExpr) => `${e.agg}${e.byNode ? ' by (node) ' : ''}(node_metric{metric="${e.metric}"${quoted(e.nodes)}})`;

/** 고르기 칸이 만든 모양일 때만 읽는다 — 손으로 바꾼 식은 null */
export function readNodeExpr(expr: unknown): NodeExpr | null {
  const m = typeof expr === 'string'
    ? /^(avg|max|min|sum)( by \(node\) )?\(node_metric\{metric="([^"]+)"(?:, node=~"([^"]*)")?\}\)$/.exec(expr.trim()) : null;
  return m && { agg: m[1] as Agg, byNode: !!m[2], metric: m[3] ?? '', nodes: m[4] ?? '' };
}

const chartUnit = (unit: string) => ({ '%': 'percent', 코어: 'cores' }[unit] ?? unit);

function autoTitle(spec: ChartSpec, defs: NodeMetricDef[]): string {
  if (spec.chart === 'dualAxis') return `${spec.left.label} · ${spec.right.label}`;
  const e = spec.chart === 'horizon' || spec.chart === 'candlestick' ? readNodeExpr(spec.query.expr) : null;
  const name = defs.find((d) => d.key === e?.metric)?.name;
  return name ? (spec.chart === 'horizon' ? `노드별 ${name}` : name) : template(spec.chart).title;
}

/** 메트릭을 고르면 조회식과 함께 단위·이름·기준선·간격도 그 메트릭에 맞춘다. 손으로 고친 제목은 두고, 기간은 보관 시간 안으로 줄인다. */
export function applyNodeMetric(spec: ChartSpec, path: string, def: NodeMetricDef, defs: NodeMetricDef[], historyHours: number): ChartSpec {
  const prev = readNodeExpr(getAt(spec, path));
  const start = template(spec.chart);
  const wasAuto = [start.title, autoTitle(spec, defs)].includes(spec.title);
  const byNode = spec.chart === 'horizon' || spec.chart === 'cartogram';
  const agg = spec.chart === 'horizon' ? (def.direction === 'lte' ? 'min' : 'max') : prev?.agg ?? 'avg';
  const unit = chartUnit(def.unit);
  const base = path.split('.')[0] ?? '';

  const patch: Record<string, unknown> = { [path]: buildNodeExpr({ metric: def.key, agg, byNode, nodes: prev?.nodes ?? '' }) };
  if (spec.chart === 'cartogram') Object.assign(patch, { 'source.colorNodeLabel': 'node', 'source.colorUnit': unit });
  else patch[`${base}.unit`] = unit;
  if (spec.chart === 'dualAxis') Object.assign(patch, { [`${base}.label`]: def.name, [`${base}.mark`]: 'line', stepSec: 300 });
  if (spec.chart === 'horizon') Object.assign(patch, { 'query.seriesLabel': 'node', 'query.stepSec': 300, scale: { kind: unit === 'percent' ? 'percent' : 'max' } });
  if (spec.chart === 'candlestick') {
    const limits = [{ label: '경고', value: def.warn }, { label: '위험', value: def.crit }];
    Object.assign(patch, { 'query.bucketSec': 900, referenceLines: limits.filter((l) => l.value != null) });
  }
  if (tooLong(spec, historyHours)) patch.range = { last: `${historyHours}h` };

  let out = Object.entries(patch).reduce((s, [p, v]) => setAt(s, p, v), spec);
  if (wasAuto && spec.chart !== 'cartogram') out = setAt(out, 'title', autoTitle(out, defs));
  if (spec.subtitle === start.subtitle && spec.chart !== 'cartogram') out = setAt(out, 'subtitle', undefined);
  return out;
}

/** PromQL 로 되돌리기 — 메트릭에 맞춰 바꾼 단위·이름·기준선도 시작 스펙 값으로 */
export function clearNodeMetric(spec: ChartSpec, path: string, defs: NodeMetricDef[]): ChartSpec {
  const start = template(spec.chart);
  const back = {
    candlestick: ['query', 'referenceLines'], horizon: ['query', 'scale'], dualAxis: [path.split('.')[0] ?? ''],
    cartogram: ['source.colorExpr', 'source.colorNodeLabel', 'source.colorUnit'],
  }[spec.chart as 'candlestick' | 'horizon' | 'dualAxis' | 'cartogram'];
  const out = back.reduce((s, p) => setAt(s, p, getAt(start, p)), spec);
  return spec.title === autoTitle(spec, defs) ? setAt(out, 'title', autoTitle(out, defs)) : out;
}

/** 이력 보관 시간보다 앞을 보는 기간인지 */
export function tooLong(spec: ChartSpec, historyHours: number): boolean {
  const now = Date.now();
  return absoluteRange(spec.range, now).start < now - historyHours * 3600_000;
}
