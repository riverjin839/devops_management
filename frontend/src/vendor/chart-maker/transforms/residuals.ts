/**
 * 잔차 계산과 요약 통계.
 * residual = actual − predicted (양수 = 예측보다 더 씀 → OOM·스로틀 위험)
 */
import type { ResidualPoint } from '../core/spec';

export interface Pair {
  id: string;
  namespace?: string;
  predicted: number;
  actual: number;
}

export function toResiduals(pairs: readonly Pair[]): ResidualPoint[] {
  return pairs
    .filter((p) => Number.isFinite(p.predicted) && Number.isFinite(p.actual))
    .map((p) => ({ ...p, residual: p.actual - p.predicted }));
}

export interface ResidualStats {
  n: number;
  mean: number;
  /** 표본 표준편차 (n−1) */
  sd: number;
  /** |residual − mean| > k·sd */
  outliers: ResidualPoint[];
  /** 예측값 구간별 잔차 평균 — 편향(곡선 형태)과 분산 증가 확인용 */
  trend: { x: number; mean: number; spread: number }[];
}

export function residualStats(points: readonly ResidualPoint[], k = 2, bins = 8): ResidualStats {
  const n = points.length;
  if (n === 0) return { n, mean: 0, sd: 0, outliers: [], trend: [] };
  const mean = points.reduce((s, p) => s + p.residual, 0) / n;
  const sd = n > 1 ? Math.sqrt(points.reduce((s, p) => s + (p.residual - mean) ** 2, 0) / (n - 1)) : 0;
  const outliers = sd > 0 ? points.filter((p) => Math.abs(p.residual - mean) > k * sd) : [];
  outliers.sort((a, b) => Math.abs(b.residual) - Math.abs(a.residual));

  // 예측값 분위 구간으로 나눠 평균·퍼짐 계산 (구간마다 점 수가 비슷하도록)
  const sorted = [...points].sort((a, b) => a.predicted - b.predicted);
  const per = Math.max(3, Math.ceil(n / bins));
  const trend: ResidualStats['trend'] = [];
  for (let i = 0; i < n; i += per) {
    const g = sorted.slice(i, i + per);
    if (g.length < 3) break;
    const m = g.reduce((s, p) => s + p.residual, 0) / g.length;
    const spread = Math.sqrt(g.reduce((s, p) => s + (p.residual - m) ** 2, 0) / (g.length - 1));
    trend.push({ x: g.reduce((s, p) => s + p.predicted, 0) / g.length, mean: m, spread });
  }
  return { n, mean, sd, outliers, trend };
}

/** 점이 너무 많으면 결정적(seeded) 표본 추출. 이상치는 항상 남긴다. */
export function samplePoints(points: readonly ResidualPoint[], max: number, keep: ReadonlySet<string>, seed = 1): ResidualPoint[] {
  if (points.length <= max) return [...points];
  let s = seed >>> 0 || 1;
  const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const must = points.filter((p) => keep.has(p.id));
  const rest = points.filter((p) => !keep.has(p.id));
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [rest[i], rest[j]] = [rest[j]!, rest[i]!];
  }
  return [...must, ...rest.slice(0, Math.max(0, max - must.length))];
}
