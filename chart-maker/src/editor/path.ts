/** 스펙 객체를 "query.expr" · "referenceLines.0.label" 같은 경로로 읽고 쓴다 (불변 갱신) */

export type Path = string;

const keys = (p: Path) => (p === '' ? [] : p.split('.'));

export function getAt(obj: unknown, path: Path): unknown {
  let cur: unknown = obj;
  for (const k of keys(path)) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[k];
  }
  return cur;
}

/** value 가 undefined 면 그 키를 지운다 (선택 필드를 비웠을 때) */
export function setAt<T>(obj: T, path: Path, value: unknown): T {
  const ks = keys(path);
  if (ks.length === 0) return value as T;
  const [k, ...rest] = ks as [string, ...string[]];
  const src = (obj ?? {}) as Record<string, unknown> | unknown[];
  const copy: Record<string, unknown> | unknown[] = Array.isArray(src) ? [...src] : { ...src };
  const next = rest.length ? setAt((src as Record<string, unknown>)[k], rest.join('.'), value) : value;
  if (next === undefined && !Array.isArray(copy)) delete (copy as Record<string, unknown>)[k];
  else (copy as Record<string, unknown>)[k] = next;
  return copy as T;
}

/** 두 값의 차이를 잎 경로 목록으로 (버전 비교용) */
export function diffPaths(a: unknown, b: unknown, base = ''): { path: string; before: unknown; after: unknown }[] {
  const isObj = (x: unknown): x is Record<string, unknown> => x != null && typeof x === 'object';
  if (isObj(a) && isObj(b) && Array.isArray(a) === Array.isArray(b)) {
    const ks = [...new Set([...Object.keys(a), ...Object.keys(b)])];
    return ks.flatMap((k) => diffPaths(a[k], b[k], base ? `${base}.${k}` : k));
  }
  return JSON.stringify(a) === JSON.stringify(b) ? [] : [{ path: base, before: a, after: b }];
}
