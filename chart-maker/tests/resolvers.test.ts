import { describe, expect, it } from 'vitest';
import { ChartSpec } from '../src/core/spec';
import { resolveChart } from '../server/resolvers';
import { FakeMetrics, fakeCluster } from './fakes';

const range = { start: '2026-12-11T00:00:00Z', end: '2026-12-11T03:00:00Z' };
const T0 = Date.parse(range.start);
const H = 3600_000;

describe('resolvers', () => {
  it('gantt: Job·Argo·노드 이벤트를 합치고, 전체 권한 없으면 노드 유지보수는 제외', async () => {
    const cluster = fakeCluster({
      listJobs: async () => [{ metadata: { name: 'j', namespace: 'a', uid: '1' }, status: { startTime: '2026-12-11T01:00:00Z', completionTime: '2026-12-11T01:10:00Z' } }],
      listArgoApps: async () => [
        { metadata: { name: 'mine' }, spec: { destination: { namespace: 'a' } }, status: { history: [{ id: 1, deployedAt: '2026-12-11T02:00:00Z' }] } },
        { metadata: { name: 'other-team' }, spec: { destination: { namespace: 'z' } }, status: { history: [{ id: 1, deployedAt: '2026-12-11T02:00:00Z' }] } },
      ],
      listNodeEvents: async () => [{ reason: 'NodeNotSchedulable', involvedObject: { kind: 'Node', name: 'n1' }, lastTimestamp: '2026-12-11T00:30:00Z' }],
    });
    const spec = ChartSpec.parse({ chart: 'gantt', title: 't', range, namespaces: ['a'] });
    const data = (await resolveChart(spec, { metrics: new FakeMetrics(), cluster, now: () => T0 + 2.5 * H })) as { tasks: { label: string }[] };
    expect(data.tasks.map((t) => t.label)).toEqual(['j', 'mine 배포']);

    const all = ChartSpec.parse({ chart: 'gantt', title: 't', range });
    const data2 = (await resolveChart(all, { metrics: new FakeMetrics(), cluster, now: () => T0 + 2.5 * H })) as { tasks: { label: string }[] };
    expect(data2.tasks.map((t) => t.label)).toContain('n1 유지보수 (cordon)');
  });

  it('candlestick: $namespace 치환, 시계열 합산, 기준선 instant 조회', async () => {
    const metrics = new FakeMetrics(
      () => [
        { metric: { pod: 'a' }, values: [[T0, 1], [T0 + 60_000, 3]] },
        { metric: { pod: 'b' }, values: [[T0, 1], [T0 + H, 2]] },
      ],
      () => [{ metric: {}, value: 4 }, { metric: {}, value: 1 }],
    );
    const spec = ChartSpec.parse({
      chart: 'candlestick', title: 't', range, namespaces: ['payment'],
      query: { expr: 'cpu{namespace=~"$namespace"}', unit: 'cores' },
      referenceLines: [{ label: 'limit', expr: 'lim{namespace=~"$namespace"}' }, { label: 'fixed', value: 9 }],
    });
    const data = (await resolveChart(spec, { metrics, cluster: fakeCluster() })) as { candles: { open: number; close: number; count: number }[]; references: unknown[] };
    expect(metrics.calls[0]!.expr).toBe('cpu{namespace=~"payment"}');
    expect(data.candles[0]).toMatchObject({ open: 2, close: 3, count: 2 });
    expect(data.references).toEqual([{ label: 'limit', value: 5 }, { label: 'fixed', value: 9 }]);
  });

  it('residual(vpa): VPA target 과 기간 최대 사용량을 짝짓는다', async () => {
    const metrics = new FakeMetrics(undefined, (expr) =>
      expr.includes('container="app"') ? [{ metric: { namespace: 'a', pod: 'web-1', container: 'app' }, value: 600 * 2 ** 20 }] : [],
    );
    const cluster = fakeCluster({
      listVpas: async () => [
        {
          metadata: { name: 'web', namespace: 'a' },
          spec: { targetRef: { kind: 'Deployment', name: 'web' } },
          status: { recommendation: { containerRecommendations: [{ containerName: 'app', target: { memory: '512Mi', cpu: '100m' } }] } },
        },
      ],
    });
    const spec = ChartSpec.parse({ chart: 'residual', title: 't', range, namespaces: ['a'], prediction: { kind: 'vpa' } });
    const data = (await resolveChart(spec, { metrics, cluster })) as { points: { id: string; residual: number }[]; unit: string };
    expect(metrics.calls[0]!.expr).toBe(
      'max by (namespace, pod, container) (max_over_time(container_memory_working_set_bytes{namespace="a",container="app",pod=~"web-[a-z0-9]{5,10}-[a-z0-9]{5}"}[10800s]))',
    );
    expect(data.unit).toBe('bytes');
    expect(data.points).toEqual([expect.objectContaining({ id: 'web-1/app', residual: 88 * 2 ** 20 })]);
  });

  it('dualAxis: 두 쿼리를 같은 격자로 맞춘다', async () => {
    const metrics = new FakeMetrics((expr) => [{ metric: {}, values: [[T0, expr === 'l' ? 10 : 200]] }]);
    const spec = ChartSpec.parse({
      chart: 'dualAxis', title: 't', range, namespaces: ['a'],
      left: { label: 'L', expr: 'l', mark: 'bar' }, right: { label: 'R', expr: 'r', mark: 'line' },
    });
    // 제한 사용자인데 $namespace 가 없으면 거부
    await expect(resolveChart(spec, { metrics, cluster: fakeCluster() })).rejects.toThrow(/namespace/);
    const open = ChartSpec.parse({ ...spec, namespaces: [] });
    const data = (await resolveChart(open, { metrics, cluster: fakeCluster() })) as { points: unknown[] };
    expect(data.points[0]).toEqual({ t: T0, left: 10, right: 200 });
    expect(data.points).toHaveLength(3);
  });

  it('잘못된 기간은 400', async () => {
    const spec = ChartSpec.parse({ chart: 'gantt', title: 't', range: { start: range.end, end: range.start } });
    await expect(resolveChart(spec, { metrics: new FakeMetrics(), cluster: fakeCluster() })).rejects.toMatchObject({ status: 400 });
  });
});
