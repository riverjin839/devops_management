/**
 * 두 시계열을 같은 시간 격자에 맞춘다 (이중 축 차트용).
 * 각 격자 구간 안 샘플의 평균을 쓰고, 샘플이 없으면 null (선은 끊고 막대는 생략).
 */
import type { AlignedPoint } from '../core/spec';
import type { Sample } from './ohlc';

export function alignSeries(
  left: readonly Sample[],
  right: readonly Sample[],
  range: { start: number; end: number },
  stepMs: number,
): AlignedPoint[] {
  if (stepMs <= 0) throw new Error('stepMs must be > 0');
  const first = Math.floor(range.start / stepMs) * stepMs;
  const n = Math.max(0, Math.ceil((range.end - first) / stepMs));
  const acc = (samples: readonly Sample[]) => {
    const sum = new Float64Array(n);
    const cnt = new Uint32Array(n);
    for (const [t, v] of samples) {
      if (!Number.isFinite(v) || t < first || t >= range.end) continue;
      const i = Math.floor((t - first) / stepMs);
      sum[i]! += v;
      cnt[i]!++;
    }
    return (i: number) => (cnt[i] ? sum[i]! / cnt[i]! : null);
  };
  const L = acc(left);
  const R = acc(right);
  return Array.from({ length: n }, (_, i) => ({ t: first + i * stepMs, left: L(i), right: R(i) }));
}
