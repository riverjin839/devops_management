/**
 * Chart Maker API
 *   POST   /api/charts/data             { spec } → { spec(정규화·절대 기간), data, generatedAt }
 *   POST   /api/promql/labels           { expr, namespaces?, range? } → 결과 라벨 (편집 화면 필드 매핑용)
 *   GET    /api/meta                    편집 화면이 쓸 서버 설정 (문서 원천, 저장소 종류, 사용자)
 *   GET    /api/specs                   저장된 차트 목록
 *   POST   /api/specs                   { spec, message? } → 새 차트 (v1)
 *   GET    /api/specs/:id               최신 스펙 + 버전 목록
 *   GET    /api/specs/:id/versions/:v   특정 버전 스펙
 *   PUT    /api/specs/:id               { spec, baseVersion, message? } → 새 버전 (baseVersion 이 최신이 아니면 409)
 *   DELETE /api/specs/:id               처음 만든 사람만
 *   GET    /healthz
 *
 * 인증: 앞단 게이트웨이(OIDC 프록시 등)가 사용자의 K8s 토큰을 Authorization 헤더로 넘긴다고 가정.
 * 그 토큰으로 apiserver 를 호출하므로 사용자가 볼 수 없는 네임스페이스는 조회되지 않는다.
 * 사용자 이름(작성자 표시 · 삭제 권한)은 게이트웨이가 넣는 헤더(userHeader, 기본 x-forwarded-user) →
 * 없으면 토큰으로 SelfSubjectReview 를 호출한 K8s 사용자 이름 → 그것도 안 되면 토큰 해시 순으로 정한다.
 * 토큰 해시는 토큰이 바뀌면(OIDC 토큰 만료 등) 다른 사람이 되므로 운영에서는 앞의 둘 중 하나가 되도록 설정할 것.
 */
import express, { type Request, type Response, type NextFunction } from 'express';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { ChartSpec, TimeRange, absoluteRange, type DocSourceName } from '../src/core/spec';
import { probeLabels, resolveChart, type Ctx } from './resolvers';
import { MemorySpecStore, SpecStoreError, type SpecStore, type StoredSpec } from './specStore';

export interface AppDeps {
  /** 요청마다 사용자 신원에 맞는 데이터 원천을 만든다 */
  ctxFor(userToken: string | undefined): Ctx;
  /** 게이트웨이 없이 개발할 때만 false */
  requireUserToken?: boolean;
  cacheTtlMs?: number;
  /** 저장된 차트. 없으면 메모리 (재시작 시 사라짐) */
  store?: SpecStore;
  storeKind?: 'file' | 'memory';
  /** 사용자 이름을 담은 게이트웨이 헤더 */
  userHeader?: string;
  /** 서버에 설정된 문서 원천 (편집 화면이 선택지로 보여 줌) */
  docSources?: DocSourceName[];
  now?: () => number;
}

const ProbeBody = z.object({
  expr: z.string().min(1).max(4000),
  namespaces: z.array(z.string()).default([]),
  range: TimeRange.optional(),
});
const SaveBody = z.object({
  spec: z.unknown(),
  message: z.string().max(200).optional(),
  baseVersion: z.number().int().positive().optional(),
});

export function createApp(deps: AppDeps) {
  const app = express();
  app.use(express.json({ limit: '256kb' }));
  const ttl = deps.cacheTtlMs ?? 30_000;
  const cache = new Map<string, { at: number; body: unknown }>();
  const store = deps.store ?? new MemorySpecStore();
  const now = deps.now ?? Date.now;
  const userHeader = deps.userHeader ?? 'x-forwarded-user';
  /** 토큰 해시 → K8s 사용자 이름 (요청마다 apiserver 를 부르지 않도록 10분 보관) */
  const names = new Map<string, { at: number; name: string | null }>();

  app.get('/healthz', (_req, res) => {
    res.json({ ok: true });
  });

  /** 토큰 확인 (캐시 키용 신원 포함). 실패하면 응답을 보내고 null */
  function auth(req: Request, res: Response): { token?: string; who: string } | null {
    const h = req.header('authorization');
    const token = h?.startsWith('Bearer ') ? h.slice(7) : undefined;
    if ((deps.requireUserToken ?? true) && !token) {
      res.status(401).json({ error: '사용자 토큰이 필요합니다' });
      return null;
    }
    // 캐시 키에 사용자 신원을 넣어 다른 사용자에게 결과가 새지 않도록
    const who = token ? createHash('sha256').update(token).digest('hex').slice(0, 16) : 'anon';
    return { token, who };
  }

  /** 토큰 확인 + 사용자 이름 (저장 · 삭제 · 작성자 표시용) */
  async function authUser(req: Request, res: Response): Promise<{ token?: string; who: string; user: string } | null> {
    const a = auth(req, res);
    if (!a) return null;
    const named = req.header(userHeader)?.trim();
    if (named) return { ...a, user: named };
    if (!a.token) return { ...a, user: 'anonymous' };
    let hit = names.get(a.who);
    if (!hit || Date.now() - hit.at > 600_000) {
      const name = (await deps.ctxFor(a.token).cluster.whoami?.().catch(() => null)) ?? null;
      hit = { at: Date.now(), name };
      names.set(a.who, hit);
      if (names.size > 1000) names.delete(names.keys().next().value!);
    }
    return { ...a, user: hit.name ?? `token:${a.who.slice(0, 8)}` };
  }

  const badSpec = (res: Response, issues: z.core.$ZodIssue[]) => res.status(400).json({ error: '잘못된 차트 스펙', issues });

  app.post('/api/charts/data', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = ChartSpec.safeParse(req.body?.spec);
      if (!parsed.success) return void badSpec(res, parsed.error.issues);
      const a = auth(req, res);
      if (!a) return;
      const key = `${a.who}:${JSON.stringify(parsed.data)}`;
      const hit = cache.get(key);
      if (hit && Date.now() - hit.at < ttl) {
        res.json(hit.body);
        return;
      }
      const ctx = deps.ctxFor(a.token);
      const at = ctx.now?.() ?? now();
      const data = await resolveChart(parsed.data, { ...ctx, now: () => at });
      // 상대 기간은 조회한 시각 기준 절대 기간으로 바꿔 돌려준다 (렌더러는 절대 기간만 다룸)
      const r = absoluteRange(parsed.data.range, at);
      const spec = { ...parsed.data, range: { start: new Date(r.start).toISOString(), end: new Date(r.end).toISOString() } };
      const body = { spec, data, generatedAt: new Date(at).toISOString() };
      cache.set(key, { at: Date.now(), body });
      if (cache.size > 500) cache.delete(cache.keys().next().value!);
      res.json(body);
    } catch (e) {
      next(e);
    }
  });

  app.post('/api/promql/labels', async (req, res, next) => {
    try {
      const parsed = ProbeBody.safeParse(req.body);
      if (!parsed.success) return void res.status(400).json({ error: '잘못된 요청', issues: parsed.error.issues });
      const a = auth(req, res);
      if (!a) return;
      const ctx = deps.ctxFor(a.token);
      res.json(await probeLabels(parsed.data, { now, ...ctx }));
    } catch (e) {
      next(e);
    }
  });

  app.get('/api/meta', async (req, res, next) => {
    try {
      const a = await authUser(req, res);
      if (!a) return;
      res.json({ user: a.user, storage: deps.storeKind ?? 'memory', docSources: deps.docSources ?? [] });
    } catch (e) {
      next(e);
    }
  });

  const detail = (s: StoredSpec) => {
    const last = s.versions[s.versions.length - 1]!;
    return {
      id: s.id,
      createdAt: s.createdAt,
      createdBy: s.createdBy,
      latestVersion: last.version,
      spec: last.spec,
      versions: s.versions.map(({ spec, ...meta }) => ({ ...meta, title: spec.title, chart: spec.chart })).reverse(),
    };
  };

  app.get('/api/specs', async (req, res, next) => {
    try {
      if (!auth(req, res)) return;
      res.json({ items: await store.list() });
    } catch (e) {
      next(e);
    }
  });

  app.post('/api/specs', async (req, res, next) => {
    try {
      const a = await authUser(req, res);
      if (!a) return;
      const body = SaveBody.safeParse(req.body);
      if (!body.success) return void res.status(400).json({ error: '잘못된 요청', issues: body.error.issues });
      const spec = ChartSpec.safeParse(body.data.spec);
      if (!spec.success) return void badSpec(res, spec.error.issues);
      res.status(201).json(detail(await store.create(spec.data, a.user, body.data.message)));
    } catch (e) {
      next(e);
    }
  });

  app.get('/api/specs/:id', async (req, res, next) => {
    try {
      if (!auth(req, res)) return;
      res.json(detail(await store.get(req.params.id)));
    } catch (e) {
      next(e);
    }
  });

  app.get('/api/specs/:id/versions/:v', async (req, res, next) => {
    try {
      if (!auth(req, res)) return;
      const s = await store.get(req.params.id);
      const v = s.versions.find((x) => x.version === Number(req.params.v));
      if (!v) throw new SpecStoreError('해당 버전이 없습니다 (오래된 버전은 정리됐을 수 있음)', 404);
      res.json(v);
    } catch (e) {
      next(e);
    }
  });

  app.put('/api/specs/:id', async (req, res, next) => {
    try {
      const a = await authUser(req, res);
      if (!a) return;
      const body = SaveBody.safeParse(req.body);
      if (!body.success || body.data.baseVersion == null) {
        return void res.status(400).json({ error: 'baseVersion(편집을 시작한 버전)이 필요합니다', issues: body.error?.issues ?? [] });
      }
      const spec = ChartSpec.safeParse(body.data.spec);
      if (!spec.success) return void badSpec(res, spec.error.issues);
      res.json(detail(await store.update(req.params.id, spec.data, body.data.baseVersion, a.user, body.data.message)));
    } catch (e) {
      next(e);
    }
  });

  app.delete('/api/specs/:id', async (req, res, next) => {
    try {
      const a = await authUser(req, res);
      if (!a) return;
      await store.remove(req.params.id, a.user);
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  app.use((err: Error & { status?: number; code?: number; extra?: Record<string, unknown> }, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status ?? (err.code === 403 ? 403 : 500);
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? '데이터 조회 실패' : err.message, ...(status < 500 ? err.extra : {}) });
  });

  return app;
}
