import { describe, expect, it } from 'vitest';
import { ChartSpec } from '../src/core/spec';
import { podPattern, resolveChart, sampleStepSec } from '../server/resolvers';
import { FakeMetrics, fakeCluster } from './fakes';

const HOUR = 3600_000;
const end = Date.parse('2026-12-11T12:00:00Z');
const range = { start: new Date(end - 24 * HOUR).toISOString(), end: new Date(end).toISOString() };
const gantt = () => ChartSpec.parse({ chart: 'gantt', title: 'g', range, sources: ['nodeMaintenance', 'argocd'] });

describe('간트: 근거 없는 구간을 만들지 않는다', () => {
  it('시작 이벤트가 사라진 uncordon 은 막대 대신 메모, 현재 cordon 노드도 메모', async () => {
    const cluster = fakeCluster({
      listNodeEvents: async () => [{ reason: 'NodeSchedulable', involvedObject: { kind: 'Node', name: 'n1' }, lastTimestamp: new Date(end - 10 * 60_000).toISOString() }],
      listNodes: async () => [{ metadata: { name: 'n2' }, spec: { unschedulable: true } }, { metadata: { name: 'n3' }, spec: {} }],
    });
    const d = (await resolveChart(gantt(), { metrics: new FakeMetrics(), cluster, now: () => end })) as { tasks: unknown[]; warnings?: string[] };
    expect(d.tasks).toEqual([]);
    expect(d.warnings!.join('\n')).toMatch(/시작 시각을 알 수 없는 uncordon 1건 \(n1\)/);
    expect(d.warnings!.join('\n')).toMatch(/cordon 상태.*1대 \(n2\)/);
    expect(d.warnings!.join('\n')).toMatch(/보존 기간/);
  });

  it('Argo CD 조회 권한이 없으면 배포만 빼고 메모, 전체 권한 없으면 유지보수 제외 메모', async () => {
    const cluster = fakeCluster({ listArgoApps: async () => Promise.reject(Object.assign(new Error('x'), { code: 403 })) });
    const spec = ChartSpec.parse({ chart: 'gantt', title: 'g', range, namespaces: ['a'], sources: ['nodeMaintenance', 'argocd', 'jobs'] });
    const d = (await resolveChart(spec, { metrics: new FakeMetrics(), cluster, now: () => end })) as { warnings?: string[] };
    expect(d.warnings).toEqual(['노드 유지보수: 클러스터 전체 조회 권한이 없어 제외', 'Argo CD 배포 이력: Application 조회 권한이 없어 제외']);
  });
});

describe('잔차(VPA): Pod 이름 규칙', () => {
  const re = (k: string, n: string) => new RegExp(`^${podPattern(k, n)!.replaceAll('\\\\', '\\')}$`);
  it('Deployment 접두어가 같은 다른 워크로드를 섞지 않는다', () => {
    expect(re('Deployment', 'api').test('api-7d9f8c6b5-x2k4p')).toBe(true);
    expect(re('Deployment', 'api').test('api-gateway-7d9f8c6b5-x2k4p')).toBe(false);
    expect(re('StatefulSet', 'db').test('db-0')).toBe(true);
    expect(re('StatefulSet', 'db').test('db-backup-0')).toBe(false);
    expect(podPattern('Unknown', 'x')).toBeNull();
  });
});

describe('표본 간격', () => {
  it('칸보다 촘촘히(최대 1분), 긴 기간은 11,000점 한도에 맞춤', () => {
    const r = (h: number) => ({ start: 0, end: h * HOUR });
    expect(sampleStepSec(r(24), 1800)).toBe(60);
    expect(sampleStepSec(r(24), 3600)).toBe(60);
    expect(sampleStepSec(r(24), 120)).toBe(30);
    expect(sampleStepSec(r(30 * 24), 3600)).toBe(260);
    expect((30 * 24 * 3600) / sampleStepSec(r(30 * 24), 3600)).toBeLessThanOrEqual(11_000);
  });

  it('호라이즌은 칸 간격이 아니라 촘촘한 간격으로 조회', async () => {
    const metrics = new FakeMetrics();
    const calls: number[] = [];
    Object.assign(metrics, { queryRange: async (_e: string, _s: number, _t: number, step: number) => (calls.push(step), []) });
    const spec = ChartSpec.parse({ chart: 'horizon', title: 'h', range, query: { expr: 'x', seriesLabel: 'instance', stepSec: 1800 } });
    await resolveChart(spec, { metrics, cluster: fakeCluster() });
    expect(calls).toEqual([60]);
  });
});

describe('문서 파싱', () => {
  it('깨진 %-인코딩 링크가 있어도 전체가 실패하지 않고, 코드 블록 안 링크는 세지 않는다', async () => {
    const { parseMarkdownDocs } = await import('../src/transforms/docs');
    const docs = parseMarkdownDocs([
      { path: 'a.md', content: '# A\n[x](b.md) [bad](50%.md)\n```\n[예시](c.md)\n```\n`[인라인](c.md)`' },
      { path: 'b.md', content: '# B' },
      { path: 'c.md', content: '# C' },
    ]);
    expect(docs[0]!.links).toEqual(['b.md']);
  });
});
