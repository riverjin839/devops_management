/**
 * 편집 화면 ↔ 저장소.
 *  - ServerBackend : Chart Maker 서버 (/api) — 실데이터 미리보기·라벨 확인·공유 저장
 *  - LocalBackend  : 서버가 없을 때 브라우저 localStorage (샘플 데이터 미리보기만)
 */
import { ChartSpec, type ChartData, type DocSourceName, type TimeRange } from '../src/core/spec';

export interface Meta {
  user: string;
  storage: 'file' | 'memory' | 'browser';
  docSources: DocSourceName[];
}
export interface Summary {
  id: string;
  title: string;
  chart: ChartSpec['chart'];
  latestVersion: number;
  updatedAt: string;
  updatedBy: string;
  createdBy: string;
}
export interface VersionMeta {
  version: number;
  savedAt: string;
  savedBy: string;
  message?: string;
  title: string;
  chart: ChartSpec['chart'];
}
export interface Detail {
  id: string;
  createdAt: string;
  createdBy: string;
  latestVersion: number;
  spec: ChartSpec;
  versions: VersionMeta[];
}
export interface LabelProbe {
  series: number;
  labels: { name: string; distinct: number; examples: string[] }[];
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public body: { issues?: { path: (string | number)[]; message: string }[]; latestVersion?: number } = {},
  ) {
    super(message);
  }
}

export interface Backend {
  readonly kind: 'server' | 'local';
  meta: Meta;
  list(): Promise<Summary[]>;
  get(id: string): Promise<Detail>;
  version(id: string, v: number): Promise<{ spec: ChartSpec }>;
  create(spec: unknown, message?: string): Promise<Detail>;
  update(id: string, spec: unknown, baseVersion: number, message?: string): Promise<Detail>;
  remove(id: string): Promise<void>;
  /** 실데이터 (서버만) */
  data?(spec: unknown): Promise<{ spec: ChartSpec; data: ChartData[ChartSpec['chart']] }>;
  probe?(expr: string, namespaces: string[], range: TimeRange): Promise<LabelProbe>;
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(json.error ?? `${res.status} ${res.statusText}`, res.status, json);
  return json as T;
}

class ServerBackend implements Backend {
  readonly kind = 'server';
  constructor(public meta: Meta) {}
  list = () => call<{ items: Summary[] }>('GET', '/api/specs').then((r) => r.items);
  get = (id: string) => call<Detail>('GET', `/api/specs/${encodeURIComponent(id)}`);
  version = (id: string, v: number) => call<{ spec: ChartSpec }>('GET', `/api/specs/${encodeURIComponent(id)}/versions/${v}`);
  create = (spec: unknown, message?: string) => call<Detail>('POST', '/api/specs', { spec, message });
  update = (id: string, spec: unknown, baseVersion: number, message?: string) => call<Detail>('PUT', `/api/specs/${encodeURIComponent(id)}`, { spec, baseVersion, message });
  remove = (id: string) => call<void>('DELETE', `/api/specs/${encodeURIComponent(id)}`);
  data = (spec: unknown) => call<{ spec: ChartSpec; data: ChartData[ChartSpec['chart']] }>('POST', '/api/charts/data', { spec });
  probe = (expr: string, namespaces: string[], range: TimeRange) => call<LabelProbe>('POST', '/api/promql/labels', { expr, namespaces, range });
}

interface LocalItem {
  id: string;
  createdAt: string;
  createdBy: string;
  versions: { version: number; spec: ChartSpec; savedAt: string; savedBy: string; message?: string }[];
}

/** 서버 없이 편집 화면만 쓸 때 — 이 브라우저에만 저장 */
export class LocalBackend implements Backend {
  readonly kind = 'local';
  meta: Meta = { user: '나', storage: 'browser', docSources: ['git', 'confluence'] };
  constructor(
    private storage: Storage = localStorage,
    private key = 'chart-maker.specs.v1',
  ) {}
  private read(): Record<string, LocalItem> {
    try {
      return JSON.parse(this.storage.getItem(this.key) ?? '{}');
    } catch {
      return {};
    }
  }
  private write(all: Record<string, LocalItem>) {
    this.storage.setItem(this.key, JSON.stringify(all));
  }
  private detail(s: LocalItem): Detail {
    const last = s.versions[s.versions.length - 1]!;
    return {
      id: s.id,
      createdAt: s.createdAt,
      createdBy: s.createdBy,
      latestVersion: last.version,
      spec: last.spec,
      versions: s.versions.map(({ spec, ...m }) => ({ ...m, title: spec.title, chart: spec.chart })).reverse(),
    };
  }
  private parse(spec: unknown): ChartSpec {
    const r = ChartSpec.safeParse(spec);
    if (!r.success) throw new ApiError('잘못된 차트 스펙', 400, { issues: r.error.issues as never });
    return r.data;
  }
  async list() {
    return Object.values(this.read())
      .map((s) => {
        const d = this.detail(s);
        const v = d.versions[0]!;
        return { id: s.id, title: v.title, chart: v.chart, latestVersion: v.version, updatedAt: v.savedAt, updatedBy: v.savedBy, createdBy: s.createdBy };
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  async get(id: string) {
    const s = this.read()[id];
    if (!s) throw new ApiError('저장된 차트를 찾을 수 없습니다', 404);
    return this.detail(s);
  }
  async version(id: string, v: number) {
    const s = this.read()[id];
    const hit = s?.versions.find((x) => x.version === v);
    if (!hit) throw new ApiError('해당 버전이 없습니다', 404);
    return { spec: hit.spec };
  }
  async create(spec: unknown, message?: string) {
    const all = this.read();
    // randomUUID 는 https · localhost 에서만 있다 (사내 http 주소로 열었을 때 대비)
    const id = crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const at = new Date().toISOString();
    all[id] = { id, createdAt: at, createdBy: this.meta.user, versions: [{ version: 1, spec: this.parse(spec), savedAt: at, savedBy: this.meta.user, message }] };
    this.write(all);
    return this.detail(all[id]!);
  }
  async update(id: string, spec: unknown, baseVersion: number, message?: string) {
    const all = this.read();
    const s = all[id];
    if (!s) throw new ApiError('저장된 차트를 찾을 수 없습니다', 404);
    const latest = s.versions[s.versions.length - 1]!.version;
    // 다른 탭에서 먼저 저장한 경우
    if (latest !== baseVersion) throw new ApiError(`다른 곳에서 먼저 저장했습니다 (최신 v${latest})`, 409, { latestVersion: latest });
    s.versions.push({ version: latest + 1, spec: this.parse(spec), savedAt: new Date().toISOString(), savedBy: this.meta.user, message });
    this.write(all);
    return this.detail(s);
  }
  async remove(id: string) {
    const all = this.read();
    delete all[id];
    this.write(all);
  }
}

/** 서버가 응답하면 서버, 아니면 브라우저 저장 */
export async function connect(): Promise<{ backend: Backend; problem?: string }> {
  try {
    const res = await fetch('/api/meta');
    const type = res.headers.get('content-type') ?? '';
    if (res.ok && type.includes('json')) return { backend: new ServerBackend(await res.json()) };
    if (res.status === 401) {
      return { backend: new LocalBackend(), problem: '서버가 사용자 토큰을 요구합니다 (게이트웨이를 거쳐 접속하세요). 지금은 브라우저 저장 · 샘플 데이터로만 동작합니다.' };
    }
  } catch {
    /* 서버 없음 */
  }
  return { backend: new LocalBackend() };
}
