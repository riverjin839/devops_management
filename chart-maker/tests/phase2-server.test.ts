import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ChartSpec } from '../src/core/spec';
import { resolveChart } from '../server/resolvers';
import { ConfluenceSource, GitMarkdownSource } from '../server/connectors/documents';
import { SAMPLE_DOCS } from '../demo/sampleDocs';
import { FakeMetrics, fakeCluster } from './fakes';

const range = { start: '2026-12-11T00:00:00Z', end: '2026-12-11T02:00:00Z' };
const T0 = Date.parse(range.start);
let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'cm-docs-'));
  for (const f of SAMPLE_DOCS) {
    await mkdir(path.join(dir, path.dirname(f.path)), { recursive: true });
    await writeFile(path.join(dir, f.path), f.content);
  }
  await mkdir(path.join(dir, '.git'));
  await writeFile(path.join(dir, '.git', 'ignored.md'), '# no');
});
afterAll(() => rm(dir, { recursive: true, force: true }));

describe('GitMarkdownSource', () => {
  it('저장소를 읽어 문서·링크를 만들고 .git 은 건너뛴다', async () => {
    const src = new GitMarkdownSource({ root: dir, urlBase: 'https://git.example/docs/blob/main/' });
    const docs = await src.load();
    expect(docs).toHaveLength(SAMPLE_DOCS.length);
    const rb = docs.find((d) => d.id === 'security/rbac.md')!;
    expect(rb.url).toBe('https://git.example/docs/blob/main/security/rbac.md');
    expect(rb.links).toContain('security/checklist.md');
  });

  it('scope 로 하위 폴더만, 저장소 밖 경로는 거부', async () => {
    const src = new GitMarkdownSource({ root: dir, urlBase: 'https://g/' });
    const runbooks = await src.load('runbook');
    expect(runbooks.map((d) => d.id).sort()).toEqual(['backup-restore.md', 'capacity.md', 'deploy.md', 'incident.md', 'monitoring.md']);
    expect(runbooks.find((d) => d.id === 'deploy.md')!.url).toBe('https://g/runbook/deploy.md');
    await expect(src.load('../..')).rejects.toMatchObject({ status: 400 });
  });
});

describe('ConfluenceSource', () => {
  it('허용 space 만, 페이지네이션을 따라가며 상위 페이지 제목을 분류로', async () => {
    const calls: string[] = [];
    const fetchImpl = (async (u: URL | string) => {
      const url = String(u);
      calls.push(url);
      const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
      if (url.includes('/spaces?keys=OPS')) return json({ results: [{ id: '9', key: 'OPS' }] });
      if (url.includes('cursor=abc'))
        return json({ results: [{ id: '2', title: '배포', parentId: '1', body: { storage: { value: '<ri:page ri:content-title="운영"/>' } }, _links: { webui: '/spaces/OPS/pages/2' } }] });
      if (url.includes('/spaces/9/pages?')) return json({ results: [{ id: '1', title: '운영', parentId: null, body: { storage: { value: '' } } }], _links: { next: '/wiki/api/v2/spaces/9/pages?cursor=abc' } });
      return new Response('nf', { status: 404 });
    }) as typeof fetch;
    const src = new ConfluenceSource({ baseUrl: 'https://x.atlassian.net', authorization: 'Basic t', allowedSpaces: ['OPS'], fetchImpl });
    const docs = await src.load('OPS');
    expect(docs.map((d) => [d.id, d.category, d.links])).toEqual([
      ['1', '최상위', []],
      ['2', '운영', ['1']],
    ]);
    expect(docs[1]!.url).toBe('https://x.atlassian.net/wiki/spaces/OPS/pages/2');
    expect(calls).toHaveLength(3);
    await expect(src.load('HR')).rejects.toMatchObject({ status: 403 });
    await expect(src.load()).rejects.toMatchObject({ status: 400 });
  });
});

describe('2단계 resolvers', () => {
  it('horizon: 라벨별로 묶고 percent 기준, 상한 적용', async () => {
    const metrics = new FakeMetrics(() => [
      { metric: { instance: 'n1' }, values: [[T0, 10], [T0 + 3600_000, 30]] },
      { metric: { instance: 'n2' }, values: [[T0, 90]] },
      { metric: { instance: 'n3' }, values: [[T0, 50]] },
    ]);
    const spec = ChartSpec.parse({ chart: 'horizon', title: 'h', range, query: { expr: 'cpu', seriesLabel: 'instance', stepSec: 3600 }, options: { maxSeries: 2 } });
    const d = (await resolveChart(spec, { metrics, cluster: fakeCluster() })) as { series: { key: string; values: unknown[] }[]; max: number; omitted: number };
    expect(d.max).toBe(100);
    expect(d.series.map((s) => s.key)).toEqual(['n2', 'n3']);
    expect(d.series[0]!.values).toEqual([90, null]);
    expect(d.omitted).toBe(1);
  });

  it('dendrogram(resources): Pod·RS·Job 을 조회해 트리로', async () => {
    const cluster = fakeCluster({
      listPods: async () => [{ metadata: { name: 'p', namespace: 'a', ownerReferences: [{ kind: 'ReplicaSet', name: 'rs' }] }, status: { phase: 'Running' } }],
      listReplicaSets: async () => [{ metadata: { name: 'rs', namespace: 'a', ownerReferences: [{ kind: 'Deployment', name: 'web' }] } }],
    });
    const spec = ChartSpec.parse({ chart: 'dendrogram', title: 't', cluster: 'prod', range, namespaces: ['a'], source: { kind: 'resources' } });
    const d = (await resolveChart(spec, { metrics: new FakeMetrics(), cluster })) as { root: { name: string; children: { children: { name: string }[] }[] }; mode: string };
    expect(d.mode).toBe('hierarchy');
    expect(d.root.name).toBe('prod');
    expect(d.root.children[0]!.children[0]!.name).toBe('web');
  });

  it('dendrogram(documents) · arc: 문서 원천 사용, 미설정이면 400', async () => {
    const docs = { git: new GitMarkdownSource({ root: dir }) };
    const ctx = { metrics: new FakeMetrics(), cluster: fakeCluster(), docs };
    const den = ChartSpec.parse({ chart: 'dendrogram', title: 't', range, source: { kind: 'documents', docs: { source: 'git' }, cutHeight: 0.85 } });
    const d = (await resolveChart(den, ctx)) as { mode: string; cutHeight: number; root: { height: number } };
    expect(d.mode).toBe('linkage');
    expect(d.cutHeight).toBe(0.85);
    expect(d.root.height).toBeGreaterThan(0.85);

    const arc = ChartSpec.parse({ chart: 'arc', title: 'a', range, docs: { source: 'git' } });
    const a = (await resolveChart(arc, ctx)) as { nodes: unknown[]; links: unknown[] };
    expect(a.nodes).toHaveLength(SAMPLE_DOCS.length);
    expect(a.links.length).toBeGreaterThan(10);

    const conf = ChartSpec.parse({ chart: 'arc', title: 'a', range, docs: { source: 'confluence', scope: 'OPS' } });
    await expect(resolveChart(conf, ctx)).rejects.toMatchObject({ status: 400 });
  });
});
