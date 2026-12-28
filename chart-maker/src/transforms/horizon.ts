/**
 * 호라이즌 차트용 변환.
 * 계열별 시계열을 같은 시간 격자로 맞추고, 정렬·상한 적용, 띠(band) 높이 계산.
 */
import type { HorizonSeries } from '../core/spec';
import type { Sample } from './ohlc';

/** 같은 격자 칸 안 샘플은 평균, 빈 칸은 null */
export function toGrid(samples: readonly Sample[], range: { start: number; end: number }, stepMs: number): (number | null)[] {
  const first = Math.floor(range.start / stepMs) * stepMs;
  const n = Math.max(0, Math.ceil((range.end - first) / stepMs));
  const sum = new Float64Array(n);
  const cnt = new Uint32Array(n);
  for (const [t, v] of samples) {
    if (!Number.isFinite(v) || t < first || t >= range.end) continue;
    const i = Math.floor((t - first) / stepMs);
    sum[i]! += v;
    cnt[i]!++;
  }
  return Array.from({ length: n }, (_, i) => (cnt[i] ? sum[i]! / cnt[i]! : null));
}

export interface SeriesStats {
  mean: number;
  peak: number;
  peakIndex: number;
  /** 최상단 띠에 있던 시간 비율 (0~1) */
  topBandRatio: number;
}

export function seriesStats(values: readonly (number | null)[], max: number, bands: number): SeriesStats {
  let sum = 0;
  let n = 0;
  let peak = -Infinity;
  let peakIndex = -1;
  let top = 0;
  const topFloor = (max * (bands - 1)) / bands;
  values.forEach((v, i) => {
    if (v == null) return;
    sum += v;
    n++;
    if (v > peak) {
      peak = v;
      peakIndex = i;
    }
    if (v > topFloor) top++;
  });
  return n ? { mean: sum / n, peak, peakIndex, topBandRatio: top / n } : { mean: 0, peak: 0, peakIndex: -1, topBandRatio: 0 };
}

/** 정렬 후 상위 maxSeries 개만. 잘린 개수를 함께 돌려준다 */
export function rankSeries(
  series: HorizonSeries[],
  sort: 'peak' | 'mean' | 'name',
  maxSeries: number,
): { series: HorizonSeries[]; omitted: number } {
  const stat = new Map(series.map((s) => [s.key, seriesStats(s.values, 1, 1)]));
  const sorted = [...series].sort((a, b) => {
    if (sort === 'name') return a.key.localeCompare(b.key, undefined, { numeric: true });
    const sa = stat.get(a.key)!;
    const sb = stat.get(b.key)!;
    return sort === 'peak' ? sb.peak - sa.peak || sb.mean - sa.mean : sb.mean - sa.mean;
  });
  return { series: sorted.slice(0, maxSeries), omitted: Math.max(0, sorted.length - maxSeries) };
}

/**
 * 값 → 띠별 채움 비율 (0~1).
 * 예: max=100, bands=3, v=80 → [1, 1, 0.4]
 */
export function bandFill(v: number | null, max: number, bands: number): number[] {
  const out = new Array<number>(bands).fill(0);
  if (v == null || max <= 0) return out;
  const size = max / bands;
  const c = Math.max(0, Math.min(v, max));
  for (let b = 0; b < bands; b++) out[b] = Math.max(0, Math.min(1, (c - b * size) / size));
  return out;
}
