/**
 * 문서 유사도 (TF-IDF + 코사인). 외부 임베딩 서비스 없이 동작하는 기본 구현이며,
 * Embedder 인터페이스로 사내 임베딩 모델로 바꿀 수 있다.
 *
 * 한국어는 조사·어미가 붙어 형태가 바뀌므로 한글 토큰은 글자 2-gram 으로 쪼갠다.
 */
export type Vector = Map<string, number>;

export interface Embedder {
  embed(texts: string[]): Promise<number[][]> | number[][];
}

const STOP = new Set(['the', 'and', 'for', 'with', 'this', 'that', 'are', 'from', 'md', 'http', 'https', 'www', 'com']);

export function tokenize(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}_-]*/gu) ?? []) {
    if (/[가-힣]/.test(raw)) {
      const h = raw.replace(/[^가-힣]/g, '');
      if (h.length === 1) out.push(h);
      for (let i = 0; i + 1 < h.length; i++) out.push(h.slice(i, i + 2));
      const rest = raw.replace(/[가-힣]/g, ' ').trim();
      if (rest.length > 2) out.push(...rest.split(/\s+/).filter((w) => w.length > 2));
    } else if (raw.length > 2 && !STOP.has(raw) && !/^\d+$/.test(raw)) {
      out.push(raw);
    }
  }
  return out;
}

/** 문서들의 TF-IDF 벡터 (L2 정규화) */
export function tfidf(docs: string[]): Vector[] {
  const tokens = docs.map(tokenize);
  const df = new Map<string, number>();
  for (const ts of tokens) for (const t of new Set(ts)) df.set(t, (df.get(t) ?? 0) + 1);
  const N = docs.length;
  return tokens.map((ts) => {
    const tf = new Map<string, number>();
    for (const t of ts) tf.set(t, (tf.get(t) ?? 0) + 1);
    const v: Vector = new Map();
    let norm = 0;
    for (const [t, c] of tf) {
      const w = (1 + Math.log(c)) * Math.log((1 + N) / (1 + df.get(t)!));
      if (w > 0) {
        v.set(t, w);
        norm += w * w;
      }
    }
    norm = Math.sqrt(norm) || 1;
    for (const [t, w] of v) v.set(t, w / norm);
    return v;
  });
}

export function cosineDistance(a: Vector, b: Vector): number {
  const [s, l] = a.size < b.size ? [a, b] : [b, a];
  let dot = 0;
  for (const [t, w] of s) dot += w * (l.get(t) ?? 0);
  return Math.max(0, Math.min(1, 1 - dot));
}

export function denseCosineDistance(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * (b[i] ?? 0);
    na += a[i]! ** 2;
    nb += (b[i] ?? 0) ** 2;
  }
  return na && nb ? Math.max(0, Math.min(1, 1 - dot / Math.sqrt(na * nb))) : 1;
}

/** 거리 행렬 (상삼각 포함 전체) */
export function distanceMatrix<T>(items: T[], dist: (a: T, b: T) => number): number[][] {
  const n = items.length;
  const D = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const d = dist(items[i]!, items[j]!);
      D[i]![j] = d;
      D[j]![i] = d;
    }
  return D;
}
