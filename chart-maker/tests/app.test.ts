import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createApp } from '../server/app';
import { FakeMetrics, fakeCluster } from './fakes';

let server: Server;
let base: string;
const seen: (string | undefined)[] = [];

beforeAll(async () => {
  const app = createApp({
    ctxFor: (token) => {
      seen.push(token);
      return { metrics: new FakeMetrics(), cluster: fakeCluster({ allowedNamespaces: async () => (token === 'admin' ? 'all' : ['a']) }), now: () => 0 };
    },
  });
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

const post = (body: unknown, token?: string) =>
  fetch(`${base}/api/charts/data`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });

const gantt = { chart: 'gantt', title: 't', range: { start: '2026-12-11T00:00:00Z', end: '2026-12-11T03:00:00Z' } };

describe('API', () => {
  it('스펙 검증 실패는 400 + issues', async () => {
    const r = await post({ spec: { chart: 'gantt' } }, 'u');
    expect(r.status).toBe(400);
    expect((await r.json()).issues.length).toBeGreaterThan(0);
  });

  it('토큰 없으면 401', async () => {
    expect((await post({ spec: gantt })).status).toBe(401);
  });

  it('정상 요청은 기본값이 채워진 스펙과 데이터를 돌려주고, 사용자별로 캐시한다', async () => {
    const r = await post({ spec: gantt }, 'admin');
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.spec.options.maxVisibleRows).toBe(20);
    expect(body.data).toEqual({ tasks: [], now: 0 });
    const before = seen.length;
    await post({ spec: gantt }, 'admin');
    expect(seen.length).toBe(before); // 캐시 적중
    await post({ spec: gantt }, 'someone-else');
    expect(seen.length).toBe(before + 1); // 다른 사용자는 별도 조회
  });

  it('권한 오류는 메시지와 함께 403', async () => {
    const spec = { ...gantt, chart: 'candlestick', query: { expr: 'up' } };
    const r = await post({ spec }, 'limited');
    expect(r.status).toBe(403);
    expect((await r.json()).error).toMatch(/namespace/);
  });
});
