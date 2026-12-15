// =PEP.PROM("쿼리", "클러스터") 값 캐시 — 계산은 동기라 처음엔 #GETTING_DATA 를 돌려주고 요청을 모은다.
// 편집기가 모인 요청을 서버(`POST /sheets/prom`, 읽기 전용 즉시 쿼리)로 보내고, 값이 오면 다시 계산한다.
// 60초 지나면 옛 값을 보여 주면서 다시 받아 온다.
const TTL_MS = 60_000;

interface Entry { value: number | null; error: string | null; at: number; pending: boolean }

const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();
let scheduled = false;

export const promKey = (query: string, cluster: string) => `${cluster}\u0000${query}`;
export const splitKey = (key: string): { query: string; cluster: string } => {
  const i = key.indexOf('\u0000');
  return { cluster: key.slice(0, i), query: key.slice(i + 1) };
};

function notify() {
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => { scheduled = false; listeners.forEach((l) => l()); });
}

/** 계산 중 호출 — 값이 있으면 돌려주고, 없거나 오래됐으면 요청을 걸어 둔다. */
export function promLookup(query: string, cluster: string): Entry | null {
  const key = promKey(query, cluster);
  const hit = cache.get(key);
  const stale = !hit || (!hit.pending && Date.now() - hit.at > TTL_MS);
  if (stale) {
    cache.set(key, { value: hit?.value ?? null, error: hit?.error ?? null, at: hit?.at ?? 0, pending: true });
    notify();
  }
  return hit && hit.at > 0 ? hit : null;
}

/** 아직 받지 않은 요청 키 목록 */
export function promPending(): string[] {
  return [...cache.entries()].filter(([, e]) => e.pending && !(e as Entry & { inflight?: boolean }).inflight).map(([k]) => k);
}

export function promMarkInflight(keys: string[]) {
  for (const k of keys) {
    const e = cache.get(k);
    if (e) (e as Entry & { inflight?: boolean }).inflight = true;
  }
}

export function promResolve(key: string, value: number | null, error: string | null) {
  cache.set(key, { value, error, at: Date.now(), pending: false });
}

export function promSubscribe(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** 「다시 계산」 — 모든 값을 오래된 것으로 표시해 다음 계산 때 다시 받는다. */
export function promInvalidate() {
  for (const e of cache.values()) e.at = Math.min(e.at, Date.now() - TTL_MS - 1);
}
