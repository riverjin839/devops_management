/**
 * 문서 파싱: Markdown(Git) · Confluence storage 형식에서 제목, 분류, 문서 간 링크를 뽑는다.
 * 본문 텍스트는 유사도 계산에만 쓰고 결과(차트 데이터)에는 남기지 않는다.
 */
import type { DocLink, DocNode } from '../core/spec';

export interface ParsedDoc {
  id: string;
  title: string;
  category: string;
  url?: string;
  /** 유사도 계산용 평문 (저장하지 않음) */
  text: string;
  /** 해석된 대상 문서 id (중복 = 참조 횟수) */
  links: string[];
}

/* ───────── Markdown ───────── */

function frontmatter(src: string): { meta: Record<string, string>; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(src);
  if (!m) return { meta: {}, body: src };
  const meta: Record<string, string> = {};
  for (const line of m[1]!.split(/\r?\n/)) {
    const kv = /^([\w-]+):\s*(.*)$/.exec(line);
    if (kv) meta[kv[1]!] = kv[2]!.replace(/^["']|["']$/g, '');
  }
  return { meta, body: src.slice(m[0].length) };
}

const posix = {
  dirname: (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : ''),
  normalize(p: string) {
    const out: string[] = [];
    for (const seg of p.split('/')) {
      if (!seg || seg === '.') continue;
      if (seg === '..') out.pop();
      else out.push(seg);
    }
    return out.join('/');
  },
};

/**
 * files: 저장소 루트 기준 경로(posix) → 내용.
 * 링크: [text](상대경로.md#앵커), [[위키 제목]] 둘 다 지원. 외부 URL 은 무시.
 * 분류: frontmatter category → 최상위 폴더 → "기타"
 */
export function parseMarkdownDocs(files: { path: string; content: string }[], urlFor?: (path: string) => string): ParsedDoc[] {
  const mdFiles = files.filter((f) => /\.md$/i.test(f.path));
  const pre = mdFiles.map((f) => {
    const { meta, body } = frontmatter(f.content);
    const h1 = /^#\s+(.+)$/m.exec(body)?.[1]?.trim();
    const title = meta.title ?? h1 ?? f.path.split('/').pop()!.replace(/\.md$/i, '');
    const top = f.path.includes('/') ? f.path.split('/')[0]! : '';
    return { path: posix.normalize(f.path), meta, body, title, category: meta.category ?? (top || '기타') };
  });
  const byPath = new Map(pre.map((d) => [d.path.toLowerCase(), d.path]));
  const byTitle = new Map(pre.map((d) => [d.title.toLowerCase(), d.path]));

  return pre.map((d) => {
    const links: string[] = [];
    // 코드 블록·인라인 코드 안의 링크 예시는 참조로 세지 않는다
    const prose = d.body.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]*`/g, ' ');
    for (const m of prose.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      const href = safeDecode(m[1]!.split('#')[0]!);
      if (!href || /^[a-z]+:/i.test(href)) continue;
      const target = posix.normalize(href.startsWith('/') ? href : `${posix.dirname(d.path)}/${href}`);
      const hit = byPath.get(target.toLowerCase()) ?? byPath.get(`${target}.md`.toLowerCase());
      if (hit && hit !== d.path) links.push(hit);
    }
    for (const m of prose.matchAll(/\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]/g)) {
      const hit = byTitle.get(m[1]!.trim().toLowerCase());
      if (hit && hit !== d.path) links.push(hit);
    }
    const text = d.body
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/[#>*_`|[\]-]/g, ' ');
    return { id: d.path, title: d.title, category: d.category, url: urlFor?.(d.path), text: `${d.title} ${d.title} ${text}`, links };
  });
}

/** 잘못된 %-인코딩 하나 때문에 저장소 전체 파싱이 실패하지 않도록 */
function safeDecode(s: string): string {
  try {
    return decodeURI(s);
  } catch {
    return s;
  }
}

/* ───────── Confluence (storage format XHTML) ───────── */

export interface ConfluencePage {
  id: string;
  title: string;
  /** 분류로 쓸 값 (상위 페이지 제목, 라벨 등) */
  category: string;
  storage: string;
  url?: string;
}

export function parseConfluencePages(pages: ConfluencePage[]): ParsedDoc[] {
  const byTitle = new Map(pages.map((p) => [p.title.toLowerCase(), p.id]));
  const ids = new Set(pages.map((p) => p.id));
  return pages.map((p) => {
    const links: string[] = [];
    for (const m of p.storage.matchAll(/<ri:page\b[^>]*ri:content-title="([^"]+)"/g)) {
      const hit = byTitle.get(decodeEntities(m[1]!).toLowerCase());
      if (hit && hit !== p.id) links.push(hit);
    }
    for (const m of p.storage.matchAll(/href="[^"]*\/pages\/(?:viewpage\.action\?pageId=)?(\d+)/g)) {
      if (ids.has(m[1]!) && m[1] !== p.id) links.push(m[1]!);
    }
    const text = decodeEntities(p.storage.replace(/<[^>]+>/g, ' '));
    return { id: p.id, title: p.title, category: p.category, url: p.url, text: `${p.title} ${p.title} ${text}`, links };
  });
}

function decodeEntities(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

/* ───────── 링크 그래프 ───────── */

/** 방향 링크 → 무방향 가중 간선 (A→B 2회 + B→A 1회 = 가중치 3) */
export function linkGraph(docs: ParsedDoc[]): { nodes: DocNode[]; links: DocLink[] } {
  const ids = new Set(docs.map((d) => d.id));
  const w = new Map<string, number>();
  for (const d of docs)
    for (const t of d.links) {
      if (!ids.has(t) || t === d.id) continue;
      const [a, b] = d.id < t ? [d.id, t] : [t, d.id];
      const k = `${a}\u0000${b}`;
      w.set(k, (w.get(k) ?? 0) + 1);
    }
  const links = [...w.entries()].map(([k, weight]) => {
    const [source, target] = k.split('\u0000') as [string, string];
    return { source, target, weight };
  });
  return { nodes: docs.map((d) => ({ id: d.id, label: d.title, category: d.category, url: d.url })), links };
}

/** 아크 다이어그램 노드 정렬·필터 */
export function arrangeArc(
  graph: { nodes: DocNode[]; links: DocLink[] },
  opts: { maxNodes: number; minWeight: number; order: 'category' | 'degree' | 'name'; categories: string[] },
): { nodes: DocNode[]; links: DocLink[]; omitted: number } {
  let nodes = opts.categories.length ? graph.nodes.filter((n) => opts.categories.includes(n.category)) : graph.nodes;
  let links = graph.links.filter((l) => l.weight >= opts.minWeight);
  const deg = new Map<string, number>();
  for (const l of links) {
    deg.set(l.source, (deg.get(l.source) ?? 0) + l.weight);
    deg.set(l.target, (deg.get(l.target) ?? 0) + l.weight);
  }
  const total = nodes.length;
  if (nodes.length > opts.maxNodes) nodes = [...nodes].sort((a, b) => (deg.get(b.id) ?? 0) - (deg.get(a.id) ?? 0)).slice(0, opts.maxNodes);
  const keep = new Set(nodes.map((n) => n.id));
  links = links.filter((l) => keep.has(l.source) && keep.has(l.target));
  const d = (n: DocNode) => deg.get(n.id) ?? 0;
  nodes = [...nodes].sort((a, b) =>
    opts.order === 'name'
      ? a.label.localeCompare(b.label)
      : opts.order === 'degree'
        ? d(b) - d(a) || a.label.localeCompare(b.label)
        : a.category.localeCompare(b.category) || d(b) - d(a) || a.label.localeCompare(b.label),
  );
  return { nodes, links, omitted: total - nodes.length };
}
