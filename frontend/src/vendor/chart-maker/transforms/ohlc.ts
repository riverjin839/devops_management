/**
 * 시계열 샘플 → 버킷 OHLC.
 * open = 버킷 첫 샘플, close = 마지막 샘플, high/low = 최대/최소.
 * 빈 버킷은 count=0, 값은 직전 close 로 채워(평평한 캔들) 축이 끊기지 않게 하되 렌더러가 결측으로 표시한다.
 */
import type { Candle } from '../core/spec';

export type Sample = readonly [t: number, v: number];

export function toOHLC(samples: readonly Sample[], range: { start: number; end: number }, bucketMs: number): Candle[] {
  if (bucketMs <= 0) throw new Error('bucketMs must be > 0');
  const first = Math.floor(range.start / bucketMs) * bucketMs;
  const n = Math.max(0, Math.ceil((range.end - first) / bucketMs));
  const buckets: (Candle | null)[] = new Array(n).fill(null);

  const sorted = [...samples].filter(([, v]) => Number.isFinite(v)).sort((a, b) => a[0] - b[0]);
  for (const [t, v] of sorted) {
    if (t < first || t >= range.end) continue;
    const i = Math.floor((t - first) / bucketMs);
    const b = buckets[i];
    if (!b) buckets[i] = { t: first + i * bucketMs, open: v, high: v, low: v, close: v, count: 1 };
    else {
      b.high = Math.max(b.high, v);
      b.low = Math.min(b.low, v);
      b.close = v;
      b.count++;
    }
  }

  const out: Candle[] = [];
  let prev: number | null = null;
  for (let i = 0; i < n; i++) {
    const b = buckets[i];
    if (b) {
      out.push(b);
      prev = b.close;
    } else if (prev != null) {
      out.push({ t: first + i * bucketMs, open: prev, high: prev, low: prev, close: prev, count: 0 });
    }
    // 첫 샘플 이전의 빈 버킷은 버린다
  }
  return out;
}

/** 캔들 수가 max 를 넘으면 인접 버킷을 합쳐 다시 집계 */
export function coarsen(candles: Candle[], max: number): Candle[] {
  if (candles.length <= max) return candles;
  const k = Math.ceil(candles.length / max);
  const out: Candle[] = [];
  for (let i = 0; i < candles.length; i += k) {
    const group = candles.slice(i, i + k);
    const real = group.filter((c) => c.count > 0);
    const src = real.length ? real : group;
    out.push({
      t: group[0]!.t,
      open: src[0]!.open,
      close: src[src.length - 1]!.close,
      high: Math.max(...src.map((c) => c.high)),
      low: Math.min(...src.map((c) => c.low)),
      count: real.reduce((s, c) => s + c.count, 0),
    });
  }
  return out;
}
