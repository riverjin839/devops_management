import { describe, expect, it } from 'vitest';
import { bandFill, rankSeries, seriesStats, toGrid } from '../src/transforms/horizon';
import { buildResourceTree, countLeaves } from '../src/transforms/tree';
import { cosineDistance, distanceMatrix, tfidf, tokenize } from '../src/transforms/text';
import { agglomerate, clustersAt } from '../src/transforms/cluster';
import { arrangeArc, linkGraph, parseConfluencePages, parseMarkdownDocs } from '../src/transforms/docs';
import { initialCollapse } from '../src/charts/dendrogram';
import type { TreeNode } from '../src/core/spec';

describe('호라이즌 변환', () => {
  it('bandFill: 값을 띠별 채움 비율로', () => {
    expect(bandFill(80, 90, 3)).toEqual([1, 1, expect.closeTo(2 / 3, 5)]);
    expect(bandFill(150, 90, 3)).toEqual([1, 1, 1]);
    expect(bandFill(-5, 90, 3)).toEqual([0, 0, 0]);
    expect(bandFill(null, 90, 3)).toEqual([0, 0, 0]);
  });

  it('toGrid: 칸 평균, 빈 칸 null', () => {
    expect(toGrid([[0, 10], [5, 20], [25, 7]], { start: 0, end: 30 }, 10)).toEqual([15, null, 7]);
  });

  it('seriesStats / rankSeries', () => {
    const st = seriesStats([10, null, 95, 70], 100, 3);
    expect(st).toMatchObject({ peak: 95, peakIndex: 2 });
    expect(st.topBandRatio).toBeCloseTo(2 / 3);
    const r = rankSeries(
      [
        { key: 'a', values: [10, 20] },
        { key: 'b', values: [90, 5] },
        { key: 'c', values: [30, 30] },
      ],
      'peak',
      2,
    );
    expect(r.series.map((s) => s.key)).toEqual(['b', 'c']);
    expect(r.omitted).toBe(1);
  });
});

describe('자원 트리', () => {
  it('Pod → ReplicaSet → Deployment, Pod → Job → CronJob 으로 묶고 단독 Pod 도 표시', () => {
    const t = buildResourceTree('c1', {
      pods: [
        { metadata: { name: 'web-a', namespace: 'fe', ownerReferences: [{ kind: 'ReplicaSet', name: 'web-1' }] }, status: { phase: 'Running' } },
        { metadata: { name: 'web-b', namespace: 'fe', ownerReferences: [{ kind: 'ReplicaSet', name: 'web-1' }] }, status: { phase: 'Pending' } },
        { metadata: { name: 'cron-x', namespace: 'batch', ownerReferences: [{ kind: 'Job', name: 'nightly-1' }] }, status: { phase: 'Succeeded' } },
        { metadata: { name: 'debug', namespace: 'fe' }, status: { phase: 'Running' } },
      ],
      replicaSets: [{ metadata: { name: 'web-1', namespace: 'fe', ownerReferences: [{ kind: 'Deployment', name: 'web' }] } }],
      jobs: [{ metadata: { name: 'nightly-1', namespace: 'batch', ownerReferences: [{ kind: 'CronJob', name: 'nightly' }] } }],
    });
    const fe = t.children!.find((c) => c.name === 'fe')!;
    expect(fe.children!.map((c) => [c.kind, c.name, c.value, c.detail])).toEqual([
      ['Deployment', 'web', 2, 'Running 1/2'],
      ['Pod', '(단독 Pod)', 1, 'Running 1/1'],
    ]);
    expect(t.children!.find((c) => c.name === 'batch')!.children![0]).toMatchObject({ kind: 'CronJob', name: 'nightly' });
    expect(countLeaves(t)).toBe(3);
  });
});

describe('문서 유사도 · 군집', () => {
  it('tokenize: 한글은 2-gram, 영문은 3자 이상', () => {
    expect(tokenize('배포 런북 deploy kubectl it')).toEqual(['배포', '런북', 'deploy', 'kubectl']);
    expect(tokenize('네트워크')).toEqual(['네트', '트워', '워크']);
  });

  it('비슷한 문서끼리 거리가 가깝다', () => {
    const v = tfidf(['쿠버네티스 배포 롤백 카나리', '카나리 배포 롤백 절차', '보안 감사 로그 보관']);
    expect(cosineDistance(v[0]!, v[1]!)).toBeLessThan(cosineDistance(v[0]!, v[2]!));
    expect(cosineDistance(v[0]!, v[0]!)).toBeCloseTo(0);
  });

  it('agglomerate: 알려진 거리에서 올바른 순서로 합치고 높이가 단조 증가', () => {
    // a-b 가깝고, c-d 가깝고, 두 묶음은 멀다
    const D = [
      [0, 0.1, 0.9, 0.8],
      [0.1, 0, 0.85, 0.95],
      [0.9, 0.85, 0, 0.2],
      [0.8, 0.95, 0.2, 0],
    ];
    const lab = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id }));
    const avg = agglomerate(lab, D, 'average');
    expect(avg.height).toBeCloseTo((0.9 + 0.8 + 0.85 + 0.95) / 4);
    const kids = avg.children!.map((c) => c.children!.map((x) => x.id).sort().join(''));
    expect(kids.sort()).toEqual(['ab', 'cd']);
    expect(agglomerate(lab, D, 'single').height).toBeCloseTo(0.8);
    expect(agglomerate(lab, D, 'complete').height).toBeCloseTo(0.95);
    const cl = clustersAt(avg, 0.5);
    expect(cl.get('a')).toBe(cl.get('b'));
    expect(cl.get('a')).not.toBe(cl.get('c'));
    expect(new Set(cl.values()).size).toBe(2);
  });

  it('distanceMatrix 는 대칭', () => {
    const D = distanceMatrix([1, 4, 6], (a, b) => Math.abs(a - b));
    expect(D).toEqual([[0, 3, 5], [3, 0, 2], [5, 2, 0]]);
  });
});

describe('문서 파싱 · 링크 그래프', () => {
  const docs = parseMarkdownDocs([
    { path: 'ops/deploy.md', content: '---\ncategory: 런북\n---\n# 배포\n[장애](incident.md#rollback) [외부](https://x.io/a.md) [[모니터링]] [자기](deploy.md)' },
    { path: 'ops/incident.md', content: '# 장애 대응\n[배포](./deploy.md) [배포 다시](deploy)' },
    { path: 'guide/monitor.md', content: '---\ntitle: 모니터링\n---\n본문' },
    { path: 'guide/lonely.md', content: '# 혼자' },
    { path: 'img/a.png', content: '' },
  ]);

  it('제목·분류·링크 해석 (상대경로, 확장자 생략, 위키 링크, 외부·자기 링크 제외)', () => {
    const by = Object.fromEntries(docs.map((d) => [d.id, d]));
    expect(Object.keys(by)).toHaveLength(4);
    expect(by['ops/deploy.md']).toMatchObject({ title: '배포', category: '런북', links: ['ops/incident.md', 'guide/monitor.md'] });
    expect(by['ops/incident.md']).toMatchObject({ category: 'ops', links: ['ops/deploy.md', 'ops/deploy.md'] });
    expect(by['guide/monitor.md']!.title).toBe('모니터링');
  });

  it('linkGraph 는 양방향을 합치고, arrangeArc 는 상한·정렬 적용', () => {
    const g = linkGraph(docs);
    expect(g.links).toContainEqual({ source: 'ops/deploy.md', target: 'ops/incident.md', weight: 3 });
    const a = arrangeArc(g, { maxNodes: 3, minWeight: 1, order: 'degree', categories: [] });
    expect(a.omitted).toBe(1);
    expect(a.nodes[0]!.id).toBe('ops/deploy.md');
    expect(a.nodes.map((n) => n.id)).not.toContain('guide/lonely.md');
    const f = arrangeArc(g, { maxNodes: 40, minWeight: 2, order: 'name', categories: ['ops', '런북'] });
    expect(f.nodes).toHaveLength(2);
    expect(f.links).toHaveLength(1);
  });

  it('Confluence storage: ri:page 제목 링크와 pageId 링크', () => {
    const d = parseConfluencePages([
      { id: '1', title: 'A &amp; B', category: '최상위', storage: '<p>x <ac:link><ri:page ri:content-title="C" /></ac:link> <a href="/wiki/spaces/OPS/pages/2/x">b</a></p>' },
      { id: '2', title: 'B', category: '최상위', storage: '<a href="/pages/viewpage.action?pageId=1">a</a>' },
      { id: '3', title: 'C', category: 'A', storage: '' },
    ]);
    expect(d[0]!.links).toEqual(['3', '2']);
    expect(d[1]!.links).toEqual(['1']);
    expect(d[0]!.text).toContain('x');
  });
});

describe('덴드로그램 초기 접기', () => {
  const leaf = (id: string, height = 0): TreeNode => ({ id, name: id, height });
  const tree: TreeNode = {
    id: 'r',
    name: 'r',
    height: 0.9,
    children: [
      { id: 'x', name: 'x', height: 0.2, children: [leaf('a'), leaf('b'), leaf('c')] },
      { id: 'y', name: 'y', height: 0.5, children: [leaf('d'), leaf('e')] },
    ],
  };
  it('linkage 는 낮은(비슷한) 군집부터, hierarchy 는 자식 많은 그룹부터 접는다', () => {
    expect([...initialCollapse(tree, 4, 'linkage')]).toEqual(['x']);
    expect([...initialCollapse(tree, 4, 'hierarchy')]).toEqual(['x']);
    expect([...initialCollapse(tree, 2, 'linkage')].sort()).toEqual(['x', 'y']);
    expect(initialCollapse(tree, 10, 'linkage').size).toBe(0);
  });
});
