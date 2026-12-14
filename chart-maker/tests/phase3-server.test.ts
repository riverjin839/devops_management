import { describe, expect, it } from 'vitest';
import { ChartSpec } from '../src/core/spec';
import { resolveChart } from '../server/resolvers';
import { FakeMetrics, fakeCluster } from './fakes';
import type { PromVector } from '../server/connectors/prometheus';

const range = { start: '2026-12-11T00:00:00Z', end: '2026-12-11T02:00:00Z' };
const chord = (o: object = {}) =>
  ChartSpec.parse({ chart: 'chord', title: 'c', range, query: { expr: 'sum by (s,d) (rate(x{ns=~"$namespace"}[$range]))', sourceLabel: 's', targetLabel: 'd' }, ...o });

describe('chord resolver', () => {
  it('$range·$namespace 치환, 정책 없는 도착지 경고', async () => {
    const metrics = new FakeMetrics(undefined, () => [
      { metric: { s: 'a', d: 'b' }, value: 10 },
      { metric: { s: 'b', d: 'c' }, value: 5 },
      { metric: { s: 'c', d: 'a' }, value: 1 },
    ]);
    const cluster = fakeCluster({ listNetworkPolicies: async () => [{ metadata: { namespace: 'b' }, spec: { policyTypes: ['Ingress'] } }] });
    const d = (await resolveChart(chord({ namespaces: ['a', 'b', 'c'] }), { metrics, cluster })) as { names: string[]; unprotected: string[] | null; matrix: number[][] };
    expect(metrics.calls[0]!.expr).toBe('sum by (s,d) (rate(x{ns=~"a|b|c"}[7200s]))');
    expect(d.names).toEqual(['b', 'a', 'c']);
    expect(d.unprotected).toEqual(['a', 'c']);
  });

  it('권한 밖 도착지는 경고 대상에서 빼고, 확인 끄면 null', async () => {
    const metrics = new FakeMetrics(undefined, () => [{ metric: { s: 'a', d: 'other-team' }, value: 3 }]);
    const d1 = (await resolveChart(chord({ namespaces: ['a'] }), { metrics, cluster: fakeCluster() })) as { unprotected: string[] | null };
    expect(d1.unprotected).toEqual([]);
    const d2 = (await resolveChart(chord({ checkNetworkPolicies: false }), { metrics, cluster: fakeCluster() })) as { unprotected: string[] | null };
    expect(d2.unprotected).toBeNull();
  });
});

describe('chord resolver — 검증 보강', () => {
  it('"기타" 로 묶인 도착지도 정책 경고에 포함', async () => {
    const vec = ['b', 'c', 'd', 'e'].map((t, i) => ({ metric: { s: 'a', d: t }, value: 10 - i }));
    const metrics = new FakeMetrics(undefined, () => vec);
    const d = (await resolveChart(chord({ options: { maxGroups: 3 } }), { metrics, cluster: fakeCluster() })) as { names: string[]; unprotected: string[] | null };
    expect(d.names).toContain('기타');
    expect(d.unprotected).toEqual(['b', 'c', 'd', 'e']);
  });

  it('NetworkPolicy 조회 권한이 없으면 차트는 그리고 경고는 null', async () => {
    const metrics = new FakeMetrics(undefined, () => [{ metric: { s: 'a', d: 'b' }, value: 1 }]);
    const cluster = fakeCluster({ listNetworkPolicies: async () => Promise.reject(Object.assign(new Error('forbidden'), { code: 403 })) });
    const d = (await resolveChart(chord(), { metrics, cluster })) as { names: string[]; unprotected: string[] | null };
    expect(d.names).toEqual(['a', 'b']);
    expect(d.unprotected).toBeNull();
    const broken = fakeCluster({ listNetworkPolicies: async () => Promise.reject(Object.assign(new Error('boom'), { code: 500 })) });
    await expect(resolveChart(chord(), { metrics, cluster: broken })).rejects.toThrow('boom');
  });
});

describe('cartogram resolver', () => {
  const nodes = [
    { metadata: { name: 'n1', labels: { 'topology.kubernetes.io/region': 'ap-northeast-2' } } },
    { metadata: { name: 'n2', labels: { 'topology.kubernetes.io/region': 'dc1' } } },
  ];
  const pods = [{ spec: { nodeName: 'n1' } }, { spec: { nodeName: 'n1' } }, { spec: { nodeName: 'n2' } }];

  it('kubernetes: Pod 수 + 노드 지표 평균, 좌표 지정한 온프레미스 포함', async () => {
    const spec = ChartSpec.parse({
      chart: 'cartogram', title: 'm', range, coordinates: { dc1: [127.1, 37.4] },
      source: { kind: 'kubernetes', colorExpr: 'cpu{x=~"$namespace"}', colorNodeLabel: 'node' },
    });
    const metrics = new FakeMetrics(undefined, () => [{ metric: { node: 'n1' }, value: 40 }]);
    const d = (await resolveChart(spec, { metrics, cluster: fakeCluster({ listNodes: async () => nodes, listPods: async () => pods }) })) as {
      regions: { id: string; size: number; color: number | null; detail?: string }[];
      unclassified: unknown[];
      colorUnit: string | null;
    };
    expect(d.regions.map((r) => [r.id, r.size, r.color])).toEqual([['ap-northeast-2', 2, 40], ['dc1', 1, null]]);
    expect(d.regions[0]!.detail).toBe('노드 1대');
    expect(d.unclassified).toEqual([]);
    expect(d.colorUnit).toBe('percent');
  });

  it('kubernetes: 네임스페이스 제한 사용자는 403', async () => {
    const spec = ChartSpec.parse({ chart: 'cartogram', title: 'm', range, namespaces: ['a'], source: { kind: 'kubernetes' } });
    await expect(resolveChart(spec, { metrics: new FakeMetrics(), cluster: fakeCluster() })).rejects.toMatchObject({ status: 403 });
  });

  it('promql: region 라벨로 합산, 모르는 리전은 unclassified', async () => {
    const spec = ChartSpec.parse({ chart: 'cartogram', title: 'm', range, source: { kind: 'promql', sizeExpr: 'count by (region) (kube_pod_info)' } });
    const metrics = new FakeMetrics(undefined, () => [
      { metric: { region: 'us-east-1', cluster: 'a' }, value: 5 },
      { metric: { region: 'us-east-1', cluster: 'b' }, value: 7 },
      { metric: { region: 'lab' }, value: 2 },
    ] as PromVector[]);
    const d = (await resolveChart(spec, { metrics, cluster: fakeCluster() })) as { regions: { id: string; size: number }[]; unclassified: { id: string }[]; colorUnit: string | null };
    expect(d.regions).toMatchObject([{ id: 'us-east-1', size: 12 }]);
    expect(d.unclassified).toEqual([{ id: 'lab', size: 2 }]);
    expect(d.colorUnit).toBeNull();
  });

  it('promql: 지표는 리전 안에서 평균 (합하면 100% 를 넘음)', async () => {
    const spec = ChartSpec.parse({ chart: 'cartogram', title: 'm', range, source: { kind: 'promql', sizeExpr: 'size', colorExpr: 'cpu' } });
    const metrics = new FakeMetrics(undefined, (e) =>
      e === 'size'
        ? [{ metric: { region: 'us-east-1' }, value: 3 }, { metric: { region: 'us-east-1' }, value: 4 }]
        : [{ metric: { region: 'us-east-1' }, value: 70 }, { metric: { region: 'us-east-1' }, value: 50 }],
    );
    const d = (await resolveChart(spec, { metrics, cluster: fakeCluster() })) as { regions: { size: number; color: number | null }[] };
    expect(d.regions[0]).toMatchObject({ size: 7, color: 60 });
  });

  it('kubernetes: colorNodeLabel 값이 노드 이름과 하나도 안 맞으면 400 으로 알려 줌', async () => {
    const spec = ChartSpec.parse({ chart: 'cartogram', title: 'm', range, source: { kind: 'kubernetes', colorExpr: 'cpu', colorNodeLabel: 'instance' } });
    const metrics = new FakeMetrics(undefined, () => [{ metric: { instance: '10.0.1.2:9100' }, value: 40 }]);
    await expect(resolveChart(spec, { metrics, cluster: fakeCluster({ listNodes: async () => nodes, listPods: async () => pods }) })).rejects.toMatchObject({
      status: 400,
      message: expect.stringContaining('10.0.1.2:9100'),
    });
  });
});
