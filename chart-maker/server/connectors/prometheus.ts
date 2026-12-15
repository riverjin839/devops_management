/**
 * Prometheus HTTP API 클라이언트 (Thanos Query, Mimir 등 호환 엔드포인트도 동일).
 */
import { MAX_POINTS_PER_SERIES, PrometheusError, type MetricsSource, type PromSeries, type PromVector } from '../../src/resolve/sources';

export { MAX_POINTS_PER_SERIES, PrometheusError, scopeQuery, sumSeries } from '../../src/resolve/sources';
export type { MetricsSource, PromSeries, PromVector } from '../../src/resolve/sources';

export class PrometheusClient implements MetricsSource {
  constructor(
    private readonly cfg: { url: string; token?: string; timeoutMs?: number; fetchImpl?: typeof fetch },
  ) {}

  private async call(path: string, params: Record<string, string>): Promise<{ resultType: string; result: unknown[] }> {
    const f = this.cfg.fetchImpl ?? fetch;
    const res = await f(new URL(path, this.cfg.url.endsWith('/') ? this.cfg.url : `${this.cfg.url}/`), {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        ...(this.cfg.token ? { authorization: `Bearer ${this.cfg.token}` } : {}),
      },
      body: new URLSearchParams(params),
      signal: AbortSignal.timeout(this.cfg.timeoutMs ?? 15000),
    });
    const body = (await res.json().catch(() => null)) as { status?: string; error?: string; data?: { resultType: string; result: unknown[] } } | null;
    if (!res.ok || body?.status !== 'success' || !body.data) {
      throw new PrometheusError(`Prometheus ${path}: ${body?.error ?? res.statusText}`, res.status);
    }
    return body.data;
  }

  async queryRange(expr: string, startMs: number, endMs: number, stepSec: number): Promise<PromSeries[]> {
    const points = (endMs - startMs) / 1000 / stepSec;
    if (points > MAX_POINTS_PER_SERIES) {
      throw new PrometheusError(`구간 ${Math.ceil(points)}포인트 > ${MAX_POINTS_PER_SERIES}: step 을 늘리거나 기간을 줄이세요`, 400);
    }
    const data = await this.call('api/v1/query_range', {
      query: expr,
      start: String(startMs / 1000),
      end: String(endMs / 1000),
      step: String(stepSec),
    });
    if (data.resultType !== 'matrix') throw new PrometheusError(`matrix 가 아닌 결과: ${data.resultType}`);
    return (data.result as { metric: Record<string, string>; values: [number, string][] }[]).map((s) => ({
      metric: s.metric,
      values: s.values.map(([t, val]) => [t * 1000, Number(val)] as const),
    }));
  }

  async instant(expr: string, timeMs?: number): Promise<PromVector[]> {
    const data = await this.call('api/v1/query', { query: expr, ...(timeMs ? { time: String(timeMs / 1000) } : {}) });
    if (data.resultType !== 'vector') throw new PrometheusError(`vector 가 아닌 결과: ${data.resultType}`);
    return (data.result as { metric: Record<string, string>; value: [number, string] }[]).map((s) => ({ metric: s.metric, value: Number(s.value[1]) }));
  }
}

