/**
 * 차트 스펙 저장소 — 버전 관리.
 *
 * 스펙에는 데이터가 아니라 "무엇을 어떻게 조회할지" 만 들어 있다. 차트를 열 때 데이터는
 * 언제나 여는 사람의 토큰 권한으로 다시 조회하므로, 스펙을 공유해도 권한 밖 데이터는 보이지 않는다.
 *
 *  - 저장할 때마다 새 버전(1, 2, 3 …)을 만들고 이전 버전은 지우지 않는다.
 *  - 수정은 baseVersion 이 최신일 때만 받는다 (동시 편집 시 덮어쓰기 방지 → 409).
 *  - 삭제는 처음 만든 사람만.
 */
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ChartSpec } from '../src/core/spec';

export interface SpecVersion {
  version: number;
  spec: ChartSpec;
  savedAt: string;
  savedBy: string;
  message?: string;
}

export interface StoredSpec {
  id: string;
  createdAt: string;
  createdBy: string;
  versions: SpecVersion[];
}

export interface SpecSummary {
  id: string;
  title: string;
  chart: ChartSpec['chart'];
  latestVersion: number;
  updatedAt: string;
  updatedBy: string;
  createdBy: string;
}

export class SpecStoreError extends Error {
  constructor(
    message: string,
    public status: number,
    public extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export interface SpecStore {
  list(): Promise<SpecSummary[]>;
  get(id: string): Promise<StoredSpec>;
  create(spec: ChartSpec, user: string, message?: string): Promise<StoredSpec>;
  update(id: string, spec: ChartSpec, baseVersion: number, user: string, message?: string): Promise<StoredSpec>;
  remove(id: string, user: string): Promise<void>;
}

export function summarize(s: StoredSpec): SpecSummary {
  const last = s.versions[s.versions.length - 1]!;
  return {
    id: s.id,
    title: last.spec.title,
    chart: last.spec.chart,
    latestVersion: last.version,
    updatedAt: last.savedAt,
    updatedBy: last.savedBy,
    createdBy: s.createdBy,
  };
}

/** 한 스펙에 대한 작업을 줄 세워 같은 프로세스 안의 동시 수정이 서로 덮어쓰지 않게 */
class Locks {
  private tails = new Map<string, Promise<unknown>>();
  run<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.tails.get(key) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    const tail = next.catch(() => undefined);
    this.tails.set(key, tail);
    void tail.then(() => {
      if (this.tails.get(key) === tail) this.tails.delete(key);
    });
    return next;
  }
}

/** 버전 수 상한 — 넘으면 가장 오래된 버전부터 지운다 (버전 번호는 그대로 증가) */
export const MAX_VERSIONS = 100;

abstract class BaseStore implements SpecStore {
  protected locks = new Locks();
  constructor(protected now: () => Date = () => new Date()) {}

  protected abstract load(id: string): Promise<StoredSpec | null>;
  protected abstract save(s: StoredSpec): Promise<void>;
  protected abstract delete(id: string): Promise<void>;
  protected abstract all(): Promise<StoredSpec[]>;

  async list() {
    const items = await this.all();
    return items.map(summarize).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async get(id: string) {
    const s = await this.load(id);
    if (!s) throw new SpecStoreError('저장된 차트를 찾을 수 없습니다', 404);
    return s;
  }

  async create(spec: ChartSpec, user: string, message?: string) {
    const id = randomUUID();
    const at = this.now().toISOString();
    const s: StoredSpec = { id, createdAt: at, createdBy: user, versions: [{ version: 1, spec, savedAt: at, savedBy: user, message }] };
    await this.locks.run(id, () => this.save(s));
    return s;
  }

  update(id: string, spec: ChartSpec, baseVersion: number, user: string, message?: string) {
    return this.locks.run(id, async () => {
      const s = await this.get(id);
      const latest = s.versions[s.versions.length - 1]!.version;
      if (baseVersion !== latest) {
        throw new SpecStoreError(`다른 사람이 먼저 저장했습니다 (최신 v${latest}, 편집 기준 v${baseVersion})`, 409, { latestVersion: latest });
      }
      s.versions.push({ version: latest + 1, spec, savedAt: this.now().toISOString(), savedBy: user, message });
      if (s.versions.length > MAX_VERSIONS) s.versions.splice(0, s.versions.length - MAX_VERSIONS);
      await this.save(s);
      return s;
    });
  }

  remove(id: string, user: string) {
    return this.locks.run(id, async () => {
      const s = await this.get(id);
      if (s.createdBy !== user) throw new SpecStoreError('처음 만든 사람만 삭제할 수 있습니다', 403);
      await this.delete(id);
    });
  }
}

/** 개발·테스트용 (재시작하면 사라짐) */
export class MemorySpecStore extends BaseStore {
  private items = new Map<string, StoredSpec>();
  protected async load(id: string) {
    const s = this.items.get(id);
    return s ? structuredClone(s) : null;
  }
  protected async save(s: StoredSpec) {
    this.items.set(s.id, structuredClone(s));
  }
  protected async delete(id: string) {
    this.items.delete(id);
  }
  protected async all() {
    return [...this.items.values()];
  }
}

const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** 디렉터리에 스펙 하나당 JSON 파일 하나 (PersistentVolume 등에 둔다). 단일 인스턴스 기준 */
export class FileSpecStore extends BaseStore {
  private ready: Promise<unknown>;
  constructor(
    private dir: string,
    now?: () => Date,
  ) {
    super(now);
    this.ready = mkdir(dir, { recursive: true });
  }
  private file(id: string) {
    // id 는 경로에 들어가므로 UUID 형식만 받는다
    if (!ID_RE.test(id)) throw new SpecStoreError('저장된 차트를 찾을 수 없습니다', 404);
    return join(this.dir, `${id}.json`);
  }
  protected async load(id: string) {
    await this.ready;
    try {
      return JSON.parse(await readFile(this.file(id), 'utf8')) as StoredSpec;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  }
  protected async save(s: StoredSpec) {
    await this.ready;
    const target = this.file(s.id);
    // 쓰는 도중 죽어도 기존 파일이 깨지지 않도록 임시 파일 → rename
    const tmp = `${target}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(s));
    await rename(tmp, target);
  }
  protected async delete(id: string) {
    await rm(this.file(id), { force: true });
  }
  protected async all() {
    await this.ready;
    const names = (await readdir(this.dir)).filter((n) => n.endsWith('.json'));
    const items = await Promise.all(names.map((n) => this.load(n.slice(0, -5)).catch(() => null)));
    return items.filter((x): x is StoredSpec => x != null);
  }
}
