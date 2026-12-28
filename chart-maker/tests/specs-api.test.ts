import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app';
import { FileSpecStore, MAX_VERSIONS, MemorySpecStore, type SpecStore } from '../server/specStore';
import { FakeMetrics, fakeCluster } from './fakes';
import { template } from '../src/editor/fields';
import type { ChartSpec } from '../src/core/spec';

const gantt = template('gantt') as ChartSpec;

describe.each([
  ['memory', async () => ({ store: new MemorySpecStore() as SpecStore, done: async () => {} })],
  [
    'file',
    async () => {
      const dir = await mkdtemp(join(tmpdir(), 'cm-specs-'));
      return { store: new FileSpecStore(dir) as SpecStore, done: () => rm(dir, { recursive: true, force: true }), dir };
    },
  ],
] as const)('SpecStore (%s)', (_name, make) => {
  it('만들기 · 버전 쌓기 · 충돌 · 목록 · 삭제', async () => {
    const { store, done } = await make();
    try {
      const a = await store.create(gantt, 'kim', '처음');
      expect(a.versions).toHaveLength(1);
      const a2 = await store.update(a.id, { ...gantt, title: '둘' }, 1, 'lee', '제목');
      expect(a2.versions.map((v) => [v.version, v.savedBy, v.message])).toEqual([
        [1, 'kim', '처음'],
        [2, 'lee', '제목'],
      ]);
      await expect(store.update(a.id, gantt, 1, 'park')).rejects.toMatchObject({ status: 409, extra: { latestVersion: 2 } });
      const b = await store.create({ ...gantt, title: 'B' }, 'lee');
      const list = await store.list();
      expect(list.map((s) => s.id).sort()).toEqual([a.id, b.id].sort());
      expect(list.find((s) => s.id === a.id)).toMatchObject({ title: '둘', latestVersion: 2, createdBy: 'kim', updatedBy: 'lee' });
      await expect(store.remove(a.id, 'lee')).rejects.toMatchObject({ status: 403 });
      await store.remove(a.id, 'kim');
      await expect(store.get(a.id)).rejects.toMatchObject({ status: 404 });
    } finally {
      await done();
    }
  });

  it('동시에 같은 버전을 기준으로 저장하면 하나만 성공한다', async () => {
    const { store, done } = await make();
    try {
      const a = await store.create(gantt, 'kim');
      const results = await Promise.allSettled([1, 2, 3].map((i) => store.update(a.id, { ...gantt, title: `t${i}` }, 1, `u${i}`)));
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect((await store.get(a.id)).versions).toHaveLength(2);
    } finally {
      await done();
    }
  });

  it(`버전은 최대 ${MAX_VERSIONS}개만 남기고 번호는 이어진다`, async () => {
    const { store, done } = await make();
    try {
      const a = await store.create(gantt, 'kim');
      for (let v = 1; v <= MAX_VERSIONS + 4; v++) await store.update(a.id, gantt, v, 'kim');
      const s = await store.get(a.id);
      expect(s.versions).toHaveLength(MAX_VERSIONS);
      expect(s.versions.at(-1)!.version).toBe(MAX_VERSIONS + 5);
      expect(s.versions[0]!.version).toBe(6);
    } finally {
      await done();
    }
  });
});

describe('FileSpecStore', () => {
  it('id 는 UUID 만 받아 경로 밖 파일을 읽지 않는다, 깨진 파일은 목록에서 뺀다', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'cm-specs-'));
    try {
      const store = new FileSpecStore(dir);
      await expect(store.get('../etc/passwd')).rejects.toMatchObject({ status: 404 });
      await store.create(gantt, 'kim');
      await writeFile(join(dir, '00000000-0000-0000-0000-000000000000.json'), '{깨짐');
      expect(await store.list()).toHaveLength(1);
      expect((await readdir(dir)).some((n) => n.endsWith('.tmp'))).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

let server: Server;
let whoamiCalls = 0;
let base: string;
const metrics = new FakeMetrics(
  () => [],
  () => [
    { metric: { __name__: 'up', instance: '10.0.0.1:9100', nodename: 'n1' }, value: 1 },
    { metric: { __name__: 'up', instance: '10.0.0.2:9100', nodename: 'n2' }, value: 1 },
  ],
);

beforeAll(async () => {
  const app = createApp({
    store: new MemorySpecStore(),
    storeKind: 'memory',
    docSources: ['git'],
    ctxFor: (token) => ({
      metrics,
      cluster: fakeCluster({
      allowedNamespaces: async (req) => (token === 'admin' ? 'all' : req.length ? req.filter((n) => n === 'a') : ['a']),
      ...(token === 'sa-token' ? { whoami: async () => { whoamiCalls++; return 'system:serviceaccount:ops:kim'; } } : {}),
    }),
      now: () => Date.parse('2026-12-14T00:00:00Z'),
    }),
  });
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

const req = (method: string, path: string, body?: unknown, user = 'kim', token = 'admin') =>
  fetch(`${base}${path}`, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, ...(user ? { 'x-forwarded-user': user } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

describe('스펙 저장 API', () => {
  it('토큰 없으면 401', async () => {
    expect((await fetch(`${base}/api/specs`)).status).toBe(401);
    expect((await fetch(`${base}/api/meta`)).status).toBe(401);
  });

  it('meta 는 사용자 · 저장소 · 문서 원천', async () => {
    expect(await (await req('GET', '/api/meta')).json()).toEqual({ user: 'kim', storage: 'memory', docSources: ['git'] });
    // 이름 헤더가 없으면 SelfSubjectReview 의 K8s 사용자 이름 (10분 보관)
    expect((await (await req('GET', '/api/meta', undefined, '', 'sa-token')).json()).user).toBe('system:serviceaccount:ops:kim');
    await req('GET', '/api/meta', undefined, '', 'sa-token');
    expect(whoamiCalls).toBe(1);
    // 그것도 없으면 토큰 해시
    expect((await (await req('GET', '/api/meta', undefined, '')).json()).user).toMatch(/^token:[0-9a-f]{8}$/);
  });

  it('저장 → 수정 → 충돌 → 버전 조회 → 삭제', async () => {
    const bad = await req('POST', '/api/specs', { spec: { chart: 'gantt' } });
    expect(bad.status).toBe(400);
    expect((await bad.json()).issues.length).toBeGreaterThan(0);

    const c = await req('POST', '/api/specs', { spec: gantt, message: '처음' });
    expect(c.status).toBe(201);
    const d1 = await c.json();
    expect(d1).toMatchObject({ latestVersion: 1, createdBy: 'kim', spec: { title: gantt.title, range: { last: '24h' } } });

    const u = await req('PUT', `/api/specs/${d1.id}`, { spec: { ...gantt, title: '둘' }, baseVersion: 1, message: '제목' }, 'lee');
    expect(u.status).toBe(200);
    const d2 = await u.json();
    expect(d2.versions.map((v: { version: number; savedBy: string }) => [v.version, v.savedBy])).toEqual([
      [2, 'lee'],
      [1, 'kim'],
    ]);
    expect(d2.versions[0].spec).toBeUndefined(); // 목록에는 스펙 본문을 싣지 않음

    const conflict = await req('PUT', `/api/specs/${d1.id}`, { spec: gantt, baseVersion: 1 });
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ latestVersion: 2 });
    expect((await req('PUT', `/api/specs/${d1.id}`, { spec: gantt })).status).toBe(400);

    const v1 = await (await req('GET', `/api/specs/${d1.id}/versions/1`)).json();
    expect(v1.spec.title).toBe(gantt.title);
    expect((await req('GET', `/api/specs/${d1.id}/versions/9`)).status).toBe(404);

    const list = await (await req('GET', '/api/specs')).json();
    expect(list.items.find((s: { id: string }) => s.id === d1.id)).toMatchObject({ title: '둘', latestVersion: 2 });

    expect((await req('DELETE', `/api/specs/${d1.id}`, undefined, 'lee')).status).toBe(403);
    expect((await req('DELETE', `/api/specs/${d1.id}`)).status).toBe(204);
    expect((await req('GET', `/api/specs/${d1.id}`)).status).toBe(404);
  });
});

describe('상대 기간 · 라벨 확인 API', () => {
  it('상대 기간 스펙은 조회 시각 기준 절대 기간으로 돌려준다', async () => {
    const r = await req('POST', '/api/charts/data', { spec: { ...gantt, range: { last: '6h' } } });
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.spec.range).toEqual({ start: '2026-12-13T18:00:00.000Z', end: '2026-12-14T00:00:00.000Z' });
    expect(body.generatedAt).toBe('2026-12-14T00:00:00.000Z');
  });

  it('결과 라벨 이름 · 값 수 · 예시 (__name__ 제외)', async () => {
    const r = await req('POST', '/api/promql/labels', { expr: 'up{namespace=~"$namespace"}' });
    expect(await r.json()).toEqual({
      series: 2,
      labels: [
        { name: 'instance', distinct: 2, examples: ['10.0.0.1:9100', '10.0.0.2:9100'] },
        { name: 'nodename', distinct: 2, examples: ['n1', 'n2'] },
      ],
    });
    expect(metrics.calls.at(-1)!.expr).toBe('up{namespace=~".+"}');
  });

  it('권한이 제한된 사용자는 차트 조회와 같은 $namespace 규칙', async () => {
    expect((await req('POST', '/api/promql/labels', { expr: 'up' }, 'kim', 'limited')).status).toBe(403);
    const ok = await req('POST', '/api/promql/labels', { expr: 'up{namespace=~"$namespace"}', namespaces: ['a', 'b'] }, 'kim', 'limited');
    expect(ok.status).toBe(200);
    expect(metrics.calls.at(-1)!.expr).toBe('up{namespace=~"a"}');
    expect((await req('POST', '/api/promql/labels', { expr: '' })).status).toBe(400);
  });
});
