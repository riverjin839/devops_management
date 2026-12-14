import { describe, expect, it } from 'vitest';
import { flowMatrix, namespacesWithIngressPolicy, OTHER } from '../src/transforms/flows';
import { type NodeLike, aggregateNodes, averageByRegion, dorling, lookupRegion, toRegions, UNLABELED } from '../src/transforms/regions';

const opts = { sourceLabel: 's', targetLabel: 't', maxGroups: 8, includeSelf: false, minValue: 0 };
const f = (s: string, t: string, value: number) => ({ metric: { s, t }, value });

describe('flowMatrix', () => {
  it('출발→도착 합산, 자기 자신 흐름은 기본 제외', () => {
    const r = flowMatrix([f('a', 'b', 3), f('a', 'b', 2), f('b', 'a', 1), f('a', 'a', 9)], opts);
    expect(r.names).toEqual(['a', 'b']);
    expect(r.matrix).toEqual([[0, 5], [1, 0]]);
    expect(flowMatrix([f('a', 'a', 9), f('a', 'b', 1)], { ...opts, includeSelf: true }).matrix[0]).toEqual([9, 1]);
  });

  it('상한을 넘으면 작은 것들을 기타로 묶고 합계는 보존', () => {
    const vec = [f('a', 'b', 100), f('b', 'c', 50), f('c', 'd', 5), f('d', 'e', 2), f('e', 'a', 1)];
    const r = flowMatrix(vec, { ...opts, maxGroups: 3 });
    expect(r.names).toEqual(['b', 'a', OTHER]);
    expect(r.folded.sort()).toEqual(['c', 'd', 'e']);
    const sum = r.matrix.flat().reduce((x, y) => x + y, 0);
    // c→d, d→e 는 기타→기타 내부 흐름이라 빠짐
    expect(sum).toBe(100 + 50 + 1);
  });

  it('minValue 미만·0·NaN 흐름은 버리고 이름 목록에서도 빠진다', () => {
    const r = flowMatrix([f('a', 'b', 10), f('c', 'd', 0.5), f('x', 'y', Number.NaN), f('p', 'q', 0)], { ...opts, minValue: 1 });
    expect(r.names).toEqual(['a', 'b']);
  });

  it('라벨이 없으면 unknown', () => {
    expect(flowMatrix([{ metric: { s: 'a' }, value: 1 }], opts).names).toContain('unknown');
  });
});

describe('namespacesWithIngressPolicy', () => {
  it('policyTypes 가 없거나 Ingress 를 포함하면 보호됨, Egress 전용은 아님', () => {
    const s = namespacesWithIngressPolicy([
      { metadata: { namespace: 'a' }, spec: {} },
      { metadata: { namespace: 'b' }, spec: { policyTypes: ['Egress'] } },
      { metadata: { namespace: 'c' }, spec: { policyTypes: ['Ingress', 'Egress'] } },
    ]);
    expect([...s].sort()).toEqual(['a', 'c']);
  });
});

describe('regions', () => {
  it('내장 좌표 + 스펙 좌표 우선, 모르는 리전은 unclassified', () => {
    expect(lookupRegion('ap-northeast-2', {})?.label).toBe('Seoul');
    expect(lookupRegion('onprem', { onprem: [127, 37] })).toEqual({ lon: 127, lat: 37, label: 'onprem' });
    const r = toRegions(new Map([['ap-northeast-2', 10], ['mars-1', 3], ['us-east-1', 20], ['eu-west-1', 0]]), new Map([['us-east-1', 50]]), {});
    expect(r.regions.map((x) => x.id)).toEqual(['us-east-1', 'ap-northeast-2']);
    expect(r.regions[0]!.color).toBe(50);
    expect(r.regions[1]!.color).toBeNull();
    expect(r.unclassified).toEqual([{ id: 'mars-1', size: 3 }]);
  });

  it('노드 라벨 + Pod 배치 집계, 미배치 Pod 제외, 라벨 없는 노드 따로', () => {
    const nodes: NodeLike[] = [
      { metadata: { name: 'n1', labels: { region: 'r1' } } },
      { metadata: { name: 'n2', labels: { region: 'r1' } } },
      { metadata: { name: 'n3', labels: {} } },
    ];
    const pods = [{ spec: { nodeName: 'n1' } }, { spec: { nodeName: 'n2' } }, { spec: { nodeName: 'n3' } }, { spec: {} }];
    const a = aggregateNodes(nodes, pods, 'region');
    expect(a.pods.get('r1')).toBe(2);
    expect(a.pods.get(UNLABELED)).toBe(1);
    expect(a.nodes.get('r1')).toBe(2);
    expect(averageByRegion([{ node: 'n1', value: 10 }, { node: 'n2', value: 30 }, { node: 'zz', value: 99 }], a.regionOfNode).get('r1')).toBe(20);
  });

  it('dorling: 겹치지 않고 경계 안, 같은 입력이면 같은 결과', () => {
    const items = Array.from({ length: 8 }, (_, i) => ({ id: String(i), x0: 100 + i, y0: 100, r: 20 }));
    const a = dorling(items, { w: 400, h: 300 });
    for (let i = 0; i < a.length; i++)
      for (let j = i + 1; j < a.length; j++) expect(Math.hypot(a[i]!.x - a[j]!.x, a[i]!.y - a[j]!.y)).toBeGreaterThan(38);
    for (const p of a) expect(p.x >= p.r && p.x <= 400 - p.r && p.y >= p.r && p.y <= 300 - p.r).toBe(true);
    expect(dorling(items, { w: 400, h: 300 }).map((p) => [p.x, p.y])).toEqual(a.map((p) => [p.x, p.y]));
  });
});
