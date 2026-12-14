/**
 * Prometheus HTTP API 클라이언트 (Thanos Query, Mimir 등 호환 엔드포인트도 동일).
 */
import type { Sample } from '../../src/transforms/ohlc';

export interface PromSeries {
  metric: Record<string, string>;
  values: Sample[];
}
export interface PromVector {
  metric: Record<string, string>;
  value: number;
}

export interface MetricsSource {
  queryRange(expr: string, startMs: number, endMs: number, stepSec: number): Promise<PromSeries[]>;
  instant(expr: string, timeMs?: number): Promise<PromVector[]>;
}

/** Prometheus 가 한 시계열에 돌려주는 최대 포인트 수 */
export const MAX_POINTS_PER_SERIES = 11000;

export class PrometheusError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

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

/** 여러 시계열을 시각별로 합산 (단일 계열이 필요한 차트용) */
export function sumSeries(series: PromSeries[]): Sample[] {
  const acc = new Map<number, number>();
  for (const s of series) for (const [t, val] of s.values) if (Number.isFinite(val)) acc.set(t, (acc.get(t) ?? 0) + val);
  return [...acc.entries()].sort((a, b) => a[0] - b[0]);
}

/**
 * PromQL 안의 $namespace 를 허용된 네임스페이스 정규식으로 치환.
 * 권한이 제한된 사용자인데 쿼리에 $namespace 가 없으면 다른 팀 데이터가 섞일 수 있어 거부한다.
 * (운영 환경에서는 prom-label-proxy 로 강제하는 것을 함께 권장)
 */
export function scopeQuery(expr: string, namespaces: string[] | 'all'): string {
  if (namespaces === 'all') return expr.replaceAll('$namespace', '.+');
  if (!expr.includes('$namespace')) {
    throw new PrometheusError('네임스페이스 권한이 제한된 사용자는 쿼리에 namespace=~"$namespace" 를 넣어야 합니다', 403);
  }
  if (namespaces.length === 0) throw new PrometheusError('조회 가능한 네임스페이스가 없습니다', 403);
  // PromQL 문자열 리터럴 안의 정규식 → 역슬래시 이중 이스케이프
  const re = namespaces.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\\\$&')).join('|');
  return expr.replaceAll('$namespace', re);
}
