/**
 * 문서 원천. 본문은 메모리에서 링크·유사도 계산에만 쓰고 저장하지 않는다.
 *  - GitMarkdownSource : 서버에 체크아웃된 문서 저장소 디렉터리 (git pull 은 배포 쪽에서 주기 실행)
 *  - ConfluenceSource  : Confluence Cloud REST API v2, 허용된 space 만
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { parseConfluencePages, parseMarkdownDocs, type ConfluencePage, type ParsedDoc } from '../../src/transforms/docs';

export interface DocumentSource {
  load(scope?: string): Promise<ParsedDoc[]>;
}

export class DocSourceError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

/** 같은 scope 를 짧은 시간 안에 반복 조회할 때 다시 읽지 않도록 */
class TtlCache<T> {
  private m = new Map<string, { at: number; v: Promise<T> }>();
  constructor(private ttlMs: number) {}
  get(key: string, load: () => Promise<T>): Promise<T> {
    const hit = this.m.get(key);
    if (hit && Date.now() - hit.at < this.ttlMs) return hit.v;
    const v = load();
    v.catch(() => this.m.delete(key));
    this.m.set(key, { at: Date.now(), v });
    return v;
  }
}

/* ───────── Git(Markdown) ───────── */

export interface GitMarkdownOptions {
  /** 문서 저장소 체크아웃 경로 */
  root: string;
  /** 문서 링크용 웹 주소 접두어 (예: https://git.example.com/ops/docs/blob/main/) */
  urlBase?: string;
  maxFiles?: number;
  maxFileBytes?: number;
  cacheTtlMs?: number;
}

const SKIP_DIRS = new Set(['.git', 'node_modules', '.github', '.obsidian']);

export class GitMarkdownSource implements DocumentSource {
  private cache: TtlCache<ParsedDoc[]>;
  constructor(private opts: GitMarkdownOptions) {
    this.cache = new TtlCache(opts.cacheTtlMs ?? 5 * 60_000);
  }

  load(scope = ''): Promise<ParsedDoc[]> {
    const root = path.resolve(this.opts.root);
    const base = path.resolve(root, scope);
    // 경로 조작으로 저장소 밖을 읽지 못하게
    if (base !== root && !base.startsWith(root + path.sep)) return Promise.reject(new DocSourceError('scope 가 문서 저장소 밖을 가리킵니다'));
    return this.cache.get(base, async () => {
      const files: { path: string; content: string }[] = [];
      const maxFiles = this.opts.maxFiles ?? 2000;
      const maxBytes = this.opts.maxFileBytes ?? 512 * 1024;
      const walk = async (dir: string) => {
        for (const e of await readdir(dir, { withFileTypes: true })) {
          if (files.length >= maxFiles) return;
          const full = path.join(dir, e.name);
          if (e.isDirectory()) {
            if (!SKIP_DIRS.has(e.name)) await walk(full);
          } else if (e.isFile() && /\.md$/i.test(e.name) && (await stat(full)).size <= maxBytes) {
            files.push({ path: path.relative(base, full).split(path.sep).join('/'), content: await readFile(full, 'utf8') });
          }
        }
      };
      await walk(base);
      // 일부만 읽은 채로 그리면 "참조 없음"·군집이 사실과 달라지므로 조용히 자르지 않는다
      if (files.length >= maxFiles) throw new DocSourceError(`문서가 ${maxFiles}건 이상입니다. scope 로 폴더를 좁혀 주세요`);
      const prefix = path.relative(root, base).split(path.sep).filter(Boolean).join('/');
      const urlFor = this.opts.urlBase ? (p: string) => `${this.opts.urlBase}${prefix ? `${prefix}/` : ''}${p}` : undefined;
      return parseMarkdownDocs(files, urlFor);
    });
  }
}

/* ───────── Confluence Cloud ───────── */

export interface ConfluenceOptions {
  /** https://<site>.atlassian.net */
  baseUrl: string;
  /** Authorization 헤더 값 (예: "Basic base64(email:apiToken)") */
  authorization: string;
  /** 조회를 허용할 space key */
  allowedSpaces: string[];
  maxPages?: number;
  cacheTtlMs?: number;
  fetchImpl?: typeof fetch;
}

interface V2Page {
  id: string;
  title: string;
  parentId?: string | null;
  body?: { storage?: { value?: string } };
  _links?: { webui?: string };
}

export class ConfluenceSource implements DocumentSource {
  private cache: TtlCache<ParsedDoc[]>;
  constructor(private opts: ConfluenceOptions) {
    this.cache = new TtlCache(opts.cacheTtlMs ?? 5 * 60_000);
  }

  private async get<T>(pathAndQuery: string): Promise<T> {
    const f = this.opts.fetchImpl ?? fetch;
    const res = await f(new URL(pathAndQuery, this.opts.baseUrl), {
      headers: { authorization: this.opts.authorization, accept: 'application/json' },
      signal: AbortSignal.timeout(20_000),
    });
    // 401 은 서버에 설정한 자격 증명 문제(사용자 권한 문제가 아님) → 502
    if (!res.ok) throw new DocSourceError(res.status === 401 ? 'Confluence 인증 실패: 서버의 CONFLUENCE_AUTH 를 확인하세요' : `Confluence ${res.status} ${res.statusText}`, res.status === 403 ? 403 : 502);
    return (await res.json()) as T;
  }

  load(scope?: string): Promise<ParsedDoc[]> {
    if (!scope) return Promise.reject(new DocSourceError('Confluence 는 scope 에 space key 가 필요합니다'));
    if (!this.opts.allowedSpaces.includes(scope)) return Promise.reject(new DocSourceError(`허용되지 않은 space: ${scope}`, 403));
    return this.cache.get(scope, async () => {
      const spaces = await this.get<{ results: { id: string; key: string }[] }>(`/wiki/api/v2/spaces?keys=${encodeURIComponent(scope)}`);
      const space = spaces.results.find((s) => s.key === scope);
      if (!space) throw new DocSourceError(`space 없음: ${scope}`, 404);

      const pages: V2Page[] = [];
      let next: string | undefined = `/wiki/api/v2/spaces/${space.id}/pages?body-format=storage&limit=250`;
      const max = this.opts.maxPages ?? 1000;
      while (next) {
        const res: { results: V2Page[]; _links?: { next?: string } } = await this.get(next);
        pages.push(...res.results);
        next = res._links?.next;
        if (pages.length > max) throw new DocSourceError(`space ${scope} 의 페이지가 ${max}건을 넘습니다. 더 작은 space 를 지정해 주세요`);
      }
      const titleOf = new Map(pages.map((p) => [p.id, p.title]));
      const conf: ConfluencePage[] = pages.map((p) => ({
        id: p.id,
        title: p.title,
        // 분류 = 상위 페이지 제목 (space 최상위면 "최상위")
        category: (p.parentId && titleOf.get(p.parentId)) || '최상위',
        storage: p.body?.storage?.value ?? '',
        url: p._links?.webui ? `${this.opts.baseUrl}/wiki${p._links.webui}` : undefined,
      }));
      return parseConfluencePages(conf);
    });
  }
}
